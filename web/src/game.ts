import { RENDER_W, RENDER_H, PI, MAX_ENEMIES, MOUSE_SENS,
  ENTITY_DEAD, ENTITY_DYING, ENTITY_WALKING, ENTITY_ATTACKING,
  WEAPON_FIST, WEAPON_PISTOL, WEAPON_SHOTGUN, WEAPON_CHAINGUN,
  WEAPON_ROCKET_LAUNCHER, WEAPON_PLASMA, WEAPON_BFG,
  WEAPON_DAMAGE, WEAPON_FIRE_RATE, ENEMY_STATS,
  PICKUP_HEALTH, PICKUP_ARMOR, PICKUP_AMMO, PICKUP_ROCKET_GUN,
  PICKUP_PLASMA_GUN, PICKUP_BFG, PICKUP_ROCKET_AMMO, PICKUP_PLASMA_AMMO,
  PICKUP_BFG_AMMO } from './types.js';
import { Player } from './player.js';
import { Enemy, Projectile, Pickup, Particle } from './entities.js';
import { Map, WALL_MAP, ENEMY_SPAWNS, NUM_ENEMY_SPAWNS,
  PICKUP_SPAWNS, NUM_PICKUP_SPAWNS } from './map.js';
import { World3D, RemoteSprite } from './scene3d.js';
import { Renderer } from './renderer.js';
import { SoundManager } from './sound.js';
import { generateAllTextures } from './textures.js';
import { touch } from './touch.js';
import { Net } from './net.js';

interface Message { text: string; timer: number; color: number; }

// Hitscan weapon ballistics: [half-angle deg, range, damage]
const HITSCAN_PARAMS: Record<number, [number, number, number]> = {
  [WEAPON_FIST]: [6, 2.2, WEAPON_DAMAGE[WEAPON_FIST]],
  [WEAPON_PISTOL]: [3, 20, WEAPON_DAMAGE[WEAPON_PISTOL]],
  [WEAPON_SHOTGUN]: [12, 8, WEAPON_DAMAGE[WEAPON_SHOTGUN]],
  [WEAPON_CHAINGUN]: [4, 18, WEAPON_DAMAGE[WEAPON_CHAINGUN]],
  [WEAPON_BFG]: [20, 30, WEAPON_DAMAGE[WEAPON_BFG]],
};

// Another human in a multiplayer session. On the host it is a simulation
// target (enemies chase/attack it); on clients it is an interpolated sprite.
export class RemotePlayer {
  id: number; name: string;
  x = 5.5; y = 5.5; angle = 0;
  hp = 100; alive = true; weapon = WEAPON_PISTOL;
  // snapshot interpolation (client side)
  px = 5.5; py = 5.5;   // previous snapshot position
  tx = 5.5; ty = 5.5;   // latest position
  rx = 5.5; ry = 5.5;   // render position (lerped px->tx)
  snapT = 1;            // interp progress 0..1
  animT = 0; frame = 0;
  pendingHits: number[] = []; // host: melee damage queued for broadcast

  constructor(id: number, name: string) { this.id = id; this.name = name; }

  // Enemy melee lands here on the host; damage is broadcast as a phit event.
  // The host is authoritative, so it also applies the damage locally (HP,
  // roster display and the death check below); clients only ever receive
  // phit events and subtract from rm.hp directly.
  takeHit(dmg: number) {
    const d = Math.round(dmg);
    this.pendingHits.push(d);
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
  shakeMag = 0;
  private lastStepBucket = 0; // footstep trigger (bobPhase / PI)

  private frameTime = 0;
  private frameCount = 0;
  private fps = 0;
  private fpsTimer = 0;
  private paused = false;
  public gameActive = true;
  public deathScreen = false;
  public victoryScreen = false;
  public started = false;
  public touchDevice = false; // touch UI: swap "PRESS R" hints for taps
  private _loopRunning = false;

  // ---- multiplayer state (host-authoritative over WebRTC data channels) ----
  net: Net | null = null;
  mpActive = false;
  mpHost = false;
  myId = 1;                 // host is always 1; clients get ids from welcome
  myName = 'YOU';
  remotes: RemotePlayer[] = [];
  onClientReady: (() => void) | null = null;   // fired after welcome applied
  onHostStatus: ((s: string) => void) | null = null;
  private mpQueue: any[] = [];
  private mpTimer = 0;      // snapshot / transform send timer (20 Hz)
  // client-side enemy interpolation targets (parallel to this.enemies)
  private enTgtX: number[] = [];
  private enTgtY: number[] = [];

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
    this.renderer = new Renderer(hudCanvas);
    this.soundManager.init();
    this.world = new World3D(glCanvas, this.enemies.length, this.pickups.length, 15);
  }

  resetGame() {
    this.player.reset(5.5, 5.5, 0);
    this.enemies.length = 0;
    for (let i = 0; i < NUM_ENEMY_SPAWNS && i < MAX_ENEMIES; i++) {
      const e = new Enemy();
      let sx = ENEMY_SPAWNS[i][0] + 0.5, sy = ENEMY_SPAWNS[i][1] + 0.5;
      // Defensive: never let a spawn overlap geometry (current map is clean,
      // but a future map edit must not be able to trap a mob in a wall)
      if (!e.bodyFree(sx, sy, 0.3)) {
        outer: for (let r = 1; r <= 3; r++) {
          for (let dy = -r; dy <= r; dy++) {
            for (let dx = -r; dx <= r; dx++) {
              if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
              if (e.bodyFree(sx + dx, sy + dy, 0.3)) { sx += dx; sy += dy; break outer; }
            }
          }
        }
      }
      e.reset(sx, sy, ENEMY_SPAWNS[i][2]);
      this.enemies.push(e);
    }
    this.player.totalEnemies = this.enemies.length;
    this.projectiles.length = 0;
    this.particles.length = 0;
    this.messages.length = 0;
    this.pickups.length = 0;
    for (let i = 0; i < NUM_PICKUP_SPAWNS; i++) {
      const p = new Pickup();
      p.reset(PICKUP_SPAWNS[i][0] + 0.5, PICKUP_SPAWNS[i][1] + 0.5, PICKUP_SPAWNS[i][2]);
      this.pickups.push(p);
    }
    this.deathScreen = false;
    this.victoryScreen = false;
    this.hitMarker = 0;
    this.shakeTimer = 0;
    this.paused = false;
    this.gameActive = true;
    this.remotes.length = 0;
    this.enTgtX.length = this.enTgtY.length = 0;
  }

  // MP: get back up after death — keeps weapons/ammo, resets the kill count
  // for the new life (arcade respawn)
  respawn() {
    const p = this.player;
    p.x = 5.5; p.y = 5.5;
    p.health = p.maxHealth;
    p.hurtTimer = 0;
    p.kills = 0;
    this.deathScreen = false;
    if (this.mpActive && !this.mpHost) this.net!.send({ t: 'respawn' });
  }

  // Tap / R on the death or victory screen
  screenAction() {
    if (!this.mpActive) { this.resetGame(); return; }
    if (this.victoryScreen) this.mpNewGame();
    else if (this.deathScreen) this.respawn();
  }

  // MP: start a fresh round (new enemies/pickups) keeping all connections.
  // resetGame() empties this.remotes in place, so copy the roster first.
  private mpNewGame() {
    if (!this.mpHost) { this.net!.send({ t: 'newgame' }); return; } // ask host
    const remotes = this.remotes.slice();
    this.resetGame();
    this.remotes = remotes; // players stay connected
    this.net!.send({ t: 'reset' });
  }

  setRunning(running: boolean) {
    this.started = running;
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
        // MP: R only acts on the death/victory screens (no accidental resets)
        if (this.victoryScreen) this.mpNewGame();
        else if (this.deathScreen) this.respawn();
      } else {
        this.resetGame();
      }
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
    if (this.messages.length > 4) this.messages.shift();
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
      const gx = Math.floor(cx), gy = Math.floor(cy);
      if (gx < 0 || gx >= WALL_MAP[0].length || gy < 0 || gy >= WALL_MAP.length) return false;
      if (WALL_MAP[gy][gx] > 0) return false;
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
    this.soundManager.playExplosion();
    this.spawnExplosion(x, y);
    this.shakeTimer = 0.3; this.shakeMag = 3.0;
    if (this.mpActive) this.net!.send({ t: 'boom', x, y });
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (e.state === ENTITY_DEAD) continue;
      const d = Math.hypot(e.x - x, e.y - y);
      if (d < 1.6) {
        this.applyEnemyDamage(i, 50 * (1 - d / 1.6 * 0.6), byId);
        if (byId === this.myId) { this.hitMarker = 0.18; this.player.shotsHit++; }
      }
    }
    this.blastShove(x, y);
  }

  // All living targets enemies can chase/attack (host: local + remote players)
  private aliveTargets(): (Player | RemotePlayer)[] {
    const list: (Player | RemotePlayer)[] = [this.player];
    for (const r of this.remotes) if (r.alive) list.push(r);
    return list;
  }

  // Apply damage to enemy `idx` from shooter `byId`, with kill bookkeeping
  // (attribution: only the actual killer's client counts the kill) and, in
  // multiplayer, a damage event broadcast so every peer sees the same HP.
  private applyEnemyDamage(idx: number, dmg: number, byId: number) {
    const e = this.enemies[idx];
    e.takeDamage(dmg);
    if (e.state >= ENTITY_DYING && !e.killCounted) {
      e.killCounted = true;
      this.soundManager.playEnemyDeath();
      this.spawnBlood(e.x, e.y, 14);
      if (byId === this.myId) this.player.kills++;
    }
    if (this.mpActive) this.sendEnemyDmg(idx, byId);
  }

  private damagePlayer(dmg: number, fromX?: number, fromY?: number) {
    const before = this.player.health;
    this.player.takeHit(dmg, fromX, fromY); // (fromX, fromY) drives knockback
    if (this.player.health < before) {
      this.soundManager.playHurt();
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
      if (e.state === ENTITY_DEAD || e.state === 3 /* DYING */) continue;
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

  // Weapon ownership + ammo check; decrements ammo. False = cannot fire.
  private consumeAmmo(wp: number): boolean {
    const p = this.player;
    switch (wp) {
      case WEAPON_FIST: return true;
      case WEAPON_PISTOL:
      case WEAPON_CHAINGUN:
        if (p.ammo <= 0) return false; p.ammo--; return true;
      case WEAPON_SHOTGUN:
        if (!p.ownsShotgun || p.ammo < 2) return false; p.ammo -= 2; return true;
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
    if (this.paused || !this.gameActive || this.deathScreen || this.victoryScreen) return;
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
    if (wp === WEAPON_ROCKET_LAUNCHER) { p.speed = 6; p.damage = 50; p.lifetime = 5; p.type = 0; }
    else { p.speed = 10; p.damage = 15; p.lifetime = 3; p.type = 1; }
    p.active = true; p.owner = shooterId;
    this.projectiles.push(p);
  }

  // Hitscan: damage all alive enemies within a cone (half-angle deg) and range,
  // with wall occlusion check. Broadcasts damage events in multiplayer.
  private hitscanFrom(ox: number, oy: number, angleDeg: number,
                      halfAngleDeg: number, range: number, damage: number, shooterId: number) {
    const rad = angleDeg * PI / 180;
    const cosA = Math.cos(rad), sinA = Math.sin(rad);
    const local = shooterId === this.myId;
    if (local) this.player.shotsFired++;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (e.state === ENTITY_DEAD) continue;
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
  }

  private sendEnemyDmg(idx: number, byId: number) {
    const e = this.enemies[idx];
    this.net!.send({
      t: 'dmg', e: idx, hp: Math.max(0, Math.round(e.health)),
      dead: e.state >= ENTITY_DYING ? 1 : 0, by: byId,
    });
  }

  update(dt: number) {
    // Touch look is consumed even while paused so deltas never accumulate
    if (touch.enabled && (touch.lookDX !== 0 || touch.lookDY !== 0)) {
      this.onMouseMove(touch.lookDX, touch.lookDY);
      touch.lookDX = 0; touch.lookDY = 0;
    }
    // Net messages/snapshots flow even while paused (the world must not stall)
    this.mpProcess(dt);
    if (!this.gameActive || this.paused) return;
    // A dead client simply stops simulating; the dead HOST must NOT freeze the
    // authoritative world (enemies, projectiles) for everyone else — it keeps
    // running with the dead player contributing no input until it respawns.
    if (this.deathScreen && !(this.mpActive && this.mpHost)) return;
    if (this.victoryScreen) { this.updateParticles(dt); return; }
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

    // Footsteps: one step per half cycle of the head-bob
    if (this.player.moving) {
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
        this.deathScreen = true;
        this.net!.send({ t: 'dead' });
      }
      return;
    }

    // Enemies chase the nearest living player (host: including remote players)
    for (const e of this.enemies) {
      let best: Player | RemotePlayer = this.player;
      if (this.mpActive) {
        let bd = (e.x - this.player.x) ** 2 + (e.y - this.player.y) ** 2;
        for (const r of this.remotes) {
          if (!r.alive) continue;
          const d = (e.x - r.x) ** 2 + (e.y - r.y) ** 2;
          if (d < bd) { bd = d; best = r; }
        }
      }
      e.update(dt, best as unknown as Player);
      if (e.state === ENTITY_WALKING || e.state === ENTITY_ATTACKING) {
        // Remember the last known target position (fireball aim, pursuit)
        e.targetX = best.x; e.targetY = best.y;
      }
    }

    // Ranged enemies release fireballs toward their last known target
    for (const e of this.enemies) {
      if (e.fireRequest) {
        e.fireRequest = false;
        const dx = e.targetX - e.x, dy = e.targetY - e.y;
        const d = Math.hypot(dx, dy);
        if (d > 0.01) {
          const p = new Projectile();
          p.x = e.x; p.y = e.y;
          p.dx = dx / d; p.dy = dy / d;
          p.speed = 4.5;
          p.damage = Math.min(25, e.damage); // fireballs hurt a bit less
          p.lifetime = 4;
          p.active = true; p.owner = 0; p.type = 2;
          this.projectiles.push(p);
        }
      }
    }

    // Host: broadcast melee damage landed on remote players; the host is
    // authoritative for their HP, so it also detects their death here.
    if (this.mpActive && this.mpHost) {
      for (const r of this.remotes) {
        for (const amt of r.pendingHits) this.net!.send({ t: 'phit', p: r.id, amt });
        r.pendingHits.length = 0;
        if (r.alive && r.hp <= 0) {
          r.alive = false;
          this.addMessage(r.name + ' DIED', 0xffe06060);
          this.net!.send({ t: 'dead', p: r.id }, -1);
        }
      }
    }

    // Separation: push overlapping enemies apart
    for (let i = 0; i < this.enemies.length; i++) {
      const a = this.enemies[i];
      if (a.state === ENTITY_DEAD || a.state === 3 /* DYING */) continue;
      for (let j = i + 1; j < this.enemies.length; j++) {
        const b = this.enemies[j];
        if (b.state === ENTITY_DEAD || b.state === 3) continue;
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
            else tgt.takeHit(p.damage); // queued, broadcast as phit
            break;
          }
        }
      }
      // Player projectiles hit enemies
      if (p.active && p.owner > 0) {
        for (let i = 0; i < this.enemies.length; i++) {
          const e = this.enemies[i];
          if (e.state === ENTITY_DEAD) continue;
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
      }
    }
    this.projectiles = this.projectiles.filter(p => p.active);

    this.checkPickups(dt);

    this.updateParticles(dt);
    this.updateTimers(dt);

    if (this.player.health <= 0) {
      this.player.health = 0;
      this.deathScreen = true;
    } else if (this.mpActive) {
      // Host: authoritative victory check, broadcast to all clients
      if (this.enemies.length > 0 && this.enemies.every(e => e.state >= ENTITY_DYING)) {
        this.victoryScreen = true;
        this.soundManager.playVictory();
        this.net!.send({ t: 'victory' });
      }
    } else if (this.player.kills >= this.player.totalEnemies && this.player.totalEnemies > 0) {
      this.victoryScreen = true;
      this.soundManager.playVictory();
    }
  }

  // Pickup proximity + effects. Everyone applies effects locally; MP clients
  // also notify the host, which keeps the authoritative "taken" set.
  // Inactive pickups stay in the array so indices remain stable for the net.
  private checkPickups(dt: number) {
    if (this.deathScreen) return; // a dead player (e.g. the dead host) picks nothing up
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
            pl.ammo += 10; this.addMessage('+10 AMMO', 0xffe8d060); took = true;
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
    const cam: Player = Object.assign(Object.create(Object.getPrototypeOf(this.player)), this.player);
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
    r.drawHUD(this.player, this.fps, this.hitMarker);
    if (this.mpActive) this.drawPlayerList(r);
    this.drawMessages(r);

    if (this.deathScreen) {
      // Dark red wash over the whole screen
      r.drawTint('rgba(60,0,0,0.55)');
      r.drawTint('rgba(0,0,0,0.30)');
      const t1 = 'YOU DIED';
      r.drawTextShadow((RENDER_W - r.textWidth(t1, 6)) / 2, RENDER_H / 2 - 48, t1, 0xff3030e0, 6);
      const verb = this.mpActive ? 'RESPAWN' : 'RESTART';
      const t2 = (this.touchDevice ? 'TAP TO ' : 'PRESS R TO ') + verb;
      r.drawTextShadow((RENDER_W - r.textWidth(t2, 2)) / 2, RENDER_H / 2 + 8, t2, 0xffe8e8e8, 2);
      const t3 = 'KILLS ' + this.player.kills + '/' + this.player.totalEnemies;
      r.drawTextShadow((RENDER_W - r.textWidth(t3, 2)) / 2, RENDER_H / 2 + 28, t3, 0xffd0d0d0, 2);
    }

    if (this.victoryScreen) {
      r.drawTint('rgba(0,0,0,0.55)');
      const t1 = 'LEVEL CLEAR!';
      r.drawTextShadow((RENDER_W - r.textWidth(t1, 6)) / 2, RENDER_H / 2 - 64, t1, 0xff50e050, 6);
      const mins = Math.floor(this.gameTime / 60), secs = Math.floor(this.gameTime % 60);
      const t2 = 'TIME ' + mins + ':' + String(secs).padStart(2, '0');
      r.drawTextShadow((RENDER_W - r.textWidth(t2, 2)) / 2, RENDER_H / 2 - 16, t2, 0xffe8e8e8, 2);
      const pl = this.player;
      const acc = pl.shotsFired > 0 ? Math.min(100, Math.round(pl.shotsHit * 100 / pl.shotsFired)) : 100;
      const t3 = 'KILLS ' + pl.kills + '/' + pl.totalEnemies + '  ACC ' + acc + '%';
      r.drawTextShadow((RENDER_W - r.textWidth(t3, 2)) / 2, RENDER_H / 2 + 8, t3, 0xffe8e8e8, 2);
      const t4 = this.mpActive
        ? (this.touchDevice ? 'TAP FOR NEW ROUND' : 'PRESS R FOR NEW ROUND')
        : (this.touchDevice ? 'TAP TO PLAY AGAIN' : 'PRESS R TO PLAY AGAIN');
      r.drawTextShadow((RENDER_W - r.textWidth(t4, 2)) / 2, RENDER_H / 2 + 36, t4, 0xffd0d0d0, 2);
    }

    if (this.paused) {
      r.drawTint('rgba(0,0,0,0.70)');
      const t = this.touchDevice ? 'PAUSED' : 'PAUSED - P OR CLICK';
      r.drawTextShadow((RENDER_W - r.textWidth(t, 4)) / 2, RENDER_H / 2 - 14, t, 0xfff0f0f0, 4);
    }

    // Minimap drawn last, so screen tints never dim it
    r.drawMinimap(this.player, this.map,
      this.enemies.map(e => ({ x: e.x, y: e.y, isDead: e.state === ENTITY_DEAD })));
  }

  private drawMessages(r: Renderer) {
    let y = 88;
    for (const m of this.messages) {
      r.drawTextShadow(16, y, m.text, m.color, 2);
      y += 20;
    }
  }

  // Roster of everyone in the session (below the minimap, MP only)
  private drawPlayerList(r: Renderer) {
    let y = 56;
    const row = (name: string, hp: number, color: number) => {
      const t = name + ' ' + Math.max(0, Math.round(hp));
      r.drawTextShadow(RENDER_W - 12 - r.textWidth(t, 2), y, t, color, 2);
      y += 14;
    };
    row(this.myName, this.player.health, 0xff40e0e0);           // self
    for (const rm of this.remotes)
      row(rm.name, rm.hp, rm.alive ? 0xffe0c080 : 0xffb0b0b0);  // allies / dead
  }

  // ---- multiplayer -----------------------------------------------------------
  // Host-authoritative: the host simulates enemies, projectiles and pickup
  // state; clients send transforms + shot requests and render snapshots with
  // smoothing. Event traffic rides the reliable channel, 20 Hz snapshots the
  // fast (unordered) one.

  onHostLost: (() => void) | null = null;

  attachNet(net: Net, asHost: boolean, name: string) {
    this.net = net;
    this.mpActive = true;
    this.mpHost = asHost;
    this.myName = name;
    net.myName = name;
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
      if (!asHost) { this.onHostLost?.(); return; }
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
    while (this.mpQueue.length) {
      const { id, msg } = this.mpQueue.shift()!;
      this.mpHandle(id, msg);
    }
    // Host: push a 20 Hz snapshot of the whole world to the clients
    if (this.mpHost) {
      this.mpTimer -= dt;
      if (this.mpTimer <= 0 && this.net.peers.length > 0) {
        this.mpTimer = 0.05;
        this.mpSendSnap();
      }
    } else {
      // Client: push our transform at 20 Hz (host uses it for enemy targeting)
      this.mpTimer -= dt;
      if (this.mpTimer <= 0 && this.net.peers.length > 0) {
        this.mpTimer = 0.05;
        const p = this.player;
        this.net!.send({
          t: 'pos', x: +p.x.toFixed(2), y: +p.y.toFixed(2), a: Math.round(p.angle),
        });
      }
    }
    // Remote players glide toward their latest known positions (both sides)
    this.mpTickRemotes(dt);
  }

  // Client: receive our id + the session roster, then the game auto-starts
  private mpHandleWelcome(msg: any) {
    this.myId = msg.id;
    this.addMessage('JOINED AS PLAYER ' + this.myId, 0xff60e060);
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

  // Host: full-world snapshot over the fast channel
  private mpSendSnap() {
    const ps: any[][] = [];
    const all: (Player | RemotePlayer)[] = [this.player, ...this.remotes.filter(r => r.id !== this.myId)];
    for (const t of all) {
      const isLocal = t instanceof Player;
      const alive = isLocal ? t.health > 0 : t.alive;
      const hp = isLocal ? t.health : t.hp;
      const ps_: any[] = [isLocal ? this.myId : (t as RemotePlayer).id,
        +t.x.toFixed(2), +t.y.toFixed(2), Math.round(t.angle * 10) / 10,
        Math.round(hp), alive ? 1 : 0,
        isLocal ? this.myName : (t as RemotePlayer).name];
      ps.push(ps_);
    }
    const es: number[][] = this.enemies.map(e =>
      [+e.x.toFixed(2), +e.y.toFixed(2), e.state, Math.round(e.health),
       e.state >= ENTITY_DYING ? 1 : 0]);
    const pr: number[][] = this.projectiles.filter(p => p.active).map(p =>
      [+p.x.toFixed(2), +p.y.toFixed(2), +p.dx.toFixed(2), +p.dy.toFixed(2), p.type, p.owner]);
    this.net!.send({ t: 'snap', ps, es, pr }, -1, false);
  }

  private mpHandle(fromId: number, msg: any) {
    if (!msg || !msg.t) return;
    if (this.mpHost) this.mpHostHandle(fromId, msg);
    else this.mpClientHandle(msg);
  }

  // ---- host: authoritative handlers for client requests -----------------------

  private mpHostHandle(id: number, msg: any) {
    switch (msg.t) {
      case 'join': {
        if (!this.remotes.some(r => r.id === id)) {
          const rp = new RemotePlayer(id, String(msg.name || ('P' + (id - 1))).slice(0, 8));
          rp.x = rp.px = rp.tx = rp.rx = 5.5 + (id % 3) * 0.7;
          rp.y = rp.py = rp.ty = rp.ry = 5.5;
          this.remotes.push(rp);
          this.addMessage(rp.name + ' JOINED', 0xff60e060);
        }
        this.net!.send({ t: 'welcome', id }, id);
        break;
      }
      case 'pos': {
        const rp = this.remotes.find(r => r.id === id);
        if (rp) {
          rp.x = msg.x; rp.y = msg.y; rp.angle = msg.a;
          rp.tx = msg.x; rp.ty = msg.y; // glide target for the host's rendering
        }
        break;
      }
      case 'shot': {
        // Hitscan from a remote player: host validates + applies + re-broadcasts FX
        this.fireWeapon(msg.w, id, msg.x, msg.y, msg.a);
        this.net!.send({ t: 'shotfx', by: id, w: msg.w }, -1);
        break;
      }
      case 'proj': {
        const p = new Projectile();
        p.x = msg.x; p.y = msg.y; p.dx = msg.dx; p.dy = msg.dy;
        if (msg.kind === 0) { p.speed = 6; p.damage = 50; p.lifetime = 5; p.type = 0; }
        else { p.speed = 10; p.damage = 15; p.lifetime = 3; p.type = 1; }
        p.active = true; p.owner = id;
        this.projectiles.push(p);
        this.net!.send({ t: 'shotfx', by: id, w: msg.kind === 0 ? WEAPON_ROCKET_LAUNCHER : WEAPON_PLASMA }, -1);
        break;
      }
      case 'pickup': {
        const pk = this.pickups[msg.i];
        if (pk && pk.active) {
          pk.active = false;
          this.net!.send({ t: 'pkup', i: msg.i }, -1);
        }
        break;
      }
      case 'dead': {
        const rp = this.remotes.find(r => r.id === id);
        if (rp && rp.alive) {
          rp.alive = false;
          this.addMessage(rp.name + ' DIED', 0xffe06060);
          this.net!.send({ t: 'dead', p: id }, -1);
        }
        break;
      }
      case 'respawn': {
        const rp = this.remotes.find(r => r.id === id);
        if (rp) {
          rp.alive = true; rp.hp = 100;
          this.net!.send({ t: 'respawn', p: id }, -1);
        }
        break;
      }
      case 'newgame':
        this.mpNewGame(); // host resets the world and broadcasts 'reset'
        break;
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
          this.soundManager.playEnemyDeath();
          this.spawnBlood(e.x, e.y, 14);
          if (msg.by === this.myId && !e.killCounted) {
            e.killCounted = true;
            this.player.kills++;
          }
        }
        break;
      }
      case 'phit': {
        if (msg.p === this.myId) {
          this.damagePlayer(msg.amt);
        } else {
          const rm = this.remotes.find(r => r.id === msg.p);
          if (rm) rm.hp = Math.max(0, rm.hp - msg.amt);
        }
        break;
      }
      case 'boom': {
        this.soundManager.playExplosion();
        this.spawnExplosion(msg.x, msg.y);
        this.shakeTimer = 0.3; this.shakeMag = 3.0;
        this.blastShove(msg.x, msg.y);
        break;
      }
      case 'shotfx': {
        if (msg.by !== this.myId) this.soundManager.playShoot(msg.w);
        break;
      }
      case 'pkup': {
        const pk = this.pickups[msg.i];
        if (pk) pk.active = false;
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
        const rm = this.remotes.find(r => r.id === msg.p);
        if (rm) { rm.alive = true; rm.hp = 100; }
        break;
      }
      case 'reset':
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
    for (const row of msg.ps as any[][]) {
      const [id, x, y, ang, hp, alive, name] = row;
      if (id === this.myId) {
        // No position reconciliation: the host never simulates our player —
        // its snapshot just echoes back our last reported transform. "Correcting"
        // drift against that would teleport us backwards after any lag spike,
        // tab backgrounding or queued pos messages. Movement is client-authoritative.
        continue;
      }
      let rm = this.remotes.find(r => r.id === id);
      if (!rm) {
        rm = new RemotePlayer(id, String(name || ('P' + (id - 1))).slice(0, 8));
        this.remotes.push(rm);
      }
      rm.hp = hp; rm.alive = !!alive; rm.angle = ang;
      if (first || (rm.tx - x) * (rm.tx - x) + (rm.ty - y) * (rm.ty - y) > 4) {
        rm.x = rm.px = rm.rx = rm.tx = x;
        rm.y = rm.py = rm.ry = rm.ty = y;
      } else {
        rm.tx = x; rm.ty = y;
      }
    }
    for (let i = 0; i < msg.es.length && i < this.enemies.length; i++) {
      const [x, y, st, hp] = msg.es[i];
      const e = this.enemies[i];
      if (first) { e.x = x; e.y = y; }
      this.enTgtX[i] = x; this.enTgtY[i] = y;
      if (e.state < ENTITY_DYING) e.state = st;
      e.health = hp;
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
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.preventDefault();
      }
    });
    window.addEventListener('keyup', (e) => {
      keys.current[e.code] = false;
    });
  }
};
