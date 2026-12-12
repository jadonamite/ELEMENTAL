import { walkSceneAt, zonePointToWorld, type WalkScene } from '../../../shared/src/world/atlas/ground.js';

/**
 * Walking between places. The world is one map, but each built place (Sindr and IGNIS, the Edict Quarter, a home
 * town's land) and the open world between them is its own scene. A walker who steps over the line from one to the
 * next is carried on to the next scene's page, put down at the same world point, facing the same way.
 */

/** A walker's position in world metres, from a point in a scene's own metres. */
export function sceneToWorld(scene: WalkScene, x: number, y: number, z: number): { x: number; y: number; z: number } {
  return scene === 'wilds' ? { x, y, z } : zonePointToWorld(scene, x, y, z);
}

/** The page that walks `scene`, with the walker set down at world point `at`, facing `facing`. */
export function walkUrl(scene: WalkScene, at: { x: number; y: number; z: number }, facing: number, href: string): string {
  const url = new URL(href);
  url.searchParams.set('zone', scene);
  url.searchParams.set('at', [at.x, at.y, at.z, facing].map(v => v.toFixed(2)).join(','));
  url.searchParams.set('skipIntro', '');
  for (const key of ['arrive', 'view', 'drawn']) url.searchParams.delete(key);
  return url.toString();
}

/** The `at` of a walk page: the world point and facing the walker arrives with, or null. */
export function walkArrival(params: URLSearchParams): { x: number; y: number; z: number; facing: number } | null {
  const at = params.get('at')?.split(',').map(Number);
  if (!at || at.length < 3 || !at.every(Number.isFinite)) return null;
  return { x: at[0]!, y: at[1]!, z: at[2]!, facing: at[3] ?? 0 };
}

export interface WalkHost {
  scene: WalkScene;
  position(): { x: number; y: number; z: number };
  facing(): number;
  /** False while a fight, a menu or a ride holds the walker where they are. */
  free(): boolean;
  go(url: string): void;
  href(): string;
  notice(message: string): void;
}

const NAMES: Record<WalkScene, string> = {
  sindr: 'IGNIS', chromara: 'the Edict Quarter', varda: 'Varda and the delta', halda: 'Halda and the canyons',
  naust: 'Naust and the heights', wilds: 'the open road',
};

/** Watches the walker each frame and carries them on when they cross into another scene. */
export class WalkWatch {
  private leaving = false;
  private checked = 0;
  constructor(private readonly host: WalkHost) {}

  /** The scene a world point belongs to, as seen from this scene. */
  sceneAt(x: number, z: number): WalkScene { return walkSceneAt(x, z, this.host.scene); }

  update(): void {
    if (this.leaving) return;
    // A few times a second is plenty: a walker covers a metre or two between looks.
    const now = performance.now();
    if (now - this.checked < 200) return;
    this.checked = now;
    const p = this.host.position();
    const at = sceneToWorld(this.host.scene, p.x, p.y, p.z);
    const next = this.sceneAt(at.x, at.z);
    if (next === this.host.scene || !this.host.free()) return;
    this.leaving = true;
    this.host.notice(`On to ${NAMES[next]}...`);
    this.host.go(walkUrl(next, at, this.host.facing(), this.host.href()));
  }
}
