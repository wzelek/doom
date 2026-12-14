// WebRTC transport for LAN multiplayer (phone hotspot, no internet needed).
// Signalling is manual: the host generates a compact connection code, the
// joiner pastes it and generates a reply code, which goes back to the host.
// Both sides then talk directly over the local network (host ICE candidates
// only — iceServers is empty, so zero internet required).
//
// Two data channels per peer:
//   reliable — ordered, for game events (join, damage, pickups, victory)
//   fast     — unordered/unreliable, for 20 Hz state snapshots (stale frames
//              are worse than lost ones)

export interface NetPeer {
  id: number;          // host-assigned player id (2, 3, ...); 0 before join
  name: string;
  pc: RTCPeerConnection;
  reliable: RTCDataChannel | null;
  fast: RTCDataChannel | null;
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
    const pc = new RTCPeerConnection({ iceServers: [] }); // LAN-only: no STUN/TURN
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
    try { peer.pc.close(); } catch { /* already closed */ }
  }

  private waitGather(peer: NetPeer): Promise<void> {
    const pc = peer.pc;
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
    this.bindChannel(peer, peer.pc.createDataChannel('reliable', { ordered: true }));
    this.bindChannel(peer, peer.pc.createDataChannel('fast', { ordered: false, maxRetransmits: 0 }));
    const offer = await peer.pc.createOffer();
    await peer.pc.setLocalDescription(offer);
    await this.waitGather(peer);
    return Net.encode(peer.pc.localDescription!.sdp);
  }

  // Host pastes the joiner's reply code (oldest pending offer first).
  async acceptAnswer(code: string): Promise<void> {
    const peer = this.pendingAnswers.shift();
    if (!peer) throw new Error('no pending offer');
    await peer.pc.setRemoteDescription({ type: 'answer', sdp: Net.decode(code) });
  }

  // ---- client flow ----------------------------------------------------------------

  // Joiner pastes the host's offer code, gets a reply code to send back.
  async joinOffer(code: string): Promise<string> {
    this.isHost = false;
    const peer = this.newPc(0); // real id arrives in the host's welcome message
    this.peers = [peer];
    await peer.pc.setRemoteDescription({ type: 'offer', sdp: Net.decode(code) });
    const answer = await peer.pc.createAnswer();
    await peer.pc.setLocalDescription(answer);
    await this.waitGather(peer);
    return Net.encode(peer.pc.localDescription!.sdp);
  }

  // ---- messaging --------------------------------------------------------------------

  private channelFor(peer: NetPeer, reliable: boolean): RTCDataChannel | null {
    return reliable ? peer.reliable : peer.fast;
  }

  // id < 0 (or omitted) = broadcast to every peer (host); client: its only peer
  send(msg: any, id = -1, reliable = true) {
    for (const peer of this.peers) {
      if (id >= 0 && peer.id !== id) continue;
      const ch = this.channelFor(peer, reliable);
      if (ch && ch.readyState === 'open') {
        try { ch.send(JSON.stringify(msg)); } catch { /* drop */ }
      }
    }
  }

  peerOpen(id: number): boolean {
    const p = this.peers.find(p => p.id === id);
    return !!p && p.reliable?.readyState === 'open';
  }

  close() {
    for (const peer of [...this.peers]) this.dropPeer(peer);
  }
}