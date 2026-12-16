/** Robber clips and timings, written by scripts/robber-timings.ts from the model files; do not edit by hand. */
import type { ClipLength, KindTiming } from './robber-timing.js';

/** The model files read, in client/public/assets/characters, each with its fingerprint and the clips taken from it. */
export const ROBBER_MODELS: ReadonlyArray<{ readonly file: string; readonly sha256: string; readonly clips: readonly string[] }> = [
  {
    "file": "hero.glb",
    "sha256": "73dce114b176241ebb12d7b165f1bb2dae3c0d20be4abad9e9f99fe7c66e8dde",
    "clips": [
      "death",
      "hit",
      "run",
      "cast",
      "idle",
      "walk"
    ]
  },
  {
    "file": "combat.glb",
    "sha256": "ac107c44e90f4e815d5bad6e96efa30a8b830ed6c63440515675aa9c07a4b1b7",
    "clips": [
      "knockback",
      "block",
      "dash_strike",
      "ground_pound",
      "heavy_1",
      "heavy_2",
      "light_1",
      "light_2",
      "light_3",
      "uppercut"
    ]
  },
  {
    "file": "unarmed_a.glb",
    "sha256": "cb9c27cc3af598a8bc64d86e97d6f5e2b9855d4e6bb7b0b7bcd5cc8033534bbd",
    "clips": [
      "punch_cross",
      "punch_jab",
      "cast_shoot"
    ]
  },
  {
    "file": "unarmed_b.glb",
    "sha256": "938210231a32e715156fa48a07e0dd586e26a3296350bf167a159f123de87925",
    "clips": [
      "punch_combo",
      "punch_hook",
      "knee",
      "punch_uppercut",
      "throw"
    ]
  },
  {
    "file": "mixamo.glb",
    "sha256": "b287db8a8cf56d5ca53bf828bcf0061205754bbdc52c654d2e6ca271d297bccf",
    "clips": [
      "death_flying",
      "standing",
      "standing_full",
      "hit_react"
    ]
  },
  {
    "file": "townsfolk_mixamo.glb",
    "sha256": "00687e8ce17bdb18be6c40f4a81d2226cc7679df4a0056b5b3f8e855ccb352e4",
    "clips": [
      "challenge_idle"
    ]
  },
  {
    "file": "reactions.glb",
    "sha256": "59c8b57483ef0a73403d689d1bf6438925fa9560c8bf94fe78c17bbc170b382c",
    "clips": [
      "react_head_l",
      "react_head_r",
      "react_head_f",
      "react_body_l",
      "react_body_r",
      "react_body_f",
      "react_legs",
      "react_mid_l",
      "react_mid_r",
      "react_mid_f",
      "react_heavy_l",
      "react_heavy_r",
      "react_heavy_f",
      "react_knockdown",
      "react_getup"
    ]
  }
];

/** Every clip a robber can play, with the file it is played from and its length in seconds. */
export const ROBBER_CLIPS: Readonly<Record<string, ClipLength>> = {
  "block": {
    "file": "combat.glb",
    "seconds": 1.2333
  },
  "cast": {
    "file": "hero.glb",
    "seconds": 0.5
  },
  "cast_shoot": {
    "file": "unarmed_a.glb",
    "seconds": 0.5
  },
  "challenge_idle": {
    "file": "townsfolk_mixamo.glb",
    "seconds": 11.4333
  },
  "dash_strike": {
    "file": "combat.glb",
    "seconds": 1.5667
  },
  "death": {
    "file": "hero.glb",
    "seconds": 2.4
  },
  "death_flying": {
    "file": "mixamo.glb",
    "seconds": 3.0333
  },
  "ground_pound": {
    "file": "combat.glb",
    "seconds": 1.1667
  },
  "heavy_1": {
    "file": "combat.glb",
    "seconds": 0.7333
  },
  "heavy_2": {
    "file": "combat.glb",
    "seconds": 0.5
  },
  "hit": {
    "file": "hero.glb",
    "seconds": 0.3333
  },
  "hit_react": {
    "file": "mixamo.glb",
    "seconds": 1.8333
  },
  "idle": {
    "file": "hero.glb",
    "seconds": 1.6667
  },
  "knee": {
    "file": "unarmed_b.glb",
    "seconds": 0.8667
  },
  "knockback": {
    "file": "combat.glb",
    "seconds": 0.8333
  },
  "light_1": {
    "file": "combat.glb",
    "seconds": 0.3667
  },
  "light_2": {
    "file": "combat.glb",
    "seconds": 0.4333
  },
  "light_3": {
    "file": "combat.glb",
    "seconds": 0.8667
  },
  "punch_combo": {
    "file": "unarmed_b.glb",
    "seconds": 2.2667
  },
  "punch_cross": {
    "file": "unarmed_a.glb",
    "seconds": 1
  },
  "punch_hook": {
    "file": "unarmed_b.glb",
    "seconds": 0.4667
  },
  "punch_jab": {
    "file": "unarmed_a.glb",
    "seconds": 0.8667
  },
  "punch_uppercut": {
    "file": "unarmed_b.glb",
    "seconds": 1.0667
  },
  "react_body_f": {
    "file": "reactions.glb",
    "seconds": 1.2
  },
  "react_body_l": {
    "file": "reactions.glb",
    "seconds": 1.2
  },
  "react_body_r": {
    "file": "reactions.glb",
    "seconds": 1
  },
  "react_getup": {
    "file": "reactions.glb",
    "seconds": 3.2
  },
  "react_head_f": {
    "file": "reactions.glb",
    "seconds": 1.0667
  },
  "react_head_l": {
    "file": "reactions.glb",
    "seconds": 0.9333
  },
  "react_head_r": {
    "file": "reactions.glb",
    "seconds": 1.0667
  },
  "react_heavy_f": {
    "file": "reactions.glb",
    "seconds": 1.3667
  },
  "react_heavy_l": {
    "file": "reactions.glb",
    "seconds": 1.5667
  },
  "react_heavy_r": {
    "file": "reactions.glb",
    "seconds": 1.5667
  },
  "react_knockdown": {
    "file": "reactions.glb",
    "seconds": 2.1333
  },
  "react_legs": {
    "file": "reactions.glb",
    "seconds": 1.2
  },
  "react_mid_f": {
    "file": "reactions.glb",
    "seconds": 1.2333
  },
  "react_mid_l": {
    "file": "reactions.glb",
    "seconds": 1.1667
  },
  "react_mid_r": {
    "file": "reactions.glb",
    "seconds": 1.1667
  },
  "run": {
    "file": "hero.glb",
    "seconds": 0.9333
  },
  "standing": {
    "file": "mixamo.glb",
    "seconds": 3.6
  },
  "standing_full": {
    "file": "mixamo.glb",
    "seconds": 11.4
  },
  "throw": {
    "file": "unarmed_b.glb",
    "seconds": 1.3333
  },
  "uppercut": {
    "file": "combat.glb",
    "seconds": 0.7
  },
  "walk": {
    "file": "hero.glb",
    "seconds": 1.3333
  }
};

/** Each person kind's swings and cast as played (see robber-timing.ts for the rule). */
export const ROBBER_TIMINGS: Readonly<Record<string, KindTiming>> = {
  "brawler": {
    "swings": [
      {
        "clip": "punch_jab",
        "speed": 1.15,
        "seconds": 0.7537,
        "trackUntil": 0.2261,
        "glowUntil": 0.4145,
        "landsAt": 0.3391,
        "recoveredAt": 0.7537
      },
      {
        "clip": "punch_cross",
        "speed": 1.15,
        "seconds": 0.8696,
        "trackUntil": 0.2609,
        "glowUntil": 0.4783,
        "landsAt": 0.3913,
        "recoveredAt": 0.8696
      },
      {
        "clip": "punch_hook",
        "speed": 1.15,
        "seconds": 0.4058,
        "trackUntil": 0.1217,
        "glowUntil": 0.2232,
        "landsAt": 0.1826,
        "recoveredAt": 0.4058
      },
      {
        "clip": "knee",
        "speed": 1.15,
        "seconds": 0.7537,
        "trackUntil": 0.2261,
        "glowUntil": 0.4145,
        "landsAt": 0.3391,
        "recoveredAt": 0.7537
      }
    ],
    "cooldown": 1.3,
    "feintSeconds": 0.6
  },
  "armed": {
    "swings": [
      {
        "clip": "light_1",
        "speed": 1.05,
        "seconds": 0.3492,
        "trackUntil": 0.1048,
        "glowUntil": 0.1921,
        "landsAt": 0.1572,
        "recoveredAt": 0.3492
      },
      {
        "clip": "light_2",
        "speed": 1.05,
        "seconds": 0.4127,
        "trackUntil": 0.1238,
        "glowUntil": 0.227,
        "landsAt": 0.1857,
        "recoveredAt": 0.4127
      },
      {
        "clip": "heavy_1",
        "speed": 1.05,
        "seconds": 0.6984,
        "trackUntil": 0.2095,
        "glowUntil": 0.3841,
        "landsAt": 0.3143,
        "recoveredAt": 0.6984
      }
    ],
    "cooldown": 1.6,
    "feintSeconds": 0.6
  },
  "bender": {
    "swings": [
      {
        "clip": "punch_jab",
        "speed": 1.15,
        "seconds": 0.7537,
        "trackUntil": 0.2261,
        "glowUntil": 0.4145,
        "landsAt": 0.3391,
        "recoveredAt": 0.7537
      },
      {
        "clip": "punch_cross",
        "speed": 1.15,
        "seconds": 0.8696,
        "trackUntil": 0.2609,
        "glowUntil": 0.4783,
        "landsAt": 0.3913,
        "recoveredAt": 0.8696
      }
    ],
    "cast": {
      "clip": "cast_shoot",
      "speed": 1,
      "seconds": 0.5,
      "trackUntil": 0.25,
      "glowUntil": 0.275,
      "landsAt": 0.25,
      "recoveredAt": 0.5
    },
    "castCooldown": 3.2,
    "cooldown": 1.4,
    "feintSeconds": 0.6
  },
  "robber": {
    "swings": [
      {
        "clip": "light_1",
        "speed": 1.15,
        "seconds": 0.3189,
        "trackUntil": 0.0957,
        "glowUntil": 0.1754,
        "landsAt": 0.1339,
        "recoveredAt": 0.3189
      },
      {
        "clip": "light_2",
        "speed": 1.15,
        "seconds": 0.3768,
        "trackUntil": 0.113,
        "glowUntil": 0.2072,
        "landsAt": 0.1582,
        "recoveredAt": 0.3768
      },
      {
        "clip": "punch_jab",
        "speed": 1.15,
        "seconds": 0.7537,
        "trackUntil": 0.2261,
        "glowUntil": 0.4145,
        "landsAt": 0.3165,
        "recoveredAt": 0.7537
      }
    ],
    "cooldown": 1.4,
    "feintSeconds": 0.6
  },
  "deserter": {
    "swings": [
      {
        "clip": "light_1",
        "speed": 1.1,
        "seconds": 0.3334,
        "trackUntil": 0.1,
        "glowUntil": 0.1834,
        "landsAt": 0.15,
        "recoveredAt": 0.3334
      },
      {
        "clip": "light_2",
        "speed": 1.1,
        "seconds": 0.3939,
        "trackUntil": 0.1182,
        "glowUntil": 0.2167,
        "landsAt": 0.1773,
        "recoveredAt": 0.3939
      },
      {
        "clip": "heavy_1",
        "speed": 1.1,
        "seconds": 0.6666,
        "trackUntil": 0.2,
        "glowUntil": 0.3666,
        "landsAt": 0.3,
        "recoveredAt": 0.6666
      }
    ],
    "cooldown": 1.5,
    "feintSeconds": 0.6
  }
};
