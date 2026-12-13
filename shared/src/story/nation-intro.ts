import type { Element } from '../combat/types.js';
import dialogue from '../../dialogue.json' with { type: 'json' };
import { IGNIS_MISSION } from './missions.js';
import { HOME_TOWNS, homeRegistrar, type HomeNation } from '../world/home/hometowns.js';

/**
 * A newcomer's first mission ends at the Lord's registrar: at Sindr's West Gate for IGNIS, at the home town's east
 * arch for AQUES, TERRA and AURA. How close a traveller must come, metres.
 */
const REGISTRAR_REACH = 2.5;

/** The registrar's desk at Sindr's West Gate, the end of every nation's first mission. */
const SINDR_GATE_MISSION = (id: string, from: string): NationFirstMission => ({
  id,
  title: 'Sign in at Sindr',
  description: `The post coach from ${from} sets you down inside Sindr's East Gate. Walk the town to the registrar's desk by the West Gate.`,
  objective: 'Reach the West Gate of Sindr',
  target: { x: IGNIS_MISSION.gate.x, y: IGNIS_MISSION.gate.y, z: IGNIS_MISSION.gate.z, radius: REGISTRAR_REACH, name: 'West Gate', locationName: 'West Gate of Sindr' },
  rewardChroma: 0,
});

/** The first walk in a home town: up the street to the registrar's desk before its east arch, to sign in. */
function homeWalk(nation: HomeNation, id: string, title: string, description: string): NationFirstMission {
  const town = HOME_TOWNS[nation];
  const { gate } = homeRegistrar(town);
  return {
    id, title, description,
    objective: `Sign in with the registrar at the ${town.archName}`,
    target: { x: gate.x, y: gate.y, z: gate.z, radius: REGISTRAR_REACH, name: `Registrar at the ${town.archName}`, locationName: town.name },
    rewardChroma: 0,
  };
}

export interface NationMasterConfig {
  id: string;
  name: string;
  title: string;
  greetingBark: string;
  look: string;
  /** The sex the master's body is built as, which is also the voice they speak in. */
  sex: 'male' | 'female';
  /** Where the master keeps their post in the nation's town after the intro, town metres; none where the town is not built. */
  post?: { x: number; z: number; facing: number };
}

export interface NationFirstMission {
  id: string;
  title: string;
  description: string;
  objective: string;
  target: {
    x: number;
    y: number;
    z: number;
    radius: number;
    name: string;
    locationName: string;
  };
  rewardChroma: number;
}

export interface NationIntroDialogue {
  greeting: string;
  loreTeaser: string;
  stepFooting: string;
  stepSprintJump: string;
  weaponHandoff: string;
  stepAttacks: string;
  stepDefense: string;
  shaperRole: string;
  hushRole: string;
  missionBrief: string;
}

export interface NationIntroConfig {
  nation: Element;
  zoneName: string;
  arrivalLandmark: string;
  master: NationMasterConfig;
  starterWeapon: 'sword' | 'staff';
  dialogue: NationIntroDialogue;
  /** What the master says once each training step is done, in step order, before the next instruction. */
  stepHeard: readonly string[];
  /** The walk to Sindr's West Gate and its registrar: IGNIS's first mission, and anyone's who trains in Sindr. */
  firstMission: NationFirstMission;
  /**
   * For a nation with its own home town: the first walk there, from the arrival up the street to the registrar's desk
   * before the east arch, where the newcomer signs in with the Lord; the post coach to Sindr waits beyond. Town metres
   * of the home town.
   */
  homeMission?: NationFirstMission;
}

/** Where each intro line sits in the master's block of dialogue.json, which holds every spoken line and its recording. */
const INTRO_SITUATION: Record<keyof NationIntroDialogue, string> = {
  greeting: 'intro_greeting', loreTeaser: 'intro_lore', stepFooting: 'intro_footing', stepSprintJump: 'intro_sprint_jump',
  weaponHandoff: 'intro_weapon', stepAttacks: 'intro_attacks', stepDefense: 'intro_defense', shaperRole: 'intro_shaper',
  hushRole: 'intro_hush', missionBrief: 'intro_mission',
};

/** A master's intro lines from their block of dialogue.json; the master id is their dialogue group. */
function introLines(masterId: string): NationIntroDialogue {
  const block = (dialogue as unknown as Record<string, Record<string, unknown>>)[masterId];
  const out = {} as NationIntroDialogue;
  for (const [key, situation] of Object.entries(INTRO_SITUATION) as [keyof NationIntroDialogue, string][]) {
    const lines = block?.[situation];
    if (!Array.isArray(lines) || typeof lines[0] !== 'string') throw new Error(`dialogue.json has no ${masterId}.${situation}`);
    out[key] = lines[0];
  }
  return out;
}

/** Training steps in the order the intro teaches them: footing, sprint and jump, weapon, attacks, defence. */
export const TRAINING_STEPS = 5;

/** A master's acknowledgements, one for each training step (intro_heard in their block of dialogue.json). */
function heardLines(masterId: string): string[] {
  const lines = (dialogue as unknown as Record<string, Record<string, unknown>>)[masterId]?.intro_heard;
  if (!Array.isArray(lines) || lines.length !== TRAINING_STEPS || lines.some(line => typeof line !== 'string')) {
    throw new Error(`dialogue.json ${masterId}.intro_heard needs ${TRAINING_STEPS} lines, one per training step`);
  }
  return lines as string[];
}

export const NATION_INTROS: Record<Element, NationIntroConfig> = {
  IGNIS: {
    nation: 'IGNIS',
    zoneName: 'Sindr',
    arrivalLandmark: 'Shrine of Embers',
    master: {
      id: 'master_ignis',
      sex: 'male',
      name: 'Master Brandr',
      title: 'Master of IGNIS',
      greetingBark: 'Easy. On your feet.',
      look: 'master-ignis',
      post: { x: 11, z: 3.5, facing: Math.PI },
    },
    starterWeapon: 'sword',
    dialogue: introLines('master_ignis'),
    stepHeard: heardLines('master_ignis'),
    firstMission: {
      id: 'first_mission_ignis_gate',
      title: 'First Steps to Sindr',
      description: 'Journey down the paved road from the Shrine of Embers to the West Gate of Sindr.',
      objective: 'Reach the West Gate of Sindr',
      target: {
        x: IGNIS_MISSION.gate.x,
        y: IGNIS_MISSION.gate.y,
        z: IGNIS_MISSION.gate.z,
        radius: REGISTRAR_REACH,
        name: 'West Gate',
        locationName: 'West Gate of Sindr',
      },
      rewardChroma: 0,
    },
  },

  AQUES: {
    nation: 'AQUES',
    zoneName: 'Varda Basin',
    arrivalLandmark: 'Tidal Pier',
    master: {
      id: 'master_aques',
      sex: 'male',
      name: 'Master Lynne',
      title: 'Master of AQUES',
      greetingBark: 'Breathe. The current has settled.',
      look: 'master-aques',
    },
    starterWeapon: 'sword',
    dialogue: introLines('master_aques'),
    stepHeard: heardLines('master_aques'),
    firstMission: SINDR_GATE_MISSION('first_mission_aques_sindr', 'Varda'),
    homeMission: homeWalk('AQUES', 'first_mission_aques_arch', 'First Steps in Varda', "Follow the canal path to the Harbor Arch of Varda. The Lord's registrar keeps a desk before it, and the post coach to Sindr waits beyond."),
  },

  TERRA: {
    nation: 'TERRA',
    zoneName: 'Halda Crag',
    arrivalLandmark: 'Basalt Altar',
    master: {
      id: 'master_terra',
      sex: 'male',
      name: 'Master Orik',
      title: 'Master of TERRA',
      greetingBark: 'Firm ground under you now.',
      look: 'master-terra',
    },
    starterWeapon: 'sword',
    dialogue: introLines('master_terra'),
    stepHeard: heardLines('master_terra'),
    firstMission: SINDR_GATE_MISSION('first_mission_terra_sindr', 'Halda'),
    homeMission: homeWalk('TERRA', 'first_mission_terra_bastion', 'Ascent to the Bastion', "Climb the approach to the High Bastion Gate. The Lord's registrar keeps a desk before it, and the post coach to Sindr waits beyond."),
  },

  AURA: {
    nation: 'AURA',
    zoneName: 'Naust Spires',
    arrivalLandmark: 'Wind Terrace',
    master: {
      id: 'master_aura',
      sex: 'male',
      name: 'Master Zephyr',
      title: 'Master of AURA',
      greetingBark: 'Stand tall. The gale has passed.',
      look: 'master-aura',
    },
    starterWeapon: 'staff',
    dialogue: introLines('master_aura'),
    stepHeard: heardLines('master_aura'),
    firstMission: SINDR_GATE_MISSION('first_mission_aura_sindr', 'Naust'),
    homeMission: homeWalk('AURA', 'first_mission_aura_arch', 'Span of the Spires', "Cross the high terrace path to the Sky Arch. The Lord's registrar keeps a desk before it, and the post coach to Sindr waits beyond."),
  },
};

export function getNationIntroConfig(nation: Element | string): NationIntroConfig {
  const key = (nation.toUpperCase() in NATION_INTROS) ? (nation.toUpperCase() as Element) : 'IGNIS';
  return NATION_INTROS[key];
}
