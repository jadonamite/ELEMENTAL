import { seatedPose } from './story/mission-actor.js';
import { pickTarget, turnAt, closeStep } from './aim-assist.js';
import { MissionFlow } from './story/mission-flow.js';
import { MissionApi } from './story/mission-api.js';
import { HomeRegistrar } from './story/home-registrar.js';
import { RoomLink } from './net/wire.js';
import './ui/tokens.css';
import './ui/loader.css';
import './style.css';
import './opening.css';
import './opening/drawing-reveal.css';
import './story/nation-intro.css';
import './threat-arrows.css';
import balance from '../../shared/balance.json';
import dialogueData from '../../shared/dialogue.json';
import { dialogueRules } from '../../shared/src/story/dialogue.js';
import { stallFacts } from '../../shared/src/story/stall-talk.js';
import { SpeechMemory } from '../../shared/src/story/speech.js';
import { createArena, disposeObject, loadProps } from './scene.js';
import { loaders } from './assets/loaders.js';
import { inTurn } from './world/warmup.js';
import { createZone, SPAWN } from './world/zone.js';
import { createChromara } from './world/chromara.js';
import { createWilds, wildsCrowdSize, wildsNation, wildsSpawn, wildsWalkAround } from './world/wilds.js';
import { WalkWatch, sceneToWorld, walkArrival, type WalkHost } from './travel/walk.js';
import { whereabouts } from '../../shared/src/world/atlas/where.js';
import { PlaceBanner } from './ui/place-banner.js';
import { CHROMARA_CITY } from '../../shared/src/world/atlas/world.js';
import { worldPointToZone, type WalkScene } from '../../shared/src/world/atlas/ground.js';
import { createHollow, HOLLOW_SPAWN } from './world/hollow.js';
import { HollowFight } from './world/hollow-fight.js';
import { HollowRoad, hollowUrl } from './travel/hollow-road.js';
import { createAshfield, ASHFIELD_SPAWN, type FieldZone } from './world/ashfield.js';
import { FieldRoad, townArrival } from './travel/field-road.js';
import { freePlotViews, samplePlots } from './world/plot-buildings.js';
import { RecordPanel } from './ui/record-panel.js';
import { payWithAsk } from './ui/pay-quietly.js';
import { askToPay } from './ui/pay-ask.js';
import { AllbornTrail } from './story/allborn-trail.js';
import { AwakeningShrine } from './story/awakening-shrine.js';
import { sampleMaps, TreasureMaps } from './story/treasure-maps.js';
import { chainSession } from './zama/chain.js';
import './story/treasure-maps.css';
import { LandStation } from './economy/land-station.js';
import { LAND_FIELDS } from '../../shared/src/economy/land.js';
import { HOLLOW, HOLLOW_GATE, riseWindow } from '../../shared/src/economy/world-boss.js';
import { ABROAD_KEY, CoachRide } from './travel/coach.js';
import './travel/coach.css';
import { createHomeTown } from './world/home-town.js';
import { homeAnchor, homeTownByZone, homeTownOf, isHomeZone, type HomeTown } from '../../shared/src/world/home/hometowns.js';
import { CityMission } from './story/city-mission.js';
import { ChatBox } from './ui/chat-box.js';
import { CHROMARA_SPAWN } from '../../shared/src/world/chromara/chromara.js';
import { COACH_STOPS, type CoachTown } from '../../shared/src/net/coach.js';
import { initPhysics } from './physics.js';
import { FpsCounter } from './fps.js';
import { loadHero, type HeroInstance } from './hero.js';
import { parseOutfit } from './body.js';
import { FixedStepper, HeroController, locomotionForSpeed, movementVelocity, turnToward } from './controller.js';
import { ShoulderCamera } from './camera.js';
import { GameInput } from './input.js';
import { Controls } from './controls/index.js';
import { GripHand, shaftRange } from './anim/grip-hand.js';
import { Combat, comboWords, finisherOf, strikeKind, type CombatAction, type FightingStyle } from './combat.js';
import { ComboCount } from './combo-count.js';
import { loadEnemyTemplate, villainLooks, type EnemyTemplate, type VillainKind } from './enemy.js';
import { Fight, type HeroView } from './fight.js';
import { inFront } from './hits.js';
import { FightHud, type RoundHudInfo } from './hud.js';
import { Sustain } from './sustain.js';
import { ThreatArrows } from './threat-arrows.js';
import { SwordStance } from './sword.js';
import { SoundManager } from './audio.js';
import { BendingEffects, type BendingType } from './bending-fx.js';
import { OpeningFlow, getStoredDrawing, type DrawingResult } from './opening.js';
import type { CharacterConfig } from './creator/index.js';
import type { Enemy } from './enemy.js';
import { createCombatRules, ELEMENTS, isBendMove, MARK_RULES, WEAPONS, NIGHT_FROM, SINDR_STREET_BOUNDS, sindrSentryDistance, sindrStreet, type BendMoveId, type CombatBalance, type Element, type Kit, type MoveId } from '../../shared/src/index.js';
import { BendState, type BendRefusal } from './bend-state.js';
import { ElementEffects } from './fx/elements.js';
import { FighterSelect, lastFighter, type FighterChoice } from './ui/fighter-select.js';
import { heroWeaponFor, weaponSlotFor } from './weapon.js';
import { TownEconomy } from './economy/town-economy.js';
import { talkToAgent } from './economy/api.js';
import { ContextAction } from './ui/context-action.js';
import { ForgeStation } from './economy/forge-station.js';
import { StreetChallenges } from './life/street-challenges.js';
import { nightness } from './world/effects.js';
import { createSkyBirds } from './life/birds.js';
import { NationalEncounterManager, homeEncounters, wildsEncounters } from './world/national-encounters.js';
import { HomeMenu } from './ui/home-menu.js';
import { SindrLifeSystem } from './life/index.js';
import { NationIntroFlow, type NationIntroOptions } from './story/nation-intro-flow.js';
import { Airborne, AIR_CLIPS } from './anim/airborne.js';
import { palmSocket } from './weapon-mount.js';
import { MissionTracker } from './story/mission-tracker.js';
import { playerPerson } from './life/crowd.js';
import { MasterPost } from './story/master-post.js';
import { getNationIntroConfig } from '../../shared/src/story/nation-intro.js';
import { enrolClimb, useWalletPayer, fetchAllborn, fetchClimb, fetchRumours, readAllbornRecord, reportTrialWon } from './economy/api.js';
import { Group, MeshStandardMaterial, Vector3 } from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { ClientRobberGang } from './agents/outlaws/robberGang.js';
import { ClientDeserterBand } from './agents/outlaws/deserterBand.js';
import type { OutlawSenses } from '../../shared/src/agents/types.js';
import type { Quarry } from './enemy.js';
import { CombatSpace } from './attacks/space.js';
import { fetchTravel, getStoredAuthToken, hasGameServer, shouldPlayOnline } from './auth/server-api.js';
import type { OnlineSession } from './net/online.js';
import { ShrineState } from './shrine-state.js';
import type { WaypointDropTarget } from './story/waypoint-marker.js';
import { LEGACY_SINDR_ORIGIN, NATION_LANDS, outlawEnemyId, regionFor, shardCount, shrineTravel, SINDR_SPAWN, toGlobal, TRADE_REACH, TRAVEL_CONFIG } from '../../shared/src/index.js';
import type { LootPile } from './economy/api.js';
import type { NetEnemy } from './net/puppets.js';
import { isTownMode } from './world-mode.js';
import './controls/controls.css';
import { Loader, startFailureMessage } from './ui/loader.js';

/** Shortest signed turn from one yaw to another, radians in (-PI, PI]. */
const angleDelta = (from: number, to: number): number => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/**
 * The home town a Drawing opens in, played without the server's word: a nation with its own town (AQUES, TERRA,
 * AURA) wakes its newcomers there, until they have ridden the post coach to Sindr (the coach remembers it).
 */
function homeOfDrawing(drawing: { element?: string | null } | null): HomeTown | null {
  try { if (localStorage.getItem(ABROAD_KEY) === '1') return null; } catch { /* no storage: at home */ }
  return homeTownOf(drawing?.element);
}

/** Set once a newcomer finishes their master's training at home, so Sindr sends them straight on to the registrar. */
const HOME_TRAINED_KEY = (nation: string): string => `elements_home_trained:${nation}`;
function trainedAtHome(nation: string): boolean {
  try { return localStorage.getItem(HOME_TRAINED_KEY(nation)) === '1'; } catch { return false; }
}
function noteTrainedAtHome(nation: string): void {
  try { localStorage.setItem(HOME_TRAINED_KEY(nation), '1'); } catch { /* no storage: Sindr trains them again */ }
}

/** A new Drawing is a new newcomer: what this browser kept of an earlier one's road from home no longer holds. */
function forgetHome(): void {
  try {
    localStorage.removeItem(ABROAD_KEY);
    for (const nation of ELEMENTS) localStorage.removeItem(HOME_TRAINED_KEY(nation));
  } catch { /* no storage: nothing kept */ }
}

/**
 * How long the page waits on the Drawing to choose its town. The roll lands during the film (a sealed roll on chain
 * takes the longest, well inside it); past this the page raises Sindr and, if the Drawing turns out to belong to a
 * home town, opens that town after the Draw instead.
 */
const DRAWN_WAIT_MS = 45_000;
/** The most a loader with nothing over it waits on warming the world before the town opens. */
const UNCOVERED_WARM_MS = 8_000;
function drawnInTime(opening: OpeningFlow): Promise<DrawingResult | null> {
  return Promise.race([opening.drawn, new Promise<null>(resolve => setTimeout(() => resolve(null), DRAWN_WAIT_MS))]);
}

let disposed = false;
/** A fixed camera for screenshots (?cam=), or null for the game's own. */
let shotCamera: number[] | null = null;
const cleanup: Array<() => void> = [];
const dispose = (): void => {
  disposed = true;
  for (const release of cleanup.reverse()) release();
  cleanup.length = 0;
};
import.meta.hot?.dispose(dispose);

async function main(): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  const inTown = isTownMode(params);

  // The opening starts with Play Now: the film plays while the world loads behind it, then the Drawing.
  let openingResult: DrawingResult | null = null;
  let chosenCharacter: CharacterConfig | null = null;
  let onOpeningCharacter: ((character: CharacterConfig) => void) | null = null;
  /** Settles when the opening (the Draw) has closed, or at once when there is none. */
  let openingClosed: Promise<void> = Promise.resolve();
  let opening: OpeningFlow | null = null;
  if (!params.has('skipIntro') && !params.has('drawn')) {
    let closed: () => void = () => {};
    openingClosed = new Promise(resolve => { closed = resolve; });
    opening = new OpeningFlow((res) => { openingResult = res; closed(); }, (character) => {
      chosenCharacter = character;
      onOpeningCharacter?.(character);
    });
    const shown = opening;
    cleanup.push(() => shown.dispose());
    void openingClosed.then(() => { opening = null; });
  }
  /** The opening that decides this page's town, if any: the Draw the film is playing toward. */
  const drawing = opening as OpeningFlow | null;
  // Chromara, the Lord's capital, is where the coach last left this player: online the server says so, and
  // ?zone=chromara walks it offline. Its page raises the city in place of Sindr and the national world.
  // Out on the open road online, the server also says where in the world the walker stopped.
  const travel = inTown && shouldPlayOnline(params) ? await fetchTravel().catch(() => null) : null;
  const residence = travel?.zone ?? null;
  // The Hollow under Chromara's south gate, where the world boss lies: reached by its road from the capital, so
  // online only a resident of Chromara comes down (?zone=hollow); offline the URL walks it.
  const inHollow = inTown && params.get('zone') === 'hollow' && (shouldPlayOnline(params) ? residence === 'chromara' : true);
  // The Ashfield outside Sindr's East Gate, the field of plots players buy and build on: reached by the field road
  // from Sindr (?zone=ashfield), so not by one who lives in the capital.
  const fieldOfSindr = LAND_FIELDS.IGNIS!;
  // A nation's home town (Keld, Rauk, Hjall): where its newcomers wake and train, before the post coach to Sindr.
  // Online the server says who lives there; offline ?zone=keld walks it, and a Drawing of that nation opens there
  // until its rider has taken the coach to Sindr (see `homeOfDrawing` below).
  // ?drawn=1 is a home town's page once the Draw is done: the registrar's sign-in reopens it online, and an old
  // page that could not tell the nation in time sends a fresh Drawing there.
  // A fresh Drawing is known during the film, long before its reveal, so the page waits for it and raises the
  // drawn nation's own town behind the film: the newcomer drops in there with no second page and no second loader.
  const signedIn = (): boolean => shouldPlayOnline(params) && !!getStoredAuthToken();
  const pickedByUrl = params.has('zone') || params.has('element') || params.has('nation');
  let home: HomeTown | null = null;
  if (inTown && !inHollow) {
    if (signedIn()) home = isHomeZone(residence) ? homeTownByZone(residence) : params.has('drawn') && isHomeZone(params.get('zone')) ? homeTownByZone(params.get('zone')!) : null;
    else if (isHomeZone(params.get('zone'))) home = homeTownByZone(params.get('zone')!);
    if (!home && !pickedByUrl && (drawing || !signedIn())) {
      const drawn = drawing ? await drawnInTime(drawing) : getStoredDrawing();
      // A signed-in account's own Drawing goes by where the server says they live; a guest's by the Drawing itself.
      if (drawn && !signedIn()) {
        if (drawing?.fresh) forgetHome();
        home = homeOfDrawing(drawn);
      }
    }
  }
  const homeTown = home;
  const inHome = homeTown !== null;
  const inField = inTown && !inHollow && !inHome && params.get('zone') === fieldOfSindr.zone && (shouldPlayOnline(params) ? residence !== 'chromara' && residence !== 'wilds' : true);
  const inCity = inTown && !inHollow && !inField && !inHome && (shouldPlayOnline(params) ? residence === 'chromara' : params.get('zone') === 'chromara');
  // The open world between the built places: the rest of each nation's island, Chromara's wards and canals, the
  // straits and their bridges, the wild isles (?zone=wilds&at=x,y,z,facing in world metres). A walker reaches it by
  // stepping off the edge of any built place, and steps back into one the same way. Online the server keeps who is
  // out there and where they stopped, so a reload or a new sign-in opens the road again at that point.
  const arrival = shouldPlayOnline(params) && residence === 'wilds' ? travel?.at ?? walkArrival(params) : walkArrival(params);
  const inWilds = inTown && (shouldPlayOnline(params) ? residence === 'wilds' : params.get('zone') === 'wilds');
  /** Sindr and its national lands: not the capital, the Hollow, the field or another nation's home town. */
  const inSindr = inTown && !inCity && !inHollow && !inField && !inHome && !inWilds;
  /** The scene a walker crossing the world map is in, for handing them on at its edge. */
  const walkScene: WalkScene | null = !inTown ? null
    : inWilds ? 'wilds' : inSindr ? 'sindr' : inCity ? 'chromara' : homeTown ? homeTown.zone : null;
  const wildsAt = inWilds ? wildsSpawn(arrival?.x ?? 0, arrival?.z ?? CHROMARA_CITY.quarter.z1 + 40, arrival?.facing ?? 0, arrival?.y) : null;
  const wildsCrowd = wildsAt ? wildsNation(wildsAt.x, wildsAt.z) : undefined;
  /** In the open world, the place whose law and talk hold where the walker came in: the capital's wards or a nation. */
  const wildsPlace = !wildsAt ? 'sindr' as const
    : Math.hypot(wildsAt.x, wildsAt.z) < CHROMARA_CITY.moat ? 'chromara' as const
      : wildsCrowd === 'AQUES' ? 'keld' as const : wildsCrowd === 'TERRA' ? 'rauk' as const : wildsCrowd === 'AURA' ? 'hjall' as const : 'sindr' as const;
  /** The coach town the page is in, for the coach and the street life. */
  const coachTown: CoachTown = homeTown?.zone ?? (inCity ? 'chromara' : 'sindr');
  const townName = inHollow ? 'the Hollow' : inField ? fieldOfSindr.name : homeTown ? homeTown.name : inCity ? 'Chromara' : inWilds ? 'the open road' : 'Sindr';
  const townSpawn = inHollow ? { ...HOLLOW_SPAWN, y: 0.1 } : inField ? { ...ASHFIELD_SPAWN, y: 0.1 } : homeTown ? homeTown.spawn : inCity ? CHROMARA_SPAWN : wildsAt ?? SPAWN;
  /** The zone the chat, the economy and the menu speak for here. */
  const hereZone = inHollow ? 'hollow' : inField ? fieldOfSindr.zone : homeTown ? homeTown.zone : inCity ? 'chromara' : inWilds ? wildsPlace : 'sindr';
  const canvas = document.querySelector<HTMLCanvasElement>('#game');
  if (!canvas) throw new Error('Game canvas is missing.');
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', `${inTown ? townName : 'Arena'}. WASD to move. Shift to run. Click to capture the mouse.`);

  const panel = document.createElement('section');
  panel.id = 'hero-hud';
  panel.setAttribute('aria-label', inTown ? 'Town controls' : 'Arena controls');
  panel.hidden = true;
  panel.innerHTML = '<button type="button" disabled>Loading</button>' +
    '<p id="control-status" class="hud-status" role="status"></p>';
  document.body.appendChild(panel);
  cleanup.push(() => panel.remove());
  const button = panel.querySelector('button')!;
  const status = (message: string): void => {
    panel.querySelector('#control-status')!.textContent = message;
    if (message) panel.hidden = false;
    else if (!button.disabled) panel.hidden = true;
  };

  const forcedElement = ELEMENTS.find(e => e === params.get('element')?.toUpperCase() || e === params.get('nation')?.toUpperCase()) ?? null;
  const forcedHush = params.has('hush') || params.has('dim');
  const storedChoice = lastFighter();
  const initialChoice: Element = forcedElement || (storedChoice && 'element' in storedChoice ? storedChoice.element : null) || 'IGNIS';
  const isFullMoon = params.get('moon') === 'full';

  let picker: FighterSelect | null = null;
  const loader = new Loader({
    destination: inTown ? 'town' : 'arena',
    place: townName,
    onEnter: () => {
      picker?.close();
      if (!document.getElementById('opening-overlay')) canvas.focus({ preventScroll: true });
    },
  });
  cleanup.push(() => loader.dispose());
  loader.setProgress(0.05, 'Reading the world manifest');

  loader.setProgress(0.10, inTown ? `Raising ${townName}'s streets` : 'Shaping the arena');
  const zoneStart = performance.now();
  const zone = inTown ? await (inHollow ? createHollow(canvas) : inField ? createAshfield(canvas) : homeTown ? createHomeTown(canvas, homeTown)
    : inCity ? createChromara(canvas) : inWilds ? createWilds(canvas, wildsAt!) : createZone(canvas)) : null;
  // A field of plots on hand: the Ashfield's own zone, or a home town's field out on its land.
  const ourField = inField ? fieldOfSindr : homeTown ? LAND_FIELDS[homeTown.nation] ?? null : null;
  const fieldZone = ourField && zone && 'plots' in zone ? zone as FieldZone : null;
  if (zone) (window as unknown as { zoneLoadMs?: number }).zoneLoadMs = performance.now() - zoneStart;
  const physics = zone ? zone.physics : await initPhysics(initialChoice);
  if (disposed) { physics.dispose(); return; }
  cleanup.push(() => physics.dispose());
  const arena = zone ?? createArena(canvas, initialChoice, isFullMoon);
  const { scene, camera, renderer } = arena;
  const assets = loaders(renderer);
  if (!zone) loadProps(scene, assets, initialChoice).catch((error: unknown) => console.error('Arena props failed to load:', error));
  cleanup.push(() => { renderer.setAnimationLoop(null); arena.dispose(); });
  loader.setProgress(0.40, inTown ? `Raising ${townName}'s streets` : 'Shaping the arena');
  const controller = new HeroController(physics.world, zone ? townSpawn : undefined, undefined, !zone);
  cleanup.push(() => controller.dispose());
  zone?.follow(controller.position);
  const shoulderCamera = new ShoulderCamera(camera, physics.world, !zone);
  if (zone) { controller.facing = townSpawn.facing; shoulderCamera.yaw = townSpawn.facing + Math.PI; }
  // Off the coach in Sindr: set down at its stop inside the East Gate, facing into town.
  if (zone && inSindr && params.get('arrive') === 'coach') {
    const alight = COACH_STOPS.sindr.alight;
    controller.place(alight.x, 0.1, alight.z);
    controller.facing = alight.facing;
    shoulderCamera.yaw = alight.facing + Math.PI;
  }
  // Off the post coach in a home town: by its stop inside the east wall, facing up the street.
  if (zone && homeTown && params.get('arrive') === 'coach') {
    const alight = COACH_STOPS[homeTown.zone].alight;
    controller.place(alight.x, 0.1, alight.z);
    controller.facing = alight.facing;
    shoulderCamera.yaw = alight.facing + Math.PI;
  }
  // Back in from the field road: by the road post inside the East Gate, facing into town.
  if (zone && inSindr && params.get('arrive') === 'field') {
    const back = townArrival(fieldOfSindr);
    controller.place(back.x, 0.1, back.z);
    controller.facing = back.facing;
    shoulderCamera.yaw = back.facing + Math.PI;
  }
  // Back up the road from the Hollow: stand inside Chromara's road gate, facing into the city.
  if (zone && inCity && params.get('arrive') === 'hollow') {
    controller.place(HOLLOW_GATE.inside.x, 0.1, HOLLOW_GATE.inside.z);
    controller.facing = HOLLOW_GATE.inside.facing;
    shoulderCamera.yaw = HOLLOW_GATE.inside.facing + Math.PI;
  }
  // ?view=x,z,facing stands the hero there (town metres), for the screenshot script (scripts/shots.mjs).
  const view = params.get('view')?.split(',').map(Number);
  // ?cam=x,y,z,tx,ty,tz holds the camera at a point looking at another, for screenshots that match from place to place.
  const camParam = params.get('cam')?.split(',').map(Number);
  shotCamera = camParam && camParam.length === 6 && camParam.every(Number.isFinite) ? camParam : null;
  if (zone && view && view.length >= 2 && view.every(Number.isFinite)) {
    // The open world's ground stands far above or below zero: set the hero on it (or on a bridge's deck), not in the air.
    // A town's raised ground (Sindr's Rise, a home town's terraces) stands above zero too: drop onto whatever is solid there.
    let y = inWilds ? wildsSpawn(view[0]!, view[1]!).y : 0.1;
    if (!inWilds) {
      await zone.prepareAt?.(view[0]!, view[1]!).catch(() => undefined);
      physics.world.step(); // newly loaded ground joins the queries on a step
      // Every solid top straight down the spot; stand on the lowest one with headroom that no other solid encloses,
      // so a view under an eave or a gallery stands on the street below it, not on the roof.
      const tops: number[] = [];
      physics.world.intersectionsWithRay(new RAPIER.Ray({ x: view[0]!, y: 400, z: view[1]! }, { x: 0, y: -1, z: 0 }), 800, true,
        (hit) => { tops.push(400 - hit.timeOfImpact); return true; }, RAPIER.QueryFilterFlags.ONLY_FIXED);
      tops.sort((p, q) => q - p);
      const enclosed = (top: number): boolean => {
        let inside = false;
        physics.world.intersectionsWithPoint({ x: view[0]!, y: top + 0.5, z: view[1]! }, () => { inside = true; return false; }, RAPIER.QueryFilterFlags.ONLY_FIXED);
        return inside;
      };
      const standable = tops.filter((top, i) => (i === 0 || tops[i - 1]! - top > 2.2) && !enclosed(top));
      if (standable.length) y = standable[standable.length - 1]! + 0.1;
    }
    controller.place(view[0]!, y, view[1]!);
    controller.facing = view[2] ?? controller.facing;
    shoulderCamera.yaw = controller.facing + Math.PI;
  }
  // Walked in from the open world (or out of it): set down at the same world point, once the ground there is solid.
  if (zone && arrival && walkScene && walkScene !== 'wilds') {
    const at = worldPointToZone(walkScene, arrival.x, arrival.y, arrival.z);
    await zone.prepareAt?.(at.x, at.z).catch((error: unknown) => console.warn('Ground at the arrival point is still loading:', error));
    controller.place(at.x, at.y + 0.6, at.z);
    controller.facing = arrival.facing;
    shoulderCamera.yaw = arrival.facing + Math.PI;
  }
  let hero: HeroInstance;
  const windskiffBones = ['thigh_l', 'thigh_r', 'calf_l', 'calf_r', 'upperarm_l', 'upperarm_r', 'spine_01'] as const;
  const initialBoneRotations = new Map<string, { x: number; y: number; z: number }>();
  let wasWindskiffActive = false;
  loader.setProgress(0.42, 'Forging the hero');
  // The arena's waves start at once, so it loads villains before play; the town brings them in after play
  // starts (bringInLater), and everything waiting on this promise (fight, robber gang, online) gets them then.
  let villainsArrived: (template: EnemyTemplate) => void = () => undefined;
  let villainsFailed: (error: unknown) => void = () => undefined;
  const villains: Promise<EnemyTemplate> = zone
    ? new Promise((resolve, reject) => { villainsArrived = resolve; villainsFailed = reject; })
    : loadEnemyTemplate(assets);
  villains.catch(() => undefined);
  try {
    hero = await loadHero(assets);
    loader.setProgress(0.55, 'Forging the hero');
    for (const name of windskiffBones) {
      const b = hero.model.getObjectByName(name);
      if (b) initialBoneRotations.set(name, { x: b.rotation.x, y: b.rotation.y, z: b.rotation.z });
    }
  } catch (error) {
    if (!disposed) {
      loader.dispose();
      button.textContent = 'Reload to retry';
      button.disabled = false;
      button.addEventListener('click', () => window.location.reload(), { once: true });
      status('The hero could not load. Reload the page to try again.');
      button.focus({ preventScroll: true });
    }
    throw error;
  }
  if (disposed) { hero.anim.dispose(); disposeObject(hero.model); return; }
  scene.add(hero.model);
  cleanup.push(() => hero.anim.dispose());
  // The HUD fades out while the mouse is captured.
  const togglePlaying = (): void => { document.body.classList.toggle('playing', document.pointerLockElement === canvas); };
  document.addEventListener('pointerlockchange', togglePlaying);
  cleanup.push(() => { document.removeEventListener('pointerlockchange', togglePlaying); document.body.classList.remove('playing'); });
  const input = new GameInput(canvas, button, (dx, dy) => shoulderCamera.orbit(dx, dy), status, inTown ? `Enter ${townName}` : 'Enter the arena');
  input.onSatchelToggle = () => townEconomy?.toggleSatchel();
  cleanup.push(() => input.dispose());
  let controls: Controls | null = null;
  let heroElement: BendingType = 'IGNIS';
  let isDim = false;
  /** A Hush who awakened: still Hush at the forge, and bends their nation's element (the room says so). */
  let isVakna = false;
  /** Bending is switched on by the player (B); a fight starts with it off. */
  let isLit = false;
  let fightingStyle: FightingStyle = 'weapon';

  /** Set once the fight exists, so a Drawing result arriving later updates the style too. */
  let refreshStyle: (() => void) | null = null;
  // Test flags: ?element=AQUES picks the element, ?dim (or ?hush) plays a Dim, ?tier=N sets the tier (default 5: every move open, no extra strength).
  // A signed-in player plays the town on the game server, which owns every enemy, judges every kill and drops the loot.
  // A guest walks the arrival on their own until the registrar signs them in and the page reloads online. ?offline keeps browser fights.
  const playingOnline = shouldPlayOnline(params);
  // A wallet player pays the town's charges (the coach, a meal) from the wallet when the world asks.
  // Small sums go quietly; anything above PAY_QUIETLY is asked in the game first.
  const payFromWallet = payWithAsk(async (amount: number): Promise<void> => {
    const session = await chainSession();
    if (!session) throw new Error('Your purse could not be reached. Try again.');
    await session.payTown(amount);
  }, askToPay);
  if (playingOnline) { MissionApi.walletPayer = payFromWallet; RoomLink.payFromWallet = payFromWallet; useWalletPayer(payFromWallet); }
  const tier = Math.max(1, Math.min(7, Number(params.get('tier')) || 5));
  /** The element a Hush's shards carry; a Shaper's own element otherwise. */
  let kitElement: Element = 'IGNIS';
  /** A Drawing, or the fighter picker's choice, whose Hush may not name a nation. */
  const applyDrawing = (res: DrawingResult | FighterChoice | null): void => {
    isDim = forcedHush || (!forcedElement && !isVakna && res?.role === 'Hush');
    // A Hush's kit carries their nation's shards; the picker's Hush keeps the nation they already have.
    kitElement = forcedElement ?? (res && 'element' in res && res.element ? res.element : null) ?? getStoredDrawing()?.element ?? 'IGNIS';
    heroElement = isDim ? 'HUSH' : kitElement;
    isLit = false;
    hero.setElemental(isLit, heroElement);
    refreshStyle?.();
    picker?.set(isDim ? { role: 'Hush' } : { role: 'Shaper', element: kitElement });
  };
  applyDrawing(forcedElement || forcedHush ? getStoredDrawing() : lastFighter() ?? getStoredDrawing());

  const fps = new URLSearchParams(window.location.search).has('debug') ? new FpsCounter() : null;
  onOpeningCharacter = (character) => { void hero.redress(character); };
  if (chosenCharacter) void hero.redress(chosenCharacter);
  void openingClosed.then(() => {
    if (disposed || !openingResult) return;
    applyDrawing(forcedElement || forcedHush ? openingResult : lastFighter() ?? openingResult);
    if (!document.getElementById('elements-loader')) canvas.focus({ preventScroll: true });
  });
  let storyMission: MissionFlow | null = null;
  /** A home town's registrar, at the desk before its east arch: where its newcomers sign in. */
  let homeDesk: HomeRegistrar | null = null;
  /** Mission 2's people in Chromara: the Sentry at the Edict stone and the Arena registrar. */
  let cityMission: CityMission | null = null;
  // The coach only carries those who finished the first mission, so the city is always past it.
  let missionAccess = !inTown || inCity || inHollow;
  let lifeSystem: SindrLifeSystem | null = null;
  let townEconomy: TownEconomy | null = null;
  let remoteLock: NetEnemy | null = null;
  let pendingDuelLock: string | null = null;
  // Debug builds expose the live objects for frame sampling.
  if (fps) Object.assign(window, { elements: { ...(window as unknown as { elements?: object }).elements, hero, controller, camera, renderer, shoulderCamera, input, get remoteLock() { return remoteLock; }, get economy() { return townEconomy; }, clock: zone?.clock, land: zone?.land, surfaceAt: zone?.surfaceAt, sounds: zone?.sounds, get life() { return lifeSystem; }, get hud() { return fightHud; }, get slowMotion() { return slowMotion; }, get fight() { return fight; }, get combat() { return combat; }, get sword() { return sword; }, get bending() { return bending; }, get setFightingStyle() { return setFightingStyle; }, locomotion: { get turnInPlace() { return turnInPlace; }, set turnInPlace(v: boolean) { turnInPlace = v; } } } });
  if (fps) cleanup.push(() => fps.dispose());
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  function resize(): void {
    arena.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  }
  resize();
  window.addEventListener('resize', resize);
  cleanup.push(() => window.removeEventListener('resize', resize));
  let lastTime = performance.now();
  const stepper = new FixedStepper();
  const resetTime = (): void => { lastTime = performance.now(); stepper.reset(); };
  window.addEventListener('blur', resetTime);
  document.addEventListener('visibilitychange', resetTime);
  cleanup.push(() => {
    window.removeEventListener('blur', resetTime);
    document.removeEventListener('visibilitychange', resetTime);
  });
  shoulderCamera.update(controller.position, 1, true);

  const sound = new SoundManager();
  cleanup.push(() => sound.dispose());
  const toElement = (elem: BendingType): Element => (elem === 'HUSH' ? 'IGNIS' : elem);
  const rules = createCombatRules(balance.combat as unknown as CombatBalance);
  const elementFx = new ElementEffects(scene, new URLSearchParams(window.location.search).get('fxQuality') === 'low' ? 'low' : 'high');
  cleanup.push(() => elementFx.dispose());
  // Attuned water sources for AQUES: the Wellspring and natural pools
  if (!zone) {
    if (initialChoice === 'AQUES') {
      elementFx.wellspring(new Vector3(0, 0, 11));
      elementFx.basin(new Vector3(-6, 0, -4));
      elementFx.basin(new Vector3(7, 0, 3));
    } else {
      elementFx.basin(new Vector3(-8.5, 0, 6.5));
      elementFx.basin(new Vector3(9, 0, -6.5));
    }
  }
  // A TERRA wall stops bodies for as long as it stands and physically blocks any elemental attacks.
  let walls = 0;
  elementFx.onWall = (center, facing, size, seconds) => {
    const id = `terra-wall:${walls++}`;
    physics.shapes.add(id, { boxes: [{ x: center.x, y: center.y, z: center.z, hx: size.x / 2, hy: size.y / 2, hz: size.z / 2,
      q: { x: 0, y: Math.sin(facing / 2), z: 0, w: Math.cos(facing / 2) } }], shells: [], fields: [], cylinders: [] });
    setTimeout(() => { if (!disposed) physics.shapes.remove(id); }, seconds * 1000);
  };
  const space = new CombatSpace(physics.world);
  elementFx.space = space;
  // Wind and water douse / extinguish fire
  elementFx.onExtinguish = (pos, radius) => {
    bending.extinguishAt(pos, radius);
  };
  const bend = new BendState(
    { element: 'IGNIS', weapon: 'sword' },
    tier,
    () => elementFx.waterSources,
    () => elementFx.wellspringSources
  );
  bend.hasWaterEnvironment = initialChoice === 'AQUES';
  bend.isFullMoon = isFullMoon;
  /** Seconds of AQUES Mend left, and how much it heals each second. */
  let mending = { left: 0, perSecond: 0 };

  const bending = new BendingEffects(scene, assets);
  bending.space = elementFx.space;
  cleanup.push(() => bending.dispose());
  bending.onFireballImpact = (pos, elem, hostile) => {
    if (!hostile) fight.spawnBurnPatch(pos, pos, 1.35, 3.2, toElement(elem));
  };

  const fightHud = new FightHud();
  /** The hero's stamina; every move, jump, run and guarded blow asks it. */
  const sustain = new Sustain();
  sustain.onShort = () => sound.playBreath(1);
  fightHud.onSatchelClick = () => townEconomy?.toggleSatchel();
  const threatArrows = new ThreatArrows();
  cleanup.push(() => fightHud.dispose());
  let hitStop = 0;
  let hurtAt = -Infinity;
  let reviveIn = 0;
  let fallPosition: Vector3 | null = null;
  let slowMotion = 0;
  /** Slow motion only where it earns its place: a kill, the last foe, an ultimate landing. Ordinary hits keep the hit-stop. */
  /** Foes within this many metres count toward the wide crowd view. */
  const CROWD_RADIUS = 8;
  const KILL_SLOW_SECONDS = 0.35;
  const LAST_FOE_SLOW_SECONDS = 1.2;
  const ULTIMATE_SLOW_SECONDS = 0.5;
  const markKill = (lastFoe: boolean): void => {
    slowMotion = Math.max(slowMotion, lastFoe ? LAST_FOE_SLOW_SECONDS : KILL_SLOW_SECONDS);
    shoulderCamera.killCloseUp();
  };
  let lockedEnemy: Enemy | null = null;
  let onlineSession: OnlineSession | null = null;
  let activeDropTarget: WaypointDropTarget | null = null;
  /** A 90° step in place: standing, the camera swings past this and the body turns to follow it. */
  let turnStep: { clip: 'turn_l' | 'turn_r'; from: number; to: number; startedAt: number; span: number } | null = null;
  let turnReadyAt = 0;
  /** Debug builds can hold the in-place turn still for staged stills. */
  let turnInPlace = true;
  const TURN_IN_PLACE_ANGLE = Math.PI / 3;
  const TURN_IN_PLACE_SECONDS = 0.6;

  const comboCount = new ComboCount();
  /** A named combo blow: the HUD names it, a burst also flares the element and slows the moment. */
  const nameCombo = (kind: 'finisher' | 'marked' | 'burst', name: string, at: Vector3, detail: string): void => {
    comboCount.name(kind, name, detail);
    if (kind === 'marked') { bend.noteMark(); return; }
    if (kind === 'burst') {
      bend.spendMark();
      bending.spawnHitBurst(at, heroElement);
      bending.spawnHitBurst(at.clone().setY(at.y + 0.6), heroElement);
      hitStop = Math.max(hitStop, 0.14);
      shoulderCamera.shake(0.32);
      return;
    }
    hitStop = Math.max(hitStop, 0.11);
    shoulderCamera.shake(0.26);
  };
  let blastSwingAt = -1;
  const fight = new Fight(zone ? null : await villains, physics.world, scene, {
    comboLanded: nameCombo,
    heroHit(blocked) {
      hurtAt = performance.now();
      if (!blocked) comboCount.broken();
      if (blocked) bend.gain('blocked');
      else mending.left = 0;
      shoulderCamera.shake(blocked ? 0.15 : 0.25);
      sound.playImpact(false, blocked);
      if (!blocked) sound.playHeroHurt();
      if (!combat.current && !blocked) combat.react('hit');
    },
    wallBlocked(enemyPos) {
      sound.playImpact(false, true);
      shoulderCamera.shake(0.12);
      bending.spawnHitBurst(enemyPos, 'TERRA');
      notice('Terra Wall intercepted attack');
    },
    elementBlocked(enemyPos) {
      sound.playImpact(false, true);
      shoulderCamera.shake(0.15);
      bending.spawnHitBurst(enemyPos, heroElement);
      notice(`${heroElement} bending countered attack`);
    },
    projectileLaunched(p) {
      // The picture rides the projectile the fight judges, so it stops and bursts where the hit is decided.
      if (p.side === 'villain') {
        bending.spawnFireball(p, p.element as Parameters<typeof bending.spawnFireball>[1]);
        sound.playFireBurst(0.3);
        return;
      }
      if (p.stream) {
        bending.spawnJet(p, heroElement);
        if (kitElement === 'IGNIS') sound.playFireBurst(0.45); else sound.playSwing(1.1, false);
      } else if (kitElement === 'IGNIS') {
        bending.spawnFireball(p, isDim ? 'IGNIS' : heroElement);
        sound.playFireBurst(isDim ? 0.2 : 0.4);
      } else {
        elementFx.thrown(kitElement, p, isDim ? 0.55 : p.scale);
        if (isDim) sound.playFireBurst(0.2); else sound.playSwing(1.3, false);
      }
      shoulderCamera.shake(isDim ? 0.1 : 0.2);
    },
    projectileEnded(p) {
      if (p.side === 'hero' && kitElement !== 'IGNIS' && p.end && (!p.stream || p.struck.size > 0)) bending.spawnHitBurst(p.end.at, heroElement);
      // Where a jet burned someone, the ground under them keeps burning.
      if (p.side === 'hero' && kitElement === 'IGNIS' && p.stream && p.end && p.struck.size > 0) fight.spawnBurnPatch(p.end.at, p.end.at, 1.2, 2.6, toElement(heroElement));
      // The last throw of the chain, and a heavy stone, end in a blast where they land.
      if (p.side === 'hero' && (p.move === 'bend_palm_4' || (p.area ?? 0) >= 2) && p.end && p.swingAt !== blastSwingAt) {
        // A fan of bolts thrown together blasts once.
        blastSwingAt = p.swingAt;
        bending.spawnGroundPound(p.end.at.clone().setY(Math.max(0, p.end.at.y - 1)), heroElement);
        sound.playGroundPound();
        shoulderCamera.shake(0.4);
      }
      if (p.end?.reason === 'world') sound.playImpact(false, true);
    },
    heroDied(killer) {
      combat.react('death');
      fightHud.say('You fell');
      shoulderCamera.shake(0.4);
      sound.playThump(50, 0.6, 0.7);
      reviveIn = balance.hero.respawnSeconds;
      fallPosition = controller.position.clone();
      townEconomy?.heroDied(controller.position.clone(), killer);
    },
    heroParried() {
      sustain.parried();
      controls?.used('parry');
      bend.gain('parry');
      shoulderCamera.shake(0.22);
      sound.playImpact(false, true);
      hitStop = Math.max(hitStop, 0.12);
      notice('Parry');
    },
    enemyHit(_enemy, killed, damage = 35, hitPos, isCrit = false, elemental = false) {
      bend.gain('hit');
      comboCount.land();
      const isHeavy = isCrit || combat.current?.startsWith('heavy') || combat.current === 'uppercut' || combat.current === 'ground_pound';
      hitStop = killed ? 0.12 : isHeavy ? 0.09 : 0.06;
      shoulderCamera.shake(killed ? 0.35 : isHeavy ? 0.24 : 0.14);
      sound.playImpact(killed, false);
      killed ? sound.playVillainDeath(_enemy.controller.position) : sound.playVillainHurt(_enemy.controller.position);
      const pos = hitPos ?? _enemy.controller.position;
      // The effect follows the attack: the element only when bending landed the blow.
      if (elemental) bending.spawnHitBurst(pos, heroElement);
      else bending.spawnImpact(pos, sword.armed);
      fightHud.showDamage(pos, damage, isCrit || isHeavy);
      if (killed && zone) townEconomy?.enemyKilled(_enemy.kind, _enemy.controller.position.clone(), _enemy.element, _enemy.id);
      if (killed) markKill(fight.allDead);
      else if (combat.current === 'ultimate') {
        slowMotion = Math.max(slowMotion, ULTIMATE_SLOW_SECONDS);
        shoulderCamera.killCloseUp();
      }
    },
    monsterHit(hound, killed, damage, at, weakSpot, elemental) {
      bend.gain('hit');
      comboCount.land();
      hitStop = killed ? 0.12 : 0.06;
      shoulderCamera.shake(killed ? 0.35 : 0.14);
      sound.playImpact(killed, false);
      if (elemental) bending.spawnHitBurst(at, heroElement);
      else bending.spawnImpact(at, sword.armed);
      fightHud.showDamage(at, damage, weakSpot);
      if (killed) {
        // A river serpent drops as any monster does, with its nation's shards.
        const beast = 'kind' in hound ? hound.kind : 'ember_hound';
        townEconomy?.enemyKilled(beast === 'river_serpent' ? 'monster' : beast, hound.position.clone(), beast === 'river_serpent' ? 'AQUES' : 'IGNIS');
        markKill(fight.allDead);
      }
    },
    roundStarted(roundNumber, villainCount) {
      fightHud.say(`Round ${roundNumber} — ${villainCount} ${villainCount === 1 ? 'Villain' : 'Villains'}`);
      setTimeout(() => {
        if (fight.heroAlive && !fight.isVictory && fight.intermissionRemaining <= 0) {
          fightHud.say('');
        }
      }, 2500);
    },
    roundCleared(roundNumber, nextTarget) {
      fightHud.say(`Round ${roundNumber} Cleared!`);
      sound.playSwing(1.0, true);
    },
    victory() {
      fightHud.say('Victory! All 15 Waves Cleared!');
      slowMotion = 2.5;
    },
  }, undefined, !zone);
  // Wind and water put out fire and turn aside earth while the hero is bending, guarding or riding the windskiff.
  fight.guardSoak = (damage) => sustain.soak(damage);
  fight.isAttackCountered = (element) =>
    (element === 'IGNIS' || element === 'TERRA') && (heroElement === 'AURA' || heroElement === 'AQUES')
    && (isLit || combat.blocking || bend.windskiffActive);
  // ?round=N starts the wave mode at round N, for testing later waves.
  const startRound = Number(new URLSearchParams(window.location.search).get('round'));
  if (startRound > 1) fight.setRound(startRound);
  if (zone) { fight.stopWaves(); fightHud.say(''); }
  // Out on the roads: IGNIS's hounds and villains round Sindr, and each home nation's own beasts and villains on its
  // land (river serpents in the delta, hounds in the canyon and on the heights).
  // Online the open road's foes are the server's, as on Sindr's roads.
  const nationalEncounters = zone && inWilds && !playingOnline
    ? new NationalEncounterManager(fight, physics.world, renderer, true, params.get('ambush'), (msg) => notice(msg), wildsEncounters())
    : zone && inSindr && !playingOnline && !params.has('legacyEast')
    ? new NationalEncounterManager(fight, physics.world, renderer, true, params.get('ambush'), (msg) => notice(msg))
    : zone && homeTown && !playingOnline
      ? new NationalEncounterManager(fight, physics.world, renderer, true, params.get('ambush'), (msg) => notice(msg), homeEncounters(NATION_LANDS[homeTown.zone]))
      : null;
  cleanup.push(() => nationalEncounters?.dispose());
  // Each town's street life: Sindr's named townsfolk and crowd, or the capital's keepers, Sentries and crowd.
  // Sindr's master and its story stay in Sindr (see `inSindr` below).
  if (zone && !inHollow && !inField) {
    loader.setProgress(0.70, 'Waking the crowd');
    lifeSystem = new SindrLifeSystem({
      town: inWilds ? 'wilds' : coachTown,
      ...(inWilds ? { wilds: { ...(wildsCrowd ? { nation: wildsCrowd } : {}), crowd: wildsCrowdSize(wildsAt!), around: wildsWalkAround } } : {}),
      scene,
      camera,
      controller,
      clock: zone.clock,
      sound,
      playerPerson: playerPerson(hero.character),
      getPlayerContext: () => ({
        name: 'Traveler',
        isLit: !isDim,
        role: isDim ? 'Hush' : 'Shaper',
        element: isDim ? 'NONE' : kitElement,
        carriedItemsCount: townEconomy?.carried?.weight ?? 0,
        redFlags: townEconomy?.standing.redFlags ?? 0,
        hasBounty: townEconomy?.standing.hasBounty ?? false,
      }),
      onNotice: (msg) => notice(msg),
      redFlags: () => townEconomy?.standing.redFlags ?? 0,
      sentrySaw: (at) => townEconomy?.sentrySaw(at) ?? Promise.resolve(null),
      warm: zone.warm,
      loaders: assets,
      getThreats: () => {
        // Foes in a fight, the browser's own or the server's: neither resting, walking home, still talking nor dead.
        const calm = new Set(['idle', 'return', 'challenge', 'dead']);
        const remote = onlineSession ? [...onlineSession.enemies.values()].filter(foe => !calm.has(foe.view.state.split(':')[0]!)).map(foe => foe.model.position) : [];
        const foes = [...fight.enemies.filter(e => e.alive && !e.challenging).map(e => e.controller.position), ...remote];
        return foes.some(at => at.distanceTo(controller.position) < 24) ? [controller.position, ...foes] : foes;
      },
      space,
      posts: zone.posts,
      browse: zone.browse,
      subtitle: (name, line, seconds) => hudLine(`${name}: "${line}"`, seconds * 1000 + 600),
      mind: {
        // Named people and keepers by their id; someone from the crowd by their trade, name and zone.
        talk: async (npc, message, intent) => {
          const crowd = /^(crowd|post)_\d+$/.test(npc.data.id) ? { role: npc.data.role, name: npc.data.name, place: coachTown } : undefined;
          const res = await talkToAgent(npc.data.id, message, { intent, ...(crowd ? { crowd } : {}) });
          return res.reply;
        },
        trade: (merchantId) => townEconomy?.openShop(merchantId),
      },
    });
    cleanup.push(() => lifeSystem?.dispose());
  }

  // The town's master keeps a post in the shrine court once the intro is done: where a fighter climbs the tiers.
  let masterPost: MasterPost | null = null;
  // The Lord's coach between Sindr's East Gate and Chromara's coach yard.
  const coachRide = zone && !inHollow && !inField && !inWilds ? new CoachRide({
    town: coachTown,
    // From Sindr the Lord's coach goes to the capital, and a rider of another nation can ride home by post coach.
    routes: () => coachTown === 'sindr' ? ['chromara', ...(homeTownOf(kitElement) ? [homeTownOf(kitElement)!.zone] : [])] : ['sindr'],
    position: () => controller.position,
    notice: (msg) => notice(msg),
    free: () => fight.heroAlive && fight.nearestDistance(controller.position) >= balance.stance.engageRadius,
    go: (url) => { window.location.assign(url); },
    href: () => window.location.href,
    ...(playingOnline ? { payFromWallet } : {}),
  }) : null;
  // The road between Chromara's south gate and the Hollow, and the fight down there.
  const hollowRoad = zone && (inCity || inHollow) ? new HollowRoad({
    end: inHollow ? 'hollow' : 'chromara',
    position: () => controller.position,
    notice: (msg) => notice(msg),
    free: () => fight.heroAlive && (inHollow || fight.nearestDistance(controller.position) >= balance.stance.engageRadius),
    go: (url) => { window.location.assign(url); },
    href: () => window.location.href,
    gate: zone.hollowGate,
    // ?bossRisen holds the road open, for a look at the open gate (scripts/shots.mjs).
    now: params.has('bossRisen') ? () => riseWindow(Date.now()).opensAt + (riseWindow(Date.now()).risen ? 0 : 60_000) : undefined,
  }) : null;
  // Over the edge of a built place into the open world, or back in: carried on to that scene's page.
  const walkWatch = zone && walkScene ? new WalkWatch({
    scene: walkScene,
    position: () => controller.position,
    facing: () => controller.facing,
    free: () => fight.heroAlive && fight.nearestDistance(controller.position) >= balance.stance.engageRadius,
    go: (url) => { window.location.assign(url); },
    href: () => window.location.href,
    notice: (msg) => notice(msg),
  } satisfies WalkHost) : null;
  // The name of each place the walker comes into, on the walkable map.
  const placeBanner = zone && walkScene ? new PlaceBanner(document.body) : null;
  cleanup.push(() => placeBanner?.dispose());
  // Birds over the walkable world: gulls on the water, pigeons over the capital, crows and AURA's kites inland.
  const skyBirds = zone && walkScene ? createSkyBirds(scene, walkScene) : null;
  cleanup.push(() => skyBirds?.dispose());
  // The field road between Sindr's East Gate and the Ashfield.
  const fieldRoad = zone && (inSindr || inField) ? new FieldRoad({
    end: inField ? 'field' : 'town',
    field: fieldOfSindr,
    position: () => controller.position,
    notice: (msg) => notice(msg),
    free: () => fight.heroAlive && fight.nearestDistance(controller.position) >= balance.stance.engageRadius,
    go: (url) => { window.location.assign(url); },
    href: () => window.location.href,
  }) : null;
  const bossFight = zone && inHollow ? new HollowFight({
    scene, world: physics.world,
    stone: zone.surface?.('basalt_rock_face') ?? new MeshStandardMaterial({ color: 0x2c2422, roughness: 0.95 }),
    notice: (msg) => notice(msg),
    landed: (_move, near) => {
      sound.playImpact(near > 0.6, false);
      shoulderCamera.shake(0.15 + 0.55 * near);
    },
    position: () => controller.position,
  }, params) : null;
  cleanup.push(() => bossFight?.dispose());
  // The town chat. In Chromara a Sentry fines a banished name spoken aloud.
  const chatBox = zone ? new ChatBox({
    zone: hereZone,
    done: () => canvas.focus({ preventScroll: true }),
    edict: (result) => {
      notice(result.flagged ? 'You could not pay the Edict fine: a red flag is set against your name.' : `The Sentries fined you ${result.fined ?? 0} CHROMA under the Edict.`);
      // A wallet player's fine is taken from the wallet, as it would be from the purse.
      if (result.owed && playingOnline) void payFromWallet(result.owed).catch(() => notice('The fine is still set against your name.'));
      void townEconomy?.refresh();
    },
  }) : null;
  cleanup.push(() => chatBox?.dispose());
  // The Great Forge in Sindr: the Hush craft at its anvils, Shapers merge, anyone mends or takes up a piece.
  // Land and guilds: the surveyor and the plots in the field, the guild page anywhere in town.
  const landStation = zone ? new LandStation(ourField, {
    notice: (msg) => notice(msg),
    coin: () => townEconomy?.carried?.chroma ?? 0,
    satchel: () => townEconomy?.satchelItems ?? {},
    showPlots: (plots) => fieldZone?.plots.show(plots),
    changed: () => void townEconomy?.refresh(),
  }) : null;
  cleanup.push(() => landStation?.dispose());
  // Things read in the world: the Allborn's records in Sindr, Chromara and the home towns, and a shrine's terms for
  // awakening.
  const recordPanel = zone ? new RecordPanel() : null;
  cleanup.push(() => recordPanel?.dispose());
  const signedInServer = Boolean(getStoredAuthToken()) && hasGameServer();
  const allbornTrail = recordPanel && (inSindr || inCity || homeTown) ? new AllbornTrail({
    town: inCity ? 'chromara' : homeTown ? homeTown.zone : 'sindr', panel: recordPanel, notice: (msg) => notice(msg),
    server: signedInServer ? { load: fetchAllborn, read: readAllbornRecord } : null,
  }) : null;
  // Each nation keeps one Vakna shrine: IGNIS's round Sindr, and one out on each home town's land.
  const awakeningShrine = recordPanel && (inSindr || homeTown) ? new AwakeningShrine({
    panel: recordPanel, notice: (msg) => notice(msg), zone: homeTown?.zone ?? null,
    hush: () => isDim && !isVakna,
    awakened: () => { window.setTimeout(() => window.location.reload(), 6000); },
  }) : null;
  // Treasure maps: read with M; dug with E inside a marked square of the IGNIS land, which Sindr's scene streams.
  // ?maps=sample shows two maps offline, for a screenshot of the window.
  // The player standing within reach of the hero, once the world is online (a map can be handed to them).
  let nearestPlayer: (() => { id: string; name: string } | null) | null = null;
  const treasureMaps = zone ? new TreasureMaps({
    notice: (msg) => notice(msg),
    here: () => (inSindr ? toGlobal(controller.position, LEGACY_SINDR_ORIGIN)
      : homeTown ? { x: controller.position.x, z: controller.position.z, zone: homeTown.zone } : null),
    dug: () => sound.playImpact(false, true),
    // Rumours and maps on chain are paid for and read from the player's own wallet.
    chain: () => (playingOnline ? chainSession() : Promise.resolve(null)),
    nearby: () => nearestPlayer?.() ?? null,
  }, params.get('maps') === 'sample' ? sampleMaps() : []) : null;
  cleanup.push(() => treasureMaps?.dispose());
  input.onMapsToggle = () => treasureMaps?.toggle();
  // H drinks a potion from the satchel: the health comes back at once, and the drinker stands open for a moment.
  let drinking = false;
  input.onDrink = () => {
    if (drinking || !fight.heroAlive) return;
    if (fight.heroHealth.current >= fight.heroHealth.maximum) { notice('You are not hurt'); return; }
    if (!townEconomy) { notice('You carry no potion'); return; }
    drinking = true;
    void townEconomy.drink().then((r) => {
      if (r.hp !== undefined && r.max !== undefined && Number.isFinite(r.hp)) fight.heroHealth = { current: Math.min(r.hp, r.max), maximum: r.max };
      else fight.healHero(r.healed);
      notice(`You drink a potion and feel ${r.healed} health come back`);
      window.setTimeout(() => { drinking = false; }, r.seconds * 1000);
    }).catch((e: unknown) => {
      drinking = false;
      notice(e instanceof Error ? e.message : 'You could not drink');
    });
  };
  if (params.get('maps') === 'sample' && params.has('mapsOpen')) treasureMaps?.open();
  // Offline nothing is held, so every plot stands free; ?plots=sample shows a settled field to look at.
  if (fieldZone && ourField && !playingOnline) fieldZone.plots.show(params.get('plots') === 'sample' ? samplePlots(ourField) : freePlotViews(ourField));
  const forgeStation = zone && (inSindr || inField) ? new ForgeStation(inField ? fieldOfSindr.zone : 'sindr', {
    extraPlace: (hero) => landStation?.forgeHere(hero) ?? null,
    notice: (msg) => notice(msg),
    strikeSound: (clean) => sound.playImpact(false, clean),
    coin: () => townEconomy?.carried?.chroma ?? 0,
    nameOf: (id) => `A traveller (${id.slice(0, 4)})`,
    relicChanged: (relic) => notice(relic.item ? `Relic in hand: blows land ${Math.round(relic.might * 1000) / 10}% harder.` : 'You put the relic away.'),
  }) : null;
  cleanup.push(() => forgeStation?.dispose());
  // The context key: what is offered where the player stands, shown over that thing.
  const contextAction = new ContextAction([
    () => cityMission?.contextOffer() ?? null,
    () => coachRide?.contextOffer() ?? null,
    () => hollowRoad?.contextOffer() ?? null,
    () => fieldRoad?.contextOffer() ?? null,
    () => landStation?.contextOffer() ?? null,
    () => allbornTrail?.contextOffer(controller.position) ?? null,
    () => awakeningShrine?.contextOffer() ?? null,
    () => treasureMaps?.contextOffer(controller.position) ?? null,
    () => storyMission?.contextOffer() ?? null,
    () => homeDesk?.contextOffer() ?? null,
    () => masterPost?.contextOffer(controller.position) ?? null,
    () => {
      if (playingOnline && onlineSession) {
        for (const e of onlineSession.enemies.values()) {
          if (e.alive && e.view.state === 'challenge') {
            const p = e.model.position;
            if (p.distanceTo(controller.position) <= 8) {
              return {
                verb: 'Accept the challenge',
                at: new Vector3(p.x, p.y + 2.1, p.z),
                act: () => {
                  onlineSession?.acceptChallenge(e.view.id);
                  if (fightingStyle === 'weapon' && !sword.engaged) sword.draw(true);
                },
              };
            }
          }
        }
        return null;
      }
      return streetChallenges?.contextOffer() ?? null;
    },
    () => forgeStation?.contextOffer() ?? null,
    () => townEconomy?.contextOffer() ?? null,
    () => lifeSystem?.contextOffer() ?? null,
  ], camera, input, () => controls);
  cleanup.push(() => contextAction.dispose());
  input.onInteract = () => contextAction.interact();
  if (lifeSystem) input.conversation = lifeSystem.conversation;
  // Space jumps; a second tap while still rising or falling from it is the super jump.
  let jumpedAt = -Infinity, superJumped = false;
  /** The hero reaches out with a hand (taking something) until then. */
  let reachUntil = 0;
  // Take-off, fall and touchdown follow the body; a hard fall leaves the hero down until told to rise.
  const airborne = new Airborne({
    landSeconds: 0.35, getUpSeconds: hero.anim.duration(AIR_CLIPS.getUp) || 1,
    duration: clip => hero.anim.duration(clip), gravity: balance.controller.gravity, runSpeed: balance.controller.runSpeedThreshold,
  });
  input.onJump = () => {
    if (!fight.heroAlive || combat.current || combat.blocking) return;
    const now = performance.now() / 1000;
    if (!controller.grounded) {
      if (!superJumped && now - jumpedAt < balance.controller.superJumpTapSeconds && sustain.act('super_jump')) {
        onlineSession?.act('super_jump');
        controller.launch(balance.controller.superJumpSpeed);
        superJumped = true;
      }
      return;
    }
    if (!sustain.act('jump')) return;
    onlineSession?.act('jump');
    controls?.used('jump');
    controller.launch(balance.controller.jumpSpeed);
    jumpedAt = now;
    superJumped = false;
  };

  input.onDuelToggle = () => {
    if (playingOnline) {
      if (onlineSession) onlineSession.requestDuel();
      else notice('Connecting to world server...');
      return;
    }
    if (!fight.villainsReady) { notice('No challenger is ready yet.'); return; }
    const fwd = new Vector3(Math.sin(controller.facing), 0, Math.cos(controller.facing));
    const spawnPos = controller.position.clone().addScaledVector(fwd, 4.0);
    const kinds: VillainKind[] = ['brawler', 'armed', 'bender'];
    const kind = kinds[Math.floor(Math.random() * kinds.length)]!;
    const spawned = fight.spawnVillain({ x: spawnPos.x, z: spawnPos.z }, kind, 120);
    lockedEnemy = spawned;
    shoulderCamera.lockTarget = spawned.controller.position;
    notice(`Challenged ${kind}! Press Tab to lock/unlock.`);
  };
  cleanup.push(() => fight.dispose());
  /** The fighting tier decides which moves are ready and shown; online the room's figure wins. */
  const applyTier = (t: number): void => {
    const availableTier = missionAccess ? t : 0;
    fight.tier = availableTier;
    bend.tier = availableTier;
  };
  applyTier(tier);
  controls = new Controls(input, canvas, {
    tier, hush: isDim, online: playingOnline, alive: true, nearFoe: false, incoming: false,
    bending: false, ultimateReady: false, interact: false,
  }, applyTier);
  cleanup.push(() => controls?.dispose());

  // --- [creatures: outlaws in Sindr] ---
  const carryParam = params.get('chroma');
  // ?chroma=N overrides the purse for tests; otherwise robbers read the server satchel.
  const forcedCarry = carryParam !== null ? Number(carryParam) : null;
  const carried = (): { chroma: number; weight: number } =>
    forcedCarry !== null ? { chroma: forcedCarry, weight: forcedCarry >= 300 ? 8 : 1 }
      : townEconomy?.carried ?? { chroma: 0, weight: 0 };
  let robberGang: ClientRobberGang | null = null;
  /** Sindr's streets run between the west and east gates; a brawl there breaks the town's law. */
  const SINDR_STREETS = SINDR_STREET_BOUNDS;
  // One person in the street calls the hero out; the brawl starts only if the hero accepts.
  // Villains go round stalls and houses by the same walk map the townsfolk use, and walk in from ground on it.
  fight.routes = { route: (from, to) => lifeSystem?.townManager.map?.route(from, to) ?? [] };
  // Online, the hero's blows on the server's people and hounds are tested by the fight like its own.
  fight.remoteTargets = () => onlineSession?.targets() ?? [];
  const walkable = (at: Vector3, reach: number): Vector3 | null => {
    const map = lifeSystem?.townManager.map, i = map?.nearest(at, reach);
    return map && i != null ? new Vector3(map.x[i]!, map.y[i]!, map.z[i]!) : null;
  };
  const streetChallenges = zone && inSindr && !playingOnline ? new StreetChallenges({
    spawnVillain: (at) => fight.spawnVillain(at, 'robber', 100),
    villainsReady: () => fight.villainsReady,
    enemies: () => fight.enemies,
    space,
    ground: walkable,
    guards: () => lifeSystem?.townManager.townsfolk.filter(t => t.data.role === 'guard').map(t => t.position) ?? [],
    inTown: (at) => at.x > SINDR_STREETS.west && at.x < SINDR_STREETS.east,
    drawForFight: () => { if (fightingStyle === 'weapon' && !sword.engaged) sword.draw(true); },
    onSeenByGuard: () => {
      notice('The town watch saw you brawling: one red flag.');
      townEconomy?.brawlSeen();
    },
    notice: (msg) => notice(msg),
    say: (speaker, concept) => villainSay(speaker, concept),
  }) : null;
  let deserterBand: ClientDeserterBand | null = null;
  if (zone && inSindr && !playingOnline) {
    villains.then((template) => {
      robberGang = new ClientRobberGang({
        onAlert: (msg) => notice(msg),
        onSpawnEnemy: (enemy) => fight.add(enemy),
        onDespawnEnemy: (enemy) => {
          const idx = fight.enemies.indexOf(enemy);
          if (idx >= 0) fight.enemies.splice(idx, 1);
        },
      });
      robberGang.bindWorld(scene, physics.world, template);

      if (params.has('legacyEast')) {
      deserterBand = new ClientDeserterBand({
        onAlert: (msg) => notice(msg),
        onSpawnEnemy: (enemy) => fight.add(enemy),
        onDespawnEnemy: (enemy) => {
          const idx = fight.enemies.indexOf(enemy);
          if (idx >= 0) fight.enemies.splice(idx, 1);
        },
      });
      deserterBand.bindWorld(scene, physics.world, template);
      }
    }).catch(console.error);
  }
  /** The foe the aim assist is turning the hero onto, kept through a combo. */
  let assistTarget: Enemy | null = null;
  /** Where the player is aiming: the way the stick points, or where the camera looks when the stick is still. */
  const aimYaw = (): number => {
    const wish = movementVelocity(input.read(), shoulderCamera.yaw);
    return wish.lengthSq() > 0.01 ? Math.atan2(wish.x, wish.z) : shoulderCamera.yaw + Math.PI;
  };
  /** Where the assist points the hero now: the lock, else the foe picked for this blow. */
  const assistPoint = (): { x: number; z: number } | null => {
    if (remoteLock && remoteLock.view.hp > 0) return remoteLock.model.position;
    if (lockedEnemy?.alive) return lockedEnemy.controller.position;
    return assistTarget?.alive && assistTarget.hittable ? assistTarget.controller.position : null;
  };
  /** Picks the foe for the blow just started and turns the hero onto it; the per-frame pass keeps it there. */
  const alignToTarget = (): void => {
    if (!(remoteLock && remoteLock.view.hp > 0) && !lockedEnemy?.alive) {
      const cast = strikeKind(combat.current, fightingStyle) === 'projectile';
      const range = cast ? balance.combat.aimAssistCastRange : balance.combat.aimAssistRange;
      const foes = fight.enemies.filter(e => e.hittable).map(e => ({ e, position: e.controller.position }));
      const kept = foes.find(f => f.e === assistTarget) ?? null;
      assistTarget = pickTarget(controller.position, aimYaw(), foes, range, balance.combat.aimAssistAngle, kept)?.e ?? null;
    }
    const at = assistPoint();
    // Turned so the blow lands on the foe: a clip that strikes off to one side turns the body the other way.
    if (at) controller.facing = Math.atan2(at.x - controller.position.x, at.z - controller.position.z) - combat.aim;
  };
  /**
   * Each frame of a blow until it lands (and while fire pours), the hero keeps turning onto the foe, so a foe that
   * moves during the windup is still met; a melee blow also closes the gap smoothly over the windup.
   */
  /** The assisted foe's last place and smoothed ground speed, to lead a foe that is moving. */
  const foeWas = { x: 0, z: 0, vx: 0, vz: 0, valid: false, of: null as object | null };
  const trackTarget = (delta: number): void => {
    const move = combat.current;
    const seen = assistPoint();
    if (seen && delta > 0) {
      if (foeWas.of !== seen) { foeWas.valid = false; foeWas.vx = foeWas.vz = 0; foeWas.of = seen; }
      // A jump (a knockback, a respawn) is not running: it resets the estimate instead of feeding it.
      const jump = Math.hypot(seen.x - foeWas.x, seen.z - foeWas.z) > 0.5;
      if (foeWas.valid && !jump) {
        const k = Math.min(1, delta * 10);
        foeWas.vx += ((seen.x - foeWas.x) / delta - foeWas.vx) * k;
        foeWas.vz += ((seen.z - foeWas.z) / delta - foeWas.vz) * k;
        const speed = Math.hypot(foeWas.vx, foeWas.vz);
        if (speed > 7) { foeWas.vx *= 7 / speed; foeWas.vz *= 7 / speed; }
      } else if (jump) { foeWas.vx = foeWas.vz = 0; }
      foeWas.x = seen.x; foeWas.z = seen.z; foeWas.valid = true;
    } else { foeWas.valid = false; foeWas.vx = foeWas.vz = 0; }
    if (!move || move === 'dodge' || move === 'hit' || move === 'death') { if (!move) assistTarget = assistTarget?.alive ? assistTarget : null; return; }
    const until = combat.untilHit;
    if (!seen || !(combat.holding || (until !== null && until > 0))) return;
    // Where the foe will be when the blow lands.
    const lead = combat.holding ? 0.1 : Math.min(0.5, until ?? 0);
    const at = { x: seen.x + foeWas.vx * lead, z: seen.z + foeWas.vz * lead };
    const dx = at.x - controller.position.x, dz = at.z - controller.position.z;
    controller.facing = turnAt(controller.facing, Math.atan2(dx, dz) - combat.aim, balance.combat.aimAssistTurnRate, delta);
    if (strikeKind(move, fightingStyle) === 'projectile' || until === null) return;
    const dist = Math.hypot(dx, dz);
    // Close until the foe's middle sits where the blade lands, so the edge cuts well into the body even if the foe
    // shifts; a blow of unknown reach stands off 1.2 m.
    const reach = combat.reach;
    const standoff = reach === undefined ? 1.2 : Math.max(0.8, Math.min(1.5, reach));
    const step = closeStep(dist, standoff, until, delta, 9);
    if (step > 0) controller.shift((dx / dist) * step, (dz / dist) * step);
  };
  /** A bending move the meter paid for as a chain link: it starts even while on cooldown. */
  let chainPass: string | null = null;
  const combat = new Combat(
    hero.anim,
    (move) => move === chainPass || (fight.ready(move, isLit) && sustain.canStartMove(move)),
    (move, swingAt) => {
      fight.startMove(move, swingAt, isLit);
      // Online, the server keeps its own bending meter, so it hears of every bending move as it starts: that is how
      // it knows a chain link from a move still on cooldown.
      if (sustain.startedMove(move) || isBendMove(move)) onlineSession?.act('move', move, combat.swing);
      controls?.usedMove(move);
      if (move !== 'dodge' && move !== 'hit' && move !== 'death') {
        alignToTarget();
      }
    },
    undefined,
    clip => hero.strikeLimbOf(clip),
  );
  /** The weapon model currently in the hero's hands. */
  let heldWeapon: string = 'sword';
  /** Gives the fight, the moves and the HUD the hero's element, weapon and role. */
  const applyKit = (): void => {
    // Offline only, ?weapon= picks the weapon the rules judge by (for trying each weapon's chains); online the server decides.
    const asked = playingOnline ? undefined : WEAPONS.find(w => w === params.get('weapon'));
    const weapon = asked ?? heroWeaponFor({ element: kitElement, hush: isDim });
    const kit: Kit = { element: kitElement, weapon, hush: isDim };
    if (weapon !== heldWeapon) { heldWeapon = weapon; void hero.equipWeapon(weaponSlotFor(weapon)); }
    fight.kit = kit;
    fight.strikeOf = (move) => {
      const track = combat.current === move ? hero.rootMotion.get(combat.clip ?? '') : undefined;
      return track?.hitSide ? { side: track.hitSide, height: track.hitHeight } : undefined;
    };
    fight.isFullMoon = isFullMoon;
    bend.isFullMoon = fight.isFullMoon;
    bend.hasWaterEnvironment = kitElement === 'AQUES';
    combat.element = kitElement;
    combat.kitWeapon = kit.weapon;
    combat.rootMotion = hero.rootMotion;
    combat.hitTimes = new Map([...hero.rootMotion].flatMap(([clip, t]) => t.hit === undefined ? [] : [[clip, t.hit] as const]));
    combat.primedBurst = () => !!bend.primedBurst;
    combat.bodyScale = hero.bodyScale;
    bend.setKit(kit);
    fightHud.setElement(isDim ? 'hush' : kitElement);
    fightHud.setElementArt(kitElement);
  };
  applyKit();
  const drawn = new Vector3();
  const { clipSpeeds } = balance.controller;
  // Calm stance carries the sword on the back; fighting draws it, and the camera follows.
  const sword = new SwordStance(hero);
  let calmIn = 0;
  /** An attack pressed while the sword was sheathed, thrown once it is drawn. */
  let pending: CombatAction | null = null;
  /** Sheathed by hand: a nearby villain doesn't draw the sword until the next attack or guard. */
  let heldCalm = false;

  /** Weapon, hands or legs; bending is a separate switch that works with any of them. */
  let armedWith: 'weapon' | 'hands' | 'legs' = 'weapon';
  let hudClear: ReturnType<typeof setTimeout> | undefined;
  /** One line in the fight HUD for `ms`; a newer line replaces it and its timer. */
  const hudLine = (text: string, ms: number): void => {
    fightHud.say(text);
    clearTimeout(hudClear);
    hudClear = setTimeout(() => { if (fight.heroAlive && !fight.isVictory) fightHud.say(''); }, ms);
  };
  const notice = (text: string): void => {
    status(text);
    hudLine(text, 1600);
  };
  const shrineState = new ShrineState({ onNotice: notice, onChange: (lit) => zone?.settlements?.setLit(lit) });
  zone?.settlements?.setLit(shrineState.lit);
  /** In a fight, for shrines: a living foe within the stance's engage radius, as the server judges it online. */
  const heroInFight = (): boolean => fight.nearestDistance(controller.position) < balance.stance.engageRadius;
  /** The death marker follows the pile the server made: the outlaw holding it while he lives, else the pile. */
  const showDrop = (target: WaypointDropTarget | null): void => {
    activeDropTarget = target;
    lifeSystem?.waypointMarker.setDropTarget(target);
  };
  const markDrop = (pile: LootPile, y: number): void => {
    const onExpired = (): void => { activeDropTarget = null; };
    const enemyId = outlawEnemyId(pile.ownerId);
    if (enemyId) {
      // Found each frame: the holder in the room's fight online, else in the browser's own; until this browser
      // draws him, the spot where he took it.
      const holder = (): { x: number; y: number; z: number } | null => {
        const net = onlineSession?.enemies.get(enemyId);
        if (net && net.view.hp > 0) return net.model.position;
        return fight.enemies.find(e => e.id === enemyId && e.alive)?.controller.position ?? null;
      };
      return showDrop({ kind: 'outlaw', pileId: pile.id, title: 'Taken by an outlaw', enemyId,
        getPosition: () => { const at = holder(); return at ? { x: at.x, y: at.y, z: at.z } : { x: pile.x, y, z: pile.z }; },
        expiresAt: pile.expiresAt, onExpired });
    }
    showDrop({ kind: 'drop', pileId: pile.id, title: 'Your goods',
      getPosition: () => ({ x: pile.x, y, z: pile.z }), expiresAt: pile.expiresAt, onExpired });
  };
  // Street villains speak through the same speech rules as the townsfolk, in their body's voice.
  const streetSpeech = new SpeechMemory();
  const villainSay = (speaker: Enemy, concept: string): void => {
    const said = dialogueRules(dialogueData).speak({ concept, speakerId: 'street_gang', facts: { who: 'street_gang' } }, streetSpeech);
    if (!said) return;
    const p = speaker.controller.position;
    void sound.speak(`street_gang_${speaker.sex}`, said.line, { x: p.x, y: p.y + 1.6, z: p.z });
    hudLine(`Cutthroat: "${said.line}"`, 1500 + said.line.length * 60);
  };
  // Loot, the market stalls and death drops, held by the server. Sindr is an IGNIS town.
  let knownFlags: number | null = null;
  townEconomy = zone ? new TownEconomy(scene, physics.world, hereZone,
    homeTown ? homeTown.nation : inCity || inHollow || wildsPlace === 'chromara' && inWilds ? 'CHROMARA' : inWilds && wildsCrowd ? wildsCrowd : 'IGNIS', {
    notice,
    standingChanged: (s) => {
      fightHud.setStanding(s.redFlags, s.hasBounty);
      // A flag added in play, not the standing read on arrival, is called out by whoever saw it.
      if (knownFlags !== null && s.redFlags > knownFlags) lifeSystem?.witness('red_flag_raised', controller.position);
      knownFlags = s.redFlags;
    },
    lootDropped: (x, z) => lifeSystem?.witness('loot_dropped', new Vector3(x, controller.position.y, z)),
    talkToKeeper: (merchantId) => { lifeSystem?.talkToKeeper(merchantId); },
    // The keeper behind the counter greets the player, or speaks of a short purse, a bare shelf or moving prices, and closes each trade.
    stallOpened: (m, quotes) => void lifeSystem?.stallSays(m.id, m.nation, 'talk', stallFacts(m, quotes, balance.speech.stall.priceMoved)),
    stallBought: (m) => void lifeSystem?.stallSays(m.id, m.nation, 'sale_made'),
    stallSold: (m) => void lifeSystem?.stallSays(m.id, m.nation, 'bought_from_player'),
    ...(treasureMaps ? { board: treasureMaps.board(fetchRumours), ...(playingOnline ? { surveyor: treasureMaps.surveyor() } : {}) } : {}),
    lootClaimed: (pileId) => { if (activeDropTarget?.pileId === pileId) showDrop(null); },
    deathDropped: (pile) => markDrop(pile, (fallPosition ?? controller.position).y),
    dropReleased: (pile) => {
      markDrop(pile, controller.position.y);
      notice('The outlaw fell: your goods lie where he dropped');
    },
    wornChanged: (worn) => {
      void hero.switchOutfit(parseOutfit(worn.outfit));
      fight.setHeroArmour(worn.armour);
    },
    nightness: () => nightness.value,
  }) : null;
  cleanup.push(() => townEconomy?.dispose());
  /**
   * Works out the fighting style from what the hero fights with and whether they bend. It never draws the
   * weapon: only choosing it does (drawWeapon), and attacks or a close foe draw it as they always have.
   */
  const applyStyle = (): void => {
    fightingStyle = armedWith === 'weapon' ? 'weapon' : armedWith === 'legs' ? 'legs' : (isLit ? 'bending' : 'bare_hands');
    combat.setStyle(fightingStyle);
    // Only a weapon in hand catches fire; hands and legs bend without lighting the sheathed blade.
    hero.setElemental(isLit && armedWith === 'weapon', heroElement);
    if (armedWith !== 'weapon') {
      sword.forceSheathe();
      heldCalm = true;
    }
  };
  /** The player chose the weapon: it comes out now. */
  const drawWeapon = (): void => {
    sword.draw(false);
    heldCalm = false;
    calmIn = balance.stance.calmAfterSeconds;
  };
  refreshStyle = (): void => { applyKit(); applyStyle(); };
  if (!forcedElement && !forcedHush) {
    picker = new FighterSelect(isDim ? { role: 'Hush' } : { role: 'Shaper', element: kitElement }, applyDrawing, () => button.click());
    cleanup.push(() => picker?.dispose());
  }

  const homeMenu = new HomeMenu({
    inTown,
    zone: hereZone,
    getCharacterState: () => ({ element: kitElement, isDim, tier: fight.tier }),
    onOpenPicker: () => picker?.open(true),
    onOpenCreator: () => picker?.open(true),
    shrineState,
    getDropTarget: () => activeDropTarget,
    getPlayerPosition: () => ({ x: controller.position.x, y: controller.position.y, z: controller.position.z }),
    getPlayerFacing: () => controller.facing,
    // The world map's own picture is painted to one look; IGNIS's finer bake laid over it read as a pasted tile.
    getPlaceName: () => {
      if (inHollow) return 'The Hollow / Beneath Chromara';
      if (!walkScene) return inTown ? 'Sindr / IGNIS Nation' : 'Combat Arena';
      const at = sceneToWorld(walkScene, controller.position.x, controller.position.y, controller.position.z), here = whereabouts(at.x, at.z);
      return `${here.name} / ${here.region}`;
    },
    travel: (to) => {
      // The shrines are in IGNIS's own lands; from the capital the way back is the coach.
      if (inHollow) {
        notice('The shrines are far from the Hollow. Climb the causeway back to Chromara first.');
        return 'Climb back up to Chromara';
      }
      if (inField) {
        notice(`The shrines are beyond Sindr. Walk back through the field gate first.`);
        return 'Walk back to Sindr';
      }
      if (inCity) {
        notice('The shrines are far from Chromara. Take the coach back to Sindr.');
        return 'Take the coach back to Sindr';
      }
      if (playingOnline && onlineSession) {
        onlineSession.travel(to);
        homeMenu.close();
        return;
      }
      const state = {
        inFight: heroInFight(),
        bounty: townEconomy?.standing.hasBounty ?? false,
        shards: shardCount(townEconomy?.satchelItems ?? {}),
        coin: townEconomy?.carried?.chroma ?? 0,
      };
      const here = toGlobal(controller.position, LEGACY_SINDR_ORIGIN);
      const result = shrineTravel(shrineState.lit, here.x, here.z, to, state, TRAVEL_CONFIG.coinAllowance);
      if (!result.ok) {
        notice(result.error);
        return result.error;
      }
      const { shrine } = result;
      controller.place(shrine.wake.x - LEGACY_SINDR_ORIGIN.x, shrine.y - LEGACY_SINDR_ORIGIN.y, shrine.wake.z - LEGACY_SINDR_ORIGIN.z);
      controller.facing = shrine.wake.facing;
      shoulderCamera.yaw = shrine.wake.facing + Math.PI;
      homeMenu.close();
      notice(`Travelled to ${shrine.name}`);
    },
    onNotice: notice,
  });
  cleanup.push(() => homeMenu.dispose());
  input.onMenu = () => homeMenu.toggle();
  homeMenu.mountControls(controls!);

  let nationIntro: NationIntroFlow | null = null;
  if (zone && lifeSystem && inSindr) {
    storyMission = new MissionFlow({
      scene, loaders: assets, controller, notice,
      accountDrawing: account => {
        const held = getStoredDrawing();
        if (forcedElement || forcedHush || (account.role === held?.role && account.element === held?.element)) return;
        applyDrawing(account);
        notice(account.role === 'Hush' ? 'Welcome back. You are Hush.' : `Welcome back, Shaper of ${account.element}.`);
      },
      changed: snapshot => {
        missionAccess = snapshot.state.flags.mission_1_complete;
        applyTier(snapshot.tier);
        void townEconomy?.refresh();
      },
      ate: () => sustain.reset(),
      reach: () => { hero.anim.playOnce('cast'); },
      retryGate: () => nationIntro?.retryGate(),
      zone: () => 'sindr',
      unavailable: () => { nationIntro?.dispose(); nationIntro = null; },
      unbounded: params.has('view') || params.has('shots'),
    });
    cleanup.push(() => storyMission?.dispose());
  }
  if (zone && lifeSystem && homeTown) {
    homeDesk = new HomeRegistrar({
      scene, loaders: assets, controller, town: homeTown, notice,
      accountDrawing: account => {
        const held = getStoredDrawing();
        if (forcedElement || forcedHush || (account.role === held?.role && account.element === held?.element)) return;
        applyDrawing(account);
        notice(account.role === 'Hush' ? 'Welcome back. You are Hush.' : `Welcome back, Shaper of ${account.element}.`);
      },
      changed: snapshot => {
        missionAccess = snapshot.state.flags.mission_1_complete;
        applyTier(snapshot.tier);
        void townEconomy?.refresh();
      },
      reach: () => { hero.anim.playOnce('cast'); },
      retryGate: () => nationIntro?.retryGate(),
    });
    cleanup.push(() => homeDesk?.dispose());
  }
  cleanup.push(() => nationIntro?.dispose());
  if (zone && inCity) {
    cityMission = new CityMission({
      scene, loaders: assets, controller, notice,
      changed: snapshot => { applyTier(snapshot.tier); void townEconomy?.refresh(); },
    });
    cleanup.push(() => cityMission?.dispose());
  }
  /** The nation's master and their training: in Sindr, or in a home town, where the first walk ends at the post coach. */
  const buildIntro = (life: SindrLifeSystem, opts: Pick<NationIntroOptions, 'onTrainingComplete' | 'beforeUnlock' | 'home'>): NationIntroFlow => {
    const starter = weaponSlotFor(heroWeaponFor({ element: kitElement, hush: isDim }));
    return new NationIntroFlow({
      scene, loaders: assets, nation: kitElement, isDim: () => isDim,
      controller, shoulderCamera, input, combat, fight, sound,
      leadManager: life.leadManager, waypointMarker: life.waypointMarker,
      applyTier: t => applyTier((storyMission ?? homeDesk)?.api.snapshot?.tier ?? t),
      arrival: {
        drop: () => {
          const at = controller.position;
          controller.place(at.x, at.y + balance.story.arrivalDrop, at.z);
          airborne.fallHard();
        },
        down: () => airborne.phase === 'down',
        standUp: () => airborne.getUp(),
        standing: () => airborne.phase === 'ground',
      },
      restrictControls: taught => controls?.setLesson(taught),
      weapon: starter,
      heroPalm: () => palmSocket(hero.model),
      heroReach: () => { reachUntil = performance.now() + 900; },
      // The sheathed weapon goes from the hero's hand to their back: drawing it is the next lesson.
      receiveWeapon: () => {
        applyKit();
        hero.setCarrying(true);
      },
      ...opts,
    });
  };
  // The master walks up once the player can see the street: the loader has handed over and the Draw is closed.
  // The Drawing is applied first (its handler was registered earlier), so the intro gets the drawn nation's master.
  const startNationIntro = async (): Promise<void> => {
    if (!zone || !lifeSystem || !storyMission || params.has('skipIntro')) return;
    const life = lifeSystem, mission = storyMission;
    await openingClosed;
    await mission.ready;
    if (disposed) return;
    if (!mission.supported) { mission.showUnavailable(); return; }
    if (mission.complete) {
      missionAccess = true;
      applyTier(mission.api.snapshot!.tier);
      return;
    }
    // A fresh Drawing of a nation with its own town wakes there, and the page raises that town behind the film. Only
    // when the Drawing came too late to choose the town does this Sindr page hand it on, once the Draw has closed.
    // Not when the URL picks the nation, nor once they have left home.
    if (drawing?.fresh) forgetHome();
    const home = homeOfDrawing({ element: kitElement });
    if (home && !mission.trainingReady && !trainedAtHome(kitElement) && !forcedElement && !params.has('zone')) {
      const url = new URL(window.location.href);
      url.searchParams.set('zone', home.zone);
      url.searchParams.set('drawn', '1');
      window.location.replace(url.toString());
      return;
    }
    // A new arrival has no weapon until the master hands it over, and fights bare-handed until told to draw it.
    if (!mission.trainingReady) {
      armedWith = 'hands';
      applyStyle();
      hero.setCarrying(false);
    }
    nationIntro = buildIntro(life, {
      onTrainingComplete: () => { mission.trainingReady = true; },
      beforeUnlock: () => mission.gate(),
    });
    // A newcomer who trained with their master at home walks straight on to the registrar.
    if (mission.trainingReady || trainedAtHome(kitElement)) nationIntro.resumeAtGate();
    else nationIntro.start();
  };
  // A home town's newcomer: their own master trains them where they woke, as Brandr does in Sindr, and the first walk
  // ends at the town's registrar before the east arch, with the sign-in and the first level.
  const startHomeIntro = async (): Promise<void> => {
    if (!zone || !lifeSystem || !homeTown || !homeDesk || params.has('skipIntro')) return;
    const life = lifeSystem, town = homeTown, desk = homeDesk;
    await openingClosed;
    await desk.ready;
    if (disposed) return;
    const config = getNationIntroConfig(town.nation);
    if (desk.complete) {
      missionAccess = true;
      applyTier(desk.api.snapshot!.tier);
      return;
    }
    if (!config.homeMission) return;
    const trained = trainedAtHome(town.nation) || desk.trainingReady;
    if (!trained) {
      armedWith = 'hands';
      applyStyle();
      hero.setCarrying(false);
    }
    nationIntro = buildIntro(life, {
      onTrainingComplete: () => {
        desk.trainingReady = true;
        noteTrainedAtHome(town.nation);
        if (desk.api.snapshot && !desk.api.snapshot.state.flags.training_complete) void desk.api.choose('training_complete').catch(() => undefined);
      },
      beforeUnlock: () => desk.gate(),
      home: { mission: config.homeMission },
    });
    if (trained) nationIntro.resumeAtGate();
    else nationIntro.start();
  };
  const townMaster = getNationIntroConfig(homeTown ? homeTown.nation : 'IGNIS').master;
  const masterAt = homeTown ? homeAnchor(homeTown, 'master_post') : null;
  const masterPostAt = masterAt ? { x: masterAt.x, z: masterAt.z, facing: masterAt.yaw ?? 0 } : townMaster.post;
  if (zone && lifeSystem && (inSindr || inHome) && masterPostAt) {
    const life = lifeSystem;
    masterPost = new MasterPost({
      scene, loaders: assets, nation: homeTown ? homeTown.nation : 'IGNIS', master: { ...townMaster, post: masterPostAt }, voices: life.voices, memory: life.dialogueMemory.speech,
      tierNames: balance.combat.tiers.names, reach: balance.speech.talk.reach,
      climb: {
        terms: fetchClimb, trialWon: reportTrialWon,
        // A wallet player short of what they've paid in pays the fee from the wallet, once, and asks again.
        enrol: async () => {
          const r = await enrolClimb();
          if (r.outcome !== 'refused' || !r.pay || !playingOnline) return r;
          try { await payFromWallet(r.pay); } catch { return r; }
          return enrolClimb();
        },
      },
      spawnTrial: (at, kind, health) => fight.spawnVillain(at, kind, health),
      heroAlive: () => fight.heroAlive,
      applyTier,
      notice,
      hidden: () => nationIntro?.isRunning ?? false,
    });
    cleanup.push(() => masterPost?.dispose());
  }
  input.onTargetTap = (x, y) => {
    const point = new Vector3(); let target: Enemy | null = null, nearest = 48;
    for (const foe of fight.enemies) {
      if (!foe.alive || foe.controller.position.distanceTo(controller.position) > 30) continue;
      point.copy(foe.controller.position); point.y += 1; point.project(camera);
      if (point.z > 1) continue;
      const distance = Math.hypot((point.x + 1) * window.innerWidth / 2 - x, (1 - point.y) * window.innerHeight / 2 - y);
      if (distance < nearest) { target = foe; nearest = distance; }
    }
    if (playingOnline && onlineSession) {
      let found: NetEnemy | null = null;
      for (const foe of onlineSession.enemies.values()) {
        if (foe.view.hp <= 0 || foe.model.position.distanceTo(controller.position) > 30) continue;
        point.copy(foe.model.position); point.y += 1; point.project(camera);
        if (point.z > 1) continue;
        const distance = Math.hypot((point.x + 1) * window.innerWidth / 2 - x, (1 - point.y) * window.innerHeight / 2 - y);
        if (distance < nearest) { found = foe; nearest = distance; }
      }
      if (!found) return false;
      remoteLock = found === remoteLock ? null : found;
      return true;
    }
    if (!target) return false;
    lockedEnemy = target === lockedEnemy ? null : target;
    return true;
  };
  if (fps) Object.assign((window as unknown as { elements: object }).elements, { controls, homeMenu, contextAction, streetChallenges, sustain, shrineState });
  // The intro is built once the opening closes, so the handle reads it live (Object.assign would copy today's null).
  if (fps) Object.defineProperty((window as unknown as { elements: object }).elements, 'nationIntro', { get: () => nationIntro, configurable: true });
  /** Whether this element keeps its current weapon in hand while bending. */
  const bendsArmed = (): boolean => rules.canBendWithWeapon(fight.kit);
  const setBending = (on: boolean): void => {
    if (fight.tier < 1) return;
    if (on && isDim) { notice('The Hush cannot bend'); return; }
    isLit = on;
    if (on) sound.playFireBurst(0.35);
    // Bending never draws the weapon: with it on the back the hero bends bare-handed, and an element
    // that can't bend with the weapon in hand puts it away.
    const inHand = armedWith === 'weapon' && sword.engaged;
    const sheathed = on && armedWith === 'weapon' && (!inHand || !bendsArmed());
    if (sheathed) armedWith = 'hands';
    applyStyle();
    notice(sheathed && inHand ? `Bending on, weapon away: ${kitElement} bends bare-handed` : on ? 'Bending on' : 'Bending off');
  };
  const setFightingStyle = (style: FightingStyle): void => {
    if (style === 'bending') {
      if (fight.tier < 1) return;
      setBending(!isLit);
      return;
    }
    armedWith = style === 'weapon' ? 'weapon' : style === 'legs' ? 'legs' : 'hands';
    const unlit = armedWith === 'weapon' && isLit && !bendsArmed();
    if (unlit) isLit = false;
    applyStyle();
    if (armedWith === 'weapon') drawWeapon();
    notice(unlit ? `Weapon drawn, bending off: ${kitElement} can't bend with it in hand` : armedWith === 'weapon' ? 'Weapon drawn' : armedWith === 'legs' ? 'Legs' : 'Bare hands');
  };

  input.onStyleSelect = (style) => {
    setFightingStyle(style);
  };

  input.onLockToggle = () => {
    if (playingOnline && onlineSession) {
      const foes = [...onlineSession.enemies.values()].filter(foe => foe.view.hp > 0 && foe.model.position.distanceTo(controller.position) < 30);
      remoteLock = foes[remoteLock ? foes.indexOf(remoteLock) + 1 : 0] ?? null;
      return;
    }
    lockedEnemy = fight.findLockTarget(controller.position, lockedEnemy);
    shoulderCamera.lockTarget = lockedEnemy ? lockedEnemy.controller.position : null;
  };

  input.onStanceToggle = () => setFightingStyle(armedWith === 'weapon' ? 'bare_hands' : 'weapon');

  input.onBendingToggle = () => {
    if (fight.tier < 1) return;
    setBending(!isLit);
  };

  let techniqueClipUntil = 0;
  let lightningBareUntil = 0;

  input.onTechnique = () => {
    if (kitElement === 'AURA') {
      const active = bend.toggleWindskiff();
      if (active && sword.phase === 'armed') sword.forceSheathe();
      elementFx.setWindskiff(active, controller.position);
      sound.playSwing(1.2, true);
      notice(active ? 'Windskiff technique active (Air Scooter)' : 'Windskiff technique dismissed');
    } else if (kitElement === 'TERRA') {
      const ok = bend.triggerStonehearing();
      if (ok) {
        hero.anim.playOnce('ground_pound', 0.08);
        techniqueClipUntil = performance.now() + 650;
        elementFx.dust(controller.position.clone().setY(0.04), 1.4, 18);
        const positions = fight.enemies.filter(e => e.alive).map(e => e.controller.position);
        elementFx.spawnStonehearingPulse(controller.position, 32.0, positions);
        sound.playGroundPound();
        shoulderCamera.shake(0.35);
        notice(`Stonehearing: ${positions.length} vibration(s) detected through bedrock`);
      }
    } else if (kitElement === 'IGNIS') {
      if (!isLit) setBending(true);
      // Lightning bending requires bare-handed chi channeling through outstretched fingers
      setFightingStyle('bare_hands');
      hero.sword.visible = false;
      hero.anim.playOnce('bare_punch_2', 0.08);
      techniqueClipUntil = performance.now() + 520;
      lightningBareUntil = performance.now() + 650;

      // The bolt runs until the world stops it and strikes every villain on its line.
      const boltEnd = fight.beam(controller.position, controller.facing, 22.0, Math.round(55 * rules.tierBendScale(tier)), 1.2);
      bending.spawnLightningBolt(controller.position, controller.facing, boltEnd.distanceTo(controller.position), boltEnd);
      sound.playThump(90, 0.5, 1.0);
      sound.playFireBurst(1.4);
      shoulderCamera.shake(0.55);
      notice('Lightning Bending (Forge Lightning)');
    }
  };

  if (fps && (window as unknown as { elements?: Record<string, unknown> }).elements) {
    Object.assign((window as unknown as { elements: Record<string, unknown> }).elements, {
      get elementFx() { return elementFx; },
      get setBending() { return setBending; },
      get applyStyle() { return applyStyle; },
      get bend() { return bend; },
      set armedWith(val: 'weapon' | 'hands' | 'legs') { armedWith = val; applyStyle(); },
      get armedWith() { return armedWith; },
      triggerAttack(act: CombatAction) { attack(act); },
      blade: () => ({ base: bladeBase, tip: bladeTip, offBase: hero.offHand ? offBase : null, offTip: hero.offHand ? offTip : null }),
    });
  }

  const refusals: Record<BendRefusal, string> = {
    no_water: 'No water here', cooldown: '', tier: 'Not yet: your tier is too low', hush: 'The Dim cannot bend', no_shards: 'No shards left',
  };
  const bendAction: Partial<Record<CombatAction, BendMoveId>> = { uppercut: 'uppercut', ground_pound: 'ground_pound', dash: 'dash_strike', ultimate: 'ultimate' };
  /** Which bending move an action starts in the current style, if any. */
  const bendingMoveFor = (action: CombatAction): BendMoveId | null => {
    if (bendAction[action]) return bendAction[action]!;
    if (fightingStyle === 'bending' && action === 'light') return 'bend_palm';
    if (fightingStyle === 'bending' && action === 'heavy') return 'bend_sweep';
    if (fightingStyle === 'legs' && isLit && action === 'light') return 'bend_palm';
    if (fightingStyle === 'legs' && isLit && action === 'heavy') return 'bend_sweep';
    return null;
  };
  /** Starts a bending move through the meter, the waterskin and the tier; false when refused. */
  const startBending = (action: CombatAction, move: BendMoveId): { ok: boolean; strength: number } => {
    if (isDim) {
      if (action !== 'spark') { notice(refusals.hush); return { ok: false, strength: 0 }; }
      const go = bend.spark(fight.ready('shard_spark', false));
      if (!go.go) { if (refusals[go.why]) notice(refusals[go.why]); return { ok: false, strength: 0 }; }
      fight.setBend(1, false);
      return { ok: combat.press('spark'), strength: 1 };
    }
    if (move === 'ultimate' && !isLit) setBending(true);
    if (!isLit) { notice('Bending is off (B)'); return { ok: false, strength: 0 }; }
    // A throw pressed during a throw builds on it: the next, bigger throw plays once this one has left the hand.
    if (move === 'bend_palm' && combat.current?.startsWith('bend_palm')) {
      const ok = combat.press(action);
      if (!ok) actionBuffer = { action, expiresAt: performance.now() + 380 };
      return { ok, strength: fight.bendStrength };
    }
    if (combat.current && !isBendMove(combat.current) && !combat.current.startsWith('leg_')) combat.reset();
    const go = bend.begin(move, fight.ready(move, isLit), controller.position);
    if (!go.go) { if (refusals[go.why]) notice(refusals[go.why]); return { ok: false, strength: 0 }; }
    const skip = go.chained || go.free === true;
    fight.setBend(go.strength, skip);
    if (combat.current && !combat.current.startsWith('leg_')) combat.reset();
    chainPass = skip ? move : null;
    const ok = combat.press(action);
    chainPass = null;
    if (ok && go.chained) notice(`Chain ${go.link}`);
    return { ok: ok || true, strength: go.strength };
  };

  let actionBuffer: { action: CombatAction; expiresAt: number } | null = null;

  const triggerAttackEffects = (action: CombatAction, strength = 1, bendMove?: BendMoveId | null): void => {
    // Thrown moves are drawn when they leave the hand (projectileLaunched), not on the key press.
    if (action === 'spark') return;
    if (bendMove && strikeKind(bendMove, fightingStyle) === 'projectile') return;
    if (bendMove === 'dash_strike' && kitElement === 'AQUES') {
      const spec = rules.moveFor('dash_strike', fight.kit);
      const quality = bend.healingQuality(controller.position);
      const mult = bend.healingMultiplier(controller.position);
      mending = { left: 2, perSecond: (spec.heal ?? 24) * mult * strength / 2 };
      elementFx.cast('AQUES', 'dash_strike', controller.position, controller.facing, strength, quality);
      notice(quality === 'wellspring' ? 'Wellspring water Mend (+150%)' : quality === 'natural' ? 'Natural Water Mend (+50%)' : 'Mend (Waterskin)');
      sound.playSwing(1.3, false);
      shoulderCamera.shake(0.15);
      return;
    }
    if (bendMove && kitElement !== 'IGNIS' && fightingStyle !== 'legs') {
      elementFx.cast(kitElement, bendMove, controller.position, controller.facing, strength);
      if (kitElement === 'TERRA') sound.playGroundPound();
      else sound.playSwing(1.3, bendMove === 'ultimate' || bendMove === 'bend_sweep');
      shoulderCamera.shake(bendMove === 'ultimate' ? 0.45 : bendMove === 'bend_palm' ? 0.12 : 0.25);
      return;
    }
    if (bendMove === 'ultimate') {
      // IGNIS Wildfire: a ring of fire rolls outward and keeps burning where it passed.
      bending.spawnGroundPound(controller.position, 'IGNIS');
      sound.playGroundPound();
      shoulderCamera.shake(0.5);
      for (const [radius, count] of [[2.5, 6], [5, 10], [7.5, 14]] as const) {
        for (let i = 0; i < count; i++) {
          const a = (i / count) * Math.PI * 2;
          fight.spawnBurnPatch(controller.position.clone().add(new Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius)), controller.position, 1.3, 3.5, 'IGNIS');
        }
      }
      return;
    }

    if (fightingStyle === 'bending') {
      if (action === 'heavy') {
        // Ground flame sweep
        bending.spawnFlameSweep(controller.position, controller.facing, heroElement);
        sound.playGroundPound();
        shoulderCamera.shake(0.35);
        const forward = new Vector3(Math.sin(controller.facing), 0, Math.cos(controller.facing));
        const side = new Vector3(Math.cos(controller.facing), 0, -Math.sin(controller.facing));
        fight.spawnBurnPatch(controller.position.clone().addScaledVector(forward, 1.8), controller.position, 1.25, 3.2, toElement(heroElement));
        fight.spawnBurnPatch(controller.position.clone().addScaledVector(forward, 2.7).addScaledVector(side, 0.7), controller.position, 1.1, 2.8, toElement(heroElement));
        fight.spawnBurnPatch(controller.position.clone().addScaledVector(forward, 2.7).addScaledVector(side, -0.7), controller.position, 1.1, 2.8, toElement(heroElement));
      } else if (action === 'ground_pound') {
        bending.spawnGroundPound(controller.position, heroElement);
        sound.playGroundPound();
        shoulderCamera.shake(0.35);
        fight.spawnBurnPatch(controller.position, controller.position, 1.6, 3.5, toElement(heroElement));
      } else if (action === 'uppercut') {
        const forward = new Vector3(Math.sin(controller.facing), 0, Math.cos(controller.facing));
        const pillarPos = controller.position.clone().addScaledVector(forward, 1.2);
        bending.spawnUppercutPillar(pillarPos, heroElement);
        sound.playFireBurst(0.35);
        shoulderCamera.shake(0.25);
        fight.spawnBurnPatch(pillarPos, controller.position, 1.3, 3.2, toElement(heroElement));
      } else {
        // Dash strike
        bending.spawnSlashWave(controller.position, controller.facing, heroElement, true);
        sound.playFireBurst(0.3);
        fight.spawnBurnPatch(controller.position, controller.position, 1.2, 2.8, toElement(heroElement));
      }
    } else if (fightingStyle === 'legs') {
      sound.playSwing(0.9, action === 'heavy');
      const forward = new Vector3(Math.sin(controller.facing), 0, Math.cos(controller.facing));
      const kickingFoot = combat.strikingLimb === 'foot_l' ? footL : footR;
      if (isLit) {
        if (heroElement === 'IGNIS') {
          bending.spawnLegKickArc(controller.position, kickingFoot, controller.facing, action === 'heavy');
          fight.spawnBurnPatch(controller.position.clone().addScaledVector(forward, action === 'heavy' ? 2.2 : 1.4), controller.position, action === 'heavy' ? 1.35 : 1.05, action === 'heavy' ? 3.2 : 2.2, 'IGNIS');
          sound.playFireBurst(action === 'heavy' ? 0.35 : 0.25);
          shoulderCamera.shake(action === 'heavy' ? 0.28 : 0.15);
        } else {
          let reach = 2.2;
          try { reach = rules.moveFor(combat.current as MoveId, fight.kit).reach; } catch { /* not a rules move */ }
          elementFx.castKick(kitElement, bendMove ?? (action === 'heavy' ? 'bend_sweep' : 'bend_palm'), controller.position, kickingFoot, controller.facing, action === 'heavy', strength, reach);
          if (kitElement === 'TERRA') sound.playGroundPound();
          else sound.playSwing(1.3, action === 'heavy');
          shoulderCamera.shake(action === 'heavy' ? 0.3 : 0.15);
        }
      }
    } else if (fightingStyle === 'bare_hands') {
      sound.playSwing(1.2, action === 'heavy');
      if (isLit && heroElement === 'IGNIS') {
        const forward = new Vector3(Math.sin(controller.facing), 0, Math.cos(controller.facing));
        bending.spawnSwingFireSpew(controller.position, controller.facing, 'IGNIS', action === 'heavy');
        if (action === 'heavy' || action === 'ground_pound') {
          fight.spawnBurnPatch(controller.position.clone().addScaledVector(forward, 1.4), controller.position, 1.15, 2.6, 'IGNIS');
        }
      }
    } else {
      // Weapon style
      sound.playSwing(1.0, action === 'heavy' || action === 'ground_pound');
      if (isLit) {
        if (action === 'ground_pound') {
          bending.spawnGroundPound(controller.position, heroElement);
          sound.playGroundPound();
          shoulderCamera.shake(0.35);
          fight.spawnBurnPatch(controller.position, controller.position, 1.6, 3.4, toElement(heroElement));
        } else if (action === 'uppercut') {
          const forward = new Vector3(Math.sin(controller.facing), 0, Math.cos(controller.facing));
          const pillarPos = controller.position.clone().addScaledVector(forward, 1.2);
          bending.spawnUppercutPillar(pillarPos, heroElement);
          sound.playFireBurst(0.35);
          shoulderCamera.shake(0.25);
          fight.spawnBurnPatch(pillarPos, controller.position, 1.3, 3.2, toElement(heroElement));
        } else {
          // Slash wave
          bending.spawnSlashWave(controller.position, controller.facing, heroElement, action === 'heavy' || action === 'dash');
          sound.playFireBurst(0.25);
          // IGNIS fire spews out into the arena on weapon swings!
          if (heroElement === 'IGNIS') {
            const forward = new Vector3(Math.sin(controller.facing), 0, Math.cos(controller.facing));
            const spewPos = controller.position.clone().addScaledVector(forward, action === 'heavy' ? 2.2 : 1.6);
            bending.spawnSwingFireSpew(controller.position, controller.facing, heroElement, action === 'heavy');
            fight.spawnBurnPatch(spewPos, controller.position, action === 'heavy' ? 1.35 : 1.1, action === 'heavy' ? 3.4 : 2.5, 'IGNIS');
          }
        }
      }
    }
  };

  const attack = (action: CombatAction): void => {
    if (!combat.current) {
      alignToTarget();
    }
    const bendMove = bendingMoveFor(action);
    let strength = 1;
    if (bendMove || action === 'spark') {
      const started = startBending(action, bendMove ?? 'bend_palm');
      if (!started.ok) return;
      strength = started.strength;
    } else {
      if (!combat.press(action)) {
        actionBuffer = { action, expiresAt: performance.now() + 380 };
        return;
      }
    }
    actionBuffer = null;
    triggerAttackEffects(action, strength, bendMove);
  };

  const bladeBase = new Vector3();
  const bladeTip = new Vector3();
  let gripHand = GripHand.for(hero.model);
  const gripShaft: { weapon: string; range: readonly [number, number] } = { weapon: '', range: [-0.2, -0.1] };
  const gripBase = new Vector3();
  const staffAxis = new Vector3();
  /** The weapon's striking segment in world space: grip to tip, and for a staff, which strikes with both ends, butt to tip. */
  const offBase = new Vector3();
  const offTip = new Vector3();
  const placeBlade = (): void => {
    hero.sword.localToWorld(bladeBase.copy(hero.bladeBase));
    hero.sword.localToWorld(bladeTip.copy(hero.bladeTip));
    const off = hero.offHand;
    if (off) { off.localToWorld(offBase.copy(hero.offBladeBase)); off.localToWorld(offTip.copy(hero.offBladeTip)); }
    heroView.offBase = off ? offBase : undefined;
    heroView.offTip = off ? offTip : undefined;
    if (gripShaft.weapon !== hero.weaponSlot.id) {
      gripShaft.weapon = hero.weaponSlot.id;
      const type = hero.weaponSlot.type;
      gripShaft.range = shaftRange(hero.sword, hero.bladeBase, hero.bladeTip, type === 'staff' || type === 'spear');
      // A spear is held along its shaft, never on its head.
      if (type === 'spear') gripShaft.range = [gripShaft.range[0], Math.min(gripShaft.range[1], hero.bladeTip.distanceTo(hero.bladeBase) - 0.3)];
    }
    if (hero.weaponSlot.type === 'staff') bladeBase.addScaledVector(staffAxis.subVectors(bladeTip, bladeBase).normalize(), gripShaft.range[0]);
  };
  const handR = new Vector3();
  const handL = new Vector3();
  const footR = new Vector3();
  const footL = new Vector3();
  const kneeR = new Vector3();
  const kneeL = new Vector3();
  /** The fists the bending fire wraps while lit. */
  const fistR = new Vector3();
  const fistL = new Vector3();
  const litHands = { l: fistL, r: fistR };
  const heroView: HeroView = {
    position: controller.position,
    facing: 0,
    bladeBase,
    bladeTip,
    handR,
    handL,
    footR,
    footL,
    kneeR,
    kneeL,
    get weaponReach() { return hero.weaponSlot.reach; },
    get weaponSlot() { return hero.weaponSlot; },
  };

  // --- Online: ?online joins this zone's room on the game server. ---
  if (playingOnline) {
    const online = await import('./net/online.js');
    const { getServerUrl, getStoredAccountId } = await import('./auth/server-api.js');
    const roomIdentity = { accountId: getStoredAccountId(), token: getStoredAuthToken() };
    const { loadHoundTemplate } = await import('./monsters/hound.js');
    const lagMs = Number(new URLSearchParams(window.location.search).get('lag')) || 0;
    online.OnlineSession.connect({
      scene, camera, world: physics.world, controller, hero, combat,
      networkOrigin: LEGACY_SINDR_ORIGIN,
      onPosition(position) {
        const delta = new Vector3(position.x, position.y, position.z).sub(controller.position);
        controller.place(position.x, position.y, position.z);
        hero.model.position.copy(controller.position);
        camera.position.add(delta);
        shoulderCamera.target.add(delta);
      },
      onRegion(region) { canvas.dataset.networkRegion = region.id; },
      kit: () => fight.kit,
      alive: () => fight.heroAlive,
      isLit: () => isLit,
      loadAvatar: (outfit) => loadHero(assets, outfit),
      loadHound: () => loadHoundTemplate(assets),
      villains,
      onMyCombo(kind, move, at) {
        const rule = MARK_RULES[kitElement];
        if (kind === 'finisher') {
          const finish = finisherOf(move, fight.kit.weapon);
          if (finish) nameCombo('finisher', finish.name, at, finish.kind);
        } else nameCombo(kind, comboWords(kind, rule, fight.kit), at, kitElement);
      },
      onMyHit(at, damage, killed) {
        bend.gain('hit');
        comboCount.land();
        hitStop = killed ? 0.12 : 0.06;
        if (killed) markKill(false);
        shoulderCamera.shake(killed ? 0.35 : 0.14);
        sound.playImpact(killed, false);
        if (combat.current && isBendMove(combat.current)) bending.spawnHitBurst(at, heroElement);
        else bending.spawnImpact(at, sword.armed);
        fightHud.showDamage(at, damage, killed);
      },
      onHurt(hp, max) {
        const wasAlive = fight.heroAlive;
        fight.heroHealth = { current: Math.min(hp, max), maximum: max };
        hurtAt = performance.now();
        shoulderCamera.shake(0.25);
        sound.playImpact(false, false);
        if (wasAlive && hp <= 0) {
          combat.react('death');
          fightHud.say('You fell');
          reviveIn = balance.hero.respawnSeconds;
          fallPosition = controller.position.clone();
        } else if (hp > 0) {
          sound.playHeroHurt();
          if (!combat.current) combat.react('hit');
        }
      },
      onStamina: (current, cap, windedFor) => sustain.correct(current, cap, windedFor),
      onStatus: status,
      onNotice: notice,
      onBrawlStart: () => { if (fightingStyle === 'weapon' && !sword.engaged) sword.draw(true); },
      onDuelPartner: (enemyId) => {
        pendingDuelLock = enemyId;
        const foe = onlineSession?.enemies.get(enemyId);
        if (foe) {
          remoteLock = foe;
          shoulderCamera.lockTarget = foe.model.position;
          pendingDuelLock = null;
        }
      },
      onTier: applyTier,
      onVakna: () => {
        if (isVakna || forcedHush) return;
        isVakna = true;
        applyDrawing(getStoredDrawing());
      },
      onOutfit: (outfit) => { void hero.switchOutfit(parseOutfit(outfit)); },
      onShrines: (lit) => shrineState.setOnlineLit(lit),
      onShrineLit: (shrineId) => shrineState.onOnlineShrineLit(shrineId),
      onRevived: (_position, facing) => {
        fight.reviveHero();
        combat.reset();
        sustain.reset();
        fightHud.say('');
        reviveIn = 0;
        if (typeof facing === 'number') {
          controller.facing = facing;
          shoulderCamera.yaw = facing + Math.PI;
        }
      },
      clock: zone?.clock,
    }, {
      server: getServerUrl(),
      zone: inHollow ? 'hollow' : inField ? fieldOfSindr.zone : homeTown ? homeTown.zone : inCity ? 'chromara' : inWilds ? 'wilds' : inTown && !params.has('legacyEast')
        ? regionFor(toGlobal({ x: SINDR_SPAWN.x, y: 0, z: SINDR_SPAWN.z }, LEGACY_SINDR_ORIGIN)).id
        : inTown ? 'sindr' : 'arena',
      token: getStoredAuthToken(),
      element: kitElement, role: isDim ? 'Hush' : 'Shaper', lag: lagMs / 1000,
      forcedCarry: forcedCarry ?? undefined,
      night: params.has('night') ? Number(params.get('night')) : undefined,
      clock: params.has('clock') ? Number(params.get('clock')) : undefined,
      streetWait: params.has('streetWait') ? Number(params.get('streetWait')) : undefined,
    }).then((session) => {
      onlineSession = session;
      cleanup.push(() => session.dispose());
      storyMission?.api.bind(session.channel, roomIdentity);
      cityMission?.api.bind(session.channel, roomIdentity);
      homeDesk?.api.bind(session.channel, roomIdentity);
      coachRide?.goOnline(session.channel);
      hollowRoad?.goOnline(session.channel);
      fieldRoad?.goOnline(session.channel);
      walkWatch?.goOnline(session.channel);
      landStation?.goOnline(session.channel);
      awakeningShrine?.goOnline(session.channel);
      treasureMaps?.goOnline(session.channel);
      bossFight?.goOnline(session);
      chatBox?.goOnline(session.channel, () => session.you);
      forgeStation?.goOnline(session.channel);
      nearestPlayer = () => {
        for (const [id, rp] of session.players) {
          const at = rp.hero?.model?.position;
          if (at && Math.hypot(at.x - controller.position.x, at.z - controller.position.z) <= TRADE_REACH) return { id, name: id.slice(0, 8) };
        }
        return null;
      };
      townEconomy?.goOnline(session.channel, () => {
        const list: Array<{ id: string; name: string; position: Vector3 }> = [];
        for (const [id, rp] of session.players) {
          if (rp.hero?.model) {
            list.push({ id, name: id.slice(0, 8), position: rp.hero.model.position });
          }
        }
        return list;
      });
      if (fps) Object.assign((window as unknown as { elements: object }).elements, { online: session });
    }).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      // The Hollow turned this page away (the boss has sunk, or the pass down from the road gate ran out):
      // back up to Chromara's road gate, rather than a page that would be refused again on every reload.
      if (inHollow && /road gate/.test(message)) { status(message); window.location.replace(hollowUrl('chromara', window.location.href, false)); return; }
      // A guest who opened the field's address directly: the fields are for those who have signed in.
      if (inField && /Sign in to walk out/.test(message)) {
        status(message);
        const back = new URL(window.location.href);
        back.searchParams.delete('zone');
        window.location.replace(back.toString());
        return;
      }
      status(`World connection failed. Reload to retry: ${message}`);
    });
  }
  // --- End online ---

  if (zone) {
    loader.setProgress(0.80, 'Lighting the braziers');
    await Promise.all([zone.ready, bending.ready, lifeSystem?.ready]);
    if (disposed) return;
    loader.setProgress(0.92, 'Warming the world');
    const warming = zone.warm(scene, (p) => {
      loader.setProgress(0.92 + p * 0.07, 'Warming the world');
    });
    // Under the opening the film hides the warming, however long it takes. With nothing over the loader (a page
    // opened after the Draw, a reload) the town opens after a few seconds and the rest warms on as it plays: a
    // whole nation's land can take a slow card far longer than anyone should watch a loader for.
    const covered = !!document.getElementById('opening-overlay');
    warming.catch((error: unknown) => console.error('Warming the world failed:', error));
    await (covered ? warming : Promise.race([warming, new Promise<void>(resolve => setTimeout(resolve, UNCOVERED_WARM_MS))]));
    if (disposed) return;
  } else {
    loader.setProgress(0.85, 'Lighting the braziers');
    await bending.ready;
    loader.setProgress(0.92, 'Attuning the elements');
  }
  loader.setProgress(1.0, zone ? `${townName} is ready` : 'The arena is ready');
  resetTime();
  button.disabled = false;
  button.textContent = zone ? `Enter ${townName}` : 'Enter the arena';
  status('');
  panel.hidden = true;
  loader.ready();
  if (zone) void bringInLater().catch((error: unknown) => console.error('Loading after play failed:', error));

  /**
   * What the town needs after the first street, in order: the rest of the crowd (an empty street shows),
   * the villains (nobody is called out until they arrive), then the full fire atlases. Each is readied for
   * drawing before it shows.
   */
  async function bringInLater(): Promise<void> {
    if (!zone) return;
    await lifeSystem?.bringInRest().catch((error: unknown) => console.error('Townsfolk failed to load:', error));
    if (disposed) return;
    try {
      const template = await loadEnemyTemplate(assets, true);
      if (disposed) return;
      // Each look is readied on its own, one a frame.
      for (const look of villainLooks(template)) await zone.warm(look);
      if (disposed) return;
      fight.setTemplate(template);
      villainsArrived(template);
    } catch (error) {
      console.error('Villains failed to load:', error);
      villainsFailed(error);
    }
    if (disposed) return;
    await bending.useFullAtlases((texture) => inTurn(() => renderer.initTexture(texture)));
    if (disposed) return;
    await zone.sharpen();
  }

  void startNationIntro();
  void startHomeIntro();

  // The mission under way, on screen and in the menu's journal.
  const missionTracker = new MissionTracker({
    state: () => (storyMission ?? cityMission ?? homeDesk)?.api.snapshot?.state ?? null,
    arrival: () => ({
      masterName: getNationIntroConfig(kitElement).master.name, trained: (storyMission ?? homeDesk)?.trainingReady ?? false,
      ...(homeTown ? { registrarAt: homeTown.archName } : {}),
    }),
    hidden: () => !!document.getElementById('opening-overlay') || !zone
      || ((nationIntro?.isRunning ?? false) && nationIntro?.step !== 'active_mission'),
  });
  missionTracker.mountJournal(homeMenu.journal);
  cleanup.push(() => missionTracker.dispose());
  let trackerIn = 0;

  let lastCoveredRender = 0;
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const rawDelta = Math.min((now - lastTime) / 1000, balance.controller.maxFrameDelta);
    lastTime = now;

    let timeScale = 1.0;
    if (slowMotion > 0) {
      slowMotion = Math.max(0, slowMotion - rawDelta);
      timeScale = 0.25;
    }
    // The fight and the combat clock stand still together while the fighter picker or home menu is open.
    const picking = storyMission?.seated || document.body.classList.contains('selecting') || document.body.classList.contains('home-open') || document.body.classList.contains('shop-open') || document.body.classList.contains('mission-open');
    const delta = rawDelta * timeScale;

    // Validate lock-on target
    if (lockedEnemy && !lockedEnemy.alive) {
      lockedEnemy = fight.findLockTarget(controller.position, null);
    }
    if (pendingDuelLock && onlineSession) {
      const foe = onlineSession.enemies.get(pendingDuelLock);
      if (foe) {
        remoteLock = foe;
        shoulderCamera.lockTarget = foe.model.position;
        pendingDuelLock = null;
      }
    }
    if (remoteLock && (remoteLock.view.hp <= 0 || remoteLock.model.position.distanceTo(controller.position) > 30)) remoteLock = null;
    shoulderCamera.lockTarget = remoteLock?.model.position ?? lockedEnemy?.controller.position ?? null;

    const alive = fight.heroAlive;
    storyMission?.update(rawDelta, alive);
    homeDesk?.update(rawDelta);
    cityMission?.update(rawDelta);
    if ((trackerIn -= rawDelta) <= 0) { trackerIn = 0.25; missionTracker.update(); }
    nationIntro?.update(rawDelta);
    townEconomy?.update(rawDelta, controller.position, alive);
    for (const action of alive ? input.takeActions() : []) {
      if (action !== 'dodge') {
        heldCalm = false;
        if (fightingStyle !== 'weapon') {
          attack(action);
        } else {
          if (sword.armed) attack(action);
          else { sword.draw(true); pending = action; }
        }
        continue;
      }
      if (!combat.press(action)) continue;
      fight.recordDodge(isLit);
      sound.playDodge();
      const roll = movementVelocity(input.read(), shoulderCamera.yaw);
      const way = fight.dodgeWay(controller.position, roll.lengthSq() > 0 ? Math.atan2(roll.x, roll.z) : null);
      combat.dodgeOpen = way.open;
      controller.facing = way.angle;
    }
    if (!alive) { input.takeActions(); pending = null; }
    if (pending && (sword.armed || fightingStyle !== 'weapon')) { attack(pending); pending = null; }
    if (alive && input.blocking && fightingStyle === 'weapon' && !sword.engaged) { sword.draw(true); heldCalm = false; }
    combat.blocking = alive && input.blocking && (fightingStyle !== 'weapon' || sword.armed) && (!combat.current || combat.cancellable) && !sustain.guardBroken;
    if (combat.blocking) {
      controls?.used('block');
      const threat = lockedEnemy ?? fight.nearestInFront(controller.position, controller.facing, balance.hero.guardTurnRange, Math.PI);
      const toward = threat
        ? Math.atan2(threat.controller.position.x - controller.position.x, threat.controller.position.z - controller.position.z)
        : shoulderCamera.yaw + Math.PI;
      controller.facing = turnToward(controller.facing, toward, delta);
    }
    if (!picking) combat.update(delta);
    if (alive && !picking) trackTarget(delta);
    if (alive && actionBuffer) {
      if (performance.now() > actionBuffer.expiresAt) {
        actionBuffer = null;
      } else if (!combat.current || combat.progress >= (1 - balance.combat.comboWindow)) {
        const buffered = actionBuffer.action;
        if (combat.press(buffered)) {
          actionBuffer = null;
          triggerAttackEffects(buffered, 1, bendingMoveFor(buffered));
        }
      }
    }
    bend.tick(delta, controller.position);
    if (mending.left > 0) {
      const step = Math.min(delta, mending.left);
      mending.left -= step;
      fight.healHero(mending.perSecond * step);
    }
    const inLightning = performance.now() < lightningBareUntil;
    if (fightingStyle === 'weapon' && !inLightning) {
      // Stay drawn while fighting or with a villain close by; sheathe after a quiet spell.
      const threatened = !heldCalm && fight.nearestDistance(controller.position) < balance.stance.engageRadius;
      if ((combat.current && combat.current !== 'dodge') || combat.blocking || pending || threatened) {
        calmIn = balance.stance.calmAfterSeconds;
      }
      if (threatened && alive) sword.draw(false);
      calmIn = Math.max(0, calmIn - delta);
      if (calmIn === 0 && !combat.current) sword.sheathe();
    } else {
      if (sword.armed || sword.engaged) {
        sword.forceSheathe();
      }
    }
    // The arena always fights; in the world the shoulder view comes with a drawn weapon, a move, a hit or a villain close by.
    const hurtRecently = performance.now() - hurtAt < balance.stance.calmAfterSeconds * 1000;
    const bareReady = fightingStyle !== 'weapon' && (!zone || fight.nearestDistance(controller.position) < balance.stance.engageRadius);
    shoulderCamera.fight = (sword.engaged || bareReady || combat.current !== null || hurtRecently) ? 1 : 0;
    // Three or more foes close and fighting: the fight view pulls out wide.
    const hx = controller.position.x, hz = controller.position.z;
    shoulderCamera.crowd = fight.enemies.filter((e) => e.alive && !e.challenging
      && Math.hypot(e.controller.position.x - hx, e.controller.position.z - hz) < CROWD_RADIUS).length >= 3;
    if (!playingOnline && reviveIn > 0 && (reviveIn -= delta) <= 0) {
      fight.reviveHero();
      combat.reset();
      sustain.reset();
      fightHud.say('');
      if (zone) {
        // A death inside a story fight wakes at its checkpoint; anywhere else, at the nearest lit shrine.
        const checkpoint = storyMission?.checkpoint;
        const spot = checkpoint ? { ...checkpoint, facing: SPAWN.facing } : inHollow ? { ...HOLLOW_SPAWN, y: 0.1 } : inField ? { ...ASHFIELD_SPAWN, y: 0.1 } : inCity ? CHROMARA_SPAWN : inWilds ? townSpawn : shrineState.wakeSpot(fallPosition ?? controller.position);
        controller.place(spot.x, spot.y, spot.z);
        controller.facing = spot.facing;
        shoulderCamera.yaw = spot.facing + Math.PI;
      }
    }
    shrineState.update(delta, controller.position, heroInFight(), playingOnline);
    if (!picking) nationalEncounters?.update(delta, controller.position, nightness.value);
    if (zone) {
      streetChallenges?.update(delta, controller.position, alive, controller.facing);

      // --- [creatures: outlaw encounter evaluation in Sindr] ---
      if (robberGang && alive) {
        const isNight = nightness.value >= NIGHT_FROM;
        const hour = isNight ? 23 : 14;
        const zoneType = sindrStreet(controller.position.x, controller.position.z);

        const quarry: Quarry = {
          position: controller.position,
          alive: fight.heroAlive,
        };

        const sentryDistance = sindrSentryDistance(controller.position.x, controller.position.z);
        const sentryNearShrine = sentryDistance < 25;

        const senses: OutlawSenses = {
          playerCarry: {
            accountId: 'player_hero',
            chroma: carried().chroma,
            satchelWeight: carried().weight,
          },
          playerLocation: {
            x: controller.position.x,
            z: controller.position.z,
            zoneType,
          },
          timeOfDay: isNight ? 'night' : 'day',
          hour,
          sentriesNear: sentryNearShrine,
          sentryDistance,
        };

        if (zoneType === 'road_out_of_town' && deserterBand) {
          deserterBand.update(delta, quarry, senses.playerCarry, senses.playerLocation);
        } else {
          robberGang.update(delta, quarry, senses);
        }
      }
    }
    hero.sword.updateMatrixWorld(true);
    placeBlade();
    hero.getLimbWorldPosition('hand_r', handR);
    hero.getLimbWorldPosition('hand_l', handL);
    hero.getLimbWorldPosition('foot_r', footR);
    hero.getLimbWorldPosition('foot_l', footL);
    hero.getLimbWorldPosition('knee_r', kneeR);
    hero.getLimbWorldPosition('knee_l', kneeL);
    heroView.facing = controller.facing;
    const rooted = combat.current !== null || combat.blocking || airborne.holding;
    // Running needs stamina; out of it the hero walks.
    const wish = rooted ? { forward: 0, right: 0, running: false } : input.read();
    if (!sustain.canRun) wish.running = false;
    // In the Hollow's flood everyone but the Aques wades.
    const speedMultiplier = (isLit ? 1.25 : 1.0) * (bend.windskiffActive ? 1.85 : 1.0) * (bossFight?.slowFor(isDim ? null : kitElement) ?? 1);
    const groundReady = zone?.groundStep(controller) ?? true;
    // Locked on, the body keeps its chest to the target while the feet carry it any way.
    const lockAt = shoulderCamera.lockTarget;
    const facingLock = lockAt
      ? Math.atan2(lockAt.x - controller.position.x, lockAt.z - controller.position.z)
      : undefined;
    const alpha = stepper.advance(delta, () => {
      // Fists close in further than a blade before the step stops.
      const stopAt = fightingStyle === 'weapon' ? balance.combat.lungeStopDistance : balance.combat.bareLungeStopDistance;
      const stop = combat.current !== 'dodge' && fight.nearestDistance(controller.position) < stopAt;
      const lunge = stop ? 0 : combat.lunge;
      // A clip that carries the body itself closes to arm's length, never into the foe it is striking.
      const drive = combat.drive(balance.controller.fixedStep);
      if (drive && fight.nearestDistance(controller.position) < balance.combat.rootStopDistance) drive.forward = Math.min(0, drive.forward);
      // A shove from the boss carries the hero for a moment, whatever they are doing.
      const shoved = bossFight?.impulseFor(balance.controller.fixedStep);
      if (groundReady && !onlineSession?.crossing) controller.step(wish, shoulderCamera.yaw, shoved ? 0 : lunge, speedMultiplier,
        shoved, rooted ? undefined : facingLock, shoved ? undefined : drive ?? undefined);
      if (!picking) fight.step(heroView, combat, isLit);
      // Every body has moved for this tick; the world steps once.
      physics.step();
    });

    if (bend.windskiffActive) {
      elementFx.updateWindskiff(controller.position, delta, controller.speed, controller.facing);
    }
    if (!picking) {
      const running = wish.running && controller.grounded && controller.speed > balance.controller.runSpeedThreshold;
      sustain.tick(delta, running, shoulderCamera.fight > 0, combat.blocking);
    }

    const animDelta = delta;
    const airClip = bend.windskiffActive ? null
      : airborne.update({ grounded: controller.grounded, rising: controller.rising, moving: controller.speed > 0.5, speed: controller.speed }, delta);
    drawn.lerpVectors(controller.previous, controller.position, alpha);
    if (bend.windskiffActive) drawn.y += 0.45;
    hero.model.position.copy(drawn);
    hero.model.rotation.y = controller.facing + balance.controller.modelForwardYaw;
    if (bend.windskiffActive) {
      wasWindskiffActive = true;
      // In Windskiff mode, hero rides seated atop the air scooter
      hero.anim.play('jump', 0.2); // Airborne tuck posture
      hero.anim.setSpeed('jump', 0); // Freeze tuck in air
      hero.model.position.y = drawn.y + 0.65; // Elevated seat height atop the spinning windskiff
    } else {
      if (wasWindskiffActive) {
        wasWindskiffActive = false;
        // Cleanly restore all mutated bones to initial rest pose
        for (const [name, rot] of initialBoneRotations.entries()) {
          const b = hero.model.getObjectByName(name);
          if (b) b.rotation.set(rot.x, rot.y, rot.z);
        }
        hero.anim.play('idle_relaxed', 0.2);
      }
      if (combat.blocking) {
        hero.anim.play('block', balance.combat.fade);
      } else if (!combat.current && airClip) {
        turnStep = null;
        if (airClip.restart) hero.anim.playOnce(airClip.name, 0.12);
        else hero.anim.play(airClip.name, 0.12, airClip.loop);
        hero.anim.setSpeed(airClip.name, airClip.speed);
      } else if (storyMission?.acting || homeDesk?.acting || performance.now() < reachUntil) {
        hero.anim.play('cast', 0.2, false);
      } else if (!combat.current && performance.now() > techniqueClipUntil) {
        const now = performance.now() / 1000;
        const pace = locomotionForSpeed(controller.speed);
        const locked = lockAt !== null;
        if (turnInPlace && pace === 'idle' && !locked && controller.grounded && !turnStep && now >= turnReadyAt) {
          // Standing, a camera swung well off the body starts a 90° step in place.
          const wanted = shoulderCamera.yaw + Math.PI;
          const off = angleDelta(controller.facing, wanted);
          if (Math.abs(off) > TURN_IN_PLACE_ANGLE) {
            turnStep = {
              clip: off > 0 ? 'turn_l' : 'turn_r', from: controller.facing,
              to: controller.facing + Math.sign(off) * Math.PI / 2, startedAt: now, span: TURN_IN_PLACE_SECONDS,
            };
          }
        }
        if (turnStep && pace !== 'idle') {
          // Walking off mid-step: finish the heading at once and let the legs catch up.
          controller.facing = turnStep.to;
          turnStep = null;
          turnReadyAt = now + 0.2;
        }
        if (turnStep) {
          const span = hero.anim.duration(turnStep.clip);
          controller.facing = turnStep.from + (turnStep.to - turnStep.from)
            * Math.min(1, (now - turnStep.startedAt) / turnStep.span);
          hero.anim.play(turnStep.clip, 0.12);
          if (span > 0) hero.anim.setSpeed(turnStep.clip, span / turnStep.span);
          if (now - turnStep.startedAt >= turnStep.span) {
            controller.facing = turnStep.to;
            turnStep = null;
            turnReadyAt = now + 0.25;
          }
        } else {
          // Standing still: the guard with a weapon drawn, the element's fighting stance while bending (the element
          // is alight in the hands, so the body readies itself), the relaxed stand otherwise.
          const stance = isLit && !isDim ? `stance_${kitElement.toLowerCase()}` : null;
          let clip: string = pace === 'idle'
            ? (sword.engaged ? 'idle_armed' : stance && hero.anim.duration(stance) > 0 ? stance : 'idle_relaxed') : pace;
          let clipSpeed = controller.speed;
          if (locked && pace === 'walk') {
            // Track relative to the chest: a sidestep gets the strafe walk, a backpedal runs the walk backwards.
            const move = movementVelocity(input.read(), shoulderCamera.yaw);
            const right = -move.x * Math.cos(controller.facing) + move.z * Math.sin(controller.facing);
            const forward = move.x * Math.sin(controller.facing) + move.z * Math.cos(controller.facing);
            if (Math.abs(right) > Math.abs(forward) + 0.15) {
              clip = right > 0 ? 'strafe_r' : 'strafe_l';
              clipSpeed = Math.abs(right);
            } else if (forward < -0.2) {
              clipSpeed = -Math.abs(clipSpeed);
            }
          }
          hero.anim.play(clip, balance.controller.animationFade);
          if (pace !== 'idle') {
            const authored = (clipSpeeds as Record<string, number>)[clip] ?? 1;
            const scale = clipSpeed / authored;
            hero.anim.setSpeed(clip, Math.abs(scale) < 0.5 ? Math.sign(scale || 1) * 0.5 : scale);
          }
        }
      }
    }
    hero.anim.update(animDelta);
    if (storyMission?.seated) seatedPose(hero.model, drawn.y);
    sword.update(animDelta);
    if (bend.windskiffActive || performance.now() < lightningBareUntil) {
      if (sword.phase === 'armed') sword.forceSheathe();
      hero.sword.visible = false;
      // Sitting riding posture on bone joints atop the sphere
      if (bend.windskiffActive) {
        const thighL = hero.model.getObjectByName('thigh_l');
        const thighR = hero.model.getObjectByName('thigh_r');
        const calfL = hero.model.getObjectByName('calf_l');
        const calfR = hero.model.getObjectByName('calf_r');
        const armL = hero.model.getObjectByName('upperarm_l');
        const armR = hero.model.getObjectByName('upperarm_r');
        const spine = hero.model.getObjectByName('spine_01');
        if (thighL) { thighL.rotation.x = 1.35; thighL.rotation.z = -0.2; }
        if (thighR) { thighR.rotation.x = 1.35; thighR.rotation.z = 0.2; }
        if (calfL) { calfL.rotation.x = -1.6; }
        if (calfR) { calfR.rotation.x = -1.6; }
        if (armL) { armL.rotation.x = 0.75; armL.rotation.z = -0.4; }
        if (armR) { armR.rotation.x = 0.75; armR.rotation.z = 0.4; }
        if (spine) { spine.rotation.x = -0.15; }
      }
    } else {
      hero.sword.visible = hero.carrying;
      if (wasWindskiffActive) {
        wasWindskiffActive = false;
        hero.anim.setSpeed('jump', 1.0);
        hero.anim.play('idle_relaxed', 0.1);
        for (const [name, rot] of initialBoneRotations.entries()) {
          const b = hero.model.getObjectByName(name);
          if (b) b.rotation.set(rot.x, rot.y, rot.z);
        }
      }
    }
    hero.model.updateMatrixWorld(true);
    hero.sword.updateMatrixWorld(true);
    placeBlade();
    // Two-handed blows close the free hand on the shaft wherever the clip brings it to the weapon.
    // A new outfit brings a new skeleton: follow it.
    if (gripHand && gripHand.hand !== hero.handL) gripHand = GripHand.for(hero.model);
    if (gripHand && !hero.offHand && fightingStyle === 'weapon' && sword.armed && hero.sword.visible && combat.current && combat.cancellable) {
      hero.sword.localToWorld(gripBase.copy(hero.bladeBase));
      if (gripHand.apply(gripBase, bladeTip, gripShaft.range) > 0) hero.model.updateMatrixWorld(true);
    }
    hero.getLimbWorldPosition('hand_r', handR);
    hero.getLimbWorldPosition('hand_l', handL);
    hero.getLimbWorldPosition('foot_r', footR);
    hero.getLimbWorldPosition('foot_l', footL);
    hero.getLimbWorldPosition('knee_r', kneeR);
    hero.getLimbWorldPosition('knee_l', kneeL);
    if (isLit) { hero.getLimbWorldPosition('fist_r', fistR); hero.getLimbWorldPosition('fist_l', fistL); }
    const bladeLit = fightingStyle === 'weapon' && performance.now() >= lightningBareUntil;
    bending.setLit(isLit, heroElement, drawn, controller.facing, bladeLit ? bladeBase : undefined, bladeLit ? bladeTip : undefined, litHands);
    bending.syncBurnPatches(fight.activeBurnPatches);
    bending.setBurningVillains(fight.burningVillains);
    bending.update(delta, drawn, camera);
    scene.userData.cameraQuaternion = camera.quaternion;
    elementFx.update(delta);
    fight.draw(picking ? 0 : animDelta, alpha, controller.position);
    const roundInfo: RoundHudInfo = {
      round: fight.currentRoundNumber,
      totalRounds: fight.totalRounds,
      target: fight.roundVillainTarget,
      remaining: fight.villainsRemaining,
      isVictory: fight.isVictory,
      intermission: fight.intermissionRemaining,
    };
    fightHud.update(
      delta,
      fight.heroHealth,
      fight.enemies,
      camera,
      balance.enemy.healthBarHeight,
      isLit,
      sword.armed,
      lockedEnemy,
      heroElement,
      zone ? undefined : roundInfo,
      fightingStyle,
      isDim,
      shoulderCamera.fight > 0,
    );
    fightHud.setStamina(sustain.stamina.share, shoulderCamera.fight > 0, sustain.flashing, sustain.stamina.winded);
    const baseSupply = isDim ? `${bend.shards} ${kitElement.toLowerCase()} shards`
      : kitElement === 'AQUES' ? `Waterskin ${bend.hasWaterEnvironment || bend.nearWater(controller.position) ? '∞ (reusable)' : `${bend.waterskin}/${balance.combat.waterskin.charges}`}${bend.healingQuality(controller.position) === 'wellspring' ? ' · Wellspring water Oasis' : bend.nearWater(controller.position) ? ' · Water source' : ''}${bend.isFullMoon ? ' · Full Moon (+50%)' : ''}` : null;
    const primed = bend.primedBurst;
    const supply = primed ? [baseSupply, `${primed.mark}: ${primed.move} to burst`].filter(Boolean).join(' · ') : baseSupply;
    fightHud.setBending(bend.meter, bend.max, bend.weakBelow, supply);
    comboCount.tick(delta);
    fightHud.setCombo(comboCount.count, comboCount.named, comboCount.showing);
    fightHud.setPurse(zone ? (forcedCarry ?? townEconomy?.carried?.chroma ?? null) : null, forcedCarry === null ? townEconomy?.purseNote : undefined);
    shoulderCamera.update(drawn, delta, reducedMotion.matches);
    nationIntro?.applyCamera(camera, delta, reducedMotion.matches);
    if (shotCamera) { camera.position.set(shotCamera[0]!, shotCamera[1]!, shotCamera[2]!); camera.lookAt(shotCamera[3]!, shotCamera[4]!, shotCamera[5]!); }
    threatArrows.update(controller.position, fight.enemies, camera);
    hero.model.visible = camera.position.distanceTo(shoulderCamera.target) > balance.camera.hideHeroDistance;
    lifeSystem?.update(delta);
    masterPost?.update(delta, controller.position);
    landStation?.update(controller.position);
    awakeningShrine?.update(controller.position);
    recordPanel?.update(controller.position);
    forgeStation?.update(controller.position);
    hollowRoad?.update();
    walkWatch?.update();
    skyBirds?.update(delta, controller.position, nightness.value);
    if (placeBanner && walkScene) {
      const at = sceneToWorld(walkScene, controller.position.x, controller.position.y, controller.position.z);
      placeBanner.update(at.x, at.z);
    }
    if (bossFight?.update(delta, !playingOnline)) {
      // Offline nobody knocks you out: the road brings you back to the causeway.
      controller.place(HOLLOW.entry.x, 0.1, HOLLOW.entry.z);
      controller.facing = HOLLOW.entry.facing;
      shoulderCamera.yaw = HOLLOW.entry.facing + Math.PI;
      notice('You fell into the pit. The Sentries hauled you back up to the causeway.');
    }
    contextAction.update();
    chatBox?.update();
    const remoteNearby = onlineSession ? [...onlineSession.enemies.values()].filter(foe => foe.view.hp > 0 && foe.model.position.distanceTo(controller.position) < 6) : [];
    const nearby = fight.enemies.filter(foe => foe.alive && foe.controller.position.distanceTo(controller.position) < 6);
    controls?.update({
      tier: fight.tier, hush: isDim, online: playingOnline, alive,
      nearFoe: nearby.length > 0 || remoteNearby.length > 0, incoming: nearby.some(foe => foe.attacking) || remoteNearby.some(foe => foe.view.state.startsWith('strike') || foe.view.state === 'charge'),
      bending: isLit, ultimateReady: bend.meter >= bend.max && fight.ready('ultimate', isLit),
      interact: contextAction.hasOffer,
    });
    sound.update(delta, camera, controller, fight.enemies, sword, {
      heroSteps: hero.anim.takeLanded(),
      ...(zone ? {
        minute: zone.clock.minute,
        playerPos: controller.position,
        surfaceAt: (p: { x: number; y: number; z: number }) => zone.surfaceAt(p.x, p.y, p.z),
        market: zone.sounds.market,
        forge: zone.sounds.forge,
        people: lifeSystem?.townManager.townsfolk,
      } : {}),
    });
    fps?.tick();
    // Under the opening nobody sees the world: twice a second keeps it warm under the film, never under the Drawing.
    const covering = (opening as OpeningFlow | null)?.covering ?? null;
    if (!covering || (covering === 'film' && now - lastCoveredRender >= 500)) {
      if (covering) lastCoveredRender = now;
      arena.render();
    }
  });
}

/** Starts the game: the loader and the opening (age gate) appear at once. Called by the cover. */
export function startGame(): void {
  main().catch((error: unknown) => {
    console.error('Failed to start the game:', error);
    // Say so on the loading screen, which would otherwise sit on its last stage as if still loading.
    (window as unknown as { elementsLoader?: Loader }).elementsLoader?.fail(startFailureMessage(error));
  });
}
