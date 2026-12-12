import type { MeshStandardMaterial } from 'three';

export interface HoundLook {
  cracks: number;
  eyes: number;
  nape: number;
  /** Multiplies the hide's colour, per channel. */
  hide: [number, number, number];
}

/** The beasts of each nation's wild lands take the same hound's shape, in the colour of the power that fills them. */
export const HOUND_LOOKS: Record<'IGNIS' | 'AQUES' | 'TERRA' | 'AURA', HoundLook> = {
  IGNIS: { cracks: 0xff5500, eyes: 0xffaa00, nape: 0xff2a00, hide: [1, 1, 1] },
  AQUES: { cracks: 0x22d0ff, eyes: 0x9ff6ff, nape: 0x0088ff, hide: [0.55, 0.7, 0.8] },
  TERRA: { cracks: 0xffb040, eyes: 0xffe080, nape: 0xe07818, hide: [1, 0.8, 0.55] },
  AURA: { cracks: 0xe8f4ff, eyes: 0xffffff, nape: 0xa0c8ff, hide: [1.25, 1.25, 1.3] },
};

/** Paints one of the hound's (cloned) materials in a nation's look: its cracks, eyes and nape glow that power's colour, its hide takes the tint. */
export function applyHoundLook(mat: MeshStandardMaterial, look: HoundLook, tintHide = true): void {
  if (mat.name.includes('Cracks') || mat.name.includes('EmberCracks')) {
    mat.emissive.setHex(look.cracks);
    mat.emissiveIntensity = 4.5;
  } else if (mat.name.includes('Eyes')) {
    mat.emissive.setHex(look.eyes);
    mat.emissiveIntensity = 5.5;
  } else if (mat.name.includes('Nape')) {
    mat.emissive.setHex(look.nape);
    mat.emissiveIntensity = 3.5;
  } else if (tintHide) {
    mat.color.setRGB(mat.color.r * look.hide[0], mat.color.g * look.hide[1], mat.color.b * look.hide[2]);
  }
}
