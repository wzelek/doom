import { PI, PLAYER_SPEED, KEY_TURN_SPEED, MAP_W, MAP_H, WEAPON_PISTOL } from './types.js';
import { WALL_MAP } from './map.js';

export class Player {
  x = 0; y = 0; angle = 0; speed = PLAYER_SPEED;
  health = 100; maxHealth = 100; armor = 0;
  ammo = 50; rocketAmmo = 0; plasmaAmmo = 0; bfgAmmo = 0;
  currentWeapon = WEAPON_PISTOL;
  weaponFrame = 0; weaponTimer = 0; shootTimer = 0;
  bobPhase = 0; bobAmount = 0; moving = false;
  kills = 0; totalEnemies = 0;

  reset(startX: number, startY: number, startAngle: number) {
    this.x = startX; this.y = startY; this.angle = startAngle;
    this.health = this.maxHealth; this.armor = 0;
    this.ammo = 50; this.rocketAmmo = 0; this.plasmaAmmo = 0; this.bfgAmmo = 0;
    this.currentWeapon = WEAPON_PISTOL; this.weaponFrame = 0;
    this.weaponTimer = 0; this.shootTimer = 0;
    this.bobPhase = 0; this.bobAmount = 0; this.moving = false;
    this.kills = 0;
  }

  canMoveTo(nx: number, ny: number): boolean {
    const r = 0.25;
    for (const dy of [-r, r]) {
      for (const dx of [-r, r]) {
        const gx = Math.floor(nx + dx);
        const gy = Math.floor(ny + dy);
        if (gx < 0 || gx >= MAP_W || gy < 0 || gy >= MAP_H) return false;
        if (WALL_MAP[gy][gx] > 0) return false;
      }
    }
    return true;
  }

  // inputForward/inputStrafe in [-1,1], inputTurn in [-1,1] (arrow keys, deg/s)
  update(dt: number, inputForward: number, inputStrafe: number, inputTurn: number) {
    // Keyboard turning (arrow keys): degrees per second, no dt scaling issues
    this.angle += inputTurn * KEY_TURN_SPEED * dt;
    while (this.angle < 0) this.angle += 360;
    while (this.angle >= 360) this.angle -= 360;

    // Mouse look: direct degrees, no dt scaling (applied per mouse event in game.ts)

    const rad = this.angle * PI / 180;
    const cos = Math.cos(rad), sin = Math.sin(rad);

    // Minecraft-style: W/S forward-back along view, A/D strafe perpendicular
    let mx = (cos * inputForward - sin * inputStrafe);
    let my = (sin * inputForward + cos * inputStrafe);
    const len = Math.hypot(mx, my);
    if (len > 1) { mx /= len; my /= len; }

    const dx = mx * this.speed * dt;
    const dy = my * this.speed * dt;

    this.moving = len > 0.1;

    if (this.moving) {
      this.bobPhase += dt * 9;
      this.bobAmount = Math.min(this.bobAmount + dt * 24, 6);
    } else {
      this.bobAmount = Math.max(this.bobAmount - dt * 30, 0);
    }

    if (dx !== 0 && this.canMoveTo(this.x + dx, this.y)) this.x += dx;
    if (dy !== 0 && this.canMoveTo(this.x, this.y + dy)) this.y += dy;

    if (this.shootTimer > 0) this.shootTimer -= dt;
    if (this.weaponTimer > 0) {
      this.weaponTimer -= dt;
      if (this.weaponTimer <= 0) { this.weaponFrame = 0; this.weaponTimer = 0; }
    }
  }
}
