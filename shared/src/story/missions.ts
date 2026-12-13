import type { Element } from '../combat/types.js';
import { SINDR_ANCHORS } from '../world/ignis/sindr.js';
import { CHROMARA_ANCHORS } from '../world/chromara/chromara.js';
import { COACH_STOPS } from '../net/coach.js';

export const ARRIVAL_GRANT = 1000;
export const HOME_MEAL_PRICE = 5;
export const MEAL_ITEM = 'home_meal';
export const ARENA_TICKET = 'arena_ticket';
export const MISSION_FLAGS = [
  'training_complete', 'nation_arrival_registered', 'arrival_grant_paid', 'mission_1_complete',
  'bending_unlocked', 'meal_purchased', 'meal_eaten', 'neri_met', 'neri_search_accepted',
  'ambush_survived', 'arena_ticket_collected', 'invitation_inspected', 'mission_1a_complete',
  'hall_briefed', 'spar_completed', 'invitation_identified',
  // Mission 2: the road to Chromara.
  'chromara_lead', 'hunters_survived', 'reached_chromara', 'edict_heard', 'arena_registered', 'tarin_trace', 'mission_2_complete',
] as const;
export type MissionFlag = typeof MISSION_FLAGS[number];
export interface MissionState {
  version: 2;
  nation: Element;
  zone: 'sindr';
  flags: Record<MissionFlag, boolean>;
  checkpoint: 'arrival' | 'gate' | 'stall' | 'search' | 'aftermath' | 'hall' | 'yard' | 'coach' | 'city';
  attempt: number;
  ambushAttempt: number;
  sparAttempt: number;
  huntAttempt: number;
}
export type MissionEvent = 'training_complete' | 'register' | 'take_pouch' | 'buy_meal' | 'eat_meal'
  | 'meet_neri' | 'accept_search' | 'start_ambush' | 'survive_ambush' | 'collect_ticket' | 'inspect_invitation' | 'kellan_lead' | 'hall_briefing' | 'start_spar' | 'survive_spar' | 'identify_invitation'
  | 'chromara_lead' | 'start_hunt' | 'survive_hunt' | 'reach_chromara' | 'hear_edict' | 'register_arena' | 'read_arena_book';

export function freshMission(nation: Element): MissionState {
  return { version: 2, nation, zone: 'sindr', flags: Object.fromEntries(MISSION_FLAGS.map(flag => [flag, false])) as MissionState['flags'], checkpoint: 'arrival', attempt: 0, ambushAttempt: 0, sparAttempt: 0, huntAttempt: 0 };
}

/** Story prerequisites are independent of rendering, money and network transport. */
export function advanceMission(state: MissionState, event: MissionEvent, hush: boolean): MissionState {
  const next = { ...state, flags: { ...state.flags } };
  const f = next.flags;
  const need = (flag: MissionFlag) => { if (!f[flag]) throw new Error(`Mission requires ${flag}`); };
  switch (event) {
    // A replayed training (the yard can be walked again) never sends a player back from where the story has reached.
    case 'training_complete': f.training_complete = true; if (next.checkpoint === 'arrival') next.checkpoint = 'gate'; break;
    case 'register': need('training_complete'); f.nation_arrival_registered = true; break;
    case 'take_pouch':
      need('nation_arrival_registered'); f.arrival_grant_paid = true; f.mission_1_complete = true;
      f.bending_unlocked = !hush; next.checkpoint = 'stall'; break;
    case 'buy_meal': need('mission_1_complete'); f.meal_purchased = true; break;
    case 'eat_meal': need('meal_purchased'); f.meal_eaten = true; break;
    case 'meet_neri': need('meal_eaten'); f.neri_met = true; break;
    case 'accept_search': need('neri_met'); f.neri_search_accepted = true; next.checkpoint = 'search'; break;
    case 'start_ambush':
      need('neri_search_accepted');
      if (f.ambush_survived) throw new Error('Ambush already survived');
      next.attempt++; next.ambushAttempt++; break;
    case 'survive_ambush':
      need('neri_search_accepted'); if (state.ambushAttempt < 1) throw new Error('No ambush attempt');
      f.ambush_survived = true; next.checkpoint = 'aftermath'; break;
    case 'collect_ticket': need('ambush_survived'); f.arena_ticket_collected = true; break;
    case 'inspect_invitation': need('arena_ticket_collected'); f.invitation_inspected = true; break;
    case 'kellan_lead': need('invitation_inspected'); f.mission_1a_complete = true; next.checkpoint = 'hall'; break;
    case 'hall_briefing': need('mission_1a_complete'); f.hall_briefed = true; next.checkpoint = 'yard'; break;
    case 'start_spar': need('hall_briefed'); if (f.spar_completed) throw new Error('Spar already completed'); next.attempt++; next.sparAttempt++; break;
    case 'survive_spar': need('hall_briefed'); if (state.sparAttempt < 1) throw new Error('No spar attempt'); f.spar_completed = true; break;
    case 'identify_invitation': need('spar_completed'); need('arena_ticket_collected'); f.invitation_identified = true; break;
    case 'chromara_lead': need('invitation_identified'); f.chromara_lead = true; next.checkpoint = 'coach'; break;
    case 'start_hunt':
      need('chromara_lead');
      if (f.hunters_survived) throw new Error('The hunters are already beaten');
      next.attempt++; next.huntAttempt++; break;
    case 'survive_hunt':
      need('chromara_lead'); if (state.huntAttempt < 1) throw new Error('No hunt attempt');
      f.hunters_survived = true; break;
    case 'reach_chromara': need('hunters_survived'); f.reached_chromara = true; next.checkpoint = 'city'; break;
    case 'hear_edict': need('reached_chromara'); f.edict_heard = true; break;
    case 'register_arena': need('edict_heard'); f.arena_registered = true; break;
    case 'read_arena_book': need('arena_registered'); f.tarin_trace = true; f.mission_2_complete = true; break;
    default: throw new Error('Unknown mission event');
  }
  return next;
}

/** Normalize older account saves without replaying payments or removing completed progress. */
export function normalizeMission(saved: MissionState): MissionState {
  const old = saved as unknown as { flags: Record<string, boolean>; checkpoint: string };
  const state = { ...freshMission(saved.nation), ...saved, version: 2 as const, zone: 'sindr' as const, flags: { ...freshMission(saved.nation).flags, ...saved.flags } };
  if (saved.ambushAttempt === undefined) state.ambushAttempt = saved.attempt;
  if (saved.sparAttempt === undefined) state.sparAttempt = 0;
  if (saved.huntAttempt === undefined) state.huntAttempt = 0;
  if (old.flags.neri_delivery_accepted) state.flags.neri_search_accepted = true;
  if (old.flags.mission_1a_complete) state.flags.invitation_inspected = true;
  delete (state.flags as unknown as Record<string, boolean>).neri_delivery_accepted;
  if (old.checkpoint === 'delivery') state.checkpoint = 'search';
  if (state.flags.mission_1a_complete && !state.flags.hall_briefed) state.checkpoint = 'hall';
  return state;
}

const FOOD_STALL = SINDR_ANCHORS.find(anchor => anchor.id === 'stall_food');
const REGISTRAR_DESK = SINDR_ANCHORS.find(anchor => anchor.id === 'registrar_desk');
if (!REGISTRAR_DESK?.keeper) throw new Error('Sindr needs a registrar desk with its keeper in its world manifest');
/** Where a traveller stands to speak with the registrar: in front of the desk, the way he faces. */
const REGISTRAR_FRONT = {
  x: REGISTRAR_DESK.x + Math.sin(REGISTRAR_DESK.yaw) * 1.25,
  y: REGISTRAR_DESK.y,
  z: REGISTRAR_DESK.z + Math.cos(REGISTRAR_DESK.yaw) * 1.25,
};
if (!FOOD_STALL?.seat || !FOOD_STALL.keeper) throw new Error('Sindr food stall needs a stall, keeper and seat in its world manifest');

/** IGNIS locations use the town frame, shared by the visible scene and server checks. */
export const IGNIS_MISSION = {
  hall: { x: 125, y: 11, z: -106 },
  kellan: { x: 129, y: 11, z: -106 },
  yard: { x: 125, y: 11, z: -103 },
  seat: { ...FOOD_STALL.seat },
  /** In front of the registrar's desk, where the gate's sign-in happens and a resumed arrival stands. */
  gate: REGISTRAR_FRONT,
  /** The registrar on his stool behind the desk. */
  registrar: { ...REGISTRAR_DESK.keeper },
  stall: { x: FOOD_STALL.x, y: FOOD_STALL.y, z: FOOD_STALL.z },
  stallKeeper: { ...FOOD_STALL.keeper },
  neri: { x: 119, y: 0, z: 5 },
  route: [{ x: 119, y: 0, z: 3 }, { x: 145, y: 0, z: 0 }, { x: 172, y: 0, z: 0 }, { x: 199, y: 0, z: 0 }],
  ambush: { x: 199, y: 0, z: 0 },
  checkpoint: { x: 185, y: 0, z: 0 },
  cover: { x: 202, y: 0, z: 4 },
};

const EDICT_STONE = CHROMARA_ANCHORS.find(anchor => anchor.id === 'edict_stone');
const ARENA_DESK = CHROMARA_ANCHORS.find(anchor => anchor.id === 'arena_desk');
if (!EDICT_STONE || !ARENA_DESK?.keeper) throw new Error('Chromara needs its Edict stone and the Arena desk with its keeper');

/**
 * Mission 2's places. The hunt is in Sindr's town frame, where the coach road leaves by the East Gate; the rest is in
 * Chromara's own metres.
 */
export const CHROMARA_MISSION = {
  /** Where the hunters wait for the invitation: the coach stop inside Sindr's East Gate. */
  hunt: { x: COACH_STOPS.sindr.x, y: 0, z: COACH_STOPS.sindr.z },
  /** Where the hunters come from: out of the gate, either side of the road. */
  huntSpawns: [{ x: COACH_STOPS.sindr.x + 4, z: -2.5 }, { x: COACH_STOPS.sindr.x + 4, z: 2.5 }],
  /** The Sentry who reads the Edict to new arrivals, at the stone's west face where the avenue comes in. */
  sentry: { x: EDICT_STONE.x - 4.5, y: 0, z: EDICT_STONE.z + 1.5 },
  /** In front of the Arena registrar's desk. */
  desk: {
    x: ARENA_DESK.x + Math.sin(ARENA_DESK.yaw) * 1.25,
    y: ARENA_DESK.y,
    z: ARENA_DESK.z + Math.cos(ARENA_DESK.yaw) * 1.25,
  },
  /** The Arena registrar on her stool behind the desk. */
  registrar: { ...ARENA_DESK.keeper },
};

/** Provisional dialogue and bowl symbol, pending final story approval. */
export const MISSION_COPY = {
  registrar: 'Welcome to Sindr. Sign in or create an account to enter town.',
  pouch: 'Here, your first thousand. Get yourself something to eat.',
  clue: 'Look for a bowl above a stall in the market. They serve a hot meal there.',
  cookGreeting: 'Welcome to Sindr. A home meal is 5 CHROMA. The bench is beside the stall.',
  cookMeal: 'A home meal, made fresh. Sit by the stall and take your time.',
  neriGreeting: 'Mind if I sit here?',
  neriRapport: "I'm Neri. That stall was a good choice. I come here when I need a quiet moment. How are you finding Sindr?",
  neriRequest: "My brother Tarin went out to deliver food and hasn't come back. Would you help me look for him?",
  neriWhere: 'He was taking the road east past the market. We can look along the open road.',
  aftermath: "I don't know what the Arena is. Kellan trains people at the Master's Sparring Yard. He may be able to explain this invitation. The Master is at the Hall beside it.",
  invitation: 'Arena invitation. A folded invitation recovered from the attackers. Its purpose is unclear. There is nothing here that tells you where Tarin is.',
  master: 'Welcome back. What brings you to the Hall?',
  briefing: 'You were attacked while looking for someone? Let Kellan see the invitation. First, practise with his disciples in the court here. He will supervise.',
  spar: 'Face each disciple and watch their approach. Guard a strike, then answer while they recover. We stop when you have bested both.',
  identified: "This is an Arena invitation. It invites its bearer to compete there. I don't know Tarin, and this doesn't tell us whether he ever held it. Keep it while you look for more evidence.",
  arenaLead: 'The Arena is in Chromara, the Lord\'s capital. Its registrar keeps a book of everyone who comes with an invitation. If Tarin held one, his name may be in it. The Lord\'s coach leaves from inside the East Gate.',
  huntWarning: 'Someone else wants that invitation back. Keep your eyes on the road to the coach.',
  hunters: 'Hunters were waiting by the coach. They want the invitation.',
  sentryEdict: 'Halt, traveller. You stand under the Edict of Unnaming. The names the Lord has banished are not spoken in this city. A Sentry who hears one fines the speaker ten CHROMA for the Treasury, and marks one who cannot pay.',
  sentryArena: 'The Arena is past the market, to the north-east. Its registrar sits at the desk before the grate.',
  arenaRegistrar: 'The games are closed until the Lord calls them. What brings you to the Arena?',
  arenaRegistered: 'An invitation with the Lord\'s seal. Good. Your name goes in the book; you will be called when the games open.',
  arenaBook: 'This seal was given out once before. The book shows it was brought in by "Tarin, of Sindr", a season ago. He signed, and never came back to fight. The line is not struck; he is not banished. That is all the book says.',
  allborn: 'Some people believe the Allborn can open a way between worlds. I have no proof. It is only a rumour.',
};

/** One mission as the player's journal shows it. */
export interface JournalMission {
  title: string;
  /** Finished, the one under way, or not reached yet (shown only as a title). */
  status: 'done' | 'current' | 'ahead';
  steps: Array<{ text: string; done: boolean }>;
}

/** Where a player stands before the server holds a mission for them: the arrival and the master's lesson. */
export interface ArrivalProgress {
  masterName: string;
  /** The master's lesson is finished. */
  trained: boolean;
  /** In a home town, the arch whose registrar signs its newcomers in; the journal then sends them on by coach to Sindr. */
  registrarAt?: string;
}

/**
 * What a home town's registrar says to a newcomer of its nation: the same sign-in and first pouch as Sindr's West
 * Gate, and then where the post coach takes them, to Sindr and its market, where the first mission goes on.
 */
export function homeRegistrarCopy(townName: string): { registrar: string; pouch: string; clue: string } {
  return {
    registrar: `Welcome to ${townName}. Sign in or create an account, and your name goes in the Lord's book.`,
    pouch: MISSION_COPY.pouch,
    clue: "The post coach beyond the arch takes newcomers to Sindr, the Lord's town, and asks no fare the first time. In Sindr's market, look for a bowl above a stall. They serve a hot meal there.",
  };
}

/**
 * The journal: every mission in story order with its steps ticked off from the saved flags. A guest has no saved
 * mission yet, so their first mission reads from the arrival instead. Clue steps never name a waypoint.
 */
export function missionJournal(state: MissionState | null, arrival: ArrivalProgress): JournalMission[] {
  const f = state?.flags;
  const trained = arrival.trained || !!f?.training_complete;
  const missions: Array<Omit<JournalMission, 'status'>> = [
    { title: 'First steps', steps: [
      { text: `Learn to fight from ${arrival.masterName}`, done: trained },
      { text: arrival.registrarAt ? `Walk to the registrar at the ${arrival.registrarAt}` : 'Follow the stone road to the West Gate', done: !!f?.nation_arrival_registered },
      { text: 'Sign in with the registrar and take your pouch', done: !!f?.arrival_grant_paid },
    ] },
    { title: 'The meal and the search', steps: [
      { text: arrival.registrarAt ? 'Ride the post coach to Sindr, then find the stall with a bowl above it and buy a meal' : 'Find the stall with a bowl above it and buy a meal', done: !!f?.meal_purchased },
      { text: 'Sit and eat', done: !!f?.meal_eaten },
      { text: 'Talk with Neri', done: !!f?.neri_met },
      { text: 'Help Neri look for Tarin on the east road', done: !!f?.neri_search_accepted },
      { text: 'Survive the ambush', done: !!f?.ambush_survived },
      { text: 'Search what the robbers dropped', done: !!f?.arena_ticket_collected },
      { text: 'Look at the invitation, then talk with Neri', done: !!f?.mission_1a_complete },
    ] },
    { title: 'The invitation', steps: [
      { text: "Go to the Master's Hall, up the Rise", done: !!f?.hall_briefed },
      { text: "Spar with Kellan's disciples", done: !!f?.spar_completed },
      { text: 'Show Kellan the invitation', done: !!f?.invitation_identified },
    ] },
    { title: 'The road to Chromara', steps: [
      { text: 'Ask Kellan where the Arena is', done: !!f?.chromara_lead },
      { text: "Go to the coach inside Sindr's East Gate", done: !!f?.hunters_survived },
      { text: 'Ride the coach to Chromara', done: !!f?.reached_chromara },
      { text: 'Hear the Edict on the plaza', done: !!f?.edict_heard },
      { text: 'Show the invitation at the Arena', done: !!f?.arena_registered },
      { text: "Ask to read the Arena's book", done: !!f?.tarin_trace },
    ] },
  ];
  let current = false;
  return missions.map(mission => {
    const finished = mission.steps.every(step => step.done);
    const status: JournalMission['status'] = finished ? 'done' : current ? 'ahead' : 'current';
    if (!finished) current = true;
    return { ...mission, status };
  });
}

/** The mission under way and its next step, for the tracker; null once every mission is done. */
export function currentObjective(journal: JournalMission[]): { title: string; step: string } | null {
  const mission = journal.find(m => m.status === 'current');
  const step = mission?.steps.find(s => !s.done);
  return mission && step ? { title: mission.title, step: step.text } : null;
}
