import { SCREEN_W, SCREEN_H, PI, FOV, MAX_ENEMIES,
  ENTITY_DYING, ENTITY_DEAD, WEAPON_PISTOL, WEAPON_SHOTGUN,
  WEAPON_ROCKET_LAUNCHER, WEAPON_PLASMA, WEAPON_DAMAGE, WEAPON_FIRE_RATE,
  ENEMY_PINKY, WEAPON_NAMES } from './types.js';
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
  private renderer = new Renderer();
  private soundManager = new SoundManager();

  private frameTime = 0;
  private frameCount = 0;
  private fps = 0;
  private fpsTimer = 0;
  private paused = false;
  public gameActive = true;
  public deathScreen = false;
  public started = false;
  private mouseRotAccum = 0;
  private _loopRunning = false;

  onMouseMove(dx: number) {
    this.mouseRotAccum += dx * 0.2; // Mouse sensitivity
  }

  getMouseRotation(): number {
    const rot = this.mouseRotAccum;
    this.mouseRotAccum = 0;
    return rot;
  }

  init(canvas: HTMLCanvasElement) {
    // Generate procedural textures
    generateAllTextures();

    // Initialize map
    this.map.load(WALL_MAP);
    this.renderer.setMapRef(this.map);

    // Init renderer
    this.renderer.init(canvas);

    // Init audio
    this.soundManager.init();

    // Spawn enemies
    for (let i = 0; i < NUM_ENEMY_SPAWNS && i < MAX_ENEMIES; i++) {
      const e = new Enemy();
      e.reset(ENEMY_SPAWNS[i][0], ENEMY_SPAWNS[i][1], i % 8);
      this.enemies.push(e);
    }
    this.player.totalEnemies = this.enemies.length;

    // Spawn pickups
    for (let i = 0; i < NUM_PICKUP_SPAWNS; i++) {
      const p = new Pickup();
      p.reset(PICKUP_SPAWNS[i][0], PICKUP_SPAWNS[i][1], PICKUP_SPAWNS[i][2]);
      this.pickups.push(p);
    }
  }

  resetGame() {
    this.player.reset(5.5, 5.5, 0);
    this.enemies.length = 0;
    for (let i = 0; i < NUM_ENEMY_SPAWNS && i < MAX_ENEMIES; i++) {
      const e = new Enemy();
      e.reset(ENEMY_SPAWNS[i][0], ENEMY_SPAWNS[i][1], i % 8);
      this.enemies.push(e);
    }
    this.player.totalEnemies = this.enemies.length;
    this.projectiles.length = 0;
    for (let i = 0; i < NUM_PICKUP_SPAWNS; i++) {
      const p = new Pickup();
      p.reset(PICKUP_SPAWNS[i][0], PICKUP_SPAWNS[i][1], PICKUP_SPAWNS[i][2]);
      this.pickups.push(p);
    }
    this.deathScreen = false;
    this.paused = false;
  }

  setRunning(running: boolean) {
    this.started = running;
    if (!running && !this.gameActive) {
      this.gameActive = true;
      this.deathScreen = false;
      this.resetGame();
    }
  }

  handleKey(key: string, down: boolean) {
    if (!down) return;
    if (key === 'Escape') {
      this.gameActive = false;
      this.started = false;
      return;
    }
    if (key === 'p' || key === 'P') {
      this.paused = !this.paused;
      return;
    }
    if (key === 'r' || key === 'R') {
      if (this.deathScreen || !this.gameActive) {
        this.resetGame();
      }
      return;
    }
    if (!this.paused && this.gameActive) {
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
        // Raycast straight ahead, hit nearest enemy
        for (const e of this.enemies) {
          if (e.state === ENTITY_DEAD || e.state === ENTITY_DYING) continue;
          const edx = e.x - this.player.x;
          const edy = e.y - this.player.y;
          const edist = Math.sqrt(edx * edx + edy * edy);
          const dot = edx * Math.cos(this.player.angle * PI / 180) +
                      edy * Math.sin(this.player.angle * PI / 180);
          if (dot > 0 && dot < edist && edist < 20) {
            const angleToEnemy = Math.atan2(edy, edx) * 180 / PI;
            let angleDiff = angleToEnemy - this.player.angle;
            while (angleDiff > 180) angleDiff -= 360;
            while (angleDiff < -180) angleDiff += 360;
            if (Math.abs(angleDiff) < 3) {
              e.takeDamage(WEAPON_DAMAGE[WEAPON_PISTOL]);
              this.soundManager.playShoot(WEAPON_PISTOL);
              break;
            }
          }
        }
        break;
      }
      case WEAPON_SHOTGUN: {
        if (this.player.ammo < 2) break;
        this.player.ammo -= 2;
        const damage = WEAPON_DAMAGE[WEAPON_SHOTGUN];
        for (const e of this.enemies) {
          if (e.state === ENTITY_DEAD || e.state === ENTITY_DYING) continue;
          const edx = e.x - this.player.x;
          const edy = e.y - this.player.y;
          const edist = Math.sqrt(edx * edx + edy * edy);
          if (edist < 8) {
            const angleToEnemy = Math.atan2(edy, edx) * 180 / PI;
            let angleDiff = angleToEnemy - this.player.angle;
            while (angleDiff > 180) angleDiff -= 360;
            while (angleDiff < -180) angleDiff += 360;
            if (Math.abs(angleDiff) < 12) {
              e.takeDamage(damage);
            }
          }
        }
        this.soundManager.playShoot(WEAPON_SHOTGUN);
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
        this.soundManager.playShoot(WEAPON_ROCKET_LAUNCHER);
        break;
      }
      case WEAPON_PLASMA: {
        if (this.player.plasmaAmmo <= 0) break;
        this.player.plasmaAmmo--;
        const p = new Projectile();
        p.x = this.player.x; p.y = this.player.y;
        const rad = this.player.angle * PI / 180;
        p.dx = Math.cos(rad + (Math.random() * 20 - 10) * 0.02);
        p.dy = Math.sin(rad + (Math.random() * 20 - 10) * 0.02);
        p.speed = 10; p.damage = 15; p.lifetime = 3;
        p.active = true; p.owner = 1; p.type = 1;
        this.projectiles.push(p);
        this.soundManager.playShoot(WEAPON_PLASMA);
        break;
      }
      default:
        this.soundManager.playShoot(wp);
        break;
    }

    this.player.weaponFrame = 1;
    this.player.weaponTimer = 0.15;
  }

  update(dt: number) {
    if (!this.gameActive || this.paused) return;

    // Update player movement from keys
    let moveInput = 0, rotInput = 0;
    if (keys.current['KeyW'] || keys.current['ArrowUp']) moveInput = 1;
    if (keys.current['KeyS'] || keys.current['ArrowDown']) moveInput = -1;
    if (keys.current['KeyA'] || keys.current['ArrowLeft']) rotInput = -1;
    if (keys.current['KeyD'] || keys.current['ArrowRight']) rotInput = 1;

    // Add mouse rotation
    rotInput += this.getMouseRotation();

    this.player.update(dt, moveInput, rotInput);

    // Update entities
    this.player.update(dt, moveInput, rotInput);
    for (const e of this.enemies) {
      e.update(dt, this.player);
    }
    // Remove dead enemies
    this.enemies = this.enemies.filter(e => {
      if (e.isDead()) {
        this.player.kills++;
        this.soundManager.playEnemyDeath();
      }
      return !e.isDead();
    });

    // Update projectiles
    for (const p of this.projectiles) p.update(dt);
    this.projectiles = this.projectiles.filter(p => p.active);

    // Projectile hits
    for (const p of this.projectiles) {
      if (!p.active || p.owner !== 1) continue;
      for (const e of this.enemies) {
        const dx = e.x - p.x, dy = e.y - p.y;
        if (dx * dx + dy * dy < 1) {
          e.takeDamage(p.damage);
          p.active = false;
          this.soundManager.playHit();
        }
      }
    }

    // Pickups
    for (const p of this.pickups) p.update(dt);
    for (const p of this.pickups) {
      if (!p.active) continue;
      const dx = p.x - this.player.x, dy = p.y - this.player.y;
      if (dx * dx + dy * dy < 1) {
        p.active = false;
        switch (p.type) {
          case 1: this.player.health = Math.min(100, this.player.health + 25); break;
          case 2: this.player.armor = Math.min(100, this.player.armor + 50); break;
          case 3: this.player.ammo += 10; break;
        }
        this.soundManager.playPickup();
      }
    }

    // Death check
    if (this.player.health <= 0) {
      this.player.health = 0;
      this.deathScreen = true;
    }
  }

  render() {
    this.renderer.clear();

    // Render raycasted world
    this.raycaster.render(this.renderer.ctx, this.player, this.map,
                          this.enemies, this.projectiles);

    // Minimap
    this.renderer.drawMinimap(this.player, this.enemies);

    // Weapon display
    const bobY = this.player.moving ? Math.sin(this.player.bobPhase) * this.player.bobAmount : 0;
    const weaponX = SCREEN_W / 2 - 40 + bobY;
    const weaponY = SCREEN_H - 180 + Math.abs(bobY);

    this.renderer.fillRect(weaponX, weaponY, 80, 160, '#666');
    this.renderer.fillRect(weaponX + 10, weaponY + 20, 60, 80, '#555');

    // Muzzle flash
    if (this.player.weaponTimer > 0) {
      this.renderer.fillRect(weaponX + 25, weaponY - 20, 30, 30, '#FF0');
    }

    // HUD bar
    this.renderer.fillRect(0, SCREEN_H - 60, SCREEN_W, 60, '#333');

    // Health
    const hpW = Math.floor(this.player.health * 2.5);
    this.renderer.fillRect(20, SCREEN_H - 45, hpW, 15,
                           this.player.health > 30 ? '#0A0' : '#A00');
    this.renderer.drawText(`HP: ${Math.floor(this.player.health)}`, 20, SCREEN_H - 20, '#FFF');

    // Armor
    this.renderer.drawText(`ARMOR: ${Math.floor(this.player.armor)}`, 200, SCREEN_H - 20, '#FF0');

    // Ammo
    this.renderer.drawText(`AMMO: ${this.player.ammo}`, 400, SCREEN_H - 20, '#FFF');

    // Weapon name
    this.renderer.drawText(`WEAPON: ${WEAPON_NAMES[this.player.currentWeapon]}`, 600, SCREEN_H - 20, '#FFF');

    // Kills
    this.renderer.drawText(`KILLS: ${this.player.kills}/${this.player.totalEnemies}`, 800, SCREEN_H - 20, '#FFF');

    // FPS
    this.renderer.drawText(`FPS: ${Math.floor(this.fps)}`, SCREEN_W - 80, 20, '#FFF');

    // Death screen
    if (this.deathScreen) {
      this.renderer.fillRect(0, 0, SCREEN_W, SCREEN_H, '#88000080');
      this.renderer.drawTextCentered('YOU DIED', SCREEN_H / 2 - 40, '#FFF', 48);
      this.renderer.drawTextCentered('Press R to restart', SCREEN_H / 2 + 20, '#FF0', 24);
      this.renderer.drawTextCentered(`Kills: ${this.player.kills}/${this.player.totalEnemies}`,
                                     SCREEN_H / 2 + 60, '#FFF', 20);
    }

    // Paused overlay
    if (this.paused) {
      this.renderer.fillRect(0, 0, SCREEN_W, SCREEN_H, '#00000080');
      this.renderer.drawTextCentered('PAUSED - Press P to continue', SCREEN_H / 2, '#FFF', 32);
    }
  }

  startGameLoop() {
    // Public method to start the game loop (for Puppeteer/testing)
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

      // FPS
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
