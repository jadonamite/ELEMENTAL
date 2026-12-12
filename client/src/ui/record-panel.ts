import './record-panel.css';

export interface RecordAction { label: string; primary?: boolean; act(): void }

/**
 * A small card at the foot of the screen for something read in the world: a carving, a plaque, a shrine's
 * terms. It closes on its button, on Escape, or when the reader walks away from where it was opened.
 */
export class RecordPanel {
  readonly root: HTMLDivElement;
  private where: { x: number; z: number } | null = null;
  private readonly onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape' && !this.root.hidden) this.close(); };

  constructor(private readonly reach = 4.5) {
    this.root = document.createElement('div');
    this.root.className = 'record-panel';
    this.root.hidden = true;
    this.root.setAttribute('role', 'dialog');
    document.body.appendChild(this.root);
    window.addEventListener('keydown', this.onKey);
  }

  get isOpen(): boolean { return !this.root.hidden; }

  show(at: { x: number; z: number }, title: string, kind: string, text: string, foot: string, actions: RecordAction[] = []): void {
    this.where = { x: at.x, z: at.z };
    this.root.replaceChildren();
    const h = document.createElement('h3'); h.textContent = title;
    const k = document.createElement('p'); k.className = 'record-kind'; k.textContent = kind;
    const t = document.createElement('p'); t.className = 'record-text'; t.textContent = text;
    const f = document.createElement('div'); f.className = 'record-foot';
    const note = document.createElement('span'); note.textContent = foot;
    const buttons = document.createElement('span');
    for (const a of [...actions, { label: 'Close', act: () => this.close() }]) {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = a.label;
      if ('primary' in a && a.primary) b.className = 'primary';
      b.addEventListener('click', () => a.act());
      buttons.appendChild(b);
    }
    f.append(note, buttons);
    this.root.append(h, k, t, f);
    this.root.hidden = false;
  }

  close(): void {
    this.root.hidden = true;
    this.where = null;
  }

  /** Closes the card once the reader has walked away from it. */
  update(hero: { x: number; z: number }): void {
    if (this.where && Math.hypot(hero.x - this.where.x, hero.z - this.where.z) > this.reach) this.close();
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKey);
    this.root.remove();
  }
}
