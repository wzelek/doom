import { PI, PLAYER_SPEED, ROTATION_SPEED, FOV, MAP_W, MAP_H } from './types.js';
import { WALL_MAP } from './map.js';

export class Player {
  x = 0; y = 0; angle = 0; fov = FOV; speed = PLAYER_SPEED;
  health = 100; maxHealth = 100; armor = 0;
  ammo = 50; rocketAmmo = 0; plasmaAmmo = 0; bfgAmmo = 0;
  currentWeapon = 1; // pistol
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
    const r = 0.2;
    for (const dy of [-1, 1]) {
      for (const dx of [-1, 1]) {
        const cx = nx + dx * r;
        const cy = ny + dy * r;
        const gx = Math.floor(cx);
        const gy = Math.floor(cy);
        if (gx < 0 || gx >= MAP_W || gy < 0 || gy >= MAP_H) return false;
        if (WALL_MAP[gy][gx] > 0) return false;
      }
    }
    return true;
  }

  update(dt: number, inputMove: number, inputRotate: number) {
    this.angle += inputRotate * ROTATION_SPEED * dt * (180 / PI);
    while (this.angle < 0) this.angle += 360;
    while (this.angle >= 360) this.angle -= 360;

    const rad = this.angle * PI / 180;
    const dx = Math.cos(rad) * inputMove * this.speed * dt;
    const dy = Math.sin(rad) * inputMove * this.speed * dt;

    this.moving = Math.abs(inputMove) > 0.1;

    if (this.moving) {
      this.bobPhase += dt * 8;
      this.bobAmount = Math.min(this.bobAmount + dt * 2, 8);
    } else {
      this.bobAmount = Math.max(this.bobAmount - dt * 4, 0);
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

import { WEAPON_PISTOL } from './types.js';
