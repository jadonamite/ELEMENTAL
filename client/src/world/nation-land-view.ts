import { BufferAttribute, BufferGeometry, DataTexture, Group, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshStandardMaterial,
  PlaneGeometry, RGBAFormat, SRGBColorSpace, UnsignedByteType, Vector4, type Material } from 'three';
import { fbm, landGround, type LandGround, type NationLand } from '../../../shared/src/world/home/nation-lands.js';
import type { HomeTown } from '../../../shared/src/world/home/hometowns.js';
import { slopeBlend, type Field } from './landscape.js';
import type { LandMap } from './land-map.js';
import { tileGeometry } from './terrain-grid.js';

/**
 * A nation's land as the walled-town scene draws it: the ground in chunks under a colour map baked from the shared
 * height grid (so the mesh, the physics and every check agree), the still water of the delta, and the roads laid
 * along their graded profiles. What stands on the land (bridges, settlements, waystones, people) is raised into the
 * town's builder by nation-land-build.ts.
 */

/** Ground colours per nation, by what the ground is: low and wet, open, high, worn. */
interface Palette { low: number; open: number; open2: number; high: number; worn: number; bed: number; road: number }
const PALETTES: Record<NationLand['nation'], Palette> = {
  // The delta: wet mud by the water, green-grey water meadows, reed beds; causeways of trodden earth.
  AQUES: { low: 0x5d5a46, open: 0x6b7f4a, open2: 0x87945c, high: 0x7c8a5a, worn: 0x8a7c62, bed: 0x3f4438, road: 0x9a8a6a },
  // The canyon: ochre dust and sandstone, darker rust on the high mesas.
  TERRA: { low: 0xa27448, open: 0xb88454, open2: 0xc89a62, high: 0x8e5a36, worn: 0xb09272, bed: 0x7a5a3e, road: 0xc4a47c },
  // The heights: thin pale grass on limestone, chalk on the tops.
  AURA: { low: 0x8e9478, open: 0xa4ac88, open2: 0xbab89c, high: 0xd6d2c6, worn: 0xc2b8a4, bed: 0x7c7e6c, road: 0xd0c6b0 },
};

const rgb = (hex: number): [number, number, number] => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
const mix3 = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] =>
  [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

/** The ground's colour at every grid point, as the land map the slope blend reads. */
export function landColours(land: NationLand, g: LandGround = landGround(land)): Uint8Array {
  const p = PALETTES[land.nation];
  const low = rgb(p.low), open = rgb(p.open), open2 = rgb(p.open2), high = rgb(p.high), worn = rgb(p.worn), bed = rgb(p.bed), road = rgb(p.road);
  const { nx, nz, step, x0, z0 } = g;
  const out = new Uint8Array((nx + 1) * (nz + 1) * 4);
  const water = land.water ?? -Infinity;
  const top = land.relief === 'delta' ? 4 : land.relief === 'canyon' ? 60 : 90;
  for (let ix = 0; ix <= nx; ix++) for (let iz = 0; iz <= nz; iz++) {
    const i = iz + ix * (nz + 1), x = x0 + ix * step, z = z0 + iz * step, y = g.heights[i]!;
    const n = fbm(x, z, 90, land.seed + 7, 3), m = fbm(x, z, 23, land.seed + 13, 2);
    let c = mix3(open, open2, clamp01(n * 1.6 - 0.3));
    c = mix3(c, high, clamp01((y - top * 0.35) / (top * 0.6)));
    c = mix3(c, low, clamp01((water + 1.2 - y) / 1.4) * 0.85);
    c = mix3(c, bed, g.cut[i]! * 0.8);
    c = mix3(c, worn, g.pad[i]! * 0.7);
    c = mix3(c, road, g.road[i]! * 0.55);
    const grain = 0.9 + m * 0.2;
    const o = (iz * (nx + 1) + ix) * 4;
    out[o] = Math.min(255, c[0] * grain); out[o + 1] = Math.min(255, c[1] * grain); out[o + 2] = Math.min(255, c[2] * grain); out[o + 3] = 0;
  }
  return out;
}

/** The land's height grid as a physics field: the same samples the mesh is drawn from. */
export function landField(land: NationLand): Field {
  const g = landGround(land);
  const width = g.nx * g.step, depth = g.nz * g.step;
  return { width, depth, cx: g.x0 + width / 2, cz: g.z0 + depth / 2, nx: g.nx, nz: g.nz, heights: g.heights };
}

/** Under the walled town the ground is dropped out of sight: the town's own floor and canals are what show there. */
function sunkUnder(town: HomeTown, x: number, z: number): boolean {
  const { x0, x1, z0, z1 } = town.bounds, m = 2.5;
  return x > x0 - m && x < x1 + m && z > z0 - m && z < z1 + m;
}

const CHUNK = 48;

export interface LandView {
  group: Group;
  /** The land's ground for the physics world. */
  field: Field;
  dispose(): void;
}

/** Builds the drawn land: ground chunks, the still water, the roads. */
export function createLandView(land: NationLand, town: HomeTown, surface: (name: 'dirt_verge' | 'basalt_rock_face' | 'packed_dirt_road' | 'pale_stone') => Material,
  water: Material | null): LandView {
  const g = landGround(land);
  const group = new Group();
  group.name = `land:${land.zone}`;
  const texture = new DataTexture(landColours(land, g), g.nx + 1, g.nz + 1, RGBAFormat, UnsignedByteType);
  texture.colorSpace = SRGBColorSpace; texture.magFilter = LinearFilter; texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true; texture.needsUpdate = true;
  const map = { uniforms: { tLand: { value: texture }, uLandRect: { value: new Vector4(g.x0, g.z0, 1 / (g.nx * g.step), 1 / (g.nz * g.step)) }, uLandOn: { value: 1 } } } as unknown as LandMap;
  const ground = slopeBlend(surface('dirt_verge') as MeshStandardMaterial, surface('basalt_rock_face') as MeshStandardMaterial, map);
  const geometries: BufferGeometry[] = [];

  for (let cx = 0; cx < g.nx; cx += CHUNK) for (let cz = 0; cz < g.nz; cz += CHUNK) {
    const nx = Math.min(CHUNK, g.nx - cx), nz = Math.min(CHUNK, g.nz - cz);
    const heights = new Float32Array((nx + 1) * (nz + 1));
    let any = false;
    for (let ix = 0; ix <= nx; ix++) for (let iz = 0; iz <= nz; iz++) {
      const x = g.x0 + (cx + ix) * g.step, z = g.z0 + (cz + iz) * g.step;
      const y = g.heights[(cz + iz) + (cx + ix) * (g.nz + 1)]!;
      const sunk = sunkUnder(town, x, z);
      heights[iz + ix * (nz + 1)] = sunk ? -1.6 : y;
      if (!sunk) any = true;
    }
    if (!any) continue;
    const field: Field = { width: nx * g.step, depth: nz * g.step, cx: g.x0 + (cx + nx / 2) * g.step, cz: g.z0 + (cz + nz / 2) * g.step, nx, nz, heights };
    const geometry = tileGeometry(field, 2);
    const mesh = new Mesh(geometry, ground);
    mesh.position.set(field.cx, 0, field.cz);
    mesh.receiveShadow = true;
    mesh.name = `land:${cx}:${cz}`;
    group.add(mesh);
    geometries.push(geometry);
  }

  if (land.water !== null && water) {
    // The still water spreads over the land but not under the town: inside the walls the town lays its own canals and
    // basins a hand lower, and a sheet over them would cover them. It is laid as the frame round the sunk ground.
    const lx0 = g.x0, lx1 = g.x0 + g.nx * g.step, lz0 = g.z0, lz1 = g.z0 + g.nz * g.step, m = 2.5;
    const hx0 = town.bounds.x0 - m, hx1 = town.bounds.x1 + m, hz0 = town.bounds.z0 - m, hz1 = town.bounds.z1 + m;
    const pieces: Array<[number, number, number, number]> = [
      [lx0, lx1, lz0, hz0], [lx0, lx1, hz1, lz1], [lx0, hx0, hz0, hz1], [hx1, lx1, hz0, hz1],
    ];
    for (const [a, b, c, d] of pieces) {
      if (b - a <= 0 || d - c <= 0) continue;
      const plane = new PlaneGeometry(b - a, d - c, 1, 1).rotateX(-Math.PI / 2);
      const sheet = new Mesh(plane, water);
      sheet.position.set((a + b) / 2, land.water, (c + d) / 2);
      sheet.receiveShadow = true;
      sheet.name = 'land:water';
      group.add(sheet);
      geometries.push(plane);
    }
  }

  const roadSurface = surface(land.nation === 'AURA' ? 'pale_stone' : 'packed_dirt_road') as MeshStandardMaterial;
  const road = roadSurface.clone();
  road.polygonOffset = true; road.polygonOffsetFactor = -2; road.polygonOffsetUnits = -2;
  const onMap = (): void => { if (roadSurface.map && road.map !== roadSurface.map) { road.map = roadSurface.map; road.normalMap = roadSurface.normalMap; road.needsUpdate = true; } };
  road.onBeforeRender = onMap;
  for (const r of land.roads) {
    const geometry = roadGeometry(g, r.id, r.track ? r.width * 0.75 : r.width);
    if (!geometry) continue;
    const mesh = new Mesh(geometry, road);
    mesh.receiveShadow = true;
    mesh.name = `road:${r.id}`;
    group.add(mesh);
    geometries.push(geometry);
  }

  return {
    group,
    field: landField(land),
    dispose() { for (const geometry of geometries) geometry.dispose(); texture.dispose(); ground.dispose(); road.dispose(); },
  };
}

/** A road's ribbon along its graded profile, a hand above the ground; bridge spans are left to their decks. */
export function roadGeometry(g: LandGround, id: string, width: number): BufferGeometry | null {
  const line = g.profiles.get(id);
  if (!line || line.length < 2) return null;
  const positions: number[] = [], uv: number[] = [], indices: number[] = [];
  let open = false;
  for (let i = 0; i < line.length; i++) {
    const s = line[i]!;
    if (s.bridge) { open = false; continue; }
    const a = line[Math.max(0, i - 1)]!, b = line[Math.min(line.length - 1, i + 1)]!;
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1, px = -(b.z - a.z) / len, pz = (b.x - a.x) / len;
    const base = positions.length / 3;
    for (const side of [-1, 1]) {
      positions.push(s.x + px * side * width / 2, s.y + 0.07, s.z + pz * side * width / 2);
      uv.push((side + 1) / 2 * width / 3.2, s.d / 3.2);
    }
    if (open) indices.push(base - 2, base - 1, base, base - 1, base + 1, base);
    open = true;
  }
  if (!indices.length) return null;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  geometry.setAttribute('uv1', geometry.getAttribute('uv'));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}
