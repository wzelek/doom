// WebRTC transport for multiplayer. Two modes:
//
//   manual — LAN/hotspot, zero internet. The host generates a compact
//            connection code, the joiner pastes it and generates a reply
//            code, which goes back to the host. Host ICE candidates only
//            (iceServers empty unless a custom ICE list is configured), so no
//            internet is required at all.
//   room   — quick match over the internet. The host registers a short room
//            code on the public PeerJS broker; joiners type the code and
//            connect. The broker only pairs peers (signalling) — gameplay
//            traffic then flows directly peer-to-peer. Public STUN is on by
//            default; symmetric/CGNAT networks need TURN — supply your own
//            relay through the custom ICE list (see getIceServers).
//
// Two data channels per peer:
//   reliable — ordered, for game events (join, damage, pickups, victory)
//   fast     — unordered/unreliable, for 20 Hz state snapshots (stale frames
//              are worse than lost ones)

import { Peer } from 'peerjs';
import type { DataConnection } from 'peerjs';

// Public STUN fallbacks for room mode. TURN credentials are deployment-
// specific and intentionally NOT hard-coded: configure them at runtime via
//   window.__DOOMCRAFT_ICE__ = [...]  (script before the game)
//   localStorage['doomcraft:ice'] = JSON.stringify([...])
//   ?ice=<JSON array>                 (URL, handy for testing)
// e.g. [{ urls: 'turn:relay.example:3478', username: 'u', credential: 'p' }]
const DEFAULT_STUN: RTCIceServer[] = [
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.l.google.com:19302' },
];

function parseIceList(raw: unknown): RTCIceServer[] | null {
  if (!Array.isArray(raw)) return null;
  const out: RTCIceServer[] = [];
  for (const e of raw) {
    if (!e || typeof e !== 'object') continue;
    const urls = (e as any).urls;
    const validUrls = typeof urls === 'string'
      ? urls
      : Array.isArray(urls) && urls.length > 0 &&
        urls.every((u: unknown) => typeof u === 'string')
        ? urls : null;
    if (!validUrls) continue;
    const s: RTCIceServer = { urls: validUrls };
    if (typeof (e as any).username === 'string') s.username = (e as any).username;
    if (typeof (e as any).credential === 'string') s.credential = (e as any).credential;
    out.push(s);
  }
  return out.length ? out : null;
}

export function getIceServers(manual: boolean): RTCIceServer[] {
  try {
    const custom = parseIceList((globalThis as any).__DOOMCRAFT_ICE__)
      ?? parseIceList(JSON.parse(localStorage.getItem('doomcraft:ice') || 'null'))
      ?? parseIceList(JSON.parse(new URLSearchParams(location.search).get('ice') || 'null'));
    if (custom) return custom;
  } catch { /* bad config: fall through to defaults */ }
  return manual ? [] : DEFAULT_STUN;
}

// PeerJS options: the broker needs STUN/TURN in its peer config too, or the
// P2P link falls back to host candidates and fails across NATs.
const peerOpts = () => ({ config: { iceServers: getIceServers(false) } });

export interface NetPeer {
  id: number;          // host-assigned player id (2, 3, ...); 0 before join
  name: string;
  pc: RTCPeerConnection | null;              // manual mode only
  reliable: RTCDataChannel | null;
  fast: RTCDataChannel | null;
  brokerId?: string;                          // room mode: remote PeerJS id
  conns?: Map<string, DataConnection>;        // room mode: label -> connection
}

// SDP lines we keep when compacting a code (everything else is boilerplate
// Chrome adds; a minimal SDP with these lines is still valid for
// setRemoteDescription). Host candidates only — they are all we need on a LAN.
const SDP_KEEP_LINE = /^(v=|o=|s=|t=|m=|c=)/;
const SDP_KEEP_ATTR = /^a=(ice-ufrag|ice-pwd|fingerprint|setup|mid|rtcp-mux|sctp-port)/;

export class Net {
  isHost = false;
  myId = 1;                       // host is always player 1
  myName = 'YOU';
  peers: NetPeer[] = [];          // host: all clients; client: single peer
  nextId = 2;
  private pendingAnswers: NetPeer[] = []; // host: peers awaiting an answer paste
  private brokerPeer: Peer | null = null; // room mode: our broker connection

  onMessage: (fromId: number, msg: any) => void = () => {};
  onPeerOpen: (id: number) => void = () => {};
  onPeerClose: (id: number) => void = () => {};
  onStatus: (s: string) => void = () => {};

  // ---- code (de)serialisation ------------------------------------------------

  static encode(sdp: string): string {
    const compact = sdp.split('\r\n').filter((l) =>
      SDP_KEEP_LINE.test(l) || SDP_KEEP_ATTR.test(l) ||
      (/^a=candidate:/.test(l) && l.includes(' typ host '))).join('\r\n');
    // the SDP parser requires a CRLF-terminated last line
    return btoa(compact.endsWith('\r\n') ? compact : compact + '\r\n');
  }

  static decode(code: string): string {
    let sdp = atob(code.trim().replace(/\s+/g, ''));
    // libwebrtc's parser rejects a final line that is not CRLF-terminated
    if (!sdp.endsWith('\r\n')) sdp += '\r\n';
    return sdp;
  }

  // ---- peer plumbing ----------------------------------------------------------

  private newPc(id: number): NetPeer {
    // manual mode: host candidates by default (works with no internet);
    // a custom ICE list (e.g. TURN) switches it to full NAT traversal too
    const pc = new RTCPeerConnection({ iceServers: getIceServers(true) });
    const peer: NetPeer = { id, name: '', pc, reliable: null, fast: null };
    pc.ondatachannel = (ev) => this.bindChannel(peer, ev.channel);
    pc.onconnectionstatechange = () => {
      const s = pc.connectionState;
      this.onStatus(s);
      if (s === 'failed' || s === 'closed') this.dropPeer(peer);
    };
    return peer;
  }

  private bindChannel(peer: NetPeer, ch: RTCDataChannel) {
    if (ch.label === 'reliable') peer.reliable = ch;
    else peer.fast = ch;
    ch.onopen = () => {
      if (peer.reliable?.readyState === 'open' && peer.fast?.readyState === 'open')
        this.onPeerOpen(peer.id);
    };
    ch.onmessage = (ev) => {
      let msg: any;
      try { msg = JSON.parse(ev.data as string); } catch { return; }
      this.onMessage(peer.id, msg);
    };
    ch.onclose = () => this.dropPeer(peer);
  }

  private dropPeer(peer: NetPeer) {
    const i = this.peers.indexOf(peer);
    if (i >= 0) { this.peers.splice(i, 1); this.onPeerClose(peer.id); }
    try { peer.pc?.close(); } catch { /* already closed */ }
    if (peer.conns) for (const c of peer.conns.values()) { try { c.close(); } catch { /* */ } }
  }

  // ---- room mode (quick match via the public PeerJS broker) -------------------

  // Host: register the room code on the broker. Throws 'ROOM-TAKEN' when the
  // id collides with another live room (caller should retry with a new code).
  async hostRoom(code: string): Promise<void> {
    this.isHost = true;
    const peer = new Peer(Net.roomId(code), peerOpts());
    this.brokerPeer = peer;
    peer.on('connection', (conn) => this.acceptBrokerConn(conn));
    await new Promise<void>((resolve, reject) => {
      peer.on('open', () => resolve());
      peer.on('error', (err: any) => {
        this.brokerPeer = null;
        try { peer.destroy(); } catch { /* */ }
        reject(new Error(err?.type === 'unavailable-id' ? 'ROOM-TAKEN' : 'BROKER: ' + err?.type));
      });
    });
  }

  // The broker delivers one DataConnection per peer.connect() call; the host
  // groups them by the remote PeerJS id into a single NetPeer (reliable+fast).
  private acceptBrokerConn(conn: DataConnection) {
    let peer = this.peers.find((p) => p.brokerId === conn.peer);
    if (!peer) {
      peer = {
        id: this.nextId++, name: '', pc: null, reliable: null, fast: null,
        brokerId: conn.peer, conns: new Map(),
      };
      this.peers.push(peer);
    }
    this.bindBrokerConn(peer, conn);
  }

  private bindBrokerConn(peer: NetPeer, conn: DataConnection) {
    const label = conn.label === 'fast' ? 'fast' : 'reliable';
    peer.conns!.set(label, conn);
    conn.on('data', (d) => this.onMessage(peer!.id, d));
    conn.on('close', () => this.dropPeer(peer!));
    conn.on('error', () => this.dropPeer(peer!));
    conn.on('open', () => this.checkBrokerOpen(peer!));
    this.checkBrokerOpen(peer);
  }

  private checkBrokerOpen(peer: NetPeer) {
    const r = peer.conns!.get('reliable'), f = peer.conns!.get('fast');
    if (r?.open && f?.open) this.onPeerOpen(peer.id);
  }

  // Joiner: connect to a room code. Throws 'NO-SUCH-ROOM' / 'BROKER: ...'.
  async joinRoom(code: string): Promise<void> {
    this.isHost = false;
    const peer = new Peer(peerOpts());
    this.brokerPeer = peer;
    await new Promise<void>((resolve, reject) => {
      peer.on('open', () => resolve());
      peer.on('error', (err: any) => {
        this.brokerPeer = null;
        try { peer.destroy(); } catch { /* */ }
        reject(new Error(err?.type === 'peer-unavailable' ? 'NO-SUCH-ROOM'
          : 'BROKER: ' + err?.type));
      });
    });
    const me: NetPeer = {
      id: 0, name: '', pc: null, reliable: null, fast: null, conns: new Map(),
    };
    this.peers = [me];
    const mk = (label: string, reliable: boolean) => {
      const conn = peer.connect(Net.roomId(code), {
        serialization: 'json', label, reliable,
      });
      this.bindBrokerConn(me, conn);
    };
    mk('reliable', true);
    mk('fast', false);
  }

  static roomId(code: string): string { return 'dmc9-' + code.toUpperCase(); }

  private waitGather(peer: NetPeer): Promise<void> {
    const pc = peer.pc!; // manual-mode peers always have a PC
    if (pc.iceGatheringState === 'complete') return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => {
        pc.removeEventListener('icegatheringstatechange', check);
        clearTimeout(timer);
        resolve();
      };
      const check = () => { if (pc.iceGatheringState === 'complete') done(); };
      pc.addEventListener('icegatheringstatechange', check);
      const timer = setTimeout(done, 3000); // LAN gathering is instant; safety net
    });
  }

  // ---- host flow ----------------------------------------------------------------

  // Generates one offer code for a new player. Call again for each additional
  // player ("add next player"). Answers must be pasted back in the same order.
  async hostOffer(): Promise<string> {
    this.isHost = true;
    const peer = this.newPc(this.nextId++);
    this.peers.push(peer);
    this.pendingAnswers.push(peer);
    const pc = peer.pc!;
    this.bindChannel(peer, pc.createDataChannel('reliable', { ordered: true }));
    this.bindChannel(peer, pc.createDataChannel('fast', { ordered: false, maxRetransmits: 0 }));
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await this.waitGather(peer);
    return Net.encode(pc.localDescription!.sdp);
  }

  // Host pastes the joiner's reply code (oldest pending offer first).
  async acceptAnswer(code: string): Promise<void> {
    const peer = this.pendingAnswers.shift();
    if (!peer) throw new Error('no pending offer');
    await peer.pc!.setRemoteDescription({ type: 'answer', sdp: Net.decode(code) });
  }

  // ---- client flow ----------------------------------------------------------------

  // Joiner pastes the host's offer code, gets a reply code to send back.
  async joinOffer(code: string): Promise<string> {
    this.isHost = false;
    const peer = this.newPc(0); // real id arrives in the host's welcome message
    this.peers = [peer];
    const pc = peer.pc!; // manual-mode peers always have a PC
    await pc.setRemoteDescription({ type: 'offer', sdp: Net.decode(code) });
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await this.waitGather(peer);
    return Net.encode(pc.localDescription!.sdp);
  }

  // ---- messaging --------------------------------------------------------------------

  private channelFor(peer: NetPeer, reliable: boolean): RTCDataChannel | null {
    return reliable ? peer.reliable : peer.fast;
  }

  // id < 0 (or omitted) = broadcast to every peer (host); client: its only peer
  send(msg: any, id = -1, reliable = true) {
    for (const peer of this.peers) {
      if (id >= 0 && peer.id !== id) continue;
      if (peer.conns) {
        // room mode: PeerJS serializes objects itself ('json' serialization)
        const conn = peer.conns.get(reliable ? 'reliable' : 'fast');
        if (conn?.open) { try { conn.send(msg); } catch { /* drop */ } }
        continue;
      }
      const ch = this.channelFor(peer, reliable);
      if (ch && ch.readyState === 'open') {
        try { ch.send(JSON.stringify(msg)); } catch { /* drop */ }
      }
    }
  }

  peerOpen(id: number): boolean {
    const p = this.peers.find(p => p.id === id);
    if (!p) return false;
    if (p.conns) return p.conns.get('reliable')?.open === true;
    return p.reliable?.readyState === 'open';
  }

  // Host: drop a peer (room-full kick). Fires onPeerClose like any disconnect.
  kick(id: number) {
    const peer = this.peers.find(p => p.id === id);
    if (peer) this.dropPeer(peer);
  }

  close() {
    for (const peer of [...this.peers]) this.dropPeer(peer);
    try { this.brokerPeer?.destroy(); } catch { /* */ }
    this.brokerPeer = null;
  }
}