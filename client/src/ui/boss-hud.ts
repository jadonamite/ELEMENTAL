import './boss-hud.css';
import { BOSS_TITLE } from '../../../shared/src/economy/world-boss.js';
import type { Element } from '../../../shared/src/index.js';
import { clockTime } from '../travel/hollow-road.js';
import { ELEMENT_NAME, hazardLine, rivalLine, type BossView } from './boss-lines.js';

export { fellLine, hazardLine, rivalLine, type BossFell, type BossView } from './boss-lines.js';

const grouped = (n: number): string => Math.round(n).toLocaleString();

/**
 * The boss bar at the top of the screen in the Hollow: its name and element, the one health bar the whole world
 * shares, how many fight it across the world, what this fighter has dealt, the hazard coming, when the Hollow sinks,
 * and the rival guild. Its element's colour runs through the bar.
 */
export class BossHud {
  readonly root = document.createElement('section');
  private readonly fill: HTMLDivElement;
  private readonly title: HTMLElement;
  private readonly phase: HTMLElement;
  private readonly count: HTMLElement;
  private readonly world: HTMLElement;
  private readonly mine: HTMLElement;
  private readonly hazard: HTMLElement;
  private readonly rivals: HTMLElement;
  private readonly time: HTMLElement;
  private readonly closing: HTMLElement;
  view: BossView | null = null;

  constructor(parent: HTMLElement = document.body) {
    this.root.className = 'boss-hud';
    this.root.setAttribute('aria-label', 'World boss');
    this.root.innerHTML = `
      <header><h2 class="boss-title"></h2><span class="boss-phase"></span></header>
      <div class="boss-bar" role="progressbar" aria-valuemin="0"><div class="boss-fill"></div><span class="boss-count"></span></div>
      <p class="boss-lines"><span class="boss-world"></span><span class="boss-mine"></span><span class="boss-time"></span></p>
      <p class="boss-hazard" role="status"></p>
      <p class="boss-rivals"></p>
      <p class="boss-closing" role="alert" hidden></p>`;
    const q = <T extends HTMLElement>(sel: string): T => this.root.querySelector<T>(sel)!;
    this.fill = q('.boss-fill');
    this.title = q('.boss-title');
    this.phase = q('.boss-phase');
    this.count = q('.boss-count');
    this.world = q('.boss-world');
    this.mine = q('.boss-mine');
    this.hazard = q('.boss-hazard');
    this.rivals = q('.boss-rivals');
    this.time = q('.boss-time');
    this.closing = q('.boss-closing');
    this.title.textContent = BOSS_TITLE;
    parent.appendChild(this.root);
  }

  set(v: BossView): void {
    this.view = v;
    this.root.dataset.element = v.element;
    this.root.classList.toggle('asleep', !v.awake);
    this.phase.textContent = `${ELEMENT_NAME[v.element]}. ${ELEMENT_NAME[v.counter]} strikes it hardest`;
    const share = v.max > 0 ? Math.max(0, Math.min(1, v.hp / v.max)) : 0;
    this.fill.style.transform = `scaleX(${share})`;
    const bar = this.root.querySelector('.boss-bar')!;
    bar.setAttribute('aria-valuemax', String(v.max));
    bar.setAttribute('aria-valuenow', String(v.hp));
    this.count.textContent = `${grouped(v.hp)} / ${grouped(v.max)}`;
    this.world.textContent = `${grouped(v.fighters)} fighting across the world${v.copies > 1 ? ` in ${v.copies} Hollows` : ''}. ${v.here} here`;
    this.mine.textContent = v.mine > 0 ? `Your blows: ${grouped(v.mine)}` : '';
    this.time.textContent = v.awake ? `It sinks at ${clockTime(v.closesAt)}` : v.risen ? 'It lies still' : `It rises at ${clockTime(v.opensAt)}`;
    this.hazard.textContent = hazardLine(v.hazard);
    this.hazard.dataset.phase = v.hazard.phase;
    this.rivals.textContent = rivalLine(v.rivals);
    this.closing.hidden = v.closing === null;
    if (v.closing !== null) this.closing.textContent = `The Hollow is sinking. The road takes you back up in ${Math.ceil(v.closing)} s`;
  }

  /** Offline the Hollow can be walked, but nobody fights it there: the bar says so. */
  offline(element: Element, counter: Element): void {
    this.root.dataset.element = element;
    this.root.classList.add('asleep');
    this.phase.textContent = `${ELEMENT_NAME[element]}. ${ELEMENT_NAME[counter]} strikes it hardest`;
    this.fill.style.transform = 'scaleX(1)';
    this.count.textContent = '';
    this.world.textContent = 'Sign in and play online to fight it with the world';
    this.mine.textContent = '';
    this.time.textContent = '';
  }

  dispose(): void { this.root.remove(); }
}
