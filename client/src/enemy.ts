import type RAPIER from '@dimforge/rapier3d-compat';
import {
  type AnimationClip,
  Group,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  Vector3,
} from 'three';
import { bodyKit, markRest, type OutfitId } from './body.js';
import type { Loaders } from './assets/loaders.js';
import { inTurn } from './world/warmup.js';
import { rollRandomCharacter, sanitizeCharacterConfig } from './creator/creator-types.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import balance from '../../shared/balance.json';
import type { Health } from '../../shared/src/index.js';
import { AnimationPlayer } from './anim/index.js';
import { HeroController } from './controller.js';
import { inFront } from './hits.js';
import { CLUB_WEAPON, DESERTER_WEAPON, KNIFE_WEAPON, SWORD_WEAPON } from './weapon.js';
import { gripAligned, palmSocket, snapToSocket } from './weapon-mount.js';

const tuning = balance.enemy;
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const feintWait = (): number => tuning.feintEvery[0]! + Math.random() * (tuning.feintEvery[1]! - tuning.feintEvery[0]!);
/** Gravity multiplier while launched, so bodies arc up and drop instead of drifting. */
const AIR_GRAVITY = 2.4;
/** The flying-death clip has its own 0.87 s flight; played faster it lands with the physics. */
const FLIGHT_CLIP_SPEED = 1.8;
const { height, radius } = balance.controller;

/** Where a blow meets the foe, from the foe's own view: the side it comes from and the height it lands at. */
export interface Strike { side?: 'left' | 'right' | 'front' | undefined; height?: 'head' | 'body' | 'legs' | undefined }

/** A reaction starts on the frame the blow lands: the blend in is this short. */
const REACT_FADE = 0.05;

type EnemyState = 'spawn' | 'challenge' | 'chase' | 'circle' | 'feint' | 'attack' | 'cast' | 'stagger' | 'standing' | 'flee' | 'dead';

/**
 * How a villain fights. Brawlers use fists, the armed carry a sword or club, benders throw
 * fire from range. Husks are the shambling dead. Robbers are street outlaws. Deserters are rogue soldiers.
 */
export type VillainKind = 'brawler' | 'armed' | 'bender' | 'husk' | 'robber' | 'deserter';

/** Drop hook upon kill that returns nothing itself: the economy lane fills it. */
export type OnKillHook = (kind: string, position: { x: number; y: number; z: number }) => void;
type KindTuning = {
  attacks: string[]; attackDamage: number; attackRange: number; attackSpeed: number;
  attackHitFraction: number; attackCooldown: number; walkSpeed: number; runSpeed: number;
  clipSpeeds: { walk: number; run: number }; weapons?: string[];
  element?: string; cast?: string; castSpeed?: number; castHitFraction?: number; castRange?: number;
  castMin?: number; castDamage?: number; castCooldown?: number; boltSpeed?: number;
  keepDistance?: number;
};
const KINDS = tuning.kinds as Record<VillainKind, KindTuning>;

/** A fireball a bender has just thrown, for the fight to draw. */
export interface VillainCast { origin: Vector3; facing: number; element: string; damage: number; speed: number; range: number }

/** Shared model and clips; each enemy clones the rig and binds its own mixer. */
const VILLAIN_VARIANTS = 6;
/** Villains drawn on character sheets: the outfit, its sex, and the kinds that wear it. */
const SHEET_VILLAINS: ReadonlyArray<[OutfitId, 'male' | 'female', readonly VillainKind[]]> = [
  ['robber', 'female', ['robber']],
  ['deserter', 'male', ['deserter']],
];
/** How close a challenger stands to the hero while waiting for an answer. */
const CHALLENGE_STAND = 2.8;
export interface EnemyTemplate {
  /** Bodies; one with `kinds` is worn only by those kinds, and those kinds wear only such bodies. */
  variants: Array<{ model: Group; clips: AnimationClip[]; sex: 'male' | 'female'; kinds?: readonly VillainKind[] }>;
  weapons: Record<string, Object3D>;
}

/**
 * A villain's body as it is drawn in a fight: its own copy of every material, so a hit flash stays on the
 * villain that was hit, glowing along its cloth and skin texture. The copies are pushed into `materials`.
 */
export function dressVillain(source: Group, materials: MeshStandardMaterial[] = []): Group {
  const model = cloneSkinned(source) as Group;
  model.traverse((node) => {
    const mesh = node as Mesh;
    if (!mesh.isMesh) return;
    const from = mesh.material as MeshStandardMaterial;
    const material = from.clone();
    // clone() drops the skin shader hook, so carry it over.
    material.onBeforeCompile = from.onBeforeCompile;
    material.customProgramCacheKey = from.customProgramCacheKey;
    material.emissiveMap = material.map;
    mesh.material = material;
    materials.push(material);
  });
  return model;
}

/** Every look a villain can have (each body, each weapon) as drawn in a fight, for warming before the first one shows. */
export function villainLooks(template: EnemyTemplate): Group[] {
  return [...template.variants.map((v) => dressVillain(v.model)), ...Object.values(template.weapons).map((w) => {
    const g = new Group(); g.add(w.clone()); return g;
  })];
}

/** The husk set from enemy.glb, renamed so it never collides with the human clips. */
function huskClips(clips: AnimationClip[]): AnimationClip[] {
  return clips.map((clip) => {
    const copy = clip.clone();
    copy.name = `husk_${clip.name}`;
    return copy;
  });
}

/** Villains are built from the creator's male and female bodies, each a rolled look in worn rags. */
/** `oneAFrame` (after play) fetches every file side by side, then builds the variants in turn (one a frame). */
export async function loadEnemyTemplate(loaders: Loaders, oneAFrame = false): Promise<EnemyTemplate> {
  const load = (path: string) => loaders.model(path);
  const [body, huskSet, mixamo, combat, unarmedA, unarmedB, street, reactions, ...weaponAssets] = await Promise.all([
    load('/assets/characters/hero.glb'),
    load('/assets/characters/enemy.glb'),
    load('/assets/characters/mixamo.glb').catch(() => null),
    load('/assets/characters/combat.glb'),
    load('/assets/characters/unarmed_a.glb'),
    load('/assets/characters/unarmed_b.glb'),
    load('/assets/characters/townsfolk_mixamo.glb').catch(() => null),
    load('/assets/characters/reactions.glb').catch(() => null),
    ...[SWORD_WEAPON, KNIFE_WEAPON, DESERTER_WEAPON, CLUB_WEAPON].map(slot => load(slot.assetPath)),
  ]);
  // Walking, hits and death come from the hero's own clips; mixamo adds flying death and standing recovery.
  for (const pack of [body, huskSet, mixamo, combat, unarmedA, unarmedB, street, reactions]) if (pack) markRest(pack);
  const own = body.animations.filter(c => ['idle', 'walk', 'run', 'hit', 'death', 'cast'].includes(c.name));
  const clips = [
    ...own, ...combat.animations, ...unarmedA.animations, ...unarmedB.animations,
    ...huskClips(huskSet.animations), ...(mixamo?.animations ?? []),
    ...(street?.animations.filter(c => c.name === 'challenge_idle') ?? []),
    ...(reactions?.animations ?? []),
  ];

  const kit = bodyKit(loaders);
  // Looks are rolled first, then every variant is built side by side.
  const rolled: Array<{ config: ReturnType<typeof rollRandomCharacter>; outfit?: OutfitId; kinds?: readonly VillainKind[] }> = [];
  for (let i = 0; i < VILLAIN_VARIANTS; i++) {
    const config = rollRandomCharacter();
    if (i < 2) config.sex = i === 0 ? 'male' : 'female';
    if (config.hairStyleId === 'beard' && config.sex === 'female') config.hairStyleId = 'none';
    rolled.push({ config });
  }
  // People from the character sheets, each worn by the kinds it was drawn for.
  for (const [outfit, sex, kinds] of SHEET_VILLAINS) {
    const config = rollRandomCharacter();
    config.sex = sex;
    rolled.push({ config, outfit, kinds });
  }
  const variant = async ({ config, outfit, kinds }: (typeof rolled)[number]): Promise<EnemyTemplate['variants'][number]> => {
    const [model, fitted] = await Promise.all([
      kit.build(sanitizeCharacterConfig(config), 'villain', undefined, outfit),
      kit.fitClips(config.sex, clips, 'villain', outfit),
    ]);
    return { model, clips: fitted, sex: config.sex, ...(kinds ? { kinds } : {}) };
  };
  let variants: EnemyTemplate['variants'];
  if (oneAFrame) {
    await kit.preload([...new Set(rolled.flatMap(r => kit.files(sanitizeCharacterConfig(r.config), r.outfit)))]);
    variants = [];
    for (const r of rolled) variants.push(await inTurn(() => variant(r)));
  } else variants = await Promise.all(rolled.map(variant));
  const weapons: Record<string, Object3D> = {};
  ['sword', 'knife', 'deserter_sword', 'club'].forEach((id, i) => {
    weapons[id] = weaponAssets[i]!.scene;
  });
  return { variants, weapons };
}

/** What an enemy needs to know about the hero each step. */
export interface Quarry { position: Vector3; alive: boolean }

export class Enemy {
  readonly id: string;
  readonly model: Object3D;
  readonly anim: AnimationPlayer;
  readonly controller: HeroController;
  readonly kind: VillainKind;
  /** The body's sex, which picks the voice the villain speaks in. */
  readonly sex: 'male' | 'female';
  /** Primary element of this enemy for combat and counters. */
  get element(): string { return this.fit.element ?? 'IGNIS'; }
  health: Health;
  /** Damage of the strike that just landed, melee or thrown. */
  attackDamage = 0;
  state: EnemyState = 'spawn';
  /** The last hero swing that struck this enemy, so one swing lands once. */
  lastSwing = -1;
  /** Seconds left on the white hit flash. */
  flash = 0;
  private heldWeapon: Object3D | null = null;
  private weaponPalm: Object3D | null = null;
  private timer = 0;
  private length = 0;
  private struck = false;
  private cooldown = 0;
  /** A street corner to make for first when the hero cannot be reached in a straight line, set by the fight. */
  via: Vector3 | null = null;
  /** The place on the ring around the hero this foe holds while it waits for a turn (a bearing), set by the fight. */
  ringSlot: number | null = null;
  /** Where in its slow sway across its ring place this foe is, as a phase. */
  private swayAt = Math.random() * Math.PI * 2;
  /** Seconds settled in its ring place before the next fake swing. */
  private feintIn = feintWait();
  private readonly materials: MeshStandardMaterial[] = [];
  private readonly knockbackVelocity = new Vector3();
  private isAirborne = false;
  private isKnockedDown = false;
  private readonly fit: KindTuning;
  private castCooldown = 0;
  private thrown: VillainCast | null = null;
  private slowScale = 1;
  /** A knockdown in progress gets up when it ends. */
  private getUpNext = false;
  private slowLeft = 0;

  constructor(
    template: EnemyTemplate,
    world: RAPIER.World,
    /** Where the feet start; y is the ground's height there (0 when left out). */
    spawn: { x: number; z: number; y?: number },
    maxHealth: number,
    kind: VillainKind = 'brawler',
    bounded = Math.hypot(spawn.x, spawn.z) <= (balance.arena.size / 2),
    id?: string,
  ) {
    this.id = id ?? `enemy_${Math.random().toString(36).slice(2, 9)}`;
    const own = template.variants.filter(v => v.kinds?.includes(kind));
    const pool = own.length ? own : template.variants.filter(v => !v.kinds);
    const variant = pool[Math.floor(Math.random() * pool.length)]!;
    this.kind = kind;
    this.sex = variant.sex;
    this.fit = KINDS[kind];
    this.model = dressVillain(variant.model, this.materials);
    this.anim = new AnimationPlayer(this.model, variant.clips, { defaultFadeDuration: 0.2, plantFeet: true });
    this.controller = new HeroController(world, spawn, { ...tuning, walkSpeed: this.fit.walkSpeed, runSpeed: this.fit.runSpeed }, bounded);
    this.health = { current: maxHealth, maximum: maxHealth };
    this.controller.facing = Math.atan2(-spawn.x, -spawn.z);
    this.arm(template);
    // Husks climb out of the ground; people walk in ready.
    if (kind === 'husk') this.once('husk_spawn', 1);
    else { this.once('idle', 1); this.length = 0.5; }
  }

  /** Equipment choices come from the kind's balance entry; the rig owns its palm. */
  private arm(template: EnemyTemplate): void {
    const choices = (this.fit.weapons ?? []).filter(w => template.weapons[w]);
    if (!choices.length) return;
    const pick = choices[Math.floor(Math.random() * choices.length)]!;
    const holder = gripAligned(template.weapons[pick]!.clone(true));
    holder.traverse(n => { if ((n as Mesh).isMesh) (n as Mesh).castShadow = true; });
    this.heldWeapon = holder;
    this.weaponPalm = palmSocket(this.model);
    snapToSocket(holder, this.weaponPalm);
  }

  /**
   * Effects from the hero's moves: a slow (the strongest one wins while two overlap), a stun or
   * parry that cancels any wind-up and holds a stagger, and a shove added to the knockback.
   */
  afflict(effect: { slowScale?: number; slowSeconds?: number; stunSeconds?: number; shove?: Vector3; launch?: boolean; parried?: boolean }): void {
    if (!this.alive) return;
    if (effect.slowScale !== undefined && effect.slowSeconds) {
      if (this.slowLeft <= 0 || effect.slowScale < this.slowScale) this.slowScale = effect.slowScale;
      this.slowLeft = Math.max(this.slowLeft, effect.slowSeconds);
    }
    if (effect.shove) {
      this.knockbackVelocity.add(effect.shove);
      if (effect.launch) { this.isAirborne = true; this.isKnockedDown = true; }
    }
    const stun = effect.stunSeconds ?? (effect.parried ? 0.8 : 0);
    if (stun > 0) {
      // A parry or stun cancels the swing or cast before it lands; the cooldown is left as it was.
      this.struck = true;
      this.state = 'stagger';
      const clip = stun >= 0.6 && this.anim.hasClip('stagger_big') ? 'stagger_big' : this.anim.hasClip('hit_react') ? 'hit_react' : 'hit';
      this.anim.playOnce(clip, 0.1);
      this.timer = 0;
      this.length = stun;
    }
  }

  /** The fireball thrown this step, if any; the fight draws it once. */
  takeCast(): VillainCast | null {
    const cast = this.thrown;
    this.thrown = null;
    return cast;
  }

  onKill?: OnKillHook | undefined;

  /** Walks up to the hero and stands squared up, waiting for an answer, without attacking. */
  challenge(): void {
    if (this.alive) this.state = 'challenge';
  }

  /** The challenge is accepted (or answered with a blow): the fight starts. */
  engage(): void {
    if (this.state === 'challenge') this.state = 'chase';
  }

  get challenging(): boolean { return this.state === 'challenge'; }

  /** Forces this villain to break off and run away (e.g. robber retreat). */
  flee(): void {
    if (this.alive) {
      this.state = 'flee';
    }
  }

  get alive(): boolean { return this.state !== 'dead'; }
  /** Spawning villains (husks still climbing out) can't be hit yet. */
  get hittable(): boolean { return this.state !== 'dead' && this.state !== 'spawn'; }
  get attacking(): boolean { return this.state === 'attack' || this.state === 'cast'; }
  /** In the fight: neither walking up to talk, running off, climbing out of the ground nor dead. */
  get fighting(): boolean { return this.state !== 'spawn' && this.state !== 'challenge' && this.state !== 'flee' && this.state !== 'dead'; }
  /** Within this distance of the hero a foe is at its place in the fight and may be given a turn. */
  get reach(): number { return (this.fit.keepDistance ?? tuning.circleRadius) + 1.5; }
  /** Could start an attack now if given a turn. */
  get ready(): boolean {
    return (this.state === 'chase' || this.state === 'circle') && this.cooldown === 0 && (this.fit.cast === undefined || this.castCooldown === 0);
  }
  /** Feet that landed since last asked, for step sounds. */
  get steps(): number | undefined { return this.anim.takeLanded(); }
  /** Seconds since death, for sinking and removal. */
  get deadFor(): number { return this.state === 'dead' ? this.timer : 0; }

  /**
   * One physics step. `mayAttack` is the director's permission: only foes holding a turn swing or cast. Returns true on the step its melee swing lands; casts are taken with takeCast().
   */
  step(quarry: Quarry, mayAttack: boolean): boolean {
    const dt = balance.controller.fixedStep;
    this.timer += dt;
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.castCooldown = Math.max(0, this.castCooldown - dt);
    this.slowLeft = Math.max(0, this.slowLeft - dt);
    const here = this.controller.position;
    const toHero = new Vector3().subVectors(quarry.position, here).setY(0);
    const distance = toHero.length();
    const towardHero = Math.atan2(toHero.x, toHero.z);
    let move = { forward: 0, right: 0, running: false };
    let yaw = 0;
    let lunge = 0;
    let landed = false;

    // Apply knockback / flying physics impulse
    let impulse: Vector3 | undefined = undefined;
    if (this.knockbackVelocity.lengthSq() > 0.01) {
      impulse = this.knockbackVelocity.clone();

      // Vertical gravity when airborne
      if (this.isAirborne) {
        this.knockbackVelocity.y -= balance.controller.gravity * AIR_GRAVITY * dt;
        if (here.y <= height / 2 + 0.05 && this.knockbackVelocity.y < 0) {
          this.knockbackVelocity.y = 0;
          this.isAirborne = false;
          // If the enemy survived being launched airborne, recover with the standing get-up animation
          if (this.alive && this.isKnockedDown && this.anim.hasClip('standing')) {
            this.isKnockedDown = false;
            this.state = 'standing';
            this.timer = 0;
            const standSpeed = 1.75;
            this.length = this.anim.duration('standing') / standSpeed;
            this.anim.playOnce('standing', 0.12);
            this.anim.setSpeed('standing', standSpeed);
          }
        }
      }

      // Horizontal friction decay
      const friction = this.isAirborne ? 0.95 : 0.80;
      const decay = Math.pow(friction, dt * 60);
      this.knockbackVelocity.x *= decay;
      this.knockbackVelocity.z *= decay;
    }

    switch (this.state) {
      case 'spawn':
      case 'stagger':
      case 'standing':
        if (this.timer >= this.length) {
          if (this.getUpNext && this.anim.hasClip('react_getup')) {
            this.getUpNext = false;
            this.state = 'standing';
            this.once('react_getup', 1.5, 0.2);
          } else this.state = 'chase';
        }
        break;
      case 'chase':
      case 'circle': {
        if (!quarry.alive) break;
        const fit = this.fit;
        const close = distance <= fit.attackRange;
        if (close && mayAttack && this.cooldown === 0) {
          this.state = 'attack';
          this.struck = false;
          this.attackDamage = fit.attackDamage;
          this.once(fit.attacks[Math.floor(Math.random() * fit.attacks.length)]!, fit.attackSpeed);
          break;
        }
        // Benders throw from range when it's their turn.
        const castable = fit.cast !== undefined && distance >= (fit.castMin ?? 0) && distance <= (fit.castRange ?? 0);
        if (castable && mayAttack && this.castCooldown === 0) {
          this.state = 'cast';
          this.struck = false;
          this.controller.facing = towardHero;
          this.once(fit.cast!, fit.castSpeed ?? 1);
          break;
        }
        // Waiting villains hold their place on the ring around the hero instead of crowding in; benders hold further out.
        const circleAt = fit.keepDistance ?? tuning.circleRadius;
        this.state = fit.keepDistance !== undefined
          ? (distance <= circleAt + 1 ? 'circle' : 'chase')
          : (distance <= circleAt && !mayAttack ? 'circle' : 'chase');
        // movementVelocity walks toward -yaw's forward, so yaw is the bearing turned around; that is also the
        // foe's own bearing around the hero, and a positive `right` carries it round the ring the way bearings grow.
        yaw = Math.atan2(-toHero.x, -toHero.z);
        // Waiting in its place it sways slowly from side to side across it, sizing the hero up, never standing frozen.
        this.swayAt += (dt * Math.PI * 2) / tuning.ringSwaySeconds;
        const place = this.ringSlot === null ? null : this.ringSlot + Math.sin(this.swayAt) * tuning.ringSway;
        const off = place === null || mayAttack ? 0 : wrap(place - yaw);
        const round = Math.max(-1, Math.min(1, off * 2)) * tuning.ringSpeed;
        if (this.state === 'circle') {
          move = { forward: distance < circleAt - 0.6 ? -0.5 : 0, right: round, running: false };
          // Settled in its place, it steps in now and then with a fake swing to keep the hero guessing.
          if (this.ringSlot !== null && Math.abs(wrap(this.ringSlot - yaw)) < tuning.ringSettle && fit.keepDistance === undefined) {
            this.feintIn -= dt;
            if (this.feintIn <= 0) { this.feint(); break; }
          }
        } else if (!close) {
          // Given the turn, it closes at a run; otherwise it runs only to reach the ring.
          move = { forward: 1, right: round, running: mayAttack ? distance > fit.attackRange + 0.5 : distance > circleAt + 1.5 };
          // Something solid stands in the way: run round it by the street the fight found.
          if (this.via && this.state === 'chase') {
            yaw = Math.atan2(here.x - this.via.x, here.z - this.via.z);
            move = { forward: 1, right: 0, running: true };
          }
        }
        break;
      }
      case 'feint': {
        // In for the first half, back out for the second; the clip is cut before its blow, and no warning glow shows.
        const speed = tuning.feintStep / (this.length / 2);
        this.controller.facing = towardHero;
        yaw = Math.atan2(-toHero.x, -toHero.z);
        if (this.timer < this.length / 2) { if (distance > tuning.attackStandOff + 0.4) lunge = speed; }
        else move = { forward: -speed / this.fit.runSpeed, right: 0, running: true };
        if (this.timer >= this.length) { this.state = 'circle'; this.feintIn = feintWait(); }
        break;
      }
      case 'attack': {
        const progress = this.timer / this.length;
        // Track the hero while winding up, then commit to the swing.
        if (progress < tuning.attackTrackFraction) {
          this.controller.facing = towardHero;
          // Close the gap to sword range, never into the hero's body.
          if (distance > tuning.attackStandOff) lunge = tuning.attackLunge;
        }
        if (!this.struck && progress >= this.fit.attackHitFraction) {
          this.struck = true;
          landed = quarry.alive && distance <= this.fit.attackRange + radius &&
            inFront(here, this.controller.facing, quarry.position, tuning.attackAngle);
        }
        if (this.timer >= this.length) { this.state = 'chase'; this.cooldown = this.fit.attackCooldown; }
        break;
      }
      case 'cast': {
        const fit = this.fit;
        const progress = this.timer / this.length;
        if (progress < (fit.castHitFraction ?? 0.5)) this.controller.facing = towardHero;
        else if (!this.struck) {
          this.struck = true;
          // The fight flies it as a real projectile; moving off its line dodges it, a wall stops it.
          this.thrown = { origin: here.clone(), facing: this.controller.facing, element: fit.element ?? 'IGNIS',
            damage: fit.castDamage ?? 14, speed: fit.boltSpeed ?? 14, range: (fit.castRange ?? 12) + 2 };
        }
        if (this.timer >= this.length) { this.state = 'chase'; this.castCooldown = fit.castCooldown ?? 3; this.cooldown = fit.attackCooldown; }
        break;
      }
      case 'challenge': {
        // Walk up to a talking distance and stand facing the hero.
        yaw = Math.atan2(-toHero.x, -toHero.z);
        if (distance > CHALLENGE_STAND) move = { forward: 1, right: 0, running: false };
        else this.controller.facing = towardHero;
        break;
      }
      case 'flee': {
        // Run directly away from the quarry
        yaw = Math.atan2(-toHero.x, -toHero.z);
        this.controller.facing = yaw;
        move = { forward: 1, right: 0, running: true };
        break;
      }
      case 'dead':
        if (impulse) {
          this.controller.step({ forward: 0, right: 0, running: false }, 0, 0, 1.0, impulse);
        }
        return false;
    }
    this.controller.step(move, yaw, lunge, this.slowLeft > 0 ? this.slowScale : 1.0, impulse);
    // Face the hero while circling or feinting rather than the way the feet go.
    if (this.state === 'circle' || this.state === 'feint') this.controller.facing = towardHero;
    return landed;
  }

  /**
   * Take a hit already accepted by the rules.
   * Plays stagger or flying knockback depending on attack weight. Returns true if it killed.
   */
  hurt(health: Health, moveId = 'light_1', attackerPos?: Vector3, isLit = false, strike?: Strike, hitPos?: Vector3): boolean {
    const here = this.controller.position;
    const dir = new Vector3();
    if (attackerPos) {
      dir.subVectors(here, attackerPos).setY(0);
      if (dir.lengthSq() < 1e-4) {
        dir.set(-Math.sin(this.controller.facing), 0, -Math.cos(this.controller.facing));
      } else {
        dir.normalize();
      }
    } else {
      dir.set(-Math.sin(this.controller.facing), 0, -Math.cos(this.controller.facing));
    }

    // Determine impact intensity based on move weight
    const isUppercut = moveId === 'uppercut';
    const isGroundPound = moveId === 'ground_pound';
    const isDash = moveId === 'dash_strike' || moveId === 'dash';
    // A chain's last press throws the foe; the presses before it only stagger, so the chain stays in reach.
    const isHeavy = moveId === 'heavy_4' || moveId === 'light_5' || isUppercut || isGroundPound || isDash;
    const isChainHeavy = moveId.startsWith('heavy') && !isHeavy;

    let hSpeed = 3.2;
    let vSpeed = 0;
    let isFlying = false;
    const hasFlyingDeath = this.anim.hasClip('death_flying');
    const hasHitReact = this.anim.hasClip('hit_react');
    let clip = hasHitReact ? 'hit_react' : 'hit';
    let animSpeed = 1.35;

    if (isUppercut) {
      // Uppercut: launches the villain flying straight up into the air
      hSpeed = isLit ? 4.5 : 3.0;
      vSpeed = isLit ? 5.5 : 4.5;
      isFlying = true;
      clip = hasFlyingDeath ? 'death_flying' : 'stagger_big';
      animSpeed = hasFlyingDeath ? FLIGHT_CLIP_SPEED : 1.0;
    } else if (isGroundPound) {
      // Ground slam: blasts the villain flying backward and upward
      hSpeed = isLit ? 9.0 : 7.0;
      vSpeed = isLit ? 4.0 : 3.0;
      isFlying = true;
      clip = hasFlyingDeath ? 'death_flying' : 'stagger_big';
      animSpeed = hasFlyingDeath ? FLIGHT_CLIP_SPEED : 1.0;
    } else if (isDash) {
      // Dash strike: sends the villain flying backward
      hSpeed = isLit ? 11.0 : 8.5;
      vSpeed = isLit ? 3.5 : 2.0;
      isFlying = true;
      clip = hasFlyingDeath ? 'death_flying' : 'stagger_big';
      animSpeed = hasFlyingDeath ? FLIGHT_CLIP_SPEED : 1.1;
    } else if (isHeavy) {
      // Heavy attack: big knockback stagger reeling backward
      hSpeed = isLit ? 7.5 : 5.5;
      vSpeed = isLit ? 2.0 : 0.8;
      isFlying = isLit;
      clip = isLit && hasFlyingDeath ? 'death_flying' : 'stagger_big';
      animSpeed = clip === 'death_flying' ? FLIGHT_CLIP_SPEED : 1.15;
    } else if (isChainHeavy) {
      // A heavy mid-chain: a hard stagger that rocks the foe without carrying them out of reach.
      hSpeed = isLit ? 3.6 : 3.0;
      vSpeed = 0;
      clip = this.anim.hasClip('stagger_big') ? 'stagger_big' : clip;
      animSpeed = 1.15;
    } else {
      // Light attack: crisp responsive stagger flinch
      hSpeed = isLit ? 4.0 : 2.8;
      vSpeed = 0;
      clip = hasHitReact ? 'hit_react' : 'hit';
      animSpeed = 1.4;
    }

    if (health.current <= 0) {
      // Fatal blow: heavy attacks or abilities launch corpse flying
      if (isHeavy || isFlying) {
        hSpeed *= 1.25;
        vSpeed = Math.max(vSpeed, 2.5);
        isFlying = true;
      }
    }

    this.knockbackVelocity.set(dir.x * hSpeed, vSpeed, dir.z * hSpeed);
    this.isAirborne = isFlying || vSpeed > 0;
    this.isKnockedDown = isFlying;

    // Face the attacker on impact
    if (attackerPos) {
      const toAttacker = new Vector3().subVectors(attackerPos, here).setY(0);
      if (toAttacker.lengthSq() > 1e-4) {
        this.controller.facing = Math.atan2(toAttacker.x, toAttacker.z);
      }
    }

    this.health = health;
    this.flash = 0.08;

    // The answer to the stroke: which side it came from, where it landed and how hard it was.
    const answer = this.reactionTo(moveId, isHeavy, isChainHeavy, isFlying, strike, hitPos);
    if (answer) { clip = answer.clip; animSpeed = answer.speed; }
    this.getUpNext = answer?.clip === 'react_knockdown';

    if (health.current > 0) {
      this.state = 'stagger';
      this.once(clip, animSpeed, answer ? REACT_FADE : 0.12);
      return false;
    }

    this.state = 'dead';
    this.timer = 0;
    this.onKill?.(this.kind, {
      x: this.controller.position.x,
      y: this.controller.position.y,
      z: this.controller.position.z,
    });
    const deathClip = hasFlyingDeath && (isHeavy || isFlying || Math.random() < 0.65)
      ? 'death_flying'
      : 'death';
    this.anim.playOnce(deathClip, 0.12);
    if (deathClip === 'death_flying') this.anim.setSpeed(deathClip, FLIGHT_CLIP_SPEED);
    // The body stops blocking the hero as soon as it falls.
    this.controller.collider.setEnabled(false);
    return true;
  }

  /**
   * The reaction clip for a blow, or null to keep the generic one: light presses flinch by side and height, the third and
   * fourth rock the head harder, chain heavies stagger the foe on the spot, and a chain's last blow knocks them down.
   */
  private reactionTo(moveId: string, finisher: boolean, chainHeavy: boolean, flying: boolean, strike?: Strike, hitPos?: Vector3): { clip: string; speed: number } | null {
    if (flying) return null;
    const side = strike?.side ?? this.sideOf(hitPos);
    const height = strike?.height ?? this.heightOf(hitPos);
    const s = side === 'left' ? 'l' : side === 'right' ? 'r' : 'f';
    const pick = (clip: string, speed: number) => this.anim.hasClip(clip) ? { clip, speed } : null;
    if (finisher) return pick('react_knockdown', 1.25);
    if (chainHeavy) return pick(`react_heavy_${s}`, 1.35);
    const mid = moveId === 'light_3' || moveId === 'light_4';
    if (height === 'legs') return pick('react_legs', 1.3);
    if (height === 'head') return pick(mid ? `react_mid_${s}` : `react_head_${s}`, mid ? 1.15 : 1.25);
    return pick(`react_body_${s}`, mid ? 1.1 : 1.3);
  }

  /** The side of the body a contact point is on, from the foe's view, once it faces the attacker. */
  private sideOf(at?: Vector3): Strike['side'] {
    if (!at) return 'front';
    const f = this.controller.facing, p = this.controller.position;
    const left = (at.x - p.x) * Math.cos(f) - (at.z - p.z) * Math.sin(f);
    return left > 0.15 ? 'left' : left < -0.15 ? 'right' : 'front';
  }

  /** Head, body or legs, by how high above the feet a contact point is. */
  private heightOf(at?: Vector3): Strike['height'] {
    if (!at) return 'body';
    const up = at.y - this.controller.position.y;
    return up > 1.42 ? 'head' : up < 0.72 ? 'legs' : 'body';
  }

  /** Per drawn frame: animation, position between physics steps, flash and sinking. */
  draw(delta: number, alpha: number): void {
    const position = new Vector3().lerpVectors(this.controller.previous, this.controller.position, alpha);
    if (this.state === 'dead') {
      this.timer += delta;
      const sinking = this.timer - tuning.corpseSeconds;
      if (sinking > 0) position.y -= (sinking / tuning.sinkSeconds) * height * 0.6;
    } else if (this.state === 'challenge' && this.controller.speed < balance.controller.idleSpeedThreshold && this.anim.hasClip('challenge_idle')) {
      this.anim.play('challenge_idle', 0.3);
    } else if (this.state === 'chase' || this.state === 'circle' || this.state === 'flee' || this.state === 'challenge') {
      const speed = this.controller.speed;
      const gait = this.state === 'flee' ? 'run' : speed < balance.controller.idleSpeedThreshold ? 'idle' : speed < this.fit.runSpeed - 0.5 ? 'walk' : 'run';
      const clip = this.kind === 'husk' ? `husk_${gait}` : gait;
      this.anim.play(clip, 0.25);
      if (gait !== 'idle') this.anim.setSpeed(clip, Math.max(0.5, speed / this.fit.clipSpeeds[gait]));
    }
    this.model.position.copy(position);
    this.model.rotation.y = this.controller.facing;
    this.flash = Math.max(0, this.flash - delta);
    const isTelegraphing = (this.state === 'attack' || this.state === 'cast') && this.timer < this.length * 0.55;
    // People give a faint warning; husks and benders gathering fire glow hotter.
    const warmth = this.kind === 'husk' || this.state === 'cast' ? 0.7 : 0.22;

    for (const material of this.materials) {
      if (this.flash > 0) {
        material.emissive.setRGB(1.0, 0.9, 0.8);
        material.emissiveIntensity = (this.flash / 0.08) * 1.2;
      } else if (isTelegraphing) {
        // A pulsing ember warmth over the whole body warns of the swing.
        const pulse = 1.0 + Math.sin(this.timer * 20) * 0.25;
        material.emissive.setRGB(1.0, 0.25, 0.02);
        material.emissiveIntensity = warmth * pulse;
      } else {
        // Complete silence/darkness at rest: no glow
        material.emissive.setRGB(0, 0, 0);
        material.emissiveIntensity = 0;
      }
    }
    this.anim.update(delta);
    if (this.heldWeapon && this.weaponPalm) snapToSocket(this.heldWeapon, this.weaponPalm);
  }

  get gone(): boolean { return this.state === 'dead' && this.timer > tuning.corpseSeconds + tuning.sinkSeconds; }

  dispose(): void {
    this.anim.dispose();
    this.controller.dispose();
    for (const material of this.materials) material.dispose();
    this.model.removeFromParent();
  }

  /** A fake swing: the windup of a real attack, cut off as the foe steps back out. */
  private feint(): void {
    const clip = this.fit.attacks[Math.floor(Math.random() * this.fit.attacks.length)]!;
    this.state = 'feint';
    this.timer = 0;
    this.length = tuning.feintSeconds;
    this.anim.playOnce(clip, 0.12);
    this.anim.setSpeed(clip, this.fit.attackSpeed);
  }

  private once(clip: string, speed: number, fade = 0.12): void {
    this.timer = 0;
    this.length = this.anim.duration(clip) / speed;
    this.anim.playOnce(clip, fade);
    this.anim.setSpeed(clip, speed);
  }

  /** The capsule the hero's blade is tested against. */
  get body(): { feet: Vector3; height: number; radius: number } {
    return { feet: this.controller.position, height, radius: radius + 0.08 };
  }
}
