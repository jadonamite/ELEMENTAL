import { edictRuling } from '../../../shared/src/social/edict.js';

/** What the chat box needs from the room. */
export interface ChatChannel {
  on(type: string, h: (m: unknown) => void): void;
  send(type: string, m: unknown): void;
}

export interface ChatBoxOptions {
  /** The zone the page stands in: Chromara's Sentries fine a banished name, elsewhere it is only struck out. */
  zone: string;
  /** Hands the keyboard back to the game once a line is sent or the box is closed. */
  done(): void;
  /** The Edict touched this player: fined or flagged. The purse and standing are read again. */
  edict(result: { fined?: number; flagged?: boolean; owed?: number }): void;
}

/** A line as the log shows it. */
export interface ChatLine { who: string; text: string; kind: 'said' | 'struck' | 'sentry' }

const MAX_LINES = 8;
const LINE_SECONDS = 14;

/** The speaker's name in the log: "You" for this player, a short traveller's name for anyone else. */
export function speakerName(sender: string, me: string): string {
  return sender && sender === me ? 'You' : `Traveller ${sender.slice(0, 4)}`;
}

/**
 * The town chat: Enter opens a line, Enter again says it, Escape puts it away. Everyone in the zone hears it, and
 * the log shows the last few lines for a while. A line that speaks a banished name comes back struck out, and in
 * Chromara a Sentry fines the speaker (or flags one who cannot pay). Offline the box judges the line itself.
 */
export class ChatBox {
  private readonly root = document.createElement('section');
  private readonly log = document.createElement('ol');
  private readonly input = document.createElement('input');
  private readonly style = document.createElement('style');
  private channel: ChatChannel | null = null;
  private me = '';
  private readonly lines: Array<ChatLine & { until: number }> = [];
  private readonly onKey = (event: KeyboardEvent): void => {
    if (event.code !== 'Enter' && event.code !== 'NumpadEnter') return;
    if (this.isOpen) return;
    const target = event.target as HTMLElement | null;
    if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(target.tagName))) return;
    if (document.querySelector('[role="dialog"]:not([hidden]), #opening-overlay')) return;
    event.preventDefault();
    this.open();
  };

  constructor(private readonly options: ChatBoxOptions) {
    this.root.id = 'chat-box';
    this.root.setAttribute('aria-label', 'Town chat');
    this.log.setAttribute('aria-live', 'polite');
    this.input.type = 'text';
    this.input.maxLength = 300;
    this.input.placeholder = 'Say something (Enter to send, Esc to close)';
    this.input.setAttribute('aria-label', 'Chat message');
    this.input.hidden = true;
    this.style.textContent = `
      #chat-box { position: fixed; left: 16px; bottom: 96px; width: min(420px, 60vw); z-index: 20; pointer-events: none;
        font-family: var(--font-family-body, sans-serif); font-size: var(--font-size-sm, 0.875rem); }
      #chat-box ol { list-style: none; margin: 0 0 6px; padding: 0; display: flex; flex-direction: column; gap: 2px; }
      #chat-box li { color: #f2e8d8; background: rgba(12, 9, 6, 0.55); padding: 3px 8px; border-radius: 4px;
        text-shadow: 0 1px 2px #000; overflow-wrap: anywhere; }
      #chat-box li b { color: #e8c27a; font-weight: 600; margin-right: 6px; }
      #chat-box li.struck { color: #d9a7a0; }
      #chat-box li.sentry { color: #ffd38a; background: rgba(70, 14, 10, 0.7); }
      #chat-box input { pointer-events: auto; width: 100%; box-sizing: border-box; padding: 7px 10px; border-radius: 4px;
        border: 1px solid rgba(232, 194, 122, 0.6); background: rgba(12, 9, 6, 0.85); color: #f6efe2; font: inherit; }
    `;
    this.root.append(this.log, this.input);
    document.head.appendChild(this.style);
    document.body.appendChild(this.root);
    window.addEventListener('keydown', this.onKey);
    this.input.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.code === 'Enter' || event.code === 'NumpadEnter') {
        event.preventDefault();
        this.say(this.input.value);
        this.close();
      } else if (event.code === 'Escape') {
        event.preventDefault();
        this.close();
      }
    });
  }

  get isOpen(): boolean { return !this.input.hidden; }

  /** The shown lines, newest last. */
  get shown(): readonly ChatLine[] { return this.lines.map(({ who, text, kind }) => ({ who, text, kind })); }

  /** The room is joined: lines go to everyone in the zone from now on. `me` is this player's id in the room. */
  goOnline(channel: ChatChannel, me: () => string): void {
    this.channel = channel;
    channel.on('chat', (raw) => {
      const m = raw as { sender?: string; text?: string; violation?: boolean };
      this.me = me();
      if (typeof m.text === 'string') this.add({ who: speakerName(m.sender ?? '', this.me), text: m.text, kind: m.violation ? 'struck' : 'said' });
    });
    channel.on('chat_announcement', (raw) => {
      const m = raw as { text?: string; speaker?: string };
      this.me = me();
      if (typeof m.text !== 'string') return;
      const text = m.speaker && m.speaker === this.me ? m.text.replace('a traveller', 'you').replace('their name', 'your name') : m.text;
      this.add({ who: '', text, kind: 'sentry' });
    });
    channel.on('edict', (raw) => this.options.edict(raw as { fined?: number; flagged?: boolean; owed?: number }));
  }

  open(): void {
    if (document.pointerLockElement) document.exitPointerLock();
    this.input.hidden = false;
    this.input.value = '';
    this.input.focus();
  }

  close(): void {
    this.input.blur();
    this.input.hidden = true;
    this.options.done();
  }

  /** Says a line: through the room when online, judged here when offline. */
  say(raw: string): void {
    const text = raw.trim().slice(0, 300);
    if (!text) return;
    if (this.channel) { this.channel.send('chat', { text }); return; }
    const ruling = edictRuling(this.options.zone, text);
    this.add({ who: 'You', text: ruling.text, kind: ruling.violation ? 'struck' : 'said' });
    if (ruling.violation) {
      this.add({ who: '', text: 'A Sentry: you spoke a banished name. The Edict of Unnaming strikes it from the record.', kind: 'sentry' });
    }
  }

  add(line: ChatLine): void {
    this.lines.push({ ...line, until: performance.now() + LINE_SECONDS * 1000 });
    while (this.lines.length > MAX_LINES) this.lines.shift();
    this.render();
  }

  /** Lines fade from the log after a while; an open box shows them all. */
  update(): void {
    const now = performance.now();
    const before = this.log.childElementCount;
    const visible = this.lines.filter((l) => this.isOpen || l.until > now).length;
    if (visible !== before) this.render();
  }

  private render(): void {
    const now = performance.now();
    this.log.replaceChildren(...this.lines.filter((l) => this.isOpen || l.until > now).map((l) => {
      const li = document.createElement('li');
      li.className = l.kind;
      if (l.who) { const b = document.createElement('b'); b.textContent = l.who; li.append(b); }
      li.append(document.createTextNode(l.text));
      return li;
    }));
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKey);
    this.root.remove();
    this.style.remove();
  }
}
