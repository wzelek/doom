import { RENDER_W, RENDER_H, PI, MAP_W, MAP_H, MAX_ENEMIES, MAX_PLAYERS, MOUSE_SENS,
  RES_STEPS, setRenderScale,
  ENTITY_IDLE, ENTITY_DEAD, ENTITY_DYING, ENTITY_WALKING, ENTITY_ATTACKING,
  WEAPON_FIST, WEAPON_PISTOL, WEAPON_SHOTGUN, WEAPON_CHAINGUN,
  WEAPON_ROCKET_LAUNCHER, WEAPON_PLASMA, WEAPON_BFG,
  WEAPON_DAMAGE, WEAPON_FIRE_RATE, ENEMY_STATS,
  PICKUP_HEALTH, PICKUP_ARMOR, PICKUP_AMMO, PICKUP_ROCKET_GUN,
  PICKUP_PLASMA_GUN, PICKUP_BFG, PICKUP_ROCKET_AMMO, PICKUP_PLASMA_AMMO,
  PICKUP_BFG_AMMO, PICKUP_SHELLS, PICKUP_BELTS,
  MODE_COOP, MODE_SURVIVAL, MODE_DM, MODE_NAMES, FRAG_LIMIT,
  DM_RESPAWN_DELAY, COOP_RESPAWN_DELAY, ENEMY_FLUFF, DAY_LENGTH,
  DIFF_NORMAL, DIFFICULTY_MUL } from './types.js';
import { Player } from './player.js';
import { Enemy, Projectile, Pickup, Particle } from './entities.js';
import { Map, WALL_MAP, PLAYER_START, ENEMY_SPAWNS,
  PICKUP_SPAWNS, RESPAWN_POINTS, solidAt, zoneAt } from './map.js';
import { World3D, RemoteSprite } from './scene3d.js';
import { Renderer } from './renderer.js';
import { SoundManager } from './sound.js';
import { generateAllTextures } from './textures.js';
import { touch } from './touch.js';
import { Net } from './net.js';

interface Message { text: string; timer: number; color: number; }

// Hitscan weapon ballistics: [half-angle deg, range, damage].
// Ranges are tuned for the 64x64 open world — anything a player can SEE
// through the fog (~50 cells) is within reach.
const HITSCAN_PARAMS: Record<number, [number, number, number]> = {
  [WEAPON_FIST]: [6, 2.6, WEAPON_DAMAGE[WEAPON_FIST]],
  [WEAPON_PISTOL]: [4, 36, WEAPON_DAMAGE[WEAPON_PISTOL]],
  [WEAPON_SHOTGUN]: [12, 14, WEAPON_DAMAGE[WEAPON_SHOTGUN]],
  [WEAPON_CHAINGUN]: [4, 32, WEAPON_DAMAGE[WEAPON_CHAINGUN]],
  [WEAPON_BFG]: [20, 48, WEAPON_DAMAGE[WEAPON_BFG]],
};

// Another human in a multiplayer session. On the host it is a simulation
// target (enemies chase/attack it, other players frag it); on clients it is
// an interpolated sprite.
export class RemotePlayer {
  id: number; name: string;
  x = PLAYER_START.x; y = PLAYER_START.y; angle = 0;
  hp = 100; alive = true; weapon = WEAPON_PISTOL;
  frags = 0; deaths = 0;       // deathmatch scoreboard
  lastHitBy = 0;               // id of the last player that hurt this one
  // snapshot interpolation (client side)
  px = PLAYER_START.x; py = PLAYER_START.y;   // previous snapshot position
  tx = PLAYER_START.x; ty = PLAYER_START.y;   // latest position
  rx = PLAYER_START.x; ry = PLAYER_START.y;   // render position (lerped px->tx)
  snapT = 1;            // interp progress 0..1
  animT = 0; frame = 0;
  pendingHits: { amt: number; by: number; x?: number; y?: number }[] = []; // host: queued for broadcast

  constructor(id: number, name: string) { this.id = id; this.name = name; }

  // Damage lands here on the host (enemy melee, other players' shots); the
  // host is authoritative, so it also applies the damage locally and queues
  // a phit event; clients only ever subtract from rm.hp via phit.
  // byId: which player dealt it (0 = environment/enemies) — drives frag
  // attribution in deathmatch. (fromX, fromY) = damage source position,
  // forwarded so the victim's client can show the hit-direction arrow.
  takeHit(dmg: number, fromX?: number, fromY?: number, byId = 0) {
    const d = Math.round(dmg);
    this.pendingHits.push({ amt: d, by: byId, x: fromX, y: fromY });
    if (byId) this.lastHitBy = byId;
    this.hp = Math.max(0, this.hp - d);
  }
}

export class Game {
  private player = new Player();
  private map = new Map();
  private enemies: Enemy[] = [];
  private projectiles: Projectile[] = [];
  private pickups: Pickup[] = [];
  private particles: Particle[] = [];
  private messages: Message[] = [];
  private world: World3D | null = null;
  private renderer!: Renderer;
  private soundManager = new SoundManager();
  private gameTime = 0;
  hitMarker = 0;     // crosshair flashes when an enemy is hit
  shakeTimer = 0;    // screen shake
  ambientTimer = 0;  // ambient audio mix tick (2 Hz)
  weatherWanted = -1; // last weather target pushed to the 3D world (-1 = none yet)
  weatherForced = -1; // test/screenshot override (-1 = follow the cycle)
  shakeMag = 0;
  private lastStepBucket = 0; // footstep trigger (bobPhase / PI)

  private frameTime = 0;
  private frameCount = 0;
  private fps = 0;
  private fpsTimer = 0;
  // dynamic resolution (phones): step down when fps sags, back up with headroom
  private dynResTimer = 0;
  private resScaleIdx = 0;
  private paused = false;
  public gameActive = true;
  public deathScreen = false;
  public victoryScreen = false;
  public gameOverScreen = false;   // survival: every player is down
  public started = false;
  public touchDevice = false; // touch UI: swap "PRESS R" hints for taps
  private _loopRunning = false;

  // ---- multiplayer state (host-authoritative over WebRTC data channels) ----
  net: Net | null = null;
  mpActive = false;
  mpHost = false;
  myId = 1;                 // host is always 1; clients get ids from welcome
  myName = 'YOU';
  mpMode: number = MODE_COOP;   // CO-OP / SURVIVAL / DEATHMATCH (host picks)
  remotes: RemotePlayer[] = [];
  onClientReady: (() => void) | null = null;   // fired after welcome applied
  onHostStatus: ((s: string) => void) | null = null;
  private mpQueue: any[] = [];
  private mpTimer = 0;      // snapshot / transform send timer (20 Hz)
  // client-side enemy interpolation targets (parallel to this.enemies)
  private enTgtX: number[] = [];
  private enTgtY: number[] = [];
  private enSeen = new Uint8Array(MAX_ENEMIES); // scratch: slots in this snapshot
  // Host-side anti-abuse: per-peer message budget, position plausibility and
  // fire-rate caps (cheap sanity checks against cheats / malformed data)
  private mpRateN: number[] = [];   // messages in the current 1s window, by peer id
  private mpRateT: number[] = [];   // window start (performance.now)
  private mpLastShot: number[] = []; // last accepted shot/proj, by peer id
  private mpLastPosT: number[] = []; // last accepted 'pos', by peer id
  // Client: the host dropped — freeze with an explanation, then bail out
  hostLost = false;
  private hostLostT = 0;

  // ---- mode state ----
  wave = 0;                                  // survival wave number
  private waveState: 'intermission' | 'active' = 'intermission';
  private waveTimer = 0;
  private spawnTimer = 0;                    // continuous-horde director timer
  private pickupTimer = 0;                   // continuous pickup director timer
  private pkCooldown: number[] = [];          // slot: gameTime until it may respawn
  private pkPending = new Set<number>();     // client: locally taken, awaiting sync
  difficulty = DIFF_NORMAL;                 // menu-selected, persisted in localStorage
  private respawnTimer = 0;                  // own respawn countdown (MP)
  private winnerName = '';                   // deathmatch winner
  private killerName = '';                   // who fragged me (death screen)
  private lastHitBy = 0;                     // who last hurt the host player
  // DM round-end vote (P1 #9): while the victory screen is up, players pick
  // the next round's mode (1..3); the host tallies and applies the majority
  // on start (R/tap) or auto-starts when everybody has voted.
  private votes: number[] = [];              // by player id: 1..3 pick
  private myVote = 0;                        // 0 = no pick yet
  private voteRects: { x: number; y: number; w: number; h: number; m: number }[] = [];
  private canvasEl: HTMLCanvasElement | null = null; // HUD canvas (tap mapping)

  togglePause() { this.paused = !this.paused; }
  get isPaused() { return this.paused; }

  unlockAudio() { this.soundManager.resume(); }

  // Touch UI: cycle through owned weapons (fist and pistol always owned)
  cycleWeapon() {
    const order = [WEAPON_PISTOL, WEAPON_SHOTGUN, WEAPON_CHAINGUN,
      WEAPON_ROCKET_LAUNCHER, WEAPON_PLASMA, WEAPON_BFG];
    const p = this.player;
    const owned = (w: number) => w === WEAPON_PISTOL || w === WEAPON_CHAINGUN ||
      (w === WEAPON_SHOTGUN && p.ownsShotgun) || (w === WEAPON_ROCKET_LAUNCHER && p.ownsRocket) ||
      (w === WEAPON_PLASMA && p.ownsPlasma) || (w === WEAPON_BFG && p.ownsBfg);
    const ownedList = order.filter(owned);
    if (ownedList.length <= 1) return;
    const i = ownedList.indexOf(p.currentWeapon);
    this.selectWeapon(ownedList[(i + 1) % ownedList.length]);
  }

  // Mouse look: direct rotation in degrees, applied immediately
  onMouseMove(dx: number, dy = 0) {
    if (this.paused || !this.gameActive || this.deathScreen) return;
    this.player.angle += dx * MOUSE_SENS;
    while (this.player.angle < 0) this.player.angle += 360;
    while (this.player.angle >= 360) this.player.angle -= 360;
    // Vertical look (pixels of horizon shift), clamped
    this.player.pitch -= dy * 0.25;
    const pitchLimit = RENDER_H / 3;
    if (this.player.pitch > pitchLimit) this.player.pitch = pitchLimit;
    if (this.player.pitch < -pitchLimit) this.player.pitch = -pitchLimit;
  }

  init(glCanvas: HTMLCanvasElement, hudCanvas: HTMLCanvasElement) {
    generateAllTextures();
    this.map.load(WALL_MAP);
    this.resetGame(); // fills enemies/pickups -> sprite pool sizes for the 3D world
    this.canvasEl = hudCanvas;
    this.renderer = new Renderer(hudCanvas);
    this.soundManager.init();
    this.soundManager.startAmbient(); // buses built now; audible after first gesture
    this.soundManager.startMusic();   // adaptive arpeggio, silent at intensity 0
    this.world = new World3D(glCanvas, this.enemies.length, this.pickups.length,
      MAX_PLAYERS);
    // lightning flash -> thunder boom a moment later (distance feel)
    this.world.onThunder = () => {
      setTimeout(() => this.soundManager.playThunder(), 400 + Math.random() * 1200);
    };
  }

  // Enemy pool: MAX_ENEMIES slots; which ones are occupied depends on the mode
  // (fixed roster in CO-OP, recycled waves in SURVIVAL, none in DEATHMATCH).
  resetGame() {
    this.player.reset(PLAYER_START.x, PLAYER_START.y, PLAYER_START.angle);
    this.enemies.length = 0;
    for (let i = 0; i < MAX_ENEMIES; i++) this.enemies.push(new Enemy());
    for (const e of this.enemies) { e.inPlay = false; e.state = ENTITY_DEAD; e.health = 0; }
    this.applyModeToWorld();
    this.projectiles.length = 0;
    this.particles.length = 0;
    this.messages.length = 0;
    this.pickups.length = 0;
    this.pkPending.clear();
    this.pkCooldown.length = 0;
    for (let i = 0; i < PICKUP_SPAWNS.length; i++) {
      const p = new Pickup();
      p.reset(PICKUP_SPAWNS[i][0] + 0.5, PICKUP_SPAWNS[i][1] + 0.5, PICKUP_SPAWNS[i][2]);
      p.active = false; // the director seeds/trickles the stash in over time
      this.pickups.push(p);
      this.pkCooldown.push(0);
    }
    // opening stash: seeded by the authoritative side (host / single player);
    // clients receive the active set through the 20 Hz snapshots
    if (!this.mpActive || this.mpHost) this.seedPickups(14);
    this.pickupTimer = 4;
    this.deathScreen = false;
    this.victoryScreen = false;
    this.gameOverScreen = false;
    this.winnerName = '';
    this.killerName = '';
    this.lastHitBy = 0;
    this.votes.length = 0;
    this.myVote = 0;
    this.voteRects.length = 0;
    this.hitMarker = 0;
    this.shakeTimer = 0;
    this.paused = false;
    this.gameActive = true;
    this.wave = 0;
    this.waveState = 'intermission';
    this.waveTimer = 4;
    this.respawnTimer = 0;
    this.remotes.length = 0;
    this.enTgtX.length = this.enTgtY.length = 0;
  }

  // (Re)build the enemy roster for the current mode:
  //  CO-OP / single player — endless horde: the spawn director trickles
  //    monsters in over time (no fixed roster to clear)
  //  SURVIVAL — pool idle; waves spawn progressively (host drives)
  //  DEATHMATCH — no monsters at all, pure PvP
  private applyModeToWorld() {
    for (const e of this.enemies) e.release();
    this.player.totalEnemies = 0;
    this.spawnTimer = 2.0; // opening grace before the horde arrives
    if (this.mpMode === MODE_SURVIVAL) {
      this.waveState = 'intermission';
      this.waveTimer = 4;
    }
  }

  // ---- continuous horde director (single player + co-op) -------------------
  // There is no fixed monster count: monsters trickle in forever and the pace
  // ramps up the longer the game runs — early on one critter every few
  // seconds, later on bursts arrive roughly every second.
  private updateSpawnDirector(dt: number) {
    this.spawnTimer -= dt;
    if (this.spawnTimer > 0) return;
    const live = this.enemies.filter(e => e.inPlay && e.state < ENTITY_DYING).length;
    const cap = this.hordeCap();
    const burst = Math.min(cap - live, 2 + Math.floor(this.gameTime / 75));
    if (burst > 0) {
      const pts = this.pickSpawnPoints(burst, 12);
      const spawned: Enemy[] = [];
      for (const [x, y] of pts) {
        const slot = this.enemies.find(e => !e.inPlay || e.state === ENTITY_DEAD);
        if (!slot) break;
        const [sx, sy] = this.nudgeSpawn(slot, x, y);
        slot.reset(sx, sy, this.hordeType());
        this.applyDifficulty(slot);
        spawned.push(slot);
      }
      // after the opening minutes a bigger, tougher "elite" variant joins a
      // burst now and then (it drops loot when finally put down)
      if (spawned.length > 0 && this.gameTime > 75 &&
          Math.random() < Math.min(0.4, this.gameTime / 480)) {
        this.applyElite(spawned[(Math.random() * spawned.length) | 0]);
      }
    }
    this.spawnTimer = this.spawnInterval();
  }

  // Elite critter: 4x HP, hits 60% harder, slightly slower, 1.7x sprite
  // (scale applied at render time). Reset restores base stats, so this is
  // always applied right after reset() — never compounded.
  private applyElite(e: Enemy) {
    e.elite = true;
    e.maxHealth = Math.round(e.maxHealth * 4);
    e.health = e.maxHealth;
    e.damage = Math.round(e.damage * 1.6);
    e.moveSpeed *= 0.9;
  }

  // Elite loot: wake the nearest resting pickup slot where it fell.
  private dropLoot(e: Enemy) {
    let best = -1, bd = Infinity;
    this.pickups.forEach((p, i) => {
      if (p.active || this.pkCooldown[i] > this.gameTime) return;
      const d = (p.x - e.x) ** 2 + (p.y - e.y) ** 2;
      if (d < bd) { bd = d; best = i; }
    });
    if (best >= 0) {
      this.activatePickup(best);
      this.addMessage('ELITE DROPPED LOOT!', 0xffffc040);
    }
  }

  // Seconds between spawns: starts relaxed, tightens the longer you survive.
  private spawnInterval(): number {
    const base = Math.max(0.8, 4.5 - this.gameTime * 0.035);
    return Math.max(0.4, base * this.diffMul()[1]);
  }

  // Concurrent monster cap grows with time (and with every extra player).
  private hordeCap(): number {
    const players = this.mpActive ? this.aliveTargets().length : 1;
    const raw = 18 + 3 * Math.max(0, players - 1) + Math.floor(this.gameTime / 30);
    return Math.min(MAX_ENEMIES, Math.max(4, Math.round(raw * this.diffMul()[0])));
  }

  // [cap, interval, speed, damage] multipliers for the selected difficulty.
  private diffMul(): [number, number, number, number] {
    return DIFFICULTY_MUL[this.difficulty] ?? DIFFICULTY_MUL[DIFF_NORMAL];
  }

  // Re-tune a freshly spawned critter for the current difficulty. Called
  // right after reset() (which restores base stats), so no compounding.
  private applyDifficulty(e: Enemy) {
    const m = this.diffMul();
    e.moveSpeed *= m[2];
    e.dmgMul = m[3];
  }

  // Persist the run's record for its mode (menu shows the bests).
  private saveBest() {
    try {
      const key = 'doomcraft:best';
      const best: Record<string, { f?: number; w?: number; k?: number; t?: number }> =
        JSON.parse(localStorage.getItem(key) || '{}');
      if (this.mpMode === MODE_DM) {
        const f = this.player.frags;
        if (!best.dm || f > (best.dm.f ?? -1)) best.dm = { f };
      } else if (this.mpMode === MODE_SURVIVAL) {
        const rec = { w: this.wave, k: this.player.kills };
        const old = best.surv;
        if (!old || rec.w > (old.w ?? -1) ||
            (rec.w === old.w && rec.k > (old.k ?? -1))) best.surv = rec;
      } else {
        const rec = { k: this.player.kills, t: Math.floor(this.gameTime) };
        if (!best.coop || rec.k > (best.coop.k ?? -1)) best.coop = rec;
      }
      localStorage.setItem(key, JSON.stringify(best));
    } catch { /* storage unavailable (private mode / file://) */ }
  }

  // Critter mix ramps with elapsed time (same curve as the survival waves).
  private hordeType(): number {
    const d = Math.floor(this.gameTime / 45);
    const pool =
      d <= 1 ? [0, 0, 2, 2, 6] :
      d <= 3 ? [0, 1, 2, 2, 3, 5, 6, 6] :
      d <= 5 ? [0, 1, 2, 3, 3, 5, 6, 8, 8, 11] :
               [1, 2, 3, 4, 5, 6, 8, 9, 9, 7, 10, 11, 12, 12];
    return pool[(Math.random() * pool.length) | 0];
  }

  // Defensive: never let a spawn overlap geometry — slide it to the nearest
  // body-free cell so a mob can never be trapped in a wall or a tree trunk.
  private nudgeSpawn(e: Enemy, sx: number, sy: number): [number, number] {
    if (e.bodyFree(sx, sy, 0.3)) return [sx, sy];
    for (let r = 1; r <= 3; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          if (e.bodyFree(sx + dx, sy + dy, 0.3)) return [sx + dx, sy + dy];
        }
      }
    }
    return [sx, sy];
  }

  // MP: get back up after death — keeps weapons/ammo, resets the kill count
  // for the new life (arcade respawn) at a random safe point of the world.
  respawn() {
    if (!this.mpActive) { this.resetGame(); return; }
    const p = this.player;
    const pt = this.pickRespawnPoint();
    p.x = pt.x; p.y = pt.y;
    p.vx = 0; p.vy = 0;
    p.health = p.maxHealth;
    p.hurtTimer = 0;
    p.kills = 0;
    this.lastHitBy = 0;
    this.killerName = '';
    this.deathScreen = false;
    this.respawnTimer = 0;
    if (this.mpHost)
      this.net!.send({ t: 'respawn', p: this.myId, x: +p.x.toFixed(2), y: +p.y.toFixed(2) }, -1);
    else
      this.net!.send({ t: 'respawn', x: +p.x.toFixed(2), y: +p.y.toFixed(2) });
  }

  // Random respawn point: sample a few curated spots, keep the one farthest
  // from living monsters and (mostly) from other living players.
  private pickRespawnPoint(): { x: number; y: number } {
    const others: { x: number; y: number }[] = [];
    if (!this.deathScreen && this.player.health > 0) others.push(this.player);
    for (const r of this.remotes)
      if (r.alive && r.id !== this.myId) others.push(r);
    let best = { x: RESPAWN_POINTS[0][0] + 0.5, y: RESPAWN_POINTS[0][1] + 0.5 };
    let bestScore = -Infinity;
    for (let i = 0; i < 10; i++) {
      const [sx, sy] = RESPAWN_POINTS[(Math.random() * RESPAWN_POINTS.length) | 0];
      const x = sx + 0.5, y = sy + 0.5;
      let dEnemy = 30;
      for (const e of this.enemies) {
        if (!e.inPlay || e.state >= ENTITY_DYING) continue;
        const d = Math.hypot(e.x - x, e.y - y);
        if (d < dEnemy) dEnemy = d;
      }
      let dPlayer = 30;
      for (const o of others) {
        const d = Math.hypot(o.x - x, o.y - y);
        if (d < dPlayer) dPlayer = d;
      }
      const score = Math.min(dEnemy, 24) + Math.min(dPlayer, 10) * 0.35 + Math.random();
      if (score > bestScore) { bestScore = score; best = { x, y }; }
    }
    return best;
  }

  // Tap / R on the death, victory or game-over screen
  screenAction() {
    if (this.gameOverScreen) {
      if (this.mpActive) this.mpNewGame(); else this.resetGame();
      return;
    }
    if (!this.mpActive) { this.resetGame(); return; }
    if (this.victoryScreen) this.mpNewGame();
    else if (this.deathScreen) this.respawn();
  }

  // MP: start a fresh round (new enemies/pickups) keeping all connections.
  // resetGame() empties this.remotes in place, so copy the roster first.
  private mpNewGame() {
    if (!this.mpHost) { this.net!.send({ t: 'newgame' }); return; } // ask host
    // DM round end: the vote decides the next mode before the world rebuilds
    if (this.victoryScreen && this.mpMode === MODE_DM) {
      const m = this.voteMajority();
      if (m > 0) this.mpMode = m - 1; // pick 1..3 -> mode index 0..2
    }
    const remotes = this.remotes.slice();
    this.resetGame();
    this.remotes = remotes; // players stay connected
    // fresh scoreboard for everyone; deathmatch also re-spreads the players
    for (const r of this.remotes) {
      r.frags = 0; r.deaths = 0; r.hp = 100; r.alive = true; r.lastHitBy = 0;
    }
    this.player.frags = 0; this.player.deaths = 0;
    if (this.mpMode === MODE_DM) {
      const pt = this.pickRespawnPoint();
      this.player.x = pt.x; this.player.y = pt.y;
    }
    // 'reset' carries the (possibly vote-changed) mode so clients re-arm
    this.net!.send({ t: 'reset', mode: this.mpMode });
  }

  setRunning(running: boolean) {
    this.started = running;
  }

  // Screenshot/test hook: force the weather (-1 restores the time-based cycle)
  forceWeather(w: number, instant = false) {
    this.weatherForced = w;
    if (w >= 0) {
      this.weatherWanted = w;
      this.world?.setWeather(w > 0.5 ? 1 : 0, instant);
    }
  }

  // Internal resolution changed (phone rotation / window resize): rebuild the
  // HUD backing store and the 3D render buffers + camera aspect.
  resizeRender() {
    this.renderer.relayout();
    this.world?.relayout();
  }

  handleKey(key: string, down: boolean) {
    if (!down) return;
    if (key === 'Escape') {
      this.paused = !this.paused;
      return;
    }
    if (key === 'p' || key === 'P') {
      this.paused = !this.paused;
      return;
    }
    if (key === 'r' || key === 'R') {
      if (this.mpActive) {
        // MP: R only acts on the death/victory/game-over screens (no accidental resets)
        if (this.victoryScreen || this.gameOverScreen) this.mpNewGame();
        else if (this.deathScreen) this.respawn();
      } else {
        this.resetGame();
      }
      return;
    }
    // DM victory vote: 1/2/3 pick the next round's mode (P1 #9)
    if (this.victoryScreen && this.mpActive && this.mpMode === MODE_DM &&
        (key === '1' || key === '2' || key === '3')) {
      this.castVote(+key);
      return;
    }
    if (!this.paused && this.gameActive && !this.deathScreen && !this.victoryScreen) {
      switch (key) {
        case '1': this.selectWeapon(0); break;
        case '2': this.selectWeapon(1); break;
        case '3': this.selectWeapon(2); break;
        case '4': this.selectWeapon(3); break;
        case '5': this.selectWeapon(4); break;
        case '6': this.selectWeapon(5); break;
        case '7': this.selectWeapon(6); break;
      }
    }
  }

  private selectWeapon(w: number) {
    if (this.player.currentWeapon === w) return;
    const p = this.player;
    const owned = w === 0 || w === 1 || w === 3 ||
      (w === 2 && p.ownsShotgun) || (w === 4 && p.ownsRocket) ||
      (w === 5 && p.ownsPlasma) || (w === 6 && p.ownsBfg);
    if (owned) p.currentWeapon = w;
  }

  private addMessage(text: string, color: number) {
    this.messages.push({ text, timer: 3.0, color });
    if (this.messages.length > 5) this.messages.shift();
  }

  private lineOfSight(x0: number, y0: number, x1: number, y1: number): boolean {
    const dx = x1 - x0, dy = y1 - y0;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.01) return true;
    const steps = Math.floor(dist * 6) + 1;
    const sx = dx / steps, sy = dy / steps;
    let cx = x0, cy = y0;
    for (let i = 0; i < steps; i++) {
      cx += sx; cy += sy;
      // walls and tree trunks both block sight
      if (solidAt(Math.floor(cx), Math.floor(cy))) return false;
    }
    return true;
  }

  private spawnBlood(x: number, y: number, count: number) {
    for (let i = 0; i < count; i++) {
      const p = new Particle();
      const a = Math.random() * 2 * PI;
      const sp = 0.8 + Math.random() * 1.6;
      p.x = x; p.y = y; p.z = 0.35 + Math.random() * 0.5;
      p.dx = Math.cos(a) * sp; p.dy = Math.sin(a) * sp;
      p.dz = 0.6 + Math.random() * 1.4;
      p.life = p.maxLife = 0.45 + Math.random() * 0.4;
      p.size = 0.05 + Math.random() * 0.06;
      p.r = 150 + Math.floor(Math.random() * 80);
      p.g = 10 + Math.floor(Math.random() * 20);
      p.b = 10 + Math.floor(Math.random() * 15);
      this.particles.push(p);
    }
  }

  // Cute critters do not just fall over: they POP — a fountain of blood plus
  // a cloud of fur/feathers in the species color and a couple of grey puffs.
  private spawnCritterPop(e: Enemy) {
    this.spawnBlood(e.x, e.y, 34);
    const fluff = ENEMY_FLUFF[e.type] ?? [240, 240, 240];
    for (let i = 0; i < 16; i++) {
      const p = new Particle();
      const a = Math.random() * 2 * PI;
      const sp = 0.9 + Math.random() * 2.0;
      p.x = e.x; p.y = e.y; p.z = 0.3 + Math.random() * 0.5;
      p.dx = Math.cos(a) * sp; p.dy = Math.sin(a) * sp;
      p.dz = 0.8 + Math.random() * 1.8;
      p.life = p.maxLife = 0.5 + Math.random() * 0.5;
      p.size = 0.05 + Math.random() * 0.07;
      const j = 0.85 + Math.random() * 0.3;
      p.r = fluff[0] * j; p.g = fluff[1] * j; p.b = fluff[2] * j;
      this.particles.push(p);
    }
    for (let i = 0; i < 6; i++) {
      const p = new Particle();
      const a = Math.random() * 2 * PI;
      const sp = 0.5 + Math.random() * 1.2;
      p.x = e.x; p.y = e.y; p.z = 0.3 + Math.random() * 0.4;
      p.dx = Math.cos(a) * sp; p.dy = Math.sin(a) * sp;
      p.dz = 1.0 + Math.random() * 1.6;
      p.life = p.maxLife = 0.3 + Math.random() * 0.3;
      p.size = 0.06 + Math.random() * 0.06;
      const g = 90 + Math.floor(Math.random() * 40);
      p.r = g; p.g = g; p.b = g + 5;
      this.particles.push(p);
    }
    this.shakeTimer = 0.12; this.shakeMag = 1.6;
  }

  private spawnExplosion(x: number, y: number) {
    for (let i = 0; i < 18; i++) {
      const p = new Particle();
      const a = Math.random() * 2 * PI;
      const sp = 1.0 + Math.random() * 2.4;
      p.x = x; p.y = y; p.z = 0.3 + Math.random() * 0.4;
      p.dx = Math.cos(a) * sp; p.dy = Math.sin(a) * sp;
      p.dz = 1.0 + Math.random() * 2.0;
      p.life = p.maxLife = 0.35 + Math.random() * 0.45;
      p.size = 0.07 + Math.random() * 0.08;
      const t = Math.random();
      if (t < 0.33) { p.r = 255; p.g = 220; p.b = 110; }       // yellow core
      else if (t < 0.66) { p.r = 250; p.g = 120; p.b = 30; }   // orange flame
      else { p.r = 90; p.g = 90; p.b = 95; }                   // grey smoke
      this.particles.push(p);
    }
  }
  private explodeRocket(x: number, y: number, byId: number) {
    this.soundManager.playExplosionAt(x, y);
    this.spawnExplosion(x, y);
    this.shakeTimer = 0.3; this.shakeMag = 3.0;
    if (this.mpActive) this.net!.send({ t: 'boom', x, y });
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (!e.inPlay || e.state === ENTITY_DEAD) continue;
      const d = Math.hypot(e.x - x, e.y - y);
      if (d < 1.6) {
        this.applyEnemyDamage(i, 50 * (1 - d / 1.6 * 0.6), byId);
        if (byId === this.myId) { this.hitMarker = 0.18; this.player.shotsHit++; }
      }
    }
    // deathmatch: splash also hurts every other player
    if (this.mpActive && this.mpMode === MODE_DM) {
      const R = 1.8;
      for (const tgt of this.pvpTargets(byId)) {
        const d = Math.hypot(tgt.x - x, tgt.y - y);
        if (d < R) this.pvpDamage(tgt, 40 * (1 - d / R * 0.6), byId, x, y);
      }
    }
    this.blastShove(x, y);
  }

  // All living targets monsters can chase/attack (host: local + remote players)
  private aliveTargets(): (Player | RemotePlayer)[] {
    const list: (Player | RemotePlayer)[] = [];
    if (this.player.health > 0 && !this.deathScreen) list.push(this.player);
    for (const r of this.remotes) if (r.alive) list.push(r);
    return list;
  }

  // Every living player EXCEPT the shooter (deathmatch PvP targets).
  // The host simulates itself + remotes; clients never run this.
  private pvpTargets(shooterId: number): (Player | RemotePlayer)[] {
    const out: (Player | RemotePlayer)[] = [];
    if (shooterId !== this.myId && this.player.health > 0 && !this.deathScreen)
      out.push(this.player);
    for (const r of this.remotes)
      if (r.id !== shooterId && r.alive) out.push(r);
    return out;
  }

  private pvpDamage(tgt: Player | RemotePlayer, dmg: number, byId: number,
                    fx?: number, fy?: number) {
    if (tgt instanceof Player) this.damagePlayer(dmg, fx, fy, byId);
    else tgt.takeHit(dmg, fx, fy, byId);
  }

  // Apply damage to enemy `idx` from shooter `byId`, with kill bookkeeping
  // (attribution: only the actual killer's client counts the kill) and, in
  // multiplayer, a damage event broadcast so every peer sees the same HP.
  private applyEnemyDamage(idx: number, dmg: number, byId: number) {
    const e = this.enemies[idx];
    e.takeDamage(dmg);
    if (e.state >= ENTITY_DYING && !e.killCounted) {
      e.killCounted = true;
      this.soundManager.playEnemyDeathAt(e.x, e.y);
      this.spawnCritterPop(e);
      if (e.elite) this.dropLoot(e); // elites leave loot behind (host/SP)
      if (byId === this.myId) this.player.kills++;
    }
    if (this.mpActive) this.sendEnemyDmg(idx, byId);
  }

  private damagePlayer(dmg: number, fromX?: number, fromY?: number, byId = 0) {
    if (byId) this.lastHitBy = byId;
    const before = this.player.health;
    this.player.takeHit(dmg, fromX, fromY); // (fromX, fromY) drives knockback
    if (this.player.health < before) {
      this.soundManager.playHurt();
      // enemy melee: also a growl from the attacker's position (PvP hits stay
      // silent here — the victim's own groan is enough)
      if (!byId && fromX !== undefined && fromY !== undefined)
        this.soundManager.playEnemyAttackAt(fromX, fromY);
      this.shakeTimer = 0.2; this.shakeMag = 2.5;
    }
  }

  // Blast shove: push the local player away from an explosion (physics only,
  // rockets stay friendly-fire-free). Shared by local blasts and MP 'boom'.
  private blastShove(x: number, y: number) {
    const dx = this.player.x - x, dy = this.player.y - y;
    const d = Math.hypot(dx, dy);
    if (d < 1.6 && d > 0.01) {
      const f = (1 - d / 1.6) * 6;
      this.player.kick(dx / d * f, dy / d * f);
    }
  }

  // Player <-> enemy body collision: both are solid, so overlapping bodies
  // push each other apart (the player's half is wall-checked, so a shove can
  // never embed them into geometry). Runs for single player, host and client.
  private collideWithEnemies() {
    if (this.deathScreen) return;
    const p = this.player;
    for (const e of this.enemies) {
      if (!e.inPlay || e.state === ENTITY_DEAD || e.state === 3 /* DYING */) continue;
      const dx = p.x - e.x, dy = p.y - e.y;
      const d2 = dx * dx + dy * dy;
      const minD = 0.65; // player radius 0.30 + enemy radius 0.35
      if (d2 < minD * minD && d2 > 0.0001) {
        const d = Math.sqrt(d2);
        const px = dx / d * (minD - d), py = dy / d * (minD - d);
        const nx = p.x + px * 0.6, ny = p.y + py * 0.6;
        if (p.canMoveTo(nx, ny)) { p.x = nx; p.y = ny; }
        const ex = e.x - px * 0.4, ey = e.y - py * 0.4;
        if (e.bodyFree(ex, ey)) { e.x = ex; e.y = ey; }
      }
    }
  }

  // Weapon ownership + ammo check; decrements the weapon's OWN stash.
  // False = cannot fire (empty magazine for that specific weapon).
  private consumeAmmo(wp: number): boolean {
    const p = this.player;
    switch (wp) {
      case WEAPON_FIST: return true;
      case WEAPON_PISTOL:
        if (p.bullets <= 0) return false; p.bullets--; return true;
      case WEAPON_CHAINGUN:
        if (p.belts <= 0) return false; p.belts--; return true;
      case WEAPON_SHOTGUN:
        if (!p.ownsShotgun || p.shells < 2) return false; p.shells -= 2; return true;
      case WEAPON_ROCKET_LAUNCHER:
        if (!p.ownsRocket || p.rocketAmmo <= 0) return false; p.rocketAmmo--; return true;
      case WEAPON_PLASMA:
        if (!p.ownsPlasma || p.plasmaAmmo <= 0) return false; p.plasmaAmmo--; return true;
      case WEAPON_BFG:
        if (!p.ownsBfg || p.bfgAmmo <= 0) return false; p.bfgAmmo--; return true;
    }
    return false;
  }

  shoot() {
    if (this.paused || !this.gameActive || this.deathScreen || this.victoryScreen
      || this.gameOverScreen) return;
    if (this.player.shootTimer > 0) return;

    const wp = this.player.currentWeapon;
    if (!this.consumeAmmo(wp)) return;
    this.player.shootTimer = WEAPON_FIRE_RATE[wp] ?? 0.25;

    if (this.mpActive && !this.mpHost) {
      // MP client: the host is authoritative — send the shot, run FX locally
      this.mpSendShot(wp);
    } else {
      const p = this.player;
      this.fireWeapon(wp, this.myId, p.x, p.y, p.angle);
      if (wp === WEAPON_BFG) { this.shakeTimer = 0.25; this.shakeMag = 2.0; }
      if (this.mpActive) this.net!.send({ t: 'shotfx', by: this.myId, w: wp });
    }
    this.soundManager.playShoot(wp);
    this.player.weaponFrame = 1;
    this.player.weaponTimer = 0.15;
  }

  // Tell the host about a shot (MP client). Hitscan weapons send origin+angle,
  // projectile weapons send spawn direction; the host validates and simulates.
  private mpSendShot(wp: number) {
    const p = this.player;
    if (HITSCAN_PARAMS[wp]) {
      this.net!.send({ t: 'shot', w: wp, x: p.x, y: p.y, a: p.angle });
    } else {
      const rad = p.angle * PI / 180;
      this.net!.send({
        t: 'proj', kind: wp === WEAPON_ROCKET_LAUNCHER ? 0 : 1,
        x: p.x, y: p.y, dx: Math.cos(rad), dy: Math.sin(rad),
      });
    }
  }

  // Fire a weapon from (ox, oy) along angleDeg. shooterId: 1 = host/self,
  // 2+ = remote player (host applies their shots authoritatively).
  private fireWeapon(wp: number, shooterId: number, ox: number, oy: number, angleDeg: number) {
    const hp = HITSCAN_PARAMS[wp];
    if (hp) {
      this.hitscanFrom(ox, oy, angleDeg, hp[0], hp[1], hp[2], shooterId);
      return;
    }
    const rad = angleDeg * PI / 180;
    const p = new Projectile();
    p.x = ox; p.y = oy;
    p.dx = Math.cos(rad); p.dy = Math.sin(rad);
    if (wp === WEAPON_ROCKET_LAUNCHER) { p.speed = 6; p.damage = 50; p.lifetime = 6; p.type = 0; }
    else { p.speed = 10; p.damage = 15; p.lifetime = 4.5; p.type = 1; }
    p.active = true; p.owner = shooterId;
    this.projectiles.push(p);
  }

  // Hitscan: damage all alive enemies within a cone (half-angle deg) and range,
  // with wall occlusion check. In deathmatch the same cone also shreds other
  // players. Broadcasts damage events in multiplayer.
  private hitscanFrom(ox: number, oy: number, angleDeg: number,
                      halfAngleDeg: number, range: number, damage: number, shooterId: number) {
    const rad = angleDeg * PI / 180;
    const cosA = Math.cos(rad), sinA = Math.sin(rad);
    const local = shooterId === this.myId;
    if (local) this.player.shotsFired++;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (!e.inPlay || e.state === ENTITY_DEAD) continue;
      const edx = e.x - ox, edy = e.y - oy;
      const edist = Math.hypot(edx, edy);
      if (edist > range || edist < 0.01) continue;
      const dot = (edx * cosA + edy * sinA) / edist;
      const angDiff = Math.acos(Math.max(-1, Math.min(1, dot))) * 180 / PI;
      if (angDiff <= halfAngleDeg && this.lineOfSight(ox, oy, e.x, e.y)) {
        this.applyEnemyDamage(i, damage, shooterId);
        if (local) {
          this.player.shotsHit++;
          this.hitMarker = 0.18;
          this.soundManager.playHit();
        }
        this.spawnBlood(e.x, e.y, 6);
      }
    }
    // deathmatch: players in the cone take the hit too (host-authoritative;
    // victims learn about it through phit / dmkill events)
    if (this.mpActive && this.mpMode === MODE_DM) {
      for (const tgt of this.pvpTargets(shooterId)) {
        const tx = tgt.x, ty = tgt.y;
        const tdx = tx - ox, tdy = ty - oy;
        const td = Math.hypot(tdx, tdy);
        if (td > range || td < 0.01) continue;
        const dot = (tdx * cosA + tdy * sinA) / td;
        const angDiff = Math.acos(Math.max(-1, Math.min(1, dot))) * 180 / PI;
        if (angDiff > halfAngleDeg) continue;
        if (!this.lineOfSight(ox, oy, tx, ty)) continue;
        this.pvpDamage(tgt, damage, shooterId, ox, oy);
        this.spawnBlood(tx, ty, 5);
        if (local) {
          this.player.shotsHit++;
          this.hitMarker = 0.18;
          this.soundManager.playHit();
        }
      }
    }
  }

  private sendEnemyDmg(idx: number, byId: number) {
    const e = this.enemies[idx];
    this.net!.send({
      t: 'dmg', e: idx, hp: Math.max(0, Math.round(e.health)),
      dead: e.state >= ENTITY_DYING ? 1 : 0, by: byId,
    });
  }

  // ---- survival waves (host-authoritative) ----------------------------------

  private updateSurvival(dt: number) {
    if (this.waveState === 'intermission') {
      this.waveTimer -= dt;
      if (this.waveTimer <= 0) {
        this.wave++;
        this.spawnWave(this.wave);
        this.waveState = 'active';
        this.addMessage('WAVE ' + this.wave + ' INCOMING', 0xff60e060);
      }
    } else {
      let alive = 0;
      for (const e of this.enemies)
        if (e.inPlay && e.state < ENTITY_DYING) alive++;
      if (alive === 0) {
        this.waveState = 'intermission';
        this.waveTimer = 5;
        this.addMessage('WAVE ' + this.wave + ' CLEARED', 0xff60e060);
      }
    }
  }

  // Spawn wave `n`: bigger with every wave and every extra player, placed at
  // spawn points FAR from living players (and preferably out of their sight).
  private spawnWave(n: number) {
    const players = Math.max(1, this.aliveTargets().length);
    const count = Math.min(MAX_ENEMIES, 8 + 2 * n + 3 * (players - 1));
    const pts = this.pickSpawnPoints(count, 12);
    const spawned: Enemy[] = [];
    for (const [x, y] of pts) {
      // free slot = never used OR a settled corpse from an earlier wave
      const slot = this.enemies.find(e => !e.inPlay || e.state === ENTITY_DEAD);
      if (!slot) break;
      const [sx, sy] = this.nudgeSpawn(slot, x, y);
      slot.reset(sx, sy, this.waveType(n));
      this.applyDifficulty(slot);
      spawned.push(slot);
    }
    // from wave 3 on, a fat elite joins most waves (more often as they climb)
    if (n >= 3 && spawned.length > 0 && Math.random() < Math.min(0.7, 0.2 + n * 0.06)) {
      this.applyElite(spawned[(Math.random() * spawned.length) | 0]);
    }
  }

  // Monster mix ramps up with the wave: starter critters first, the heavier
  // and ranged ones (panda, penguin, fennec, hamster) late.
  private waveType(n: number): number {
    const pool =
      n <= 2 ? [0, 0, 2, 2, 6] :
      n <= 4 ? [0, 1, 2, 2, 3, 5, 6, 6, 11] :
      n <= 6 ? [0, 1, 2, 3, 3, 5, 6, 8, 8, 10, 12] :
               [1, 2, 3, 4, 5, 6, 8, 9, 9, 7, 10, 11, 12, 12];
    return pool[(Math.random() * pool.length) | 0];
  }

  // Smarter spawn placement: prefer points far from every living player and
  // without line of sight (monsters should march in, not pop into view).
  // Relaxes the distance requirement until enough points are found.
  private pickSpawnPoints(n: number, minDist: number): [number, number][] {
    const targets = this.aliveTargets();
    const out: [number, number][] = [];
    for (const minD of [minDist, 8, 4, 0]) {
      const candidates: { x: number; y: number; score: number }[] = [];
      for (const [sx, sy] of ENEMY_SPAWNS) {
        const x = sx + 0.5, y = sy + 0.5;
        let dMin = Infinity, los = 0;
        for (const t of targets) {
          const d = Math.hypot(t.x - x, t.y - y);
          if (d < dMin) dMin = d;
          if (d < 18 && this.lineOfSight(x, y, t.x, t.y)) los++;
        }
        if (dMin >= minD) candidates.push({ x, y, score: los * 100 + Math.random() });
      }
      candidates.sort((a, b) => a.score - b.score);
      for (const c of candidates) {
        if (out.length >= n) break;
        if (out.some(o => Math.hypot(o[0] - c.x, o[1] - c.y) < 3)) continue; // spread out
        out.push([c.x, c.y]);
      }
      if (out.length >= n) break;
    }
    while (out.length < n) {
      const [sx, sy] = ENEMY_SPAWNS[(Math.random() * ENEMY_SPAWNS.length) | 0];
      out.push([sx + 0.5, sy + 0.5]);
    }
    return out;
  }

  // Pickup director: the stash (weapons, meds, ammo) is not a fixed set
  // either — taken items are replaced over time and the pace ramps with the
  // game clock. The authoritative side (host / single player) seeds and
  // refills; clients learn the active set from the snapshots.
  private updatePickupDirector(dt: number) {
    this.pickupTimer -= dt;
    if (this.pickupTimer > 0) return;
    this.pickupTimer = this.pickupInterval();
    const active = this.pickups.filter(p => p.active).length;
    const cap = Math.min(this.pickups.length, 14 + Math.floor(this.gameTime / 30));
    if (active >= cap) return;
    const free: number[] = [];
    this.pickups.forEach((p, i) => {
      if (!p.active && this.pkCooldown[i] <= this.gameTime) free.push(i);
    });
    if (free.length === 0) return;
    const i = free[(Math.random() * free.length) | 0];
    this.activatePickup(i);
  }

  private pickupInterval(): number {
    return Math.max(2.0, 6.5 - this.gameTime * 0.02);
  }

  // Meds, armor, ammo and guns in roughly equal measure
  private pickupType(): number {
    // each weapon's own ammo keeps flowing: bullets, shells and belts for the
    // starting guns, cells/rockets for the heavy stuff
    const pool = [1, 1, 2, 2, 3, 3, 3, 10, 10, 11, 11, 4, 5, 6, 7, 8, 9];
    return pool[(Math.random() * pool.length) | 0];
  }

  private activatePickup(i: number) {
    const p = this.pickups[i];
    p.reset(PICKUP_SPAWNS[i][0] + 0.5, PICKUP_SPAWNS[i][1] + 0.5, this.pickupType());
    p.bobPhase = 0;
  }

  private seedPickups(n: number) {
    const free: number[] = [];
    this.pickups.forEach((p, i) => { if (!p.active) free.push(i); });
    for (let k = 0; k < n && free.length > 0; k++) {
      const j = (Math.random() * free.length) | 0;
      this.activatePickup(free[j]);
      free.splice(j, 1);
    }
  }

  // Survival / co-op: everyone down at the same time = game over (host decides).
  private checkGameOver() {
    let anyAlive = this.player.health > 0 && !this.deathScreen;
    if (!anyAlive)
      for (const r of this.remotes) if (r.alive) { anyAlive = true; break; }
    if (anyAlive) return;
    this.gameOverScreen = true;
    this.saveBest(); // whole team down: the run is over, keep the record
    this.soundManager.playEnemyDeath();
    this.net!.send({ t: 'gameover', wv: this.wave }, -1);
  }

  // When a monster spots a player, nearby idle monsters wake up too (the
  // alarm spreads — no more lone wolves wandering while a horde chews the
  // rest of the team).
  private propagateAlert(src: Enemy) {
    const queue: Enemy[] = [src];
    while (queue.length > 0) {
      const e = queue.shift()!;
      for (const o of this.enemies) {
        if (o === e || !o.inPlay || o.alertNotified || o.state !== ENTITY_IDLE) continue;
        if (Math.hypot(o.x - e.x, o.y - e.y) > 8) continue;
        o.alerted = true;
        o.alertNotified = true;
        o.state = ENTITY_WALKING;
        queue.push(o);
      }
    }
  }

  update(dt: number) {
    // Touch look is consumed even while paused so deltas never accumulate
    if (touch.enabled && (touch.lookDX !== 0 || touch.lookDY !== 0)) {
      this.onMouseMove(touch.lookDX, touch.lookDY);
      touch.lookDX = 0; touch.lookDY = 0;
    }
    // Net messages/snapshots flow even while paused (the world must not stall)
    this.mpProcess(dt);
    // Host gone: freeze everything behind an explanatory screen, then leave
    if (this.hostLost) {
      this.updateParticles(dt);
      this.updateTimers(dt);
      this.hostLostT -= dt;
      if (this.hostLostT <= 0) this.onHostLost?.();
      return;
    }
    if (!this.gameActive || this.paused) return;
    if (this.victoryScreen) {
      this.updateParticles(dt);
      // host: the DM vote auto-starts the new round once everybody voted
      if (this.mpHost && this.mpMode === MODE_DM && this.allVoted()) this.mpNewGame();
      return;
    }
    if (this.gameOverScreen) { this.updateParticles(dt); this.updateTimers(dt); return; }
    // A dead client stops simulating; the dead HOST must NOT freeze the
    // authoritative world — it keeps running until it respawns.
    if (this.deathScreen && !(this.mpActive && this.mpHost)) {
      this.tickRespawn(dt);
      this.updateParticles(dt);
      this.updateTimers(dt);
      return;
    }
    this.gameTime += dt;

    // Movement input: W/S forward-back, A/D strafe, arrows turn, Shift sprint
    let fwd = 0, strafe = 0, turn = 0;
    let sprint = false;
    if (!this.deathScreen) {
      if (keys.current['KeyW'] || keys.current['ArrowUp']) fwd = 1;
      if (keys.current['KeyS'] || keys.current['ArrowDown']) fwd = -1;
      if (keys.current['KeyA']) strafe = -1;
      if (keys.current['KeyD']) strafe = 1;
      if (keys.current['ArrowLeft']) turn = -1;
      if (keys.current['ArrowRight']) turn = 1;
      sprint = !!(keys.current['ShiftLeft'] || keys.current['ShiftRight']);
      if (touch.enabled) {
        fwd = Math.max(-1, Math.min(1, fwd + touch.fwd));
        strafe = Math.max(-1, Math.min(1, strafe + touch.strafe));
      }
    }

    this.player.update(dt, fwd, strafe, turn, sprint);
    // positional audio listener: world sounds pan/attenuate from here
    this.soundManager.setListener(this.player.x, this.player.y, this.player.angle);

    // ambient mix (P2 #13): district crossfade + night drone, 2 Hz is plenty
    this.ambientTimer -= dt;
    if (this.ambientTimer <= 0) {
      this.ambientTimer = 0.5;
      this.soundManager.setAmbientZone(zoneAt(this.player.x, this.player.y));
      const phase = (this.gameTime / DAY_LENGTH) % 1;
      const day = 0.5 + 0.5 * Math.cos(phase * PI * 2); // same curve as scene3d
      this.soundManager.setNightAmount(1 - day);
      // music intensity: critters closing in + your own fragile state
      let near = 0;
      for (const e of this.enemies) {
        if (!e.inPlay || e.state >= 3) continue;
        if (Math.hypot(e.x - this.player.x, e.y - this.player.y) < 14) near++;
      }
      const hpLow = this.player.health < 35 ? 0.4 : 0;
      this.soundManager.setMusicIntensity(Math.min(1, near / 8 + hpLow));
    }

    // Weather cycle (P2 #12): a 5-minute day with a rain window at 70-95%.
    // Cosmetic only — every peer runs its own schedule, no sync needed.
    const wTarget = this.weatherForced >= 0 ? this.weatherForced
      : ((this.gameTime / 300) % 1 >= 0.7 && (this.gameTime / 300) % 1 < 0.95 ? 1 : 0);
    if (wTarget !== this.weatherWanted) {
      this.weatherWanted = wTarget;
      this.world?.setWeather(wTarget);
    }

    // Footsteps: one step per half cycle of the head-bob
    if (this.player.moving && !this.deathScreen) {
      const bucket = Math.floor(this.player.bobPhase / PI);
      if (bucket !== this.lastStepBucket) {
        this.lastStepBucket = bucket;
        this.soundManager.playStep();
      }
    }

    // Solid bodies: the player can't walk through (or let enemies walk
    // through) living mobs — push overlapping pairs apart
    this.collideWithEnemies();

    // Held FIRE button auto-fires at the weapon's fire rate
    if (touch.enabled && touch.firing) this.shoot();

    if (this.mpActive && !this.mpHost) {
      // MP client: the host owns enemies, projectiles and pickup state.
      // We simulate only our own player, send transforms, run local FX.
      this.checkPickups(dt);
      this.updateParticles(dt);
      this.updateTimers(dt);
      if (this.player.health <= 0 && !this.deathScreen) {
        this.player.health = 0;
        this.player.deaths++;
        this.deathScreen = true;
        this.respawnTimer = this.mpMode === MODE_DM ? DM_RESPAWN_DELAY : COOP_RESPAWN_DELAY;
        if (!this.mpActive) this.saveBest(); // SP: endless run ends here
        this.net!.send({ t: 'dead' });
      }
      return;
    }

    // Monsters chase the nearest living player (host: including remote players)
    for (const e of this.enemies) {
      if (!e.inPlay) continue;
      let best: Player | RemotePlayer = this.player;
      if (this.mpActive) {
        let bd = (e.x - this.player.x) ** 2 + (e.y - this.player.y) ** 2;
        for (const r of this.remotes) {
          if (!r.alive) continue;
          const d = (e.x - r.x) ** 2 + (e.y - r.y) ** 2;
          if (d < bd) { bd = d; best = r; }
        }
      }
      const hp0 = this.player.health;
      e.update(dt, best as unknown as Player);
      // Melee swing release (entities.ts stamps damageDealt): consume it here —
      // growl from the attacker's position, plus the pain response when it
      // actually hurt us (i-frames can absorb the hit; the swing stays audible)
      if (e.damageDealt > 0) {
        e.damageDealt = 0;
        this.soundManager.playEnemyAttackAt(e.x, e.y);
        if (best === this.player && this.player.health < hp0) {
          this.soundManager.playHurt();
          this.shakeTimer = 0.15; this.shakeMag = 1.8;
        }
      }
      if (e.state === ENTITY_WALKING || e.state === ENTITY_ATTACKING) {
        // Remember the last known target position (fireball aim, pursuit)
        e.targetX = best.x; e.targetY = best.y;
      }
      // first sighting -> wake the neighbourhood
      if (e.alerted && !e.alertNotified) {
        e.alertNotified = true;
        this.propagateAlert(e);
      }
    }

    // Ranged monsters release fireballs toward their last known target
    for (const e of this.enemies) {
      if (!e.inPlay || !e.fireRequest) continue;
      e.fireRequest = false;
      const dx = e.targetX - e.x, dy = e.targetY - e.y;
      const d = Math.hypot(dx, dy);
      if (d > 0.01) {
        const p = new Projectile();
        p.x = e.x; p.y = e.y;
        p.dx = dx / d; p.dy = dy / d;
        p.speed = 4.5;
        p.damage = Math.min(25, e.damage) * e.dmgMul; // fireballs hurt a bit less
        p.lifetime = 4;
        p.active = true; p.owner = 0; p.type = 2;
        this.projectiles.push(p);
      }
    }

    // Survival waves (host only; clients learn the wave from snapshots)
    if (this.mpActive && this.mpHost && this.mpMode === MODE_SURVIVAL
      && !this.gameOverScreen) {
      this.updateSurvival(dt);
    }

    // Continuous horde director (single player + co-op): monsters trickle in
    // forever, faster the longer the game runs. No fixed roster to clear.
    if ((!this.mpActive || this.mpMode === MODE_COOP) && !this.gameOverScreen) {
      this.updateSpawnDirector(dt);
    }
    // Pickup director: weapons/meds/ammo keep flowing in, pace ramps with time
    if (!this.gameOverScreen) this.updatePickupDirector(dt);

    // Host: broadcast melee/PvP damage landed on remote players; the host is
    // authoritative for their HP, so it also detects their death here.
    if (this.mpActive && this.mpHost) {
      for (const r of this.remotes) {
        for (const h of r.pendingHits)
          this.net!.send({ t: 'phit', p: r.id, amt: h.amt, by: h.by, x: h.x, y: h.y });
        r.pendingHits.length = 0;
        if (r.alive && r.hp <= 0) this.hostKillRemote(r, r.lastHitBy);
      }
    }

    // Separation: push overlapping monsters apart
    for (let i = 0; i < this.enemies.length; i++) {
      const a = this.enemies[i];
      if (!a.inPlay || a.state === ENTITY_DEAD || a.state === 3 /* DYING */) continue;
      for (let j = i + 1; j < this.enemies.length; j++) {
        const b = this.enemies[j];
        if (!b.inPlay || b.state === ENTITY_DEAD || b.state === 3) continue;
        const dx = b.x - a.x, dy = b.y - a.y;
        const d2 = dx * dx + dy * dy;
        const minD = 0.7;
        if (d2 < minD * minD && d2 > 0.0001) {
          const d = Math.sqrt(d2);
          const push = (minD - d) * 0.5;
          const px = dx / d * push, py = dy / d * push;
          // never shove a mob into wall geometry
          if (a.bodyFree(a.x - px, a.y - py)) { a.x -= px; a.y -= py; }
          if (b.bodyFree(b.x + px, b.y + py)) { b.x += px; b.y += py; }
        }
      }
    }

    for (const p of this.projectiles) {
      const wasActive = p.active;
      p.update(dt);
      // Rocket that vanished (wall/lifetime) explodes with splash
      if (wasActive && !p.active && p.type === 0 && p.owner > 0)
        this.explodeRocket(p.x, p.y, p.owner);
      // Enemy fireballs hit any living player (host: local + remote)
      if (p.active && p.owner === 0) {
        for (const tgt of this.aliveTargets()) {
          const dx = tgt.x - p.x, dy = tgt.y - p.y;
          if (dx * dx + dy * dy < 0.25) {
            p.active = false;
            this.spawnExplosion(p.x, p.y);
            if (tgt instanceof Player)
              this.damagePlayer(p.damage, p.x - p.dx, p.y - p.dy); // shove along the bolt's flight
            else tgt.takeHit(p.damage, p.x - p.dx, p.y - p.dy); // queued, broadcast as phit
            break;
          }
        }
      }
      // Player projectiles hit enemies...
      if (p.active && p.owner > 0) {
        for (let i = 0; i < this.enemies.length; i++) {
          const e = this.enemies[i];
          if (!e.inPlay || e.state === ENTITY_DEAD) continue;
          const dx = e.x - p.x, dy = e.y - p.y;
          if (dx * dx + dy * dy < 0.6) {
            if (p.type === 0) { // rocket: splash
              p.active = false;
              this.explodeRocket(p.x, p.y, p.owner);
            } else {
              this.applyEnemyDamage(i, p.damage, p.owner);
              this.spawnBlood(e.x, e.y, 4);
              if (p.owner === this.myId) {
                this.player.shotsHit++;
                this.hitMarker = 0.18;
                this.soundManager.playHit();
              }
              p.active = false;
            }
            break;
          }
        }
        // ...and in deathmatch, other players
        if (p.active && this.mpActive && this.mpMode === MODE_DM) {
          for (const tgt of this.pvpTargets(p.owner)) {
            const dx = tgt.x - p.x, dy = tgt.y - p.y;
            if (dx * dx + dy * dy < 0.5) {
              if (p.type === 0) {
                p.active = false;
                this.explodeRocket(p.x, p.y, p.owner);
              } else {
                this.pvpDamage(tgt, p.damage, p.owner, p.x - p.dx, p.y - p.dy);
                this.spawnBlood(tgt.x, tgt.y, 4);
                if (p.owner === this.myId) {
                  this.player.shotsHit++;
                  this.hitMarker = 0.18;
                  this.soundManager.playHit();
                }
                p.active = false;
              }
              break;
            }
          }
        }
      }
    }
    this.projectiles = this.projectiles.filter(p => p.active);

    this.checkPickups(dt);

    this.updateParticles(dt);
    this.updateTimers(dt);

    // own death / respawn countdown
    if (this.deathScreen) this.tickRespawn(dt);

    // win / lose conditions (endless modes: no victory screen — the horde
    // never runs out; the match ends on team wipe or the DM frag limit)
    if (this.mpActive && this.mpHost) {
      if (this.mpMode !== MODE_DM && !this.gameOverScreen) this.checkGameOver();
    }
    if (!this.deathScreen && this.player.health <= 0) {
      this.ownDeath();
    }
  }

  // Own death: MP players respawn automatically after a short countdown
  // (deathmatch picks a random safe spot — a kill never ends the game).
  private ownDeath() {
    this.player.health = 0;
    this.player.deaths++;
    this.deathScreen = true;
    if (!this.mpActive) return; // single player: R restarts the level
    this.respawnTimer = this.mpMode === MODE_DM ? DM_RESPAWN_DELAY : COOP_RESPAWN_DELAY;
    if (this.mpHost) {
      const killer = this.lastHitBy;
      this.lastHitBy = 0;
      if (this.mpMode === MODE_DM) {
        const kn = killer > 0 ? this.playerName(killer) : '';
        if (killer > 0 && killer !== this.myId) {
          const f = this.addFrag(killer);
          this.net!.send({ t: 'dmkill', k: killer, v: this.myId, kn, vn: this.myName }, -1);
          if (f && f.frags >= FRAG_LIMIT) { this.dmWin(killer, f.name); return; }
        } else {
          this.net!.send({ t: 'dmkill', k: killer, v: this.myId, kn, vn: this.myName }, -1);
        }
      } else {
        this.net!.send({ t: 'dead', p: this.myId }, -1);
      }
    } else {
      this.net!.send({ t: 'dead' });
    }
  }

  // Host: a remote player's HP hit zero. Deathmatch credits the killer and
  // checks the frag limit; other modes just announce the death.
  private hostKillRemote(r: RemotePlayer, killerId: number) {
    r.alive = false;
    r.hp = 0;
    r.deaths++;
    if (this.mpMode === MODE_DM) {
      const kn = killerId > 0 ? this.playerName(killerId) : '';
      if (killerId > 0 && killerId !== r.id) {
        const f = this.addFrag(killerId);
        this.addMessage(kn + ' FRAGGED ' + r.name, 0xffff8040);
        this.net!.send({ t: 'dmkill', k: killerId, v: r.id, kn, vn: r.name }, -1);
        if (f && f.frags >= FRAG_LIMIT) { this.dmWin(killerId, f.name); return; }
      } else {
        this.addMessage(r.name + ' DIED', 0xffe06060);
        this.net!.send({ t: 'dmkill', k: killerId, v: r.id, kn, vn: r.name }, -1);
      }
    } else {
      this.addMessage(r.name + ' DIED', 0xffe06060);
      this.net!.send({ t: 'dead', p: r.id }, -1);
    }
  }

  // Deathmatch victory: first to the frag limit. The victory screen doubles
  // as the next-round vote (P1 #9): R/tap starts with the majority, and
  // everyone voting auto-starts the new round right away.
  private dmWin(id: number, name: string) {
    this.winnerName = name;
    this.victoryScreen = true;
    this.deathScreen = false;
    this.saveBest();
    this.soundManager.playVictory();
    this.votes.length = 0;
    this.myVote = 0;
    this.net!.send({ t: 'dmwin', p: id, name }, -1);
  }

  // Cast/replace my vote for the next DM round mode (1..3 -> CO-OP/SURVIVAL/DM)
  private castVote(m: number) {
    if (!this.victoryScreen || !this.mpActive || this.mpMode !== MODE_DM) return;
    if (m < 1 || m > 3) return;
    this.myVote = m;
    if (this.mpHost) this.votes[this.myId] = m;
    else this.net!.send({ t: 'vote', m });
    this.soundManager.playPickup(); // small confirmation blip
  }

  // Majority pick among all connected players; 0 = tie or nobody voted
  private voteMajority(): number {
    const cnt = [0, 0, 0];
    for (const pid of this.voteIds()) {
      const v = pid === this.myId ? this.myVote : (this.votes[pid] | 0);
      if (v >= 1 && v <= 3) cnt[v - 1]++;
    }
    let best = -1, bestN = 0, tie = false;
    for (let i = 0; i < 3; i++) {
      if (cnt[i] > bestN) { bestN = cnt[i]; best = i; tie = false; }
      else if (cnt[i] === bestN && bestN > 0) tie = true;
    }
    return tie || best < 0 ? 0 : best + 1;
  }

  private voteIds(): number[] {
    return [this.myId, ...this.remotes.map(r => r.id)];
  }

  // Every connected player has cast a vote (auto-start condition)
  private allVoted(): boolean {
    return this.voteIds().every(pid => {
      const v = pid === this.myId ? this.myVote : (this.votes[pid] | 0);
      return v >= 1 && v <= 3;
    });
  }

  // Tap routing on end screens: inside a vote option = vote, else = the
  // classic screen action (new round / respawn). Maps CSS px -> render px.
  screenTap(cx: number, cy: number) {
    if (this.victoryScreen && this.mpActive && this.mpMode === MODE_DM && this.canvasEl) {
      const rect = this.canvasEl.getBoundingClientRect();
      const rx = (cx - rect.left) / rect.width * RENDER_W;
      const ry = (cy - rect.top) / rect.height * RENDER_H;
      for (const vr of this.voteRects) {
        if (rx >= vr.x && rx <= vr.x + vr.w && ry >= vr.y && ry <= vr.y + vr.h) {
          this.castVote(vr.m);
          return;
        }
      }
    }
    this.screenAction();
  }

  // Host-side frag bookkeeping (the host is the scoreboard authority)
  private addFrag(id: number): { name: string; frags: number } | null {
    if (id === this.myId) { this.player.frags++; return { name: this.myName, frags: this.player.frags }; }
    const r = this.remotes.find(r => r.id === id);
    if (r) { r.frags++; return { name: r.name, frags: r.frags }; }
    return null;
  }

  private playerName(id: number): string {
    if (id === this.myId) return this.myName;
    return this.remotes.find(r => r.id === id)?.name ?? ('P' + id);
  }

  // Respawn countdown tick (runs on death screens in MP)
  private tickRespawn(dt: number) {
    if (!this.mpActive || !this.deathScreen) return;
    this.respawnTimer -= dt;
    if (this.respawnTimer <= 0) this.respawn();
  }
  // Pickup proximity + effects. Everyone applies effects locally; MP clients
  // also notify the host, which keeps the authoritative "taken" set.
  // Inactive pickups stay in the array so indices remain stable for the net.
  private checkPickups(dt: number) {
    if (this.deathScreen) return; // a dead player picks nothing up
    for (const p of this.pickups) p.update(dt);
    for (let pi = 0; pi < this.pickups.length; pi++) {
      const p = this.pickups[pi];
      if (!p.active) continue;
      const dx = p.x - this.player.x, dy = p.y - this.player.y;
      if (dx * dx + dy * dy < 0.5) {
        const pl = this.player;
        let took = false, newGun = false;
        switch (p.type) {
          case PICKUP_HEALTH:
            if (pl.health < 100) { pl.health = Math.min(100, pl.health + 25); this.addMessage('+25 HEALTH', 0xff50e050); took = true; }
            break;
          case PICKUP_ARMOR:
            if (pl.armor < 100) { pl.armor = Math.min(100, pl.armor + 50); this.addMessage('+50 ARMOR', 0xff40c0e0); took = true; }
            break;
          case PICKUP_AMMO:
            pl.bullets += 10; this.addMessage('+10 BULLETS', 0xffe8d060); took = true;
            break;
          case PICKUP_SHELLS:
            pl.shells += 6; this.addMessage('+6 SHELLS', 0xffe8a060); took = true;
            break;
          case PICKUP_BELTS:
            pl.belts += 30; this.addMessage('+30 BELTS', 0xffa0e060); took = true;
            break;
          case PICKUP_ROCKET_GUN:
            if (!pl.ownsRocket) {
              pl.ownsRocket = true; pl.rocketAmmo += 5;
              this.addMessage('ROCKET LAUNCHER! (key 5)', 0xfff09040);
              if (pl.currentWeapon !== WEAPON_SHOTGUN && pl.currentWeapon !== WEAPON_CHAINGUN)
                pl.currentWeapon = WEAPON_ROCKET_LAUNCHER;
              took = true; newGun = true;
            } else { pl.rocketAmmo += 5; this.addMessage('+5 ROCKETS', 0xfff09040); took = true; }
            break;
          case PICKUP_PLASMA_GUN:
            if (!pl.ownsPlasma) {
              pl.ownsPlasma = true; pl.plasmaAmmo += 20;
              this.addMessage('PLASMA GUN! (key 6)', 0xff60c8f0);
              if (pl.currentWeapon !== WEAPON_SHOTGUN && pl.currentWeapon !== WEAPON_CHAINGUN)
                pl.currentWeapon = WEAPON_PLASMA;
              took = true; newGun = true;
            } else { pl.plasmaAmmo += 20; this.addMessage('+20 CELLS', 0xff60c8f0); took = true; }
            break;
          case PICKUP_BFG:
            if (!pl.ownsBfg) {
              pl.ownsBfg = true; pl.bfgAmmo += 3;
              this.addMessage('THE BFG!!! (key 7)', 0xff70f070);
              pl.currentWeapon = WEAPON_BFG;
              took = true; newGun = true;
            } else { pl.bfgAmmo += 3; this.addMessage('+3 BFG CELLS', 0xff70f070); took = true; }
            break;
          case PICKUP_ROCKET_AMMO:
            pl.rocketAmmo += 4; this.addMessage('+4 ROCKETS', 0xfff09040); took = true;
            break;
          case PICKUP_PLASMA_AMMO:
            pl.plasmaAmmo += 15; this.addMessage('+15 CELLS', 0xff60c8f0); took = true;
            break;
          case PICKUP_BFG_AMMO:
            pl.bfgAmmo += 2; this.addMessage('+2 BFG CELLS', 0xff70f070); took = true;
            break;
        }
        if (took) {
          p.active = false;
          this.pkPending.add(pi); // stay hidden until the host confirms
          if (newGun) this.soundManager.playWeaponPickup();
          else this.soundManager.playPickup();
          if (this.mpActive && !this.mpHost) this.net!.send({ t: 'pickup', i: pi });
        }
      }
    }
  }

  private updateTimers(dt: number) {
    if (this.hitMarker > 0) this.hitMarker -= dt;
    if (this.shakeTimer > 0) this.shakeTimer -= dt;
    for (const m of this.messages) m.timer -= dt;
    this.messages = this.messages.filter(m => m.timer > 0);
  }

  private updateParticles(dt: number) {
    for (const p of this.particles) p.update(dt);
    this.particles = this.particles.filter(p => p.life > 0);
    if (this.particles.length > 300) this.particles.splice(0, this.particles.length - 300);
  }

  render() {
    const r = this.renderer;

    // Screen shake: jitter the camera while shakeTimer > 0
    // DM death spectate target: the leading living opponent — the camera
    // follows them until respawn instead of staring at the static death spot
    let spec: RemotePlayer | null = null;
    if (this.deathScreen && this.mpActive && this.mpMode === MODE_DM) {
      for (const r of this.remotes) {
        if (r.alive && (!spec || r.frags > spec.frags)) spec = r;
      }
    }
    const cam: Player = Object.assign(Object.create(Object.getPrototypeOf(this.player)), this.player);
    if (spec) { cam.x = spec.rx; cam.y = spec.ry; cam.angle = spec.angle; }
    if (this.shakeTimer > 0 && this.shakeMag > 0) {
      const m = this.shakeMag * Math.min(1, this.shakeTimer / 0.2);
      cam.x += (Math.random() * 2 - 1) * m * 0.06;
      cam.y += (Math.random() * 2 - 1) * m * 0.06;
      cam.angle += (Math.random() * 2 - 1) * m * 0.4;
    }

    // Remote players render as interpolated billboards (multiplayer)
    const remoteSprites: RemoteSprite[] = [];
    if (this.mpActive) {
      for (const rm of this.remotes) {
        if (!rm.alive) continue;
        remoteSprites.push({ x: rm.rx, y: rm.ry, hp: rm.hp, frame: rm.frame });
      }
    }

    // 3D world -> WebGL canvas (three.js scene)
    this.world!.render(cam, this.enemies, this.projectiles, this.pickups,
      this.particles, this.gameTime, remoteSprites);

    // 2D HUD overlay (transparent canvas layered above the world canvas)
    r.beginFrame();
    if (this.player.weaponTimer > 0.08) {
      r.drawMuzzleFlash(Math.min(1, (this.player.weaponTimer - 0.08) / 0.07) * 0.16);
    }
    r.drawWeapon(this.player);
    if (this.player.hurtTimer > 0) {
      r.drawDamageFlash(Math.min(1, this.player.hurtTimer / 0.45) * 0.4);
    }
    r.drawHUD(this.player, this.fps, this.hitMarker,
      this.mpActive ? { mode: this.mpMode, wave: this.wave } : undefined);
    if (this.mpActive) this.drawPlayerList(r);
    this.drawMessages(r);

    if (this.deathScreen) {
      // Dark red wash over the whole screen
      r.drawTint('rgba(60,0,0,0.55)');
      r.drawTint('rgba(0,0,0,0.30)');
      const t1 = 'YOU DIED';
      r.drawTextShadow((RENDER_W - r.textWidth(t1, 6)) / 2, RENDER_H / 2 - 60, t1, 0xff3030e0, 6);
      if (this.mpActive) {
        if (spec) {
          const ts = 'SPECTATING ' + spec.name.toUpperCase();
          r.drawTextShadow((RENDER_W - r.textWidth(ts, 2)) / 2, RENDER_H / 2 - 34, ts,
            0xff40e0e0, 2);
        }
        if (this.killerName) {
          const tk = 'FRAGGED BY ' + this.killerName;
          r.drawTextShadow((RENDER_W - r.textWidth(tk, 2)) / 2, RENDER_H / 2 - 18, tk, 0xffff8040, 2);
        }
        const secs = Math.max(0, Math.ceil(this.respawnTimer));
        const t2 = 'RESPAWNING IN ' + secs + '  (' + (this.touchDevice ? 'TAP' : 'R') + ' = NOW)';
        r.drawTextShadow((RENDER_W - r.textWidth(t2, 2)) / 2, RENDER_H / 2 + 8, t2, 0xffe8e8e8, 2);
        const t3 = this.mpMode === MODE_DM
          ? 'FRAGS ' + this.player.frags + '/' + FRAG_LIMIT + '  DEATHS ' + this.player.deaths
          : 'KILLS ' + this.player.kills;
        r.drawTextShadow((RENDER_W - r.textWidth(t3, 2)) / 2, RENDER_H / 2 + 28, t3, 0xffd0d0d0, 2);
      } else {
        const t2 = (this.touchDevice ? 'TAP TO ' : 'PRESS R TO ') + 'RESTART';
        r.drawTextShadow((RENDER_W - r.textWidth(t2, 2)) / 2, RENDER_H / 2 + 8, t2, 0xffe8e8e8, 2);
        const mins = Math.floor(this.gameTime / 60), secs = Math.floor(this.gameTime % 60);
        const t3 = 'KILLS ' + this.player.kills + '  TIME ' + mins + ':' + String(secs).padStart(2, '0');
        r.drawTextShadow((RENDER_W - r.textWidth(t3, 2)) / 2, RENDER_H / 2 + 28, t3, 0xffd0d0d0, 2);
      }
    }

    if (this.victoryScreen) {
      r.drawTint('rgba(0,0,0,0.55)');
      const dm = this.mpActive && this.mpMode === MODE_DM;
      const t1 = dm ? (this.winnerName + ' WINS!') : 'LEVEL CLEAR!';
      const s1 = dm ? 4 : 6;
      r.drawTextShadow((RENDER_W - r.textWidth(t1, s1)) / 2, RENDER_H / 2 - 64, t1,
        dm ? 0xffff8040 : 0xff50e050, s1);
      const mins = Math.floor(this.gameTime / 60), secs = Math.floor(this.gameTime % 60);
      const t2 = 'TIME ' + mins + ':' + String(secs).padStart(2, '0');
      r.drawTextShadow((RENDER_W - r.textWidth(t2, 2)) / 2, RENDER_H / 2 - 16, t2, 0xffe8e8e8, 2);
      const pl = this.player;
      let t3: string;
      if (dm) {
        t3 = 'FRAGS ' + pl.frags + '  DEATHS ' + pl.deaths;
      } else {
        const acc = pl.shotsFired > 0 ? Math.min(100, Math.round(pl.shotsHit * 100 / pl.shotsFired)) : 100;
        t3 = (pl.totalEnemies > 0 ? 'KILLS ' + pl.kills + '/' + pl.totalEnemies : 'KILLS ' + pl.kills)
          + '  ACC ' + acc + '%';
      }
      r.drawTextShadow((RENDER_W - r.textWidth(t3, 2)) / 2, RENDER_H / 2 + 8, t3, 0xffe8e8e8, 2);
      let t4: string;
      if (dm && this.mpActive) {
        // round-end vote row (P1 #9): tap/click an option to vote, tap or R
        // elsewhere starts the next round with the majority
        const bw = 150, gap = 8, y0 = RENDER_H / 2 + 58;
        let x0 = (RENDER_W - (bw * 3 + gap * 2)) / 2;
        this.voteRects.length = 0;
        const cnt = [0, 0, 0];
        for (const pid of this.voteIds()) {
          const v = pid === this.myId ? this.myVote : (this.votes[pid] | 0);
          if (v >= 1 && v <= 3) cnt[v - 1]++;
        }
        for (let i = 0; i < 3; i++) {
          const mine = this.myVote === i + 1;
          const label = '[' + (i + 1) + '] ' + MODE_NAMES[i] + '  ' + cnt[i];
          r.drawTextShadow(x0 + (bw - r.textWidth(label, 1)) / 2, y0 + 8, label,
            mine ? 0xff50e050 : 0xffd0d0d0, 1);
          this.voteRects.push({ x: x0, y: y0, w: bw, h: 22, m: i + 1 });
          x0 += bw + gap;
        }
        t4 = this.touchDevice
          ? 'TAP A MODE TO VOTE — TAP ELSEWHERE TO START'
          : 'PICK 1-3 TO VOTE — R STARTS WITH MAJORITY';
      } else {
        t4 = this.mpActive
          ? (this.touchDevice ? 'TAP FOR NEW ROUND' : 'PRESS R FOR NEW ROUND')
          : (this.touchDevice ? 'TAP TO PLAY AGAIN' : 'PRESS R TO PLAY AGAIN');
      }
      r.drawTextShadow((RENDER_W - r.textWidth(t4, 2)) / 2, RENDER_H / 2 + 36, t4, 0xffd0d0d0, 2);
    }

    if (this.gameOverScreen) {
      r.drawTint('rgba(20,0,0,0.70)');
      const t1 = 'GAME OVER';
      r.drawTextShadow((RENDER_W - r.textWidth(t1, 6)) / 2, RENDER_H / 2 - 64, t1, 0xff3030e0, 6);
      const t2 = 'THE HORDE OVERRAN YOU — WAVE ' + Math.max(1, this.wave) + ' REACHED';
      r.drawTextShadow((RENDER_W - r.textWidth(t2, 2)) / 2, RENDER_H / 2 - 16, t2, 0xffe8e8e8, 2);
      const t3 = 'KILLS ' + this.player.kills;
      r.drawTextShadow((RENDER_W - r.textWidth(t3, 2)) / 2, RENDER_H / 2 + 8, t3, 0xffd0d0d0, 2);
      const t4 = this.touchDevice ? 'TAP FOR A NEW RUN' : 'PRESS R FOR A NEW RUN';
      r.drawTextShadow((RENDER_W - r.textWidth(t4, 2)) / 2, RENDER_H / 2 + 36, t4, 0xffd0d0d0, 2);
    }

    if (this.hostLost) {
      // clear explanation instead of a silently frozen game (P1: host migration)
      r.drawTint('rgba(10,0,24,0.82)');
      const t1 = 'HOST DISCONNECTED';
      r.drawTextShadow((RENDER_W - r.textWidth(t1, 5)) / 2, RENDER_H / 2 - 48, t1, 0xffff5040, 5);
      const t2 = 'RETURNING TO MENU...';
      r.drawTextShadow((RENDER_W - r.textWidth(t2, 2)) / 2, RENDER_H / 2 + 8, t2, 0xffe8e8e8, 2);
    }

    // Full-screen scoreboard while Tab is held (DM polish)
    if (this.mpActive && keys.current['Tab']) this.drawScoreboard(r);

    if (this.paused) {
      r.drawTint('rgba(0,0,0,0.70)');
      const t = this.touchDevice ? 'PAUSED' : 'PAUSED - P OR CLICK';
      r.drawTextShadow((RENDER_W - r.textWidth(t, 4)) / 2, RENDER_H / 2 - 14, t, 0xfff0f0f0, 4);
    }

    // Minimap drawn last, so screen tints never dim it
    r.drawMinimap(this.player, this.map,
      this.enemies.filter(e => e.inPlay)
        .map(e => ({ x: e.x, y: e.y, isDead: e.state === ENTITY_DEAD })));
  }

  private drawMessages(r: Renderer) {
    let y = 88;
    for (const m of this.messages) {
      r.drawTextShadow(16, y, m.text, m.color, 2);
      y += 20;
    }
  }

  // Roster of everyone in the session (below the minimap, MP only):
  // co-op shows HP, deathmatch shows the frag scoreboard.
  private drawPlayerList(r: Renderer) {
    let y = 56;
    const dm = this.mpMode === MODE_DM;
    const row = (name: string, val: string | number, color: number) => {
      const t = name + ' ' + val;
      r.drawTextShadow(RENDER_W - 12 - r.textWidth(t, 2), y, t, color, 2);
      y += 14;
    };
    const self = this.player;
    row(this.myName, dm ? self.frags + 'f' : Math.max(0, Math.round(self.health)), 0xff40e0e0);
    for (const rm of this.remotes)
      row(rm.name, dm ? rm.frags + 'f' : Math.max(0, Math.round(rm.hp)),
        rm.alive ? 0xffe0c080 : 0xffb0b0b0);
  }

  // Full-screen scoreboard while Tab is held: everyone in the room, sorted by
  // frags (DM) or kills/HP (co-op). Touch devices keep the corner roster.
  private drawScoreboard(r: Renderer) {
    r.drawTint('rgba(4,6,12,0.78)');
    const dm = this.mpMode === MODE_DM;
    const title = dm ? 'SCOREBOARD' : 'ROSTER';
    r.drawTextShadow((RENDER_W - r.textWidth(title, 4)) / 2, 64, title, 0xffffd040, 4);

    interface Row { name: string; a: string; b: string; alive: boolean; me: boolean; v: number }
    const rows: Row[] = [];
    const self = this.player;
    rows.push({
      name: this.myName,
      a: dm ? self.frags + ' FRAGS' : Math.round(self.health) + ' HP',
      b: dm ? self.deaths + ' DEATHS' : self.kills + ' KILLS',
      alive: !this.deathScreen, me: true, v: dm ? self.frags : self.kills,
    });
    for (const rm of this.remotes) rows.push({
      name: rm.name,
      a: dm ? rm.frags + ' FRAGS' : Math.round(rm.hp) + ' HP',
      b: dm ? rm.deaths + ' DEATHS' : '',
      alive: rm.alive, me: false, v: dm ? rm.frags : Math.round(rm.hp),
    });
    rows.sort((x, y) => y.v - x.v);

    let y = 120;
    for (const row of rows) {
      const col = row.me ? 0xff40e0e0 : row.alive ? 0xffe8e8e8 : 0xff888888;
      const line = (row.me ? '> ' : '  ') + row.name.padEnd(9, ' ') +
        row.a.padEnd(10, ' ') + row.b;
      r.drawTextShadow((RENDER_W - r.textWidth(line, 2)) / 2, y, line, col, 2);
      y += 24;
    }
    if (!this.touchDevice) {
      const hint = 'HOLD TAB TO KEEP IT OPEN';
      r.drawTextShadow((RENDER_W - r.textWidth(hint, 2)) / 2, RENDER_H - 56, hint,
        0xff909090, 2);
    }
  }

  // ---- multiplayer -----------------------------------------------------------
  // Host-authoritative: the host simulates monsters, projectiles, pickups and
  // the deathmatch scoreboard; clients send transforms + shot requests and
  // render snapshots with smoothing. Event traffic rides the reliable channel,
  // 20 Hz snapshots the fast (unordered) one. Up to MAX_PLAYERS in a room.

  onHostLost: (() => void) | null = null;

  attachNet(net: Net, asHost: boolean, name: string, mode: number = MODE_COOP) {
    this.net = net;
    this.mpActive = true;
    this.mpHost = asHost;
    this.myName = name;
    this.mpMode = mode;
    net.myName = name;
    if (asHost) this.applyModeToWorld(); // DM: no monsters; SURVIVAL: waves
    net.onMessage = (fromId, msg) => {
      // welcome must apply immediately (it carries our id); rest is queued
      if (msg && msg.t === 'welcome') this.mpHandleWelcome(msg);
      else this.mpQueue.push({ id: fromId, msg });
    };
    net.onPeerOpen = () => {
      if (!asHost) net.send({ t: 'join', name });
      else this.onHostStatus?.('PLAYER CONNECTED');
    };
    net.onPeerClose = (id) => {
      // Client lost the host: freeze with a clear "host disconnected" screen
      // instead of a silently frozen game (update() bails out to the menu
      // once the countdown runs out — main.ts wires onHostLost to reload).
      if (!asHost) {
        if (!this.hostLost) {
          this.hostLost = true;
          this.hostLostT = 4;
          this.paused = false;
          this.addMessage('HOST DISCONNECTED', 0xffff5040);
        }
        return;
      }
      this.mpPeerLeft(id);
    };
  }

  // Host: a peer went away — drop it from the roster and tell the others
  private mpPeerLeft(id: number) {
    const i = this.remotes.findIndex(r => r.id === id);
    if (i >= 0) {
      this.addMessage(this.remotes[i].name + ' LEFT', 0xff6060e0);
      this.remotes.splice(i, 1);
      this.net?.send({ t: 'left', p: id });
    }
  }

  // Drain queued net messages + host snapshot cadence. Runs even while paused.
  private mpProcess(dt: number) {
    if (!this.mpActive || !this.net) return;
    if (this.hostLost) return; // host gone: nothing left to talk to
    while (this.mpQueue.length) {
      const { id, msg } = this.mpQueue.shift()!;
      this.mpHandle(id, msg);
    }
    // Host: push a 20 Hz snapshot of the whole world to the clients
    if (this.mpHost) {
      this.mpTimer -= dt;
      if (this.mpTimer <= 0 && this.net.peers.length > 0) {
        // += keeps the overshoot: resetting to a flat 0.05 let float drift
        // stretch the cadence to ~15 Hz when dt lands on exact 1/60 ticks
        this.mpTimer += 0.05;
        this.mpSendSnap();
      }
    } else {
      // Client: push our transform at 20 Hz (host uses it for enemy targeting)
      this.mpTimer -= dt;
      if (this.mpTimer <= 0 && this.net.peers.length > 0) {
        this.mpTimer += 0.05;
        const p = this.player;
        this.net!.send({
          t: 'pos', x: +p.x.toFixed(2), y: +p.y.toFixed(2), a: Math.round(p.angle),
        });
      }
    }
    // Remote players glide toward their latest known positions (both sides)
    this.mpTickRemotes(dt);
  }

  // Client: receive our id + the session roster/mode, then the game auto-starts
  private mpHandleWelcome(msg: any) {
    this.myId = msg.id;
    if (typeof msg.mode === 'number') this.mpMode = msg.mode;
    // seat ourselves where the host put us (host-authoritative spawn)
    if (typeof msg.x === 'number' && typeof msg.y === 'number' &&
        Number.isFinite(msg.x) && Number.isFinite(msg.y)) {
      this.player.x = msg.x;
      this.player.y = msg.y;
    }
    this.addMessage('PLAYER ' + this.myId + ' — ' + (MODE_NAMES[this.mpMode] ?? 'CO-OP'),
      0xff60e060);
    this.onClientReady?.();
  }

  // Client: smooth remote players toward their latest snapshot positions
  private mpTickRemotes(dt: number) {
    const f = Math.min(1, dt * 12);
    for (const rm of this.remotes) {
      if (rm.id === this.myId) continue;
      rm.px = rm.rx; rm.py = rm.ry;
      rm.rx += (rm.tx - rm.rx) * f;
      rm.ry += (rm.ty - rm.ry) * f;
      rm.animT += dt;
      rm.frame = (rm.animT * 6) % 2 < 1 ? 0 : 1;
    }
    // Client enemies: glide toward snapshot targets, run death/anim timers
    const ef = Math.min(1, dt * 12);
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (!e.inPlay) continue;
      if (i >= this.enTgtX.length) break;
      e.x += (this.enTgtX[i] - e.x) * ef;
      e.y += (this.enTgtY[i] - e.y) * ef;
      if (e.state === ENTITY_DYING) {
        e.deathTimer -= dt;
        if (e.deathTimer <= 0) e.state = ENTITY_DEAD;
      }
      if (e.state === ENTITY_WALKING || e.state === ENTITY_ATTACKING)
        e.animPhase += dt * 6;
      if (e.hitFlash > 0) e.hitFlash -= dt;
    }
  }

  // Host: full-world snapshot over the fast channel.
  // Player row: [id, x, y, angle, hp, alive, name, frags]
  // Enemy row:  [x, y, state, hp, hidden]  (hidden = pool slot not spawned)
  private mpSendSnap() {
    const ps: any[][] = [];
    const all: (Player | RemotePlayer)[] = [this.player, ...this.remotes.filter(r => r.id !== this.myId)];
    for (const t of all) {
      const isLocal = t instanceof Player;
      const alive = isLocal ? t.health > 0 : t.alive;
      const hp = isLocal ? t.health : t.hp;
      const frags = isLocal ? this.player.frags : (t as RemotePlayer).frags;
      ps.push([isLocal ? this.myId : (t as RemotePlayer).id,
        +t.x.toFixed(2), +t.y.toFixed(2), Math.round(t.angle * 10) / 10,
        Math.round(hp), alive ? 1 : 0,
        isLocal ? this.myName : (t as RemotePlayer).name, frags]);
    }
    // Sparse enemy rows: [slot, x, y, state, hp, type, elite] for live slots
    // only — the old format sent all 60 slots every tick (mostly dead), which
    // dominated the bandwidth on mobile networks.
    const es: number[][] = [];
    this.enemies.forEach((e, i) => {
      if (!e.inPlay) return;
      es.push([i, +e.x.toFixed(2), +e.y.toFixed(2), e.state, Math.round(e.health),
        e.type, e.elite ? 1 : 0]);
    });
    const pr: number[][] = this.projectiles.filter(p => p.active).map(p =>
      [+p.x.toFixed(2), +p.y.toFixed(2), +p.dx.toFixed(2), +p.dy.toFixed(2), p.type, p.owner]);
    const pk: number[][] = [];
    this.pickups.forEach((p, i) => { if (p.active) pk.push([i, p.type]); });
    this.net!.send({ t: 'snap', ps, es, pr, wv: this.wave, pk }, -1, false);
  }

  // Message types the flood guard never drops: control messages fire once
  // and their loss breaks the game (a dropped 'respawn' would leave a
  // client dead forever — respawn() runs exactly once per death).
  static readonly MP_CTRL_TYPES = new Set(['join', 'respawn', 'vote', 'newgame', 'pickup', 'dead']);

  private mpHandle(fromId: number, msg: any) {
    if (!msg || typeof msg.t !== 'string') return;
    // Host: per-peer flood guard — a runaway/cheating client gets dropped
    // messages instead of taking the whole simulation down with them.
    // Only the chatty types count against the limit; control messages
    // (join/respawn/vote/...) always pass.
    if (this.mpHost && !Game.MP_CTRL_TYPES.has(msg.t) && !this.mpAllow(fromId)) return;
    if (this.mpHost) this.mpHostHandle(fromId, msg);
    else this.mpClientHandle(msg);
  }

  // Host: cheap per-peer rate limit on the chatty types. A legit client
  // sends 'pos' at 20 Hz plus a handful of events — 45 msgs/s is generous;
  // beyond that we drop.
  private mpAllow(id: number): boolean {
    const now = performance.now();
    if (now - (this.mpRateT[id] ?? 0) >= 1000) { this.mpRateT[id] = now; this.mpRateN[id] = 0; }
    if ((this.mpRateN[id] ?? 0) >= 45) return false;
    this.mpRateN[id] = (this.mpRateN[id] ?? 0) + 1;
    return true;
  }

  // ---- host: authoritative handlers for client requests -----------------------

  private mpHostHandle(id: number, msg: any) {
    switch (msg.t) {
      case 'join': {
        let rp = this.remotes.find(r => r.id === id);
        if (!rp) {
          // room full? tell them and drop the connection
          if (this.remotes.length >= MAX_PLAYERS - 1) {
            this.net!.send({ t: 'full' }, id);
            setTimeout(() => this.net?.kick(id), 200);
            break;
          }
          rp = new RemotePlayer(id, String(msg.name || ('P' + (id - 1))).slice(0, 8));
          if (this.mpMode === MODE_DM) {
            // spread deathmatch players over the whole map
            const pt = this.pickRespawnPoint();
            rp.x = rp.px = rp.tx = rp.rx = pt.x;
            rp.y = rp.py = rp.ty = rp.ry = pt.y;
          } else {
            rp.x = rp.px = rp.tx = rp.rx = PLAYER_START.x + ((id % 3) - 1) * 0.8;
            rp.y = rp.py = rp.ty = rp.ry = PLAYER_START.y - 1.2;
          }
          this.remotes.push(rp);
          this.addMessage(rp.name + ' JOINED (' + (this.remotes.length + 1) + '/' + MAX_PLAYERS + ')',
            0xff60e060);
        }
        // host-authoritative spawn seat: the client seats itself here on
        // welcome, so its first 'pos' packets are small steps — the position
        // plausibility check can never lock out a joiner whose local start
        // point disagreed with the host's placement
        this.net!.send({ t: 'welcome', id, mode: this.mpMode, fragLimit: FRAG_LIMIT,
          x: +rp.x.toFixed(2), y: +rp.y.toFixed(2) }, id);
        break;
      }
      case 'pos': {
        const rp = this.remotes.find(r => r.id === id);
        if (!rp) break;
        const x = msg.x, y = msg.y, a = msg.a;
        // shape check: finite numbers inside the map, or the packet is garbage
        if (typeof x !== 'number' || typeof y !== 'number' || typeof a !== 'number' ||
            !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(a)) break;
        if (x < 0 || x >= MAP_W || y < 0 || y >= MAP_H) break;
        // plausibility: allow sprint (~4.5 u/s) plus latency margin, reject
        // instant teleports. The stamp only advances on ACCEPTANCE, so a
        // rejected packet widens the window for the next one — a burst of
        // drops can never lock a legit client out (no death spiral). The
        // window opens generously for the first packet and after a respawn
        // re-seats rp at the new point.
        const now = performance.now();
        const dt = Math.min(5, (now - (this.mpLastPosT[id] ?? 0)) / 1000);
        if (Math.hypot(x - rp.x, y - rp.y) > 6 * dt + 1.5) break;
        this.mpLastPosT[id] = now;
        rp.x = x; rp.y = y; rp.angle = ((a % 360) + 360) % 360;
        rp.tx = x; rp.ty = y; // glide target for the host's rendering
        break;
      }
      case 'shot': {
        // Hitscan from a remote player: host validates + applies (+ PvP in DM)
        // + re-broadcasts FX
        const w = msg.w;
        if (typeof w !== 'number' || w < 0 || w > 6 || (w | 0) !== w) break;
        if (!Number.isFinite(msg.x) || !Number.isFinite(msg.y) || !Number.isFinite(msg.a)) break;
        // fire-rate cap: 20% slack over the weapon's real cooldown
        const now = performance.now();
        const minMs = (WEAPON_FIRE_RATE[w] ?? 0.3) * 800;
        if (now - (this.mpLastShot[id] ?? 0) < minMs) break;
        this.mpLastShot[id] = now;
        this.fireWeapon(w, id, msg.x, msg.y, msg.a);
        this.net!.send({ t: 'shotfx', by: id, w }, -1);
        break;
      }
      case 'proj': {
        if (msg.kind !== 0 && msg.kind !== 1) break;
        if (!Number.isFinite(msg.x) || !Number.isFinite(msg.y) ||
            !Number.isFinite(msg.dx) || !Number.isFinite(msg.dy)) break;
        if (Math.hypot(msg.dx, msg.dy) > 12) break; // garbage / speed hack
        const now = performance.now();
        const minMs = (WEAPON_FIRE_RATE[msg.kind === 0 ? WEAPON_ROCKET_LAUNCHER : WEAPON_PLASMA] ?? 0.5) * 800;
        if (now - (this.mpLastShot[id] ?? 0) < minMs) break;
        this.mpLastShot[id] = now;
        const p = new Projectile();
        p.x = msg.x; p.y = msg.y; p.dx = msg.dx; p.dy = msg.dy;
        if (msg.kind === 0) { p.speed = 6; p.damage = 50; p.lifetime = 6; p.type = 0; }
        else { p.speed = 10; p.damage = 15; p.lifetime = 4.5; p.type = 1; }
        p.active = true; p.owner = id;
        this.projectiles.push(p);
        this.net!.send({ t: 'shotfx', by: id, w: msg.kind === 0 ? WEAPON_ROCKET_LAUNCHER : WEAPON_PLASMA }, -1);
        break;
      }
      case 'pickup': {
        const i = msg.i;
        if (typeof i !== 'number' || (i | 0) !== i || i < 0 || i >= this.pickups.length) break;
        const pk = this.pickups[i];
        if (pk && pk.active) {
          pk.active = false;
          // the taken slot rests a while before the director refills it
          this.pkCooldown[msg.i] = this.gameTime + 6;
          this.net!.send({ t: 'pkup', i: msg.i }, -1);
        }
        break;
      }
      case 'dead': {
        const rp = this.remotes.find(r => r.id === id);
        if (rp && rp.alive) this.hostKillRemote(rp, rp.lastHitBy);
        break;
      }
      case 'respawn': {
        const rp = this.remotes.find(r => r.id === id);
        if (rp) {
          rp.alive = true; rp.hp = 100; rp.lastHitBy = 0;
          // claimed respawn seat: finite and inside the map or we keep the old one
          if (typeof msg.x === 'number' && Number.isFinite(msg.x) && Number.isFinite(msg.y) &&
              msg.x >= 0 && msg.x < MAP_W && msg.y >= 0 && msg.y < MAP_H) {
            rp.x = rp.px = rp.tx = rp.rx = msg.x;
            rp.y = rp.py = rp.ty = rp.ry = msg.y;
            this.mpLastPosT[id] = performance.now(); // reopen the pos window
          }
          this.addMessage(rp.name + ' RESPAWNED', 0xff60e060);
          this.net!.send({ t: 'respawn', p: id, x: rp.x, y: rp.y }, -1);
        }
        break;
      }
      case 'newgame':
        this.mpNewGame(); // host resets the world and broadcasts 'reset'
        break;
      case 'vote': {
        // DM round-end vote (P1 #9): tally by player id, announce the pick
        const m = msg.m | 0;
        if (m >= 1 && m <= 3 && this.victoryScreen) {
          this.votes[id] = m;
          this.addMessage(this.playerName(id) + ' VOTED ' + MODE_NAMES[m - 1], 0xff50e050);
        }
        break;
      }
    }
  }

  // ---- client: apply authoritative events --------------------------------------

  private mpClientHandle(msg: any) {
    switch (msg.t) {
      case 'dmg': {
        const e = this.enemies[msg.e];
        if (!e) break;
        e.health = msg.hp;
        e.hitFlash = 0.15;
        if (msg.dead && e.state < ENTITY_DYING) {
          e.state = ENTITY_DYING;
          e.deathTimer = 0; // mirrors host: corpse settles next tick
          this.soundManager.playEnemyDeathAt(e.x, e.y);
          this.spawnCritterPop(e);
          if (msg.by === this.myId && !e.killCounted) {
            e.killCounted = true;
            this.player.kills++;
          }
        }
        break;
      }
      case 'phit': {
        if (msg.p === this.myId) {
          this.damagePlayer(msg.amt, msg.x, msg.y, msg.by ?? 0);
        } else {
          const rm = this.remotes.find(r => r.id === msg.p);
          if (rm) rm.hp = Math.max(0, rm.hp - msg.amt);
        }
        break;
      }
      case 'boom': {
        this.soundManager.playExplosionAt(msg.x, msg.y);
        this.spawnExplosion(msg.x, msg.y);
        this.shakeTimer = 0.3; this.shakeMag = 3.0;
        this.blastShove(msg.x, msg.y);
        break;
      }
      case 'shotfx': {
        if (msg.by !== this.myId) {
          // distant gunfire: pan/attenuate from the shooter's position
          const sh = this.remotes.find(r => r.id === msg.by);
          if (sh) this.soundManager.playShootAt(msg.w, sh.x, sh.y);
          else this.soundManager.playShoot(msg.w);
        }
        break;
      }
      case 'pkup': {
        // host confirmed a pickup is gone (clears the local pending guard)
        this.pkPending.delete(msg.i);
        const pk = this.pickups[msg.i];
        if (pk && !msg.on) pk.active = false;
        break;
      }
      case 'dmkill': {
        const vr = this.remotes.find(r => r.id === msg.v);
        if (vr) { vr.alive = false; vr.hp = 0; }
        if (msg.v === this.myId) {
          // I got fragged: death screen + auto-respawn countdown
          this.killerName = msg.kn || '';
          if (!this.deathScreen) {
            this.player.health = 0;
            this.player.deaths++;
            this.deathScreen = true;
            this.respawnTimer = DM_RESPAWN_DELAY;
          }
          this.soundManager.playHurt();
        } else if (msg.k === this.myId) {
          this.player.frags++;
          this.hitMarker = 0.3;
          this.soundManager.playHit();
          this.addMessage('FRAGGED ' + (msg.vn || '?') + '!', 0xffff8040);
        } else {
          this.addMessage((msg.kn || '?') + ' FRAGGED ' + (msg.vn || '?'), 0xffff8040);
        }
        break;
      }
      case 'dmwin': {
        this.winnerName = msg.name || '?';
        if (!this.victoryScreen) {
          this.victoryScreen = true;
          this.deathScreen = false;
          this.saveBest();
          this.soundManager.playVictory();
          this.myVote = 0; // fresh vote window
        }
        break;
      }
      case 'gameover': {
        if (typeof msg.wv === 'number') this.wave = msg.wv;
        if (!this.gameOverScreen) {
          this.gameOverScreen = true;
          this.deathScreen = false;
          this.saveBest(); // client side: keep our own record too
          this.soundManager.playEnemyDeath();
        }
        break;
      }
      case 'full': {
        this.addMessage('ROOM FULL', 0xffe06060);
        setTimeout(() => window.location.reload(), 1500);
        break;
      }
      case 'victory': {
        if (!this.victoryScreen) {
          this.victoryScreen = true;
          this.soundManager.playVictory();
        }
        break;
      }
      case 'left': {
        const i = this.remotes.findIndex(r => r.id === msg.p);
        if (i >= 0) {
          this.addMessage(this.remotes[i].name + ' LEFT', 0xff6060e0);
          this.remotes.splice(i, 1);
        }
        break;
      }
      case 'dead': {
        const rm = this.remotes.find(r => r.id === msg.p);
        if (rm && rm.alive) {
          rm.alive = false;
          this.addMessage(rm.name + ' DIED', 0xffe06060);
        }
        break;
      }
      case 'respawn': {
        if (msg.p === this.myId) break; // our own respawn echo
        const rm = this.remotes.find(r => r.id === msg.p);
        if (rm) {
          rm.alive = true; rm.hp = 100;
          if (msg.x !== undefined) {
            rm.x = rm.px = rm.rx = rm.tx = msg.x;
            rm.y = rm.py = rm.ry = rm.ty = msg.y;
          }
        }
        break;
      }
      case 'reset':
        // the host may have switched mode via the round-end vote
        if (typeof msg.mode === 'number' && msg.mode >= 0 && msg.mode <= 2)
          this.mpMode = msg.mode;
        this.mpClientReset();
        break;
      case 'snap':
        this.mpApplySnap(msg);
        break;
    }
  }

  // Client: rebuild the world from a host snapshot (players interpolate,
  // enemies glide, projectiles are replaced wholesale).
  private mpApplySnap(msg: any) {
    const first = this.enTgtX.length === 0;
    if (typeof msg.wv === 'number' && msg.wv !== this.wave) {
      this.wave = msg.wv;
      if (this.wave > 0) this.addMessage('WAVE ' + this.wave, 0xff60e060);
    }
    for (const row of msg.ps as any[][]) {
      const [id, x, y, ang, hp, alive, name, frags] = row;
      if (id === this.myId) {
        // No position reconciliation: the host never simulates our player —
        // its snapshot just echoes back our last reported transform. Movement
        // is client-authoritative.
        continue;
      }
      let rm = this.remotes.find(r => r.id === id);
      if (!rm) {
        rm = new RemotePlayer(id, String(name || ('P' + (id - 1))).slice(0, 8));
        this.remotes.push(rm);
      }
      rm.hp = hp; rm.alive = !!alive; rm.angle = ang;
      if (typeof frags === 'number') rm.frags = frags;
      if (first || (rm.tx - x) * (rm.tx - x) + (rm.ty - y) * (rm.ty - y) > 4) {
        rm.x = rm.px = rm.rx = rm.tx = x;
        rm.y = rm.py = rm.ry = rm.ty = y;
      } else {
        rm.tx = x; rm.ty = y;
      }
    }
    // Sparse enemy rows [slot, x, y, state, hp, type, elite]: slots missing
    // from the list are dead/unused this tick. Mark "seen" first so a still
    // DYING enemy keeps its local death animation (the state gate below only
    // overwrites states below ENTITY_DYING).
    const seen = this.enSeen;
    seen.fill(0);
    for (const row of msg.es as number[][]) {
      const i = row[0];
      if (i >= 0 && i < this.enemies.length) seen[i] = 1;
    }
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (e.inPlay && !seen[i]) { e.inPlay = false; e.state = ENTITY_DEAD; }
    }
    for (const row of msg.es as number[][]) {
      const i = row[0];
      if (i < 0 || i >= this.enemies.length) continue;
      const [, x, y, st, hp, tp, el] = row;
      const e = this.enemies[i];
      e.inPlay = true;
      e.type = tp;                              // species + elite size sync
      e.elite = !!el;
      if (first) { e.x = x; e.y = y; }
      this.enTgtX[i] = x; this.enTgtY[i] = y;
      if (e.state < ENTITY_DYING) e.state = st;
      e.health = hp;
    }
    // pickup stash sync (host-authoritative: which slots are active AND
    // which item they rolled; locally taken items stay hidden until the
    // host confirms the deactivation)
    if (Array.isArray(msg.pk)) {
      // (plain array, not Map: the grid facade class shadows the builtin)
      const types: (number | undefined)[] = new Array(this.pickups.length).fill(undefined);
      for (const row of msg.pk as number[][]) types[row[0]] = row[1];
      this.pickups.forEach((p, i) => {
        const t = types[i];
        if (t !== undefined) p.type = t;
        p.active = t !== undefined && !this.pkPending.has(i);
      });
    }
    const projs: Projectile[] = [];
    for (const row of msg.pr as number[][]) {
      const [x, y, dx, dy, tp, owner] = row;
      const p = new Projectile();
      p.x = x; p.y = y; p.dx = dx; p.dy = dy; p.type = tp; p.owner = owner;
      p.speed = tp === 0 ? 6 : tp === 1 ? 10 : 4.5;
      p.damage = tp === 0 ? 50 : tp === 1 ? 15 : 10;
      p.lifetime = 5; p.active = true;
      projs.push(p);
    }
    this.projectiles = projs;
  }

  // Client: fresh round on host 'reset' — keep connections and roster
  private mpClientReset() {
    const remotes = this.remotes.slice(); // resetGame() empties the array in place
    this.resetGame();
    this.remotes = remotes;
    if (this.mpMode === MODE_DM) {
      // deathmatch: fresh scoreboard + a random starting spot
      this.player.frags = 0; this.player.deaths = 0;
      const pt = this.pickRespawnPoint();
      this.player.x = pt.x; this.player.y = pt.y;
      this.net!.send({
        t: 'pos', x: +this.player.x.toFixed(2), y: +this.player.y.toFixed(2),
        a: Math.round(this.player.angle),
      });
    }
    this.addMessage('NEW ROUND', 0xff60e060);
  }

  startGameLoop() {
    if (this._loopRunning) return;
    this._loopRunning = true;
    this.started = true;
    let lastTime = performance.now();
    const loop = (now: number) => {
      if (!this.started) { requestAnimationFrame(loop); return; }

      this.frameTime = (now - lastTime) / 1000;
      lastTime = now;
      if (this.frameTime > 0.1) this.frameTime = 0.016;

      this.update(this.frameTime);
      this.render();

      this.frameCount++;
      this.fpsTimer += this.frameTime;
      if (this.fpsTimer >= 1) {
        this.fps = this.frameCount / this.fpsTimer;
        this.frameCount = 0;
        this.fpsTimer = 0;
      }
      // Dynamic resolution: on struggling phones trade pixels for smoothness
      // (the 28/58 fps gap keeps it from oscillating). Desktop and CI stay at
      // full resolution — the retro look is the point there.
      if (this.touchDevice) {
        this.dynResTimer += this.frameTime;
        if (this.dynResTimer >= 4 && this.fps > 0) {
          this.dynResTimer = 0;
          const prev = this.resScaleIdx;
          if (this.fps < 28 && this.resScaleIdx < RES_STEPS.length - 1) this.resScaleIdx++;
          else if (this.fps > 58 && this.resScaleIdx > 0) this.resScaleIdx--;
          if (this.resScaleIdx !== prev && setRenderScale(RES_STEPS[this.resScaleIdx])) {
            this.resizeRender();
          }
        }
      }

      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
}

// Global key state
export const keys = {
  current: {} as Record<string, boolean>,
  clear() { for (const k in this.current) this.current[k] = false; },
  init() {
    window.addEventListener('keydown', (e) => {
      keys.current[e.code] = true;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) {
        e.preventDefault();
      }
    });
    window.addEventListener('keyup', (e) => {
      keys.current[e.code] = false;
    });
  }
};