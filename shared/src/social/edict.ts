import { speaksBanished } from '../story/banished.js';

/**
 * The Edict of Unnaming as it is kept in the Lord's capital. In Chromara the Sentries hear every word: a banished
 * name spoken aloud costs a fine paid to the treasury, and a speaker who cannot pay takes a red flag instead.
 * Elsewhere the word is struck from the record and the speaker is warned.
 */

/** CHROMA levied for each banished name spoken in Chromara. */
export const EDICT_SPEECH_FINE = 10;

/** Zones where speech is fined, not just struck out. */
export const EDICT_FINED_ZONES: readonly string[] = ['chromara'];

const WORD = /[\p{L}\p{N}][\p{L}\p{N}'_.*-]*/gu;

/** The line with every banished word struck out, for everyone else to read. */
export function redactBanished(text: string): string {
  const struck = text.replace(WORD, (w) => (speaksBanished(w) ? '[REDACTED BY EDICT]' : w));
  // A name spelled out across spaces hides from a word at a time: then the whole line goes.
  return speaksBanished(struck) ? '[REDACTED BY EDICT]' : struck;
}

export interface EdictRuling {
  violation: boolean;
  /** What the room shows. */
  text: string;
  /** CHROMA owed to the treasury: zero outside the capital. */
  fine: number;
}

/** What the Edict makes of a line spoken in `zone`. */
export function edictRuling(zone: string, text: string): EdictRuling {
  if (!speaksBanished(text)) return { violation: false, text, fine: 0 };
  return { violation: true, text: redactBanished(text), fine: EDICT_FINED_ZONES.includes(zone) ? EDICT_SPEECH_FINE : 0 };
}
