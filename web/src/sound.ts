// Simple procedural audio using Web Audio API
export class SoundManager {
  private ctx: AudioContext | null = null;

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

  private playTone(freq: number, duration: number, decay: number, type: OscillatorType = 'sawtooth') {
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') this.ctx.resume();

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.5, now + duration);

    gain.gain.setValueAtTime(0.15, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(this.ctx.destination);

    osc.start(now);
    osc.stop(now + duration);
  }

  private playNoise(duration: number, decay: number) {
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
    gain.gain.setValueAtTime(0.1, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    source.connect(gain);
    gain.connect(this.ctx.destination);
    source.start(now);
  }

  playShoot(weaponType: number) {
    switch (weaponType) {
      case 0: // fist
        this.playTone(150, 0.08, 15, 'sine');
        break;
      case 1: // pistol
        this.playNoise(0.15, 8);
        this.playTone(200, 0.1, 10, 'sawtooth');
        break;
      case 2: // shotgun
        this.playNoise(0.25, 5);
        this.playTone(100, 0.2, 6, 'sawtooth');
        break;
      case 3: // chaingun
        this.playNoise(0.1, 12);
        this.playTone(250, 0.08, 10, 'square');
        break;
      case 4: // rocket
        this.playNoise(0.35, 4);
        this.playTone(80, 0.3, 4, 'sawtooth');
        break;
      case 5: // plasma
        this.playTone(800, 0.1, 12, 'sine');
        this.playTone(600, 0.12, 10, 'sine');
        break;
      case 6: // BFG
        this.playNoise(0.5, 3);
        this.playTone(60, 0.4, 3, 'sawtooth');
        break;
      default:
        this.playTone(300, 0.12, 8, 'sawtooth');
    }
  }

  playHit() {
    this.playTone(400, 0.08, 15, 'square');
  }

  playEnemyDeath() {
    this.playTone(150, 0.3, 5, 'sawtooth');
    this.playNoise(0.2, 6);
  }

  playPickup() {
    this.playTone(600, 0.15, 8, 'sine');
    setTimeout(() => { if (this.ctx) this.playTone(800, 0.1, 8, 'sine'); }, 80);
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
