import { RENDER_W, RENDER_H, PI, MAX_ENEMIES, MOUSE_SENS,
  ENTITY_DEAD, WEAPON_FIST, WEAPON_PISTOL, WEAPON_SHOTGUN, WEAPON_CHAINGUN,
  WEAPON_ROCKET_LAUNCHER, WEAPON_PLASMA, WEAPON_BFG,
  WEAPON_DAMAGE, WEAPON_FIRE_RATE } from './types.js';
import { Player } from './player.js';
import { Enemy, Projectile, Pickup } from './entities.js';
import { Map, WALL_MAP, ENEMY_SPAWNS, NUM_ENEMY_SPAWNS,
  PICKUP_SPAWNS, NUM_PICKUP_SPAWNS } from './map.js';
import { Raycaster } from './raycaster.js';
import { Renderer } from './renderer.js';
import { SoundManager } from './sound.js';
import { generateAllTextures } from './textures.js';

export class Game {
  private player = new Player();
  private map = new Map();
  private enemies: Enemy[] = [];
  private projectiles: Projectile[] = [];
  private pickups: Pickup[] = [];
  private raycaster = new Raycaster();
  private renderer!: Renderer;
  private soundManager = new SoundManager();
  private zbuf = new Float64Array(RENDER_W);
  private gameTime = 0;

  private frameTime = 0;
  private frameCount = 0;
  private fps = 0;
  private fpsTimer = 0;
  private paused = false;
  public gameActive = true;
  public deathScreen = false;
  public started = false;
  private _loopRunning = false;

  // Mouse look: direct rotation in degrees, applied immediately
  onMouseMove(dx: number) {
    if (this.paused || !this.gameActive || this.deathScreen) return;
    this.player.angle += dx * MOUSE_SENS;
    while (this.player.angle < 0) this.player.angle += 360;
    while (this.player.angle >= 360) this.player.angle -= 360;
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
      e.reset(ENEMY_SPAWNS[i][0] + 0.5, ENEMY_SPAWNS[i][1] + 0.5, i % 8);
      this.enemies.push(e);
    }
    this.player.totalEnemies = this.enemies.length;
    this.projectiles.length = 0;
    this.pickups.length = 0;
    for (let i = 0; i < NUM_PICKUP_SPAWNS; i++) {
      const p = new Pickup();
      p.reset(PICKUP_SPAWNS[i][0] + 0.5, PICKUP_SPAWNS[i][1] + 0.5, PICKUP_SPAWNS[i][2]);
      this.pickups.push(p);
    }
    this.deathScreen = false;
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
    if (!this.paused && this.gameActive && !this.deathScreen) {
      switch (key) {
        case '1': this.player.currentWeapon = 0; break;
        case '2': this.player.currentWeapon = 1; break;
        case '3': this.player.currentWeapon = 2; break;
        case '4': this.player.currentWeapon = 3; break;
        case '5': this.player.currentWeapon = 4; break;
        case '6': this.player.currentWeapon = 5; break;
        case '7': this.player.currentWeapon = 6; break;
      }
    }
  }

  shoot() {
    if (this.paused || !this.gameActive || this.deathScreen) return;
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
        if (this.player.ammo < 2) break;
        this.player.ammo -= 2;
        this.hitscan(12, 8, WEAPON_DAMAGE[WEAPON_SHOTGUN]);
        break;
      }
      case WEAPON_ROCKET_LAUNCHER: {
        if (this.player.rocketAmmo <= 0) break;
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
        if (this.player.plasmaAmmo <= 0) break;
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
        if (this.player.bfgAmmo <= 0) break;
        this.player.bfgAmmo--;
        this.hitscan(20, 30, WEAPON_DAMAGE[WEAPON_BFG]);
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

  // Hitscan: damage all alive enemies within a cone (half-angle deg) and range
  private hitscan(halfAngleDeg: number, range: number, damage: number) {
    const rad = this.player.angle * PI / 180;
    const cosA = Math.cos(rad), sinA = Math.sin(rad);
    for (const e of this.enemies) {
      if (e.state === ENTITY_DEAD) continue;
      const edx = e.x - this.player.x;
      const edy = e.y - this.player.y;
      const edist = Math.hypot(edx, edy);
      if (edist > range || edist < 0.01) continue;
      const dot = (edx * cosA + edy * sinA) / edist;
      const angDiff = Math.acos(Math.max(-1, Math.min(1, dot))) * 180 / PI;
      if (angDiff <= halfAngleDeg) {
        e.takeDamage(damage);
        this.soundManager.playHit();
      }
    }
  }

  update(dt: number) {
    if (!this.gameActive || this.paused || this.deathScreen) return;
    this.gameTime += dt;

    // Movement input: W/S forward-back, A/D strafe, arrows turn
    let fwd = 0, strafe = 0, turn = 0;
    if (keys.current['KeyW'] || keys.current['ArrowUp']) fwd = 1;
    if (keys.current['KeyS'] || keys.current['ArrowDown']) fwd = -1;
    if (keys.current['KeyA']) strafe = -1;
    if (keys.current['KeyD']) strafe = 1;
    if (keys.current['ArrowLeft']) turn = -1;
    if (keys.current['ArrowRight']) turn = 1;

    this.player.update(dt, fwd, strafe, turn);

    for (const e of this.enemies) e.update(dt, this.player);

    // Count kills once when enemies finish dying
    for (const e of this.enemies) {
      if (e.state === ENTITY_DEAD && !e.killCounted) {
        e.killCounted = true;
        this.player.kills++;
        this.soundManager.playEnemyDeath();
      }
    }

    for (const p of this.projectiles) p.update(dt);
    // Projectile vs enemy / wall hits
    for (const p of this.projectiles) {
      if (!p.active || p.owner !== 1) continue;
      for (const e of this.enemies) {
        if (e.state === ENTITY_DEAD) continue;
        const dx = e.x - p.x, dy = e.y - p.y;
        if (dx * dx + dy * dy < 0.6) {
          e.takeDamage(p.damage);
          p.active = false;
          this.soundManager.playHit();
          break;
        }
      }
    }
    this.projectiles = this.projectiles.filter(p => p.active);

    for (const p of this.pickups) p.update(dt);
    for (const p of this.pickups) {
      if (!p.active) continue;
      const dx = p.x - this.player.x, dy = p.y - this.player.y;
      if (dx * dx + dy * dy < 0.5) {
        p.active = false;
        switch (p.type) {
          case 1: this.player.health = Math.min(100, this.player.health + 25); break;
          case 2: this.player.armor = Math.min(100, this.player.armor + 50); break;
          case 3: this.player.ammo += 10; break;
        }
        this.soundManager.playPickup();
      }
    }
    this.pickups = this.pickups.filter(p => p.active);

    if (this.player.health <= 0) {
      this.player.health = 0;
      this.deathScreen = true;
    }
  }

  render() {
    const r = this.renderer;
    r.clearFrame();

    this.raycaster.render(r.frame, this.zbuf, this.player, this.map,
      this.enemies, this.projectiles, this.pickups, this.gameTime, 0);

    r.drawWeapon(this.player);
    r.drawHUD(this.player, this.fps);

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
      r.drawTextShadow((RENDER_W - r.textWidth(t1, 3)) / 2, RENDER_H / 2 - 24, t1, 0xff3030e0, 3);
      const t2 = 'PRESS R TO RESTART';
      r.drawTextShadow((RENDER_W - r.textWidth(t2, 1)) / 2, RENDER_H / 2 + 4, t2, 0xffe8e8e8, 1);
      const t3 = 'KILLS ' + this.player.kills + '/' + this.player.totalEnemies;
      r.drawTextShadow((RENDER_W - r.textWidth(t3, 1)) / 2, RENDER_H / 2 + 14, t3, 0xffd0d0d0, 1);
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
      const t = 'PAUSED - PRESS P';
      r.drawTextShadow((RENDER_W - r.textWidth(t, 2)) / 2, RENDER_H / 2 - 7, t, 0xfff0f0f0, 2);
    }

    r.present();

    // Minimap drawn on the upscaled canvas (after present, so it isn't overwritten)
    r.drawMinimap(this.player, this.map,
      this.enemies.map(e => ({ x: e.x, y: e.y, isDead: e.state === ENTITY_DEAD })));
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
