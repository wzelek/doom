import { PI, PLAYER_SPEED, KEY_TURN_SPEED, MAP_W, MAP_H, WEAPON_PISTOL } from './types.js';
import { WALL_MAP } from './map.js';

export class Player {
  x = 0; y = 0; angle = 0; speed = PLAYER_SPEED;
  health = 100; maxHealth = 100; armor = 0;
  ammo = 40; rocketAmmo = 0; plasmaAmmo = 0; bfgAmmo = 0;
  currentWeapon = WEAPON_PISTOL;
  weaponFrame = 0; weaponTimer = 0; shootTimer = 0;
  bobPhase = 0; bobAmount = 0; moving = false;
  pitch = 0;               // vertical look offset in pixels (horizon shift)
  kills = 0; totalEnemies = 0;
  // Combat feedback / progression
  hurtTimer = 0;          // >0: i-frames after taking damage (drives red flash)
  ownsShotgun = true; ownsRocket = false; ownsPlasma = false; ownsBfg = false;
  shotsFired = 0; shotsHit = 0;

  reset(startX: number, startY: number, startAngle: number) {
    this.x = startX; this.y = startY; this.angle = startAngle;
    this.health = this.maxHealth; this.armor = 0;
    this.ammo = 40; this.rocketAmmo = 0; this.plasmaAmmo = 0; this.bfgAmmo = 0;
    this.currentWeapon = WEAPON_PISTOL; this.weaponFrame = 0;
    this.weaponTimer = 0; this.shootTimer = 0;
    this.bobPhase = 0; this.bobAmount = 0; this.moving = false;
    this.pitch = 0;
    this.kills = 0;
    this.hurtTimer = 0;
    this.ownsShotgun = true; this.ownsRocket = false; this.ownsPlasma = false; this.ownsBfg = false;
    this.shotsFired = 0; this.shotsHit = 0;
  }

  takeHit(dmg: number) {
    if (this.hurtTimer > 0) return; // i-frames
    if (this.armor > 0) {
      const absorbed = Math.min(dmg * 0.5, this.armor);
      this.armor -= absorbed;
      dmg -= absorbed;
    }
    this.health -= dmg;
    this.hurtTimer = 0.45;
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
  update(dt: number, inputForward: number, inputStrafe: number, inputTurn: number, sprint = false) {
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

    const spd = sprint ? this.speed * 1.6 : this.speed;
    const dx = mx * spd * dt;
    const dy = my * spd * dt;

    this.moving = len > 0.1;

    if (this.moving) {
      this.bobPhase += dt * (sprint ? 13 : 9);
      this.bobAmount = Math.min(this.bobAmount + dt * 24, sprint ? 9 : 6);
    } else {
      this.bobAmount = Math.max(this.bobAmount - dt * 30, 0);
    }

    if (dx !== 0 && this.canMoveTo(this.x + dx, this.y)) this.x += dx;
    if (dy !== 0 && this.canMoveTo(this.x, this.y + dy)) this.y += dy;

    if (this.hurtTimer > 0) this.hurtTimer -= dt;
    if (this.shootTimer > 0) this.shootTimer -= dt;
    if (this.weaponTimer > 0) {
      this.weaponTimer -= dt;
      if (this.weaponTimer <= 0) { this.weaponFrame = 0; this.weaponTimer = 0; }
    }
  }
}
