import { RENDER_W, RENDER_H, PI, MAX_ENEMIES, MOUSE_SENS,
  ENTITY_DEAD, WEAPON_FIST, WEAPON_PISTOL, WEAPON_SHOTGUN, WEAPON_CHAINGUN,
  WEAPON_ROCKET_LAUNCHER, WEAPON_PLASMA, WEAPON_BFG,
  WEAPON_DAMAGE, WEAPON_FIRE_RATE,
  PICKUP_HEALTH, PICKUP_ARMOR, PICKUP_AMMO, PICKUP_ROCKET_GUN,
  PICKUP_PLASMA_GUN, PICKUP_BFG, PICKUP_ROCKET_AMMO, PICKUP_PLASMA_AMMO,
  PICKUP_BFG_AMMO } from './types.js';
import { Player } from './player.js';
import { Enemy, Projectile, Pickup, Particle } from './entities.js';
import { Map, WALL_MAP, ENEMY_SPAWNS, NUM_ENEMY_SPAWNS,
  PICKUP_SPAWNS, NUM_PICKUP_SPAWNS } from './map.js';
import { Raycaster } from './raycaster.js';
import { Renderer } from './renderer.js';
import { SoundManager } from './sound.js';
import { generateAllTextures } from './textures.js';
import { touch } from './touch.js';

interface Message { text: string; timer: number; color: number; }

export class Game {
  private player = new Player();
  private map = new Map();
  private enemies: Enemy[] = [];
  private projectiles: Projectile[] = [];
  private pickups: Pickup[] = [];
  private particles: Particle[] = [];
  private messages: Message[] = [];
  private raycaster = new Raycaster();
  private renderer!: Renderer;
  private soundManager = new SoundManager();
  private zbuf = new Float64Array(RENDER_W);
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

  init(canvas: HTMLCanvasElement) {
    generateAllTextures();
    this.map.load(WALL_MAP);
    this.renderer = new Renderer(canvas);
    this.soundManager.init();
    this.resetGame();
  }

  resetGame() {
    this.player.reset(5.5, 5.5, 0);
    this.enemies.length = 0;
    for (let i = 0; i < NUM_ENEMY_SPAWNS && i < MAX_ENEMIES; i++) {
      const e = new Enemy();
      e.reset(ENEMY_SPAWNS[i][0] + 0.5, ENEMY_SPAWNS[i][1] + 0.5, ENEMY_SPAWNS[i][2]);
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
      this.resetGame();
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

  private explodeRocket(x: number, y: number) {
    this.soundManager.playExplosion();
    this.spawnExplosion(x, y);
    this.shakeTimer = 0.3; this.shakeMag = 3.0;
    for (const e of this.enemies) {
      if (e.state === ENTITY_DEAD) continue;
      const d = Math.hypot(e.x - x, e.y - y);
      if (d < 1.6) {
        e.takeDamage(50 * (1 - d / 1.6 * 0.6));
        this.hitMarker = 0.18;
        this.player.shotsHit++;
      }
    }
  }

  private damagePlayer(dmg: number) {
    const before = this.player.health;
    this.player.takeHit(dmg);
    if (this.player.health < before) {
      this.soundManager.playHurt();
      this.shakeTimer = 0.2; this.shakeMag = 2.5;
    }
  }

  shoot() {
    if (this.paused || !this.gameActive || this.deathScreen || this.victoryScreen) return;
    if (this.player.shootTimer > 0) return;

    const wp = this.player.currentWeapon;
    this.player.shootTimer = WEAPON_FIRE_RATE[wp] ?? 0.25;

    switch (wp) {
      case WEAPON_PISTOL: {
        if (this.player.ammo <= 0) break;
        this.player.ammo--;
        this.hitscan(3, 20, WEAPON_DAMAGE[WEAPON_PISTOL]);
        break;
      }
      case WEAPON_SHOTGUN: {
        if (!this.player.ownsShotgun || this.player.ammo < 2) break;
        this.player.ammo -= 2;
        this.hitscan(12, 8, WEAPON_DAMAGE[WEAPON_SHOTGUN]);
        break;
      }
      case WEAPON_ROCKET_LAUNCHER: {
        if (!this.player.ownsRocket || this.player.rocketAmmo <= 0) break;
        this.player.rocketAmmo--;
        const p = new Projectile();
        p.x = this.player.x; p.y = this.player.y;
        const rad = this.player.angle * PI / 180;
        p.dx = Math.cos(rad); p.dy = Math.sin(rad);
        p.speed = 6; p.damage = 50; p.lifetime = 5;
        p.active = true; p.owner = 1; p.type = 0;
        this.projectiles.push(p);
        break;
      }
      case WEAPON_PLASMA: {
        if (!this.player.ownsPlasma || this.player.plasmaAmmo <= 0) break;
        this.player.plasmaAmmo--;
        const p = new Projectile();
        p.x = this.player.x; p.y = this.player.y;
        const rad = this.player.angle * PI / 180;
        p.dx = Math.cos(rad); p.dy = Math.sin(rad);
        p.speed = 10; p.damage = 15; p.lifetime = 3;
        p.active = true; p.owner = 1; p.type = 1;
        this.projectiles.push(p);
        break;
      }
      case WEAPON_CHAINGUN: {
        if (this.player.ammo <= 0) break;
        this.player.ammo--;
        this.hitscan(4, 18, WEAPON_DAMAGE[WEAPON_CHAINGUN]);
        break;
      }
      case WEAPON_BFG: {
        if (!this.player.ownsBfg || this.player.bfgAmmo <= 0) break;
        this.player.bfgAmmo--;
        this.hitscan(20, 30, WEAPON_DAMAGE[WEAPON_BFG]);
        this.shakeTimer = 0.25; this.shakeMag = 2.0;
        break;
      }
      case WEAPON_FIST: {
        this.hitscan(6, 2.2, WEAPON_DAMAGE[WEAPON_FIST]);
        break;
      }
    }
    this.soundManager.playShoot(wp);
    this.player.weaponFrame = 1;
    this.player.weaponTimer = 0.15;
  }

  // Hitscan: damage all alive enemies within a cone (half-angle deg) and range,
  // with wall occlusion check
  private hitscan(halfAngleDeg: number, range: number, damage: number) {
    const rad = this.player.angle * PI / 180;
    const cosA = Math.cos(rad), sinA = Math.sin(rad);
    this.player.shotsFired++;
    for (const e of this.enemies) {
      if (e.state === ENTITY_DEAD) continue;
      const edx = e.x - this.player.x;
      const edy = e.y - this.player.y;
      const edist = Math.hypot(edx, edy);
      if (edist > range || edist < 0.01) continue;
      const dot = (edx * cosA + edy * sinA) / edist;
      const angDiff = Math.acos(Math.max(-1, Math.min(1, dot))) * 180 / PI;
      if (angDiff <= halfAngleDeg && this.lineOfSight(this.player.x, this.player.y, e.x, e.y)) {
        e.takeDamage(damage);
        this.player.shotsHit++;
        this.hitMarker = 0.18;
        this.soundManager.playHit();
        this.spawnBlood(e.x, e.y, 6);
      }
    }
  }

  update(dt: number) {
    // Touch look is consumed even while paused so deltas never accumulate
    if (touch.enabled && (touch.lookDX !== 0 || touch.lookDY !== 0)) {
      this.onMouseMove(touch.lookDX, touch.lookDY);
      touch.lookDX = 0; touch.lookDY = 0;
    }
    if (!this.gameActive || this.paused || this.deathScreen) return;
    if (this.victoryScreen) { this.updateParticles(dt); return; }
    this.gameTime += dt;

    // Movement input: W/S forward-back, A/D strafe, arrows turn, Shift sprint
    let fwd = 0, strafe = 0, turn = 0;
    if (keys.current['KeyW'] || keys.current['ArrowUp']) fwd = 1;
    if (keys.current['KeyS'] || keys.current['ArrowDown']) fwd = -1;
    if (keys.current['KeyA']) strafe = -1;
    if (keys.current['KeyD']) strafe = 1;
    if (keys.current['ArrowLeft']) turn = -1;
    if (keys.current['ArrowRight']) turn = 1;
    const sprint = !!(keys.current['ShiftLeft'] || keys.current['ShiftRight']);
    if (touch.enabled) {
      fwd = Math.max(-1, Math.min(1, fwd + touch.fwd));
      strafe = Math.max(-1, Math.min(1, strafe + touch.strafe));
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

    // Held FIRE button auto-fires at the weapon's fire rate
    if (touch.enabled && touch.firing) this.shoot();

    for (const e of this.enemies) e.update(dt, this.player);

    // Ranged enemies release fireballs; count kills + blood on death
    for (const e of this.enemies) {
      if (e.fireRequest) {
        e.fireRequest = false;
        const dx = this.player.x - e.x, dy = this.player.y - e.y;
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
      if (e.state === ENTITY_DEAD && !e.killCounted) {
        e.killCounted = true;
        this.player.kills++;
        this.soundManager.playEnemyDeath();
        this.spawnBlood(e.x, e.y, 14);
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
          a.x -= px; a.y -= py;
          b.x += px; b.y += py;
        }
      }
    }

    for (const p of this.projectiles) {
      const wasActive = p.active;
      p.update(dt);
      // Rocket that vanished (wall/lifetime) explodes with splash
      if (wasActive && !p.active && p.type === 0 && p.owner === 1)
        this.explodeRocket(p.x, p.y);
      // Enemy fireballs hit the player
      if (p.active && p.owner === 0) {
        const dx = this.player.x - p.x, dy = this.player.y - p.y;
        if (dx * dx + dy * dy < 0.25) {
          p.active = false;
          this.damagePlayer(p.damage);
          this.spawnExplosion(p.x, p.y);
        }
      }
      // Player projectiles hit enemies
      if (p.active && p.owner === 1) {
        for (const e of this.enemies) {
          if (e.state === ENTITY_DEAD) continue;
          const dx = e.x - p.x, dy = e.y - p.y;
          if (dx * dx + dy * dy < 0.6) {
            if (p.type === 0) { // rocket: splash
              p.active = false;
              this.explodeRocket(p.x, p.y);
            } else {
              e.takeDamage(p.damage);
              this.player.shotsHit++;
              this.hitMarker = 0.18;
              this.soundManager.playHit();
              this.spawnBlood(e.x, e.y, 4);
              p.active = false;
            }
            break;
          }
        }
      }
    }
    this.projectiles = this.projectiles.filter(p => p.active);

    for (const p of this.pickups) p.update(dt);
    for (const p of this.pickups) {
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
        }
      }
    }
    this.pickups = this.pickups.filter(p => p.active);

    this.updateParticles(dt);

    // Timers
    if (this.hitMarker > 0) this.hitMarker -= dt;
    if (this.shakeTimer > 0) this.shakeTimer -= dt;
    for (const m of this.messages) m.timer -= dt;
    this.messages = this.messages.filter(m => m.timer > 0);

    if (this.player.health <= 0) {
      this.player.health = 0;
      this.deathScreen = true;
    } else if (this.player.kills >= this.player.totalEnemies && this.player.totalEnemies > 0) {
      this.victoryScreen = true;
      this.soundManager.playVictory();
    }
  }

  private updateParticles(dt: number) {
    for (const p of this.particles) p.update(dt);
    this.particles = this.particles.filter(p => p.life > 0);
    if (this.particles.length > 300) this.particles.splice(0, this.particles.length - 300);
  }

  render() {
    const r = this.renderer;
    r.clearFrame();

    // Screen shake: jitter the camera while shakeTimer > 0
    const cam: Player = Object.assign(Object.create(Object.getPrototypeOf(this.player)), this.player);
    if (this.shakeTimer > 0 && this.shakeMag > 0) {
      const m = this.shakeMag * Math.min(1, this.shakeTimer / 0.2);
      cam.x += (Math.random() * 2 - 1) * m * 0.06;
      cam.y += (Math.random() * 2 - 1) * m * 0.06;
      cam.angle += (Math.random() * 2 - 1) * m * 0.4;
    }

    this.raycaster.render(r.frame, this.zbuf, cam, this.map,
      this.enemies, this.projectiles, this.pickups, this.particles, this.gameTime,
      this.player.pitch);

    this.applyMuzzleLight(r);
    r.drawWeapon(this.player);
    this.applyDamageFlash(r);
    r.drawHUD(this.player, this.fps, this.hitMarker);
    this.drawMessages(r);

    if (this.deathScreen) {
      // Red tint overlay
      const buf = r.frame;
      for (let i = 0; i < buf.length; i++) {
        const c = buf[i];
        const rr = (c & 255) * 0.55 + 60;
        const gg = ((c >> 8) & 255) * 0.25;
        const bb = ((c >> 16) & 255) * 0.25;
        buf[i] = 0xff000000 | ((bb | 0) << 16) | ((gg | 0) << 8) | (rr | 0);
      }
      const t1 = 'YOU DIED';
      r.drawTextShadow((RENDER_W - r.textWidth(t1, 6)) / 2, RENDER_H / 2 - 48, t1, 0xff3030e0, 6);
      const t2 = this.touchDevice ? 'TAP TO RESTART' : 'PRESS R TO RESTART';
      r.drawTextShadow((RENDER_W - r.textWidth(t2, 2)) / 2, RENDER_H / 2 + 8, t2, 0xffe8e8e8, 2);
      const t3 = 'KILLS ' + this.player.kills + '/' + this.player.totalEnemies;
      r.drawTextShadow((RENDER_W - r.textWidth(t3, 2)) / 2, RENDER_H / 2 + 28, t3, 0xffd0d0d0, 2);
    }

    if (this.victoryScreen) {
      const buf = r.frame;
      for (let i = 0; i < buf.length; i++) {
        const c = buf[i];
        const rr = (c & 255) * 0.45;
        const gg = ((c >> 8) & 255) * 0.45;
        const bb = ((c >> 16) & 255) * 0.45;
        buf[i] = 0xff000000 | ((bb | 0) << 16) | ((gg | 0) << 8) | (rr | 0);
      }
      const t1 = 'LEVEL CLEAR!';
      r.drawTextShadow((RENDER_W - r.textWidth(t1, 6)) / 2, RENDER_H / 2 - 64, t1, 0xff50e050, 6);
      const mins = Math.floor(this.gameTime / 60), secs = Math.floor(this.gameTime % 60);
      const t2 = 'TIME ' + mins + ':' + String(secs).padStart(2, '0');
      r.drawTextShadow((RENDER_W - r.textWidth(t2, 2)) / 2, RENDER_H / 2 - 16, t2, 0xffe8e8e8, 2);
      const pl = this.player;
      const acc = pl.shotsFired > 0 ? Math.min(100, Math.round(pl.shotsHit * 100 / pl.shotsFired)) : 100;
      const t3 = 'KILLS ' + pl.kills + '/' + pl.totalEnemies + '  ACC ' + acc + '%';
      r.drawTextShadow((RENDER_W - r.textWidth(t3, 2)) / 2, RENDER_H / 2 + 8, t3, 0xffe8e8e8, 2);
      const t4 = this.touchDevice ? 'TAP TO PLAY AGAIN' : 'PRESS R TO PLAY AGAIN';
      r.drawTextShadow((RENDER_W - r.textWidth(t4, 2)) / 2, RENDER_H / 2 + 36, t4, 0xffd0d0d0, 2);
    }

    if (this.paused) {
      const buf = r.frame;
      for (let i = 0; i < buf.length; i++) {
        const c = buf[i];
        const rr = (c & 255) * 0.3;
        const gg = ((c >> 8) & 255) * 0.3;
        const bb = ((c >> 16) & 255) * 0.3;
        buf[i] = 0xff000000 | ((bb | 0) << 16) | ((gg | 0) << 8) | (rr | 0);
      }
      const t = this.touchDevice ? 'PAUSED' : 'PAUSED - P OR CLICK';
      r.drawTextShadow((RENDER_W - r.textWidth(t, 4)) / 2, RENDER_H / 2 - 14, t, 0xfff0f0f0, 4);
    }

    r.present();

    // Minimap drawn on the upscaled canvas (after present, so it isn't overwritten)
    r.drawMinimap(this.player, this.map,
      this.enemies.map(e => ({ x: e.x, y: e.y, isDead: e.state === ENTITY_DEAD })));
  }

  private applyMuzzleLight(r: Renderer) {
    // Brief warm light flash when firing (weaponTimer counts down from 0.15)
    if (this.player.weaponTimer <= 0.08) return;
    const f = Math.min(1, (this.player.weaponTimer - 0.08) / 0.07) * 0.16;
    const buf = r.frame;
    for (let i = 0; i < buf.length; i++) {
      const c = buf[i];
      let rr = c & 255;
      let gg = (c >> 8) & 255;
      let bb = (c >> 16) & 255;
      rr += (255 - rr) * f;
      gg += (255 - gg) * f * 0.75;
      bb += (255 - bb) * f * 0.4;
      buf[i] = 0xff000000 | ((bb | 0) << 16) | ((gg | 0) << 8) | (rr | 0);
    }
  }

  private applyDamageFlash(r: Renderer) {
    if (this.player.hurtTimer <= 0) return;
    const f = Math.min(1, this.player.hurtTimer / 0.45) * 0.4;
    const buf = r.frame;
    for (let i = 0; i < buf.length; i++) {
      const c = buf[i];
      let rr = c & 255;
      let gg = (c >> 8) & 255;
      let bb = (c >> 16) & 255;
      rr += (255 - rr) * f * 0.55;
      gg *= (1 - f * 0.35);
      bb *= (1 - f * 0.35);
      buf[i] = 0xff000000 | ((bb | 0) << 16) | ((gg | 0) << 8) | (rr | 0);
    }
  }

  private drawMessages(r: Renderer) {
    let y = 88;
    for (const m of this.messages) {
      r.drawTextShadow(16, y, m.text, m.color, 2);
      y += 20;
    }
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
