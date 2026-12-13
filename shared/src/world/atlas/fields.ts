import { FIELD_PLAN } from './field-plan.js';

/**
 * The farmed fields round the open world's hamlets: worked out in atlas/hamlet-fields.ts (from the hamlets, which take
 * a second or more) and written down in atlas/field-plan.ts, so the ground's paint, the country's growth and the built
 * walls and rows all read the same plain list without working the hamlets out.
 *
 * A field is a rectangle `w` across (its local x) and `d` deep (its local z), turned by `yaw` like every built
 * piece: local (u, v) stands at (x + u·cos yaw + v·sin yaw, z − u·sin yaw + v·cos yaw). Its local +z looks toward
 * its hamlet and the road, and its gate is on that side.
 */

/** What a field grows: the delta's flooded rice, grain, root rows, TERRA's vines, AURA's walled grazing, IGNIS's ash beds. */
export type FieldCrop = 'paddy' | 'grain' | 'roots' | 'vines' | 'pasture' | 'ash';
export type FieldLand = 'AQUES' | 'TERRA' | 'AURA' | 'IGNIS';
export interface HamletField { id: string; hamlet: string; land: FieldLand; crop: FieldCrop; x: number; z: number; yaw: number; w: number; d: number; seed: number }

/** A point in a field's own frame. */
export function fieldLocal(f: HamletField, x: number, z: number): { u: number; v: number } {
  const c = Math.cos(f.yaw), s = Math.sin(f.yaw), dx = x - f.x, dz = z - f.z;
  return { u: dx * c - dz * s, v: dx * s + dz * c };
}

/** A point of a field's own frame in world metres. */
export function fieldWorld(f: HamletField, u: number, v: number): { x: number; z: number } {
  const c = Math.cos(f.yaw), s = Math.sin(f.yaw);
  return { x: f.x + u * c + v * s, z: f.z - u * s + v * c };
}

const INDEX_CELL = 64;
let index: Map<string, HamletField[]> | null = null;

function fieldIndex(): Map<string, HamletField[]> {
  if (index) return index;
  index = new Map();
  for (const f of FIELD_PLAN) {
    const reach = Math.hypot(f.w, f.d) / 2 + 4;
    for (let a = Math.floor((f.x - reach) / INDEX_CELL); a <= Math.floor((f.x + reach) / INDEX_CELL); a++)
      for (let b = Math.floor((f.z - reach) / INDEX_CELL); b <= Math.floor((f.z + reach) / INDEX_CELL); b++) {
        const key = `${a}:${b}`;
        let list = index.get(key);
        if (!list) index.set(key, list = []);
        list.push(f);
      }
  }
  return index;
}

/** The field a point stands in, with `margin` metres round it counted in; null outside every field. */
export function fieldAt(x: number, z: number, margin = 0): HamletField | null {
  const list = fieldIndex().get(`${Math.floor(x / INDEX_CELL)}:${Math.floor(z / INDEX_CELL)}`);
  if (!list) return null;
  for (const f of list) {
    const { u, v } = fieldLocal(f, x, z);
    if (Math.abs(u) <= f.w / 2 + margin && Math.abs(v) <= f.d / 2 + margin) return f;
  }
  return null;
}

/** The fields whose middle lies in a square. */
export function fieldsIn(x0: number, z0: number, x1: number, z1: number): HamletField[] {
  return FIELD_PLAN.filter(f => f.x >= x0 && f.x < x1 && f.z >= z0 && f.z < z1);
}

/** Each crop's colour on the ground and the map; each land's grain a little its own. */
const CROP_COLOUR: Record<FieldCrop, number> = {
  paddy: 0x6f9a5c, grain: 0xc8b468, roots: 0x6f6644, vines: 0x95784e, pasture: 0x88a25c, ash: 0x564e46,
};
const GRAIN: Record<FieldLand, number> = { AQUES: 0xbfb46a, TERRA: 0xd2ac5c, AURA: 0xc4b882, IGNIS: 0xb8a060 };

/** The colour a field paints the ground: its crop, a little lighter or darker field by field. */
export function fieldColour(f: HamletField): [number, number, number] {
  const hex = f.crop === 'grain' ? GRAIN[f.land] : CROP_COLOUR[f.crop];
  const k = 0.9 + ((f.seed % 1000) / 1000) * 0.18;
  return [((hex >> 16) & 255) * k, ((hex >> 8) & 255) * k, (hex & 255) * k];
}
