import RAPIER from '@dimforge/rapier3d-compat';
import { groundHeight, PILLAR_HEIGHT, worldGround } from '@elements/shared';
import { DEFAULT_TIMINGS, FightSim, type Quarry, type Robber, type RobberEvent, type Routes, type TimedRobberEvent } from '@elements/shared/fight-sim';
import { balance } from './balance.js';
import { nationalRegion, networkPosition, persistentPosition } from './coordinates.js';
import { Person, personMaxHealth, type PersonSpawn } from './people.js';
import { loadRapier, type RoomShape } from './world-shape.js';
import { BeastBody } from './beast-body.js';
import type { NavTiles } from './nav-tiles.js';
import type { BodySize } from './enemies.js';

// Every room's fight lives in a Rapier world; the physics is loaded (and compiled up front) before any room is made.
await loadRapier();

/** Side of a ground patch, metres, and the spacing of its heights (the browser samples its near ground every 2 m). */
const PATCH = 16;
const PATCH_STEP = 2;
/** Seconds a ground patch stays after no person stands near it. */
const PATCH_KEEP = 5;

/** The height of the ground under a point in a room's frame, for rooms whose solid world is not built yet. */
export type Ground = (x: number, z: number) => number;

/** The ground of a zone without a solid world: the nation's land in its regions, the atlas in the open world. */
export function groundFor(zone: string, flat = 0): Ground {
  if (nationalRegion(zone)) {
    return (x, z) => {
      const at = persistentPosition(zone, { x, y: 0, z });
      return networkPosition(zone, { x: at.x, y: groundHeight(at.x, at.z), z: at.z }).y;
    };
  }
  if (zone === 'wilds') return (x, z) => worldGround(x, z).y;
  return () => flat;
}

/**
 * The ground under the people of a room with no built solid world: height fields of the land, made only in the 16 m
 * squares round where people stand, from the same height sums the browser draws. Robbers then walk the real slopes.
 */
class GroundPatches {
  private readonly patches = new Map<string, { collider: RAPIER.Collider; lastWanted: number }>();

  constructor(private readonly world: RAPIER.World, private readonly ground: Ground) {}

  update(points: readonly { x: number; z: number }[], clock: number): void {
    for (const p of points) {
      const ix = Math.floor(p.x / PATCH), iz = Math.floor(p.z / PATCH);
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) this.want(ix + dx, iz + dz, clock);
    }
    for (const [key, patch] of this.patches) {
      if (clock - patch.lastWanted <= PATCH_KEEP) continue;
      this.world.removeCollider(patch.collider, false);
      this.patches.delete(key);
    }
  }

  dispose(): void {
    for (const patch of this.patches.values()) this.world.removeCollider(patch.collider, false);
    this.patches.clear();
  }

  private want(ix: number, iz: number, clock: number): void {
    const key = `${ix},${iz}`;
    const known = this.patches.get(key);
    if (known) { known.lastWanted = clock; return; }
    const n = PATCH / PATCH_STEP, x0 = ix * PATCH, z0 = iz * PATCH;
    // Laid out as the browser's height fields are (client/src/world/landscape.ts sampleField).
    const heights = new Float32Array((n + 1) * (n + 1));
    for (let i = 0; i <= n; i++) for (let k = 0; k <= n; k++) heights[k + i * (n + 1)] = this.ground(x0 + i * PATCH_STEP, z0 + k * PATCH_STEP);
    const collider = this.world.createCollider(RAPIER.ColliderDesc.heightfield(n, n, heights, { x: PATCH, y: 1, z: PATCH })
      .setTranslation(x0 + PATCH / 2, 0, z0 + PATCH / 2));
    this.patches.set(key, { collider, lastWanted: clock });
  }
}

/** One room's fight against people: who swung, landed, was struck or fell, for the room to send on. */
export interface FightOutcome {
  /** Robbers' blows that reached players (melee or bolts), walls already allowed for. */
  hits: Extract<RobberEvent, { type: 'hit' }>[];
  /** Everything to draw (swings, fakes, casts, blocked swings, blows taken, staggers, get-ups, deaths), each with when. */
  shown: TimedRobberEvent[];
}

/**
 * A room's fight against people: the shared fight (shared/src/fight-sim) in a Rapier world of the room's own, with the
 * room's real walls where the zone has a solid world (Sindr's room and IGNIS's region rooms), and its land under their
 * feet everywhere else. People are robbers of this fight; the room steps it with its players as the quarries.
 */
export class RoomFight {
  readonly world: RAPIER.World;
  readonly sim: FightSim;
  readonly people = new Map<string, Person>();
  /** The walking beasts' bodies (hounds), by the beast's id. */
  readonly beasts = new Map<string, BeastBody>();
  private shape: RoomShape | null = null;
  private nav: NavTiles | null = null;
  private pillars: { at: { x: number; z: number; r: number }; collider: RAPIER.Collider; y: number }[] = [];
  private patches: GroundPatches | null;
  private clock = 0;
  private disposed = false;

  constructor(readonly zone: string, rand: () => number = Math.random, private readonly ground: Ground = groundFor(zone)) {
    this.world = new RAPIER.World({ x: 0, y: -balance.controller.gravity, z: 0 });
    this.world.timestep = balance.controller.fixedStep;
    this.sim = new FightSim({ rapier: RAPIER, world: this.world, timings: DEFAULT_TIMINGS, rand });
    this.patches = new GroundPatches(this.world, ground);
  }

  /** The zone's solid world is on its way: people wait where they stand until their floor is built under them. */
  expectShape(): void {
    this.patches?.dispose();
    this.patches = null;
  }

  /** The solid world, built into this fight's Rapier world (see RoomShape.load's `into`). */
  attachShape(shape: RoomShape): void {
    if (this.disposed) { shape.dispose(); return; }
    this.patches?.dispose();
    this.patches = null;
    this.shape = shape;
  }

  /** The solid world could not be built: people stand on the plain ground instead, as everywhere else. */
  withoutShape(): void {
    if (!this.shape && !this.patches && !this.disposed) this.patches = new GroundPatches(this.world, this.ground);
  }

  /** The walk map: chasing people find their way round walls along it. */
  attachRoutes(nav: NavTiles): void {
    if (this.disposed) { nav.dispose(); return; }
    this.nav = nav;
    this.sim.routes = nav.routes;
  }

  /**
   * Stones standing on the floor for a while (the Hollow's earth phase throws up pillars as cover): solid in the
   * fight's world while they stand, as the browser makes them, and on the walk map so ways go round them. A new set
   * replaces the last; an empty one takes them away.
   */
  raisePillars(pillars: readonly { x: number; z: number; r: number }[], height = PILLAR_HEIGHT): void {
    const same = pillars.length === this.pillars.length && pillars.every((p, i) => {
      const was = this.pillars[i]!.at;
      return was.x === p.x && was.z === p.z && was.r === p.r;
    });
    if (same) return;
    const before = this.pillars.map(p => p.at);
    for (const p of this.pillars) this.world.removeCollider(p.collider, false);
    this.pillars = pillars.map(at => {
      const y = this.ground(at.x, at.z);
      const collider = this.world.createCollider(RAPIER.ColliderDesc.cylinder(height / 2, at.r).setTranslation(at.x, y + height / 2, at.z));
      return { at: { ...at }, collider, y };
    });
    if (!this.nav) return;
    const all = [...before, ...pillars];
    if (!all.length) return;
    const pad = 2;
    const square = {
      x0: Math.min(...all.map(p => p.x - p.r)) - pad, x1: Math.max(...all.map(p => p.x + p.r)) + pad,
      z0: Math.min(...all.map(p => p.z - p.r)) - pad, z1: Math.max(...all.map(p => p.z + p.r)) + pad,
    };
    const cylinders = this.pillars.map(p => ({ x: p.at.x, y: p.y + height / 2, z: p.at.z, halfHeight: height / 2, radius: p.at.r }));
    this.nav.invalidate(square, [{ id: 'pillars', solids: cylinders.length ? { boxes: [], shells: [], fields: [], cylinders } : null }]);
  }

  /** Brings a person into the fight. They wait to stand until there is floor under them. */
  add(spawn: PersonSpawn): Person {
    const y = spawn.y ?? this.ground(spawn.x, spawn.z);
    const robber = this.sim.add({
      id: spawn.id, kind: spawn.kind, x: spawn.x, y, z: spawn.z, maxHealth: spawn.maxHealth ?? personMaxHealth(spawn.kind),
      ...(spawn.facing !== undefined ? { facing: spawn.facing } : {}), revives: spawn.revives ?? false, settle: true,
    });
    const person = new Person(robber);
    this.people.set(person.id, person);
    return person;
  }

  remove(id: string): void {
    this.sim.remove(id);
    this.people.delete(id);
  }

  /**
   * A body for a walking beast at (x, z), its feet at `y` where the spawn knows it (else the plain ground's guess): it
   * waits there until its floor is built under it, then walks the room's land and stops at its walls.
   */
  addBeast(id: string, x: number, z: number, size: BodySize, y?: number): BeastBody {
    this.removeBeast(id);
    const body = new BeastBody(this.world, (px, from, pz, depth) => this.sim.space.floor(px, from, pz, depth),
      x, y ?? this.ground(x, z), z, size, { routes: () => this.sim.routes, clear: (a, b, r) => this.sim.space.clear(a, b, r) });
    this.beasts.set(id, body);
    return body;
  }

  removeBeast(id: string): void {
    this.beasts.get(id)?.dispose();
    this.beasts.delete(id);
  }

  /**
   * Runs the fight for `dt`. The land or walls round every person and player are kept solid first, so a person never
   * walks off the edge of what is built. `quarriesFor` narrows who one robber may fight (a story fight's owner).
   */
  step(dt: number, now: number, quarries: readonly Quarry[], quarriesFor?: (robber: Robber) => readonly Quarry[] | null): FightOutcome {
    this.clock += dt;
    const points: { x: number; z: number }[] = quarries.map(q => q.position);
    const standing: { x: number; z: number }[] = [...this.people.values()].map(p => p.robber.position);
    // A beast's surroundings are built as a person's are: the land and walls round where it stands.
    for (const b of this.beasts.values()) standing.push(b.at);
    points.push(...standing);
    const fighting: { x: number; z: number }[] = [...this.people.values()].filter(p => p.alive).map(p => p.robber.position);
    // A beast finding its way keeps the walk map loaded round it, as a fighting person does.
    for (const b of this.beasts.values()) if (b.solid && b.seeking) fighting.push(b.at);
    this.patches?.update(standing, this.clock);
    this.shape?.update(points, false);
    if (fighting.length) this.nav?.want(fighting);
    this.sim.step(dt, now, quarries, quarriesFor);
    const out: FightOutcome = { hits: [], shown: [] };
    for (const timed of this.sim.takeTimedEvents()) {
      if (timed.ev.type === 'hit') out.hits.push(timed.ev);
      else out.shown.push(timed);
    }
    return out;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.shape?.dispose();
    this.nav?.dispose();
    this.patches?.dispose();
    for (const id of [...this.people.keys()]) this.remove(id);
    for (const id of [...this.beasts.keys()]) this.removeBeast(id);
    this.world.free();
  }
}
