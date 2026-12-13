import { whereabouts, type Whereabouts } from '../../../shared/src/world/atlas/where.js';

/**
 * The name of the place the walker comes into, shown a moment at the top of the screen: a hamlet, a landing, a camp
 * on an isle, a town, a ward of the city, else the road or the country around them. Shown on arriving and each time
 * they cross into somewhere new and stay a moment, so a walker passing the edge of a place is not shown it twice.
 */

/** How long somewhere must hold before it is named, and how long the name stays up. */
const SETTLE_MS = 1200, SHOW_MS = 4200, LOOK_MS = 400;

/** Decides when to name where the walker is; kept apart from the page so it can be tested. */
export class PlaceWatch {
  private shown: string | null = null;
  private pending: Whereabouts | null = null;
  private since = 0;
  private looked = -Infinity;

  /** Called often with the walker's world point; returns somewhere to name now, or null. */
  update(now: number, x: number, z: number): Whereabouts | null {
    if (now - this.looked < LOOK_MS) return null;
    this.looked = now;
    const here = whereabouts(x, z);
    if (here.id === this.shown) { this.pending = null; return null; }
    if (!this.pending || this.pending.id !== here.id) { this.pending = here; this.since = now; }
    // The first place is named on arrival, without waiting.
    if (this.shown !== null && now - this.since < SETTLE_MS) return null;
    this.shown = here.id;
    this.pending = null;
    return here;
  }
}

export class PlaceBanner {
  private readonly root: HTMLDivElement;
  private readonly watch = new PlaceWatch();
  private hideAt = 0;

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'place-banner';
    this.root.setAttribute('role', 'status');
    this.root.innerHTML = '<p class="place-banner-name"></p><p class="place-banner-region"></p>';
    parent.appendChild(this.root);
  }

  /** Each frame, with the walker's world point. */
  update(x: number, z: number): void {
    const now = performance.now();
    const named = this.watch.update(now, x, z);
    if (named) {
      this.root.querySelector('.place-banner-name')!.textContent = named.name;
      this.root.querySelector('.place-banner-region')!.textContent = named.region;
      this.root.classList.add('shown');
      this.hideAt = now + SHOW_MS;
    } else if (this.hideAt && now > this.hideAt) {
      this.root.classList.remove('shown');
      this.hideAt = 0;
    }
  }

  dispose(): void { this.root.remove(); }
}
