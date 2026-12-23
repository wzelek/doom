// ---- public room directory (MQTT over WebSocket) ---------------------------
//
// Why MQTT: the PeerJS cloud broker only pairs two peers by id — it has no
// "list the rooms" API — and the game has no backend of its own (static Pages
// deploy). Public MQTT brokers solve discovery with RETAINED messages: a host
// publishes its heartbeat to `doomcraft/v1/rooms/<CODE>`, and browsers that
// open the room list subscribe to the wildcard `doomcraft/v1/rooms/+` and
// receive every currently-retained room in one burst, then live updates.
//
// The handshake we need is tiny (QoS 0, retained flag, wildcard subscribe),
// so instead of pulling in mqtt.js (~100 KB + deps) this file carries a
// minimal hand-rolled MQTT 3.1.1 client. The codec functions are pure and
// unit-tested; only connect() touches the network.
//
// Resilience: every heartbeat carries a wall-clock timestamp and the list
// side drops entries older than FRESH_MS, so a host whose tab crashes
// vanishes from the list within one sweep. A clean leave publishes an empty
// retained payload, which deletes the topic for good.

export const ROOMS_TOPIC = 'doomcraft/v1/rooms/';
export const ROOMS_WILD = ROOMS_TOPIC + '+';
// Heartbeat cadence vs. staleness window: a host that stops refreshing (tab
// crash, network drop) disappears from every list within FRESH_MS.
export const HEARTBEAT_MS = 3000;
export const FRESH_MS = 12000;
const PING_MS = 30000;          // keepalive pings well under the 60s broker limit
const CONNECT_TIMEOUT_MS = 6000;
// Public brokers, tried in order. Override with ?rooms=<url> or
// localStorage['doomcraft:rooms'] (plain url or {"url": ...}) — same pattern
// as the ICE override in net.ts.
export const DEFAULT_BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://test.mosquitto.org:8081',
];

export interface RoomListing {
  code: string;
  mode: number;      // MODE_COOP / MODE_SURVIVAL / MODE_DM
  players: number;
  t: number;         // host heartbeat timestamp (ms epoch)
}

// ---- MQTT 3.1.1 codec (pure, unit-tested) ----------------------------------

// Remaining length: 7 bits per byte, high bit = "more bytes follow".
export function vbiEncode(n: number): number[] {
  const out: number[] = [];
  do {
    let b = n % 128;
    n = Math.floor(n / 128);
    if (n > 0) b |= 0x80;
    out.push(b);
  } while (n > 0);
  return out;
}

function strBytes(s: string): number[] {
  return Array.from(new TextEncoder().encode(s));
}

function packet(typeByte: number, body: number[]): Uint8Array {
  return new Uint8Array([typeByte, ...vbiEncode(body.length), ...body]);
}

// CONNECT: protocol "MQTT", level 4 (3.1.1), clean session, keepalive 60s.
export function encodeConnect(clientId: string): Uint8Array {
  const id = strBytes(clientId);
  return packet(0x10, [
    0x00, 0x04, 0x4d, 0x54, 0x54, 0x50,   // "MQTT"
    0x04,                                  // protocol level 4
    0x02,                                  // flags: clean session
    0x00, 60,                              // keepalive
    (id.length >> 8) & 255, id.length & 255, ...id,
  ]);
}

// SUBSCRIBE (QoS 0 filters only — we never need broker-side delivery guarantees).
export function encodeSubscribe(pid: number, topic: string): Uint8Array {
  const t = strBytes(topic);
  return packet(0x82, [
    (pid >> 8) & 255, pid & 255,
    (t.length >> 8) & 255, t.length & 255, ...t,
    0x00,                                  // requested QoS
  ]);
}

// PUBLISH (QoS 0, optional retained flag — retained is what makes the room
// list work for late subscribers).
export function encodePublish(topic: string, payload: string, retained: boolean): Uint8Array {
  const t = strBytes(topic), p = strBytes(payload);
  return packet(0x30 | (retained ? 1 : 0), [
    (t.length >> 8) & 255, t.length & 255, ...t, ...p,
  ]);
}

export function encodePingReq(): Uint8Array { return new Uint8Array([0xc0, 0x00]); }

export interface MqttIn {
  kind: 'connack' | 'suback' | 'publish' | 'pingresp' | 'other';
  code?: number;      // connack return code (0 = accepted)
  topic?: string;
  payload?: string;
}

// Decode one or more concatenated packets from a WebSocket message.
export function decode(buf: Uint8Array): MqttIn[] {
  const out: MqttIn[] = [];
  const td = new TextDecoder();
  let i = 0;
  while (i < buf.length) {
    const hdr = buf[i++];
    let mult = 1, rem = 0, digit = -1;
    do {
      if (i >= buf.length) return out;   // truncated packet: drop the rest
      digit = buf[i++];
      rem += (digit & 127) * mult;
      mult *= 128;
    } while (digit & 0x80);
    if (i + rem > buf.length) return out;
    const body = buf.subarray(i, i + rem);
    i += rem;
    const type = hdr >> 4;
    if (type === 2) out.push({ kind: 'connack', code: body[1] });
    else if (type === 9) out.push({ kind: 'suback' });
    else if (type === 3) {
      const tl = (body[0] << 8) | body[1];
      out.push({ kind: 'publish', topic: td.decode(body.subarray(2, 2 + tl)),
                 payload: td.decode(body.subarray(2 + tl)) });
    } else if (type === 12) out.push({ kind: 'pingresp' });
    else out.push({ kind: 'other' });
  }
  return out;
}

// ---- listing helpers (pure, unit-tested) -----------------------------------

// Parse a directory topic + heartbeat payload. Null = malformed / not ours;
// the directory itself treats an EMPTY retained payload as "room gone".
export function parseListing(topic: string, payload: string): RoomListing | null {
  if (!topic.startsWith(ROOMS_TOPIC)) return null;
  const code = topic.slice(ROOMS_TOPIC.length);
  if (!code || !payload) return null;
  try {
    const o = JSON.parse(payload);
    if (typeof o.t !== 'number' || typeof o.m !== 'number') return null;
    return { code, mode: o.m | 0, players: o.p | 0, t: o.t };
  } catch { return null; }
}

export function filterFresh(list: RoomListing[], now: number): RoomListing[] {
  return list.filter(r => now - r.t < FRESH_MS);
}

// ---- directory client --------------------------------------------------------

type DirStatus = 'idle' | 'connecting' | 'open' | 'error';

export class RoomDirectory {
  status: DirStatus = 'idle';
  onStatus: ((s: DirStatus) => void) | null = null;
  // Test seam: inject a fake WebSocket factory (unit tests, node harnesses).
  constructor(private wsFactory?: (url: string) => WebSocket) {}

  private ws: WebSocket | null = null;
  private rooms = new Map<string, RoomListing>();
  private cb: ((list: RoomListing[]) => void) | null = null;
  private pid = 1;
  private wantOpen = false;
  private brokerIdx = 0;
  // Public brokers flap: the very same CONNECT can be accepted on one
  // attempt and refused (CONNACK code 1) a second apart (observed live on
  // HiveMQ's public cluster). So each broker gets two attempts per pass,
  // and the whole list gets two passes before we call it unreachable.
  private tries = new Map<string, number>();
  private pass = 1;
  private reconnects = 0;
  private reconnecting = false;
  private hostCode: string | null = null;
  private hostGet: (() => { mode: number; players: number }) | null = null;
  private hbTimer: ReturnType<typeof setInterval> | null = null;
  private sweepTimer: ReturnType<typeof setInterval> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private clientId = 'dmc-' + Math.random().toString(36).slice(2, 10);

  brokers(): string[] {
    const pick = (v: string | null): string | null => {
      if (!v) return null;
      try { const o = JSON.parse(v); return typeof o.url === 'string' ? o.url : v; }
      catch { return v; }
    };
    const q = typeof location !== 'undefined'
      ? new URLSearchParams(location.search).get('rooms') : null;
    const ls = typeof localStorage !== 'undefined'
      ? localStorage.getItem('doomcraft:rooms') : null;
    const o = pick(q) ?? pick(ls);
    return o ? [o] : DEFAULT_BROKERS;
  }

  private setStatus(s: DirStatus) {
    this.status = s;
    this.onStatus?.(s);
  }

  // Connect to the first reachable broker. Resolves once subscribed to the
  // wildcard; rejects after every broker in the list has failed once.
  connect(): Promise<void> {
    this.wantOpen = true;
    this.brokerIdx = 0;
    this.tries.clear();
    this.pass = 1;
    return this.tryBroker();
  }

  private tryBroker(): Promise<void> {
    return new Promise((resolve, reject) => {
      const urls = this.brokers();
      if (!this.wantOpen) { reject(new Error('CLOSED')); return; }
      if (this.brokerIdx >= urls.length) {
        // list exhausted: one more full pass before giving up
        if (this.pass < 2) { this.pass++; this.brokerIdx = 0; this.tries.clear(); }
        else {
          this.setStatus('error');
          reject(new Error('NO-BROKER'));
          return;
        }
      }
      const url = urls[this.brokerIdx++];
      this.tries.set(url, (this.tries.get(url) ?? 0) + 1);
      this.setStatus('connecting');
      let ws: WebSocket;
      try {
        if (!this.wsFactory && typeof WebSocket === 'undefined')
          throw new Error('no WebSocket');
        ws = this.wsFactory ? this.wsFactory(url) : new WebSocket(url);
      } catch { this.nextBroker(resolve, reject); return; }
      ws.binaryType = 'arraybuffer';
      let settled = false;
      const to = setTimeout(() => {
        if (settled) return;
        settled = true;
        try { ws.close(); } catch { /* ignore */ }
        this.nextBroker(resolve, reject);
      }, CONNECT_TIMEOUT_MS);
      ws.onopen = () => {
        try { ws.send(encodeConnect(this.clientId)); } catch { /* closed under us */ }
      };
      ws.onmessage = (ev) => { void this.handleMsg(ev.data); };
      ws.onclose = () => {
        clearTimeout(to);
        if (!settled) { settled = true; this.nextBroker(resolve, reject); }
        // A drop AFTER a successful open means we were the live connection:
        // schedule a reconnect (host heartbeat + list subscription resume).
        else if (this.ws === ws && this.wantOpen) {
          this.ws = null;
          this.setStatus('connecting');
          this.scheduleReconnect();
        }
      };
      ws.onerror = () => { /* onclose always follows; nothing extra to do */ };
      // CONNACK handling lives in handleMsg via this.pendingConnack.
      this.pendingConnack = { resolve, reject, ws, settled: () => settled,
                              mark: () => { settled = true; clearTimeout(to); } };
    });
  }

  private pendingConnack: {
    resolve: () => void; reject: (e: Error) => void; ws: WebSocket;
    settled: () => boolean; mark: () => void;
  } | null = null;

  private nextBroker(resolve: () => void, reject: (e: Error) => void) {
    // A failed attempt gets one more try on the SAME broker first (flapping
    // public clusters), then we walk the list; tryBroker handles the
    // list-exhausted -> second-pass / final-reject logic.
    const urls = this.brokers();
    const cur = this.brokerIdx > 0 ? urls[this.brokerIdx - 1] : undefined;
    if (cur !== undefined && (this.tries.get(cur) ?? 0) < 2) this.brokerIdx--;
    this.tryBroker().then(resolve, reject);
  }

  private scheduleReconnect() {
    if (this.reconnecting || !this.wantOpen) return;
    this.reconnecting = true;
    const delay = Math.min(2000 * 2 ** this.reconnects, 15000);
    this.reconnects++;
    this.retryTimer = setTimeout(() => {
      this.reconnecting = false;
      this.retryTimer = null;
      this.connect().catch(() => { /* onStatus surfaces the error */ });
    }, delay);
  }

  private async handleMsg(data: unknown) {
    let buf: Uint8Array | null = null;
    if (data instanceof ArrayBuffer) buf = new Uint8Array(data);
    else if (ArrayBuffer.isView(data))
      buf = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    else if (typeof Blob !== 'undefined' && data instanceof Blob)
      buf = new Uint8Array(await data.arrayBuffer());
    if (!buf) return;
    for (const p of decode(buf)) {
      if (p.kind === 'connack') {
        const pc = this.pendingConnack;
        if (!pc || pc.settled()) continue;
        if (p.code !== 0) {
          pc.mark();
          this.pendingConnack = null;
          try { pc.ws.close(); } catch { /* ignore */ }
          this.nextBroker(pc.resolve, pc.reject);
          continue;
        }
        pc.mark();
        this.pendingConnack = null;
        this.ws = pc.ws;
        this.reconnects = 0;
        this.setStatus('open');
        this.startLoops();
        this.sub();
        pc.resolve();
      } else if (p.kind === 'publish') {
        this.onPublish(p.topic ?? '', p.payload ?? '');
      }
      // suback / pingresp carry nothing we need beyond "still alive"
    }
  }

  private sub() {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    try { ws.send(encodeSubscribe(this.pid++, ROOMS_WILD)); } catch { /* ignore */ }
  }

  private onPublish(topic: string, payload: string) {
    if (!topic.startsWith(ROOMS_TOPIC)) return;
    const code = topic.slice(ROOMS_TOPIC.length).toUpperCase();
    if (!code) return;
    if (!payload) { this.rooms.delete(code); this.emit(); return; }
    const l = parseListing(topic, payload);
    if (l) { this.rooms.set(code, l); this.emit(); }
  }

  private emit() {
    this.cb?.(filterFresh([...this.rooms.values()], Date.now()));
  }

  private pub(topic: string, payload: string, retained: boolean) {
    const ws = this.ws;
    // Skip while disconnected: the next heartbeat (or the reconnect) retries.
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    try { ws.send(encodePublish(topic, payload, retained)); } catch { /* ignore */ }
  }

  private startLoops() {
    this.stopLoops();
    this.sweepTimer = setInterval(() => {
      const now = Date.now();
      let dropped = false;
      for (const [k, r] of this.rooms)
        if (now - r.t >= FRESH_MS) { this.rooms.delete(k); dropped = true; }
      if (dropped) this.emit();
    }, 2000);
    this.pingTimer = setInterval(() => {
      const ws = this.ws;
      if (ws && ws.readyState === WebSocket.OPEN)
        try { ws.send(encodePingReq()); } catch { /* ignore */ }
    }, PING_MS);
    this.hbTimer = setInterval(() => this.beat(), HEARTBEAT_MS);
  }

  private stopLoops() {
    for (const t of [this.hbTimer, this.sweepTimer, this.pingTimer])
      if (t) clearInterval(t);
    this.hbTimer = this.sweepTimer = this.pingTimer = null;
  }

  private beat() {
    if (!this.hostCode || !this.hostGet) return;
    const { mode, players } = this.hostGet();
    this.pub(ROOMS_TOPIC + this.hostCode,
      JSON.stringify({ m: mode, p: players, t: Date.now() }), true);
  }

  // List side: subscribe-callback; emits immediately with what we have.
  list(cb: (list: RoomListing[]) => void) {
    this.cb = cb;
    this.emit();
  }

  // Host side: keep `code` listed until unhost()/close(). `get` is polled on
  // every heartbeat so the player count stays current without event wiring.
  host(code: string, get: () => { mode: number; players: number }) {
    this.hostCode = code.toUpperCase();
    this.hostGet = get;
    this.beat();
  }

  // Pull our room from the directory (empty retained payload deletes it).
  unhost() {
    if (this.hostCode)
      this.pub(ROOMS_TOPIC + this.hostCode, '', true);
    this.hostCode = null;
    this.hostGet = null;
  }

  close() {
    this.wantOpen = false;
    this.unhost();
    this.stopLoops();
    if (this.retryTimer) { clearTimeout(this.retryTimer); this.retryTimer = null; }
    this.reconnecting = false;
    try { this.ws?.close(); } catch { /* ignore */ }
    this.ws = null;
  }
}