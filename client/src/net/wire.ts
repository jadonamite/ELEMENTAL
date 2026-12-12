import { Packr } from 'msgpackr';

/**
 * A small client for the Colyseus room protocol: ask the matchmaker for a seat over
 * HTTP, open the room's WebSocket, then trade named messages packed as MessagePack.
 * It speaks only room messages (no synced state), which is all the zone room uses.
 */
const JOIN_ROOM = 10;
const ERROR = 11;
const ROOM_DATA = 13;
const LEAVE_ROOM = 12;
const packr = new Packr({ useRecords: false });

/** The text of a room's error frame (after its code byte): a msgpack number, then a msgpack string. */
export function errorText(body: Uint8Array): string {
  try {
    const parts = packr.unpackMultiple(body) as unknown[];
    const text = parts.find((p) => typeof p === 'string');
    if (typeof text === 'string') return text;
  } catch { /* fall through */ }
  return 'Join refused';
}
const encoder = new TextEncoder();
const decoder = new TextDecoder();

type Handler = (message: unknown) => void;

export interface Seat {
  sessionId: string;
  roomId: string;
  processId: string;
}

/** Test-only delay on every message in and out, seconds. */
export interface LinkOptions { delay?: number }

export class RoomLink {
  private readonly handlers = new Map<string, Handler[]>();
  private joined = false;
  private outbox: Array<Uint8Array<ArrayBuffer>> = [];
  onClose: ((code: number) => void) | null = null;

  private constructor(private readonly ws: WebSocket, readonly sessionId: string, private readonly opts: LinkOptions) {
    ws.binaryType = 'arraybuffer';
    ws.onmessage = (event) => this.later(() => this.receive(new Uint8Array(event.data as ArrayBuffer)));
    ws.onclose = (event) => this.onClose?.(event.code);
  }

  /** Finds or makes the room and joins it. `server` is the http(s) origin of the game server. */
  static async join(server: string, roomName: string, options: Record<string, unknown>, token: string | null, opts: LinkOptions = {}): Promise<RoomLink> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${server}/matchmake/joinOrCreate/${encodeURIComponent(roomName)}`, {
      method: 'POST', headers, body: JSON.stringify(options),
    });
    const seat = await res.json() as Seat & { error?: string };
    if (!res.ok || !seat.sessionId) throw new Error(seat.error ?? `Matchmaking failed (${res.status})`);
    const url = new URL(`/${seat.processId}/${seat.roomId}`, server.replace(/^http/, 'ws'));
    url.searchParams.set('sessionId', seat.sessionId);
    if (token) url.searchParams.set('_authToken', token);
    const ws = new WebSocket(url);
    const link = new RoomLink(ws, seat.sessionId, opts);
    await new Promise<void>((resolve, reject) => {
      link.on('__joined', () => resolve());
      link.on('__error', (m) => reject(new Error(String((m as { message?: string }).message ?? 'Join refused'))));
      ws.addEventListener('close', () => reject(new Error('The server closed the connection')), { once: true });
    });
    return link;
  }

  on(type: string, handler: Handler): void {
    const list = this.handlers.get(type) ?? [];
    list.push(handler);
    this.handlers.set(type, list);
  }

  send(type: string, message: unknown): void {
    const name = encoder.encode(type);
    const body = packr.pack(message);
    const frame = new Uint8Array(2 + name.length + body.length);
    frame[0] = ROOM_DATA;
    frame[1] = 0xa0 | name.length;
    frame.set(name, 2);
    frame.set(body, 2 + name.length);
    if (!this.joined) { this.outbox.push(frame); return; }
    this.later(() => { if (this.ws.readyState === WebSocket.OPEN) this.ws.send(frame); });
  }

  close(): void {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(new Uint8Array([LEAVE_ROOM]));
    this.ws.close();
  }

  private later(fn: () => void): void {
    const delay = this.opts.delay ?? 0;
    if (delay > 0) setTimeout(fn, delay * 1000);
    else fn();
  }

  /**
   * Set by the page when it plays online: a refusal that asks to be paid from the wallet (it carries `pay` and the
   * message to send again as `retry`) is paid there and sent again, and the refusal reaches the page only if
   * paying fails.
   */
  static payFromWallet: ((amount: number) => Promise<void>) | null = null;
  private paidFor: { key: string; at: number } | null = null;

  private emit(type: string, message: unknown): void {
    const m = message as { pay?: unknown; retry?: { type?: unknown; message?: unknown } } | null;
    const pay = RoomLink.payFromWallet;
    if (pay && m && typeof m === 'object' && typeof m.pay === 'number' && m.pay > 0 && m.retry && typeof m.retry.type === 'string') {
      const again = { type: m.retry.type, message: m.retry.message };
      // One payment for each thing asked: a second refusal for the same thing reaches the page as it is.
      const key = JSON.stringify(again);
      const now = Date.now();
      if (this.paidFor?.key === key && now - this.paidFor.at < 60_000) {
        const { pay: _o, retry: _r, ...plain } = m as Record<string, unknown>;
        this.deliver(type, plain);
        return;
      }
      this.paidFor = { key, at: now };
      const { pay: _owed, retry: _retry, ...rest } = m as Record<string, unknown>;
      void pay(m.pay).then(
        () => this.send(again.type, again.message),
        (e: unknown) => this.deliver(type, { ...rest, error: e instanceof Error ? e.message : String(rest.error ?? 'Refused') }),
      );
      return;
    }
    this.deliver(type, message);
  }

  private deliver(type: string, message: unknown): void {
    for (const h of this.handlers.get(type) ?? []) h(message);
  }

  private receive(bytes: Uint8Array): void {
    const code = bytes[0]! & 0x1f;
    if (code === JOIN_ROOM) {
      // Acknowledge the handshake; the room then starts sending.
      this.ws.send(new Uint8Array([JOIN_ROOM]));
      this.joined = true;
      for (const frame of this.outbox) this.ws.send(frame);
      this.outbox = [];
      this.emit('__joined', null);
    } else if (code === ERROR) {
      // The frame holds a numeric code then the message, both msgpack: read them as such, whatever their widths.
      this.emit('__error', { message: errorText(bytes.subarray(1)) });
    } else if (code === ROOM_DATA) {
      let at = 1;
      const prefix = bytes[at++]!;
      let length: number;
      if ((prefix & 0xe0) === 0xa0) length = prefix & 0x1f;
      else if (prefix === 0xd9) length = bytes[at++]!;
      else return;
      const type = decoder.decode(bytes.subarray(at, at + length));
      at += length;
      const message = at < bytes.length ? packr.unpack(bytes.subarray(at)) : undefined;
      this.emit(type, message);
    }
  }
}
