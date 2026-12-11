import './mission-flow.css';

export interface DialogueReply { label: string; run(): void | Promise<void> }

/**
 * A story conversation on screen: who speaks, their line and the replies. A reply runs once at a time; if it fails,
 * the panel says why and the replies can be tried again. Tab keeps to the replies while the panel is open.
 */
export class DialoguePanel {
  private panel: HTMLElement | null = null;
  private lastFocus: HTMLElement | null = null;
  private running = false;
  /** Who the open panel is with. */
  speaking = '';

  get open(): boolean { return this.panel !== null; }
  get busy(): boolean { return this.running; }

  show(name: string, text: string, replies: DialogueReply[]): void {
    this.close(false);
    this.speaking = name;
    this.lastFocus ??= document.activeElement as HTMLElement | null;
    if (document.pointerLockElement) document.exitPointerLock();
    const panel = document.createElement('section');
    panel.className = 'mission-dialogue'; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-label', name);
    const title = document.createElement('h2'); title.textContent = name;
    const line = document.createElement('p'); line.textContent = text;
    const choices = document.createElement('div'); choices.className = 'mission-choices';
    for (const reply of replies) {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'mission-choice'; button.textContent = reply.label;
      button.addEventListener('click', () => {
        if (this.running) return;
        this.running = true;
        for (const b of choices.querySelectorAll('button')) b.disabled = true;
        void Promise.resolve().then(() => reply.run()).catch((error: unknown) => {
          let message = panel.querySelector('.mission-error');
          if (!message) { message = document.createElement('p'); message.className = 'mission-error'; message.setAttribute('role', 'alert'); panel.appendChild(message); }
          message.textContent = `${(error as Error).message} You can retry this choice.`;
        }).finally(() => { this.running = false; for (const b of choices.querySelectorAll('button')) b.disabled = false; });
      });
      choices.appendChild(button);
    }
    panel.append(title, line, choices);
    panel.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;
      const buttons = [...panel.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
      if (!buttons.length) return;
      const first = buttons[0]!, last = buttons[buttons.length - 1]!;
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    this.panel = panel;
    document.body.classList.add('mission-open'); document.body.appendChild(panel);
    choices.querySelector('button')?.focus();
  }

  /** Closes the panel; the keyboard goes back to wherever it was before the conversation. */
  close(restore = true): void {
    this.panel?.remove(); this.panel = null; this.speaking = '';
    document.body.classList.remove('mission-open');
    if (!restore) return;
    if (this.lastFocus?.isConnected) this.lastFocus.focus({ preventScroll: true });
    this.lastFocus = null;
  }
}
