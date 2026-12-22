// Simple procedural audio using Web Audio API
interface Spatial { pan: number; vol: number }

export class SoundManager {
  private ctx: AudioContext | null = null;
  // listener transform (position + facing deg), updated by the game each frame
  private lx = 0;
  private ly = 0;
  private la = 0;
  // ambient layer (built once by startAmbient, mixed by district + night)
  private ambWind: GainNode | null = null;
  private ambLava: GainNode | null = null;
  private ambHum: GainNode | null = null;
  private ambDrone: GainNode | null = null;
  private ambientOn = false;

  setListener(x: number, y: number, angleDeg: number) {
    this.lx = x; this.ly = y; this.la = angleDeg;
  }

  // Stereo pan from the bearing to the source (projected onto the listener's
  // right vector) + distance falloff; null = out of earshot.
  private spatial(x: number, y: number, range = 26): Spatial | null {
    const dx = x - this.lx, dy = y - this.ly;
    const d = Math.hypot(dx, dy);
    if (d > range) return null;
    const la = this.la * Math.PI / 180;
    const pan = (-Math.sin(la) * dx + Math.cos(la) * dy) / (d || 1);
    const fall = 1 - d / range;
    return { pan: Math.max(-1, Math.min(1, pan)) * 0.85, vol: 0.2 + 0.8 * fall };
  }

  init() {
    try {
      this.ctx = new AudioContext();
    } catch {
      // Audio not supported
    }
  }

  // Mobile browsers start the context suspended; resume it from a user gesture
  resume() {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  }

  private playTone(freq: number, duration: number, decay: number,
                   type: OscillatorType = 'sawtooth', sp?: Spatial | null) {
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') this.ctx.resume();

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.5, now + duration);

    const v = sp ? sp.vol : 1;
    gain.gain.setValueAtTime(0.15 * v, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    this.output(gain, sp);

    osc.start(now);
    osc.stop(now + duration);
  }

  // gain -> (panner ->) destination
  private output(gain: GainNode, sp?: Spatial | null) {
    if (!this.ctx) return;
    if (sp) {
      const p = this.ctx.createStereoPanner();
      p.pan.value = sp.pan;
      gain.connect(p);
      p.connect(this.ctx.destination);
    } else {
      gain.connect(this.ctx.destination);
    }
  }

  private playNoise(duration: number, decay: number, sp?: Spatial | null,
                    gainMul = 1) {
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') this.ctx.resume();

    const now = this.ctx.currentTime;
    const bufferSize = this.ctx.sampleRate * duration;
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-decay * i / this.ctx.sampleRate);
    }

    const source = this.ctx.createBufferSource();
    source.buffer = buffer;

    const gain = this.ctx.createGain();
    const v = sp ? sp.vol : 1;
    gain.gain.setValueAtTime(0.1 * v * gainMul, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    source.connect(gain);
    this.output(gain, sp);
    source.start(now);
  }

  playShoot(weaponType: number, sp?: Spatial | null) {
    switch (weaponType) {
      case 0: // fist
        this.playTone(150, 0.08, 15, 'sine', sp);
        break;
      case 1: // pistol
        this.playNoise(0.15, 8, sp);
        this.playTone(200, 0.1, 10, 'sawtooth', sp);
        break;
      case 2: // shotgun
        this.playNoise(0.25, 5, sp);
        this.playTone(100, 0.2, 6, 'sawtooth', sp);
        break;
      case 3: // chaingun
        this.playNoise(0.1, 12, sp);
        this.playTone(250, 0.08, 10, 'square', sp);
        break;
      case 4: // rocket
        this.playNoise(0.35, 4, sp);
        this.playTone(80, 0.3, 4, 'sawtooth', sp);
        break;
      case 5: // plasma
        this.playTone(800, 0.1, 12, 'sine', sp);
        this.playTone(600, 0.12, 10, 'sine', sp);
        break;
      case 6: // BFG
        this.playNoise(0.5, 3, sp);
        this.playTone(60, 0.4, 3, 'sawtooth', sp);
        break;
      default:
        this.playTone(300, 0.12, 8, 'sawtooth', sp);
    }
  }

  // Gunshots from somewhere else in the world (MP shotfx, AI): wider radius
  // than critter sounds so distant fire stays audible but quiet.
  playShootAt(weaponType: number, x: number, y: number) {
    const sp = this.spatial(x, y, 42);
    if (sp) this.playShoot(weaponType, sp);
  }

  // Critter death pop, panned + attenuated by distance; silent out of earshot
  playEnemyDeathAt(x: number, y: number) {
    const sp = this.spatial(x, y);
    if (!sp) return;
    this.playTone(150, 0.3, 5, 'sawtooth', sp);
    this.playNoise(0.2, 6, sp);
  }

  // Explosions: loud and far — wider radius, but still directional
  playExplosionAt(x: number, y: number) {
    const sp = this.spatial(x, y, 40);
    this.playNoise(0.5, 5, sp);
    this.playTone(55, 0.5, 5, 'sine', sp);
    this.playTone(110, 0.3, 7, 'sine', sp);
  }

  // Critter melee lunge: a growl + snap from the attacker's position, so the
  // player hears WHERE the bite came from (the pain groan stays centred).
  playEnemyAttackAt(x: number, y: number) {
    const sp = this.spatial(x, y);
    if (!sp) return;
    this.playTone(90, 0.18, 9, 'sawtooth', sp);
    this.playNoise(0.1, 12, sp);
  }

  // ---- ambient layer (P2 #13) ------------------------------------------------
  // Four persistent mix buses built once; the game nudges their gains per
  // district (setAmbientZone) and time of day (setNightAmount). All ramps are
  // setTargetAtTime so crossfades never click. Silent until resumed by a user
  // gesture (standard autoplay policy) — nodes may be created while suspended.
  startAmbient() {
    if (!this.ctx || this.ambientOn) return;
    this.ambientOn = true;
    const ctx = this.ctx;

    // shared 2 s white-noise loop
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const noiseBus = (type: BiquadFilterType, freq: number, q: number) => {
      const src = ctx.createBufferSource();
      src.buffer = buf; src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(f); f.connect(g); g.connect(ctx.destination);
      src.start();
      return g;
    };
    this.ambWind = noiseBus('lowpass', 480, 0.7);   // open-air wind
    this.ambLava = noiseBus('lowpass', 110, 1.3);   // molten rumble

    // industrial hum: two detuned saws through a lowpass (beating = machines)
    const humG = ctx.createGain(); humG.gain.value = 0;
    const hf = ctx.createBiquadFilter();
    hf.type = 'lowpass'; hf.frequency.value = 240;
    for (const f of [54, 54.7]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth'; o.frequency.value = f;
      o.connect(hf); o.start();
    }
    hf.connect(humG); humG.connect(ctx.destination);
    this.ambHum = humG;

    // night drone: a fifth apart, slow tremolo, gated by night amount
    const droneG = ctx.createGain(); droneG.gain.value = 0;
    const trem = ctx.createGain(); trem.gain.value = 0.7;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.11;
    const lfoG = ctx.createGain(); lfoG.gain.value = 0.3;
    lfo.connect(lfoG); lfoG.connect(trem.gain); lfo.start();
    for (const f of [55, 82.41]) {
      const o = ctx.createOscillator();
      o.type = 'sine'; o.frequency.value = f;
      o.connect(trem); o.start();
    }
    trem.connect(droneG); droneG.connect(ctx.destination);
    this.ambDrone = droneG;
  }

  // District mix (map.ts zoneAt): wind everywhere, lava rumble + machine hum
  // where they belong. Index order matches ZONE_* constants.
  setAmbientZone(zone: number) {
    if (!this.ctx || !this.ambWind || !this.ambLava || !this.ambHum) return;
    const now = this.ctx.currentTime, tc = 0.8;
    const mixes = [
      [0.045, 0, 0],      // fortress: open wind over brick
      [0.018, 0.10, 0],   // lava fields: the rumble dominates
      [0.05, 0, 0.008],   // forest: wind through the canopy
      [0.024, 0, 0.06],   // industrial: machinery hum
      [0.04, 0, 0.02],    // plaza: neutral
    ];
    const m = mixes[Math.max(0, Math.min(4, zone))];
    this.ambWind.gain.setTargetAtTime(m[0], now, tc);
    this.ambLava.gain.setTargetAtTime(m[1], now, tc);
    this.ambHum.gain.setTargetAtTime(m[2], now, tc);
  }

  // 0 = full day (drone silent), 1 = deep night (drone audible)
  setNightAmount(n: number) {
    if (!this.ctx || !this.ambDrone) return;
    this.ambDrone.gain.setTargetAtTime(
      0.05 * Math.max(0, Math.min(1, n)), this.ctx.currentTime, 2.5);
  }

  // ---- adaptive music (P2 #13) ------------------------------------------------
  // A minor-pentatonic arpeggio + bass pulse scheduled a half-beat ahead by a
  // 120 ms lookahead loop; tempo, note level and a tension tick scale with
  // `intensity` (nearby critters / low HP). Silent at intensity 0 (menus,
  // deathmatch lulls) so it never fights the ambient beds.
  private musicGain: GainNode | null = null;
  private musicTimer: number | null = null;
  private musicNext = 0;
  private musicStep = 0;
  private musicIntensity = 0;
  private musicCur = 0;

  startMusic() {
    if (!this.ctx || this.musicGain) return;
    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = 0.55;
    this.musicGain.connect(this.ctx.destination);
    this.musicNext = this.ctx.currentTime + 0.5;
    this.musicTimer = window.setInterval(() => this.scheduleMusic(), 120);
  }

  setMusicIntensity(x: number) {
    this.musicIntensity = Math.max(0, Math.min(1, x));
  }

  private scheduleMusic() {
    const ctx = this.ctx;
    if (!ctx || !this.musicGain) return;
    this.musicCur += (this.musicIntensity - this.musicCur) * 0.08;
    if (this.musicCur < 0.01 && this.musicIntensity < 0.01) {
      this.musicCur = 0;
      this.musicNext = Math.max(this.musicNext, ctx.currentTime + 0.2);
      return;
    }
    // resync after a suspended-context stall (autoplay policy, tab sleep)
    if (this.musicNext < ctx.currentTime - 0.5) this.musicNext = ctx.currentTime + 0.1;
    const ahead = ctx.currentTime + 0.4;
    const bpm = 84 + 40 * this.musicCur;      // tempo rises with the fight
    const beat = 60 / bpm;
    const scale = [220, 261.63, 293.66, 329.63, 392.0];  // A minor pentatonic
    while (this.musicNext < ahead) {
      const t = this.musicNext;
      const step = this.musicStep++;
      const n = scale[step % 5] * (step % 16 >= 8 ? 2 : 1);
      this.musicNote(n, t, beat * 0.9, 0.05 + 0.10 * this.musicCur, 'triangle');
      if (step % 4 === 0) {
        this.musicNote(110, t, beat * 1.6, 0.07 + 0.12 * this.musicCur, 'sine');
      }
      if (step % 8 === 4 && this.musicCur > 0.5) {
        this.musicNote(880, t, 0.08, 0.035, 'square');   // tension tick
      }
      this.musicNext += beat / 2;
    }
  }

  private musicNote(freq: number, t: number, dur: number, vol: number,
                    type: OscillatorType) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(this.musicGain!);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  // Distant thunder: a long noise crack over two low sine rumbles (the game
  // delays it behind the lightning flash for the distance feel)
  playThunder() {
    if (!this.ctx) return;
    this.playNoise(1.3, 1.1, null, 2.6);
    this.playTone(46, 1.5, 1.4, 'sine');
    this.playTone(34, 1.9, 1.1, 'sine');
  }

  playHit() {
    this.playTone(400, 0.08, 15, 'square');
  }

  // Bullet impact on an obstacle, flavoured by the material code shared with
  // map.rayHit / Game.spawnImpactFx: metal pings, stone/brick thuds, wood
  // cracks, foliage rustles, lava sizzles, plasma whines. Positional + quiet:
  // it sits under the gunshot, never over it.
  playImpact(mat: number, x: number, y: number) {
    const sp = this.spatial(x, y, 22);
    switch (mat) {
      case 2: // metal
        this.playNoise(0.05, 45, sp, 0.5);
        this.playTone(2100, 0.05, 20, 'square', sp);
        break;
      case 7: // plasma energy (caller-side code; not produced by rayHit)
        this.playTone(880, 0.09, 14, 'sine', sp);
        this.playNoise(0.05, 30, sp, 0.3);
        break;
      case 4: // lava
        this.playNoise(0.12, 14, sp, 0.45);
        break;
      case 1: case 3: case 6: // brick / wood / dirt
        this.playNoise(0.07, 30, sp, 0.45);
        this.playTone(140, 0.06, 18, 'sine', sp);
        break;
      case 5: // foliage
        this.playNoise(0.08, 24, sp, 0.3);
        break;
      default: // stone
        this.playNoise(0.06, 32, sp, 0.4);
        this.playTone(110, 0.05, 20, 'sine', sp);
        break;
    }
  }

  // Level-up fanfare: a quick rising arpeggio (distinct from the pickup chime
  // so a level crossing always reads as the bigger event).
  playLevelUp() {
    const seq: [number, number][] = [[523, 0], [659, 90], [784, 180], [1047, 270]];
    for (const [f, ms] of seq)
      setTimeout(() => { if (this.ctx) this.playTone(f, 0.14, 6, 'square'); }, ms);
  }

  // Achievement unlocked: bright two-note confirmation.
  playAch() {
    this.playTone(880, 0.09, 6, 'sine');
    setTimeout(() => { if (this.ctx) this.playTone(1175, 0.12, 6, 'sine'); }, 100);
  }

  playEnemyDeath() {
    this.playTone(150, 0.3, 5, 'sawtooth');
    this.playNoise(0.2, 6);
  }

  playPickup() {
    this.playTone(600, 0.15, 8, 'sine');
    setTimeout(() => { if (this.ctx) this.playTone(800, 0.1, 8, 'sine'); }, 80);
  }

  playCoin() {
    // two-step high blip
    this.playTone(950, 0.07, 6, 'square');
    setTimeout(() => { if (this.ctx) this.playTone(1400, 0.09, 6, 'square'); }, 60);
  }

  playCrystal() {
    // rising sparkle arpeggio for the invulnerability crystal
    this.playTone(520, 0.1, 7, 'sine');
    setTimeout(() => { if (this.ctx) this.playTone(780, 0.1, 7, 'sine'); }, 70);
    setTimeout(() => { if (this.ctx) this.playTone(1160, 0.14, 7, 'sine'); }, 140);
  }

  playNova() {
    // big boom + shimmer sweep
    this.playNoise(0.7, 4.5);
    this.playTone(70, 0.6, 4.5, 'sine');
    this.playTone(220, 0.35, 6, 'sawtooth');
    setTimeout(() => { if (this.ctx) this.playTone(880, 0.25, 5, 'sine'); }, 90);
  }

  playStep() {
    this.playNoise(0.05, 20);
  }

  playHurt() {
    // Low descending groan
    this.playTone(160, 0.25, 8, 'sawtooth');
  }

  playExplosion() {
    this.playNoise(0.5, 5);
    this.playTone(55, 0.5, 5, 'sine');
    this.playTone(110, 0.3, 7, 'sine');
  }

  playWeaponPickup() {
    // Rising two-tone chirp
    this.playTone(500, 0.12, 8, 'sine');
    setTimeout(() => { if (this.ctx) this.playTone(750, 0.18, 6, 'sine'); }, 90);
  }

  playVictory() {
    this.playTone(440, 0.5, 3, 'sine');
    setTimeout(() => { if (this.ctx) this.playTone(660, 0.6, 2.5, 'sine'); }, 200);
  }

  shutdown() {
    this.ctx?.close();
  }
}
