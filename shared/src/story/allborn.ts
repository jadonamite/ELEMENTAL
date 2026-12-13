import type { HomeZone } from '../world/home/hometowns.js';

/**
 * The Allborn's trail (LORE 1, 8, 14): carvings, plaques and scratched records about the Allborn across Sindr,
 * Chromara and the other nations' home towns (Varda, Halda, Naust). Each one is sure of itself, and no two describe
 * the same person; the hope that kills. Read them all and the sealed statue in Chromara answers with what they add up
 * to. Nothing is paid for them; they are the campaign's spine, so the server keeps which each player has read.
 */
export interface AllbornRecord {
  id: string;
  /** The town the record is in, and where in that town's own metres; it faces `facing` (0 looks along +z). */
  town: 'sindr' | 'chromara' | HomeZone;
  x: number; y: number; z: number; facing: number;
  /** What it is, as the context key names it. */
  kind: 'carving' | 'plaque' | 'scratching';
  title: string;
  text: string;
  /** What this record says the Allborn was, in a few words, for the statue's tally. */
  claims: string;
}

export const ALLBORN_RECORDS: readonly AllbornRecord[] = [
  {
    id: 'sindr_shrine', town: 'sindr', x: -6, y: 0, z: 6, facing: Math.PI, kind: 'carving',
    title: 'Under the Shrine of Embers',
    text: 'Here the Allborn first lit the flame of IGNIS and taught the first master. A woman of the high slopes, tall, her hair white as ash. She left north, toward the capital, and did not come back.',
    claims: 'a tall woman of the IGNIS slopes',
  },
  {
    id: 'sindr_market', town: 'sindr', x: 146, y: 0, z: 6.2, facing: Math.PI, kind: 'carving',
    title: 'The market stone',
    text: 'Cut by a stallholder, the letters filled with soot: the Allborn never set foot in Sindr. They came up from the sea, from AQUES, and passed through the market once, buying nothing.',
    claims: 'a traveller from AQUES, by the sea',
  },
  {
    id: 'sindr_masters_hall', town: 'sindr', x: 120, y: 11, z: -106, facing: Math.PI, kind: 'plaque',
    title: "Beside the Masters' Hall",
    text: "Master Brandr's account, as his own master told it: the Allborn trained in this very hall. A man broad as a forge door, who never spoke a word, and bent all four elements in one breath.",
    claims: 'a silent man, broad as a forge door',
  },
  {
    id: 'chromara_arch', town: 'chromara', x: -62.6, y: 0, z: -6.6, facing: Math.PI / 2, kind: 'plaque',
    title: 'Under the West Arch',
    text: 'By the Allborn\'s leave the four nations keep the peace of Chromara. The plaque is newer than the arch it hangs on, and the Lord\'s seal is pressed into its corner.',
    claims: 'a peacemaker the Lord speaks for',
  },
  {
    id: 'chromara_treasury', town: 'chromara', x: -9, y: 0, z: -36, facing: 0, kind: 'plaque',
    title: 'On the Treasury steps',
    text: 'In bronze: the Lord holds in trust what the Allborn left behind. No list follows, and the Sentries move along anyone who reads it twice.',
    claims: 'someone who left something the Lord keeps',
  },
  {
    id: 'chromara_arena', town: 'chromara', x: 82, y: 0, z: -22, facing: Math.PI, kind: 'scratching',
    title: 'Scratched into the Arena wall',
    text: 'By an old fighter, low down where the Sentries do not look: I fought beside the Allborn. They bent no element at all. They were Hush, and they won with a blade they forged themselves.',
    claims: 'a Hush who bent nothing',
  },
  {
    id: 'chromara_lantern_lane', town: 'chromara', x: 16, y: 0, z: 44, facing: -Math.PI / 2, kind: 'scratching',
    title: 'In Lantern Lane',
    text: 'Half scrubbed off the wall: the Allborn walked into the sealed statue and closed it behind them. Ask who holds the key. Below it, in another hand: nobody does.',
    claims: 'someone sealed inside the statue',
  },
  {
    id: 'varda_square', town: 'varda', x: -17.7, y: 0, z: -16.7, facing: 1.37, kind: 'carving',
    title: 'The tide stone in Varda square',
    text: 'Cut deep, and scrubbed clean every spring by the canal folk: the Allborn was born in a boat on the delta and never once slept on dry land. A girl with webbed hands, who could hold her breath from one tide to the next.',
    claims: 'a girl of the delta boats',
  },
  {
    id: 'halda_forum', town: 'halda', x: -13.7, y: 0, z: -2.7, facing: 1.37, kind: 'plaque',
    title: 'At the edge of the Forum',
    text: "Set up by the masons of Halda: the Allborn was one of us, the mason who cut the first stones of Chromara and lies buried under them. The plate is scored round its edges where the Lord's Sentries have tried to prise it off.",
    claims: 'a Halda mason buried under Chromara',
  },
  {
    id: 'naust_gull_court', town: 'naust', x: 13.9, y: 0, z: -5.7, facing: -1.18, kind: 'scratching',
    title: 'Scratched by the Gull Court',
    text: 'Low on the stone, in a child\'s hand: there was never one Allborn. It was four kite-flyers from the heights, taking turns behind one mask. Under it, in another hand: five.',
    claims: 'kite-flyers taking turns behind one mask',
  },
];

const COUNT_WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
const countWord = (n: number): string => COUNT_WORDS[n] ?? String(n);

/** The sealed statue in Chromara, where the trail ends. */
export const ALLBORN_STATUE = { town: 'chromara' as const, x: 0, z: 48, reach: 6 };

export const allbornRecord = (id: string): AllbornRecord | undefined => ALLBORN_RECORDS.find((r) => r.id === id);

/** What the statue says to one who has read `found` of the records. */
export function statueLine(found: ReadonlySet<string>): { done: boolean; text: string } {
  const read = ALLBORN_RECORDS.filter((r) => found.has(r.id));
  if (read.length < ALLBORN_RECORDS.length) {
    const left = ALLBORN_RECORDS.length - read.length;
    return {
      done: false,
      text: read.length === 0
        ? 'The seal is cold under your hand. People across Sindr, Chromara and the home towns of the other nations have left records of the Allborn; you have read none of them yet.'
        : `The seal is cold under your hand. You have read ${read.length} of the records of the Allborn; ${left} more are out there, in Sindr, Chromara and the home towns of the other nations.`,
    };
  }
  return {
    done: true,
    text: `You lay your hand on the seal and go over what you have read. ${read.map((r) => r.claims).join('; ')}. ${countWord(read.length)} records, ${countWord(read.length).toLowerCase()} different people, every one of them certain. The seal stays shut.`,
  };
}
