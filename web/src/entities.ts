import {
  ENTITY_IDLE, ENTITY_WALKING, ENTITY_ATTACKING, ENTITY_DYING, ENTITY_DEAD,
  PI, MAP_W, MAP_H, ENEMY_STATS, ENEMY_PINKY
} from './types.js';
import { Player } from './player.js';
import { WALL_MAP } from './map.js';

export class Enemy {
  x = 0; y = 0;
  health = 100; maxHealth = 100;
  type = ENEMY_PINKY;
  state = ENTITY_IDLE;
  damage = 8; moveSpeed = 1.5;
  sightRange = 15; attackRange = 1.5;
  attackCooldown = 0;
  damageDealt = 0;
  deathTimer = 0; hitFlash = 0;
  killCounted = false;
  animPhase = 0;       // walk cycle phase (drives 2-frame sprite anim)
  windupTimer = 0;     // >0: winding up an attack (telegraph)
  fireRequest = false; // set when a ranged enemy releases a fireball
  targetX = 0; targetY = 0;

  reset(x: number, y: number, type: number) {
    this.x = x; this.y = y; this.type = type;
    const s = ENEMY_STATS[type] ?? ENEMY_STATS[ENEMY_PINKY];
    this.maxHealth = this.health = s[0];
    this.damage = s[1]; this.moveSpeed = s[8];
    this.sightRange = s[3]; this.attackRange = s[4];
    this.attackCooldown = s[5]; this.deathTimer = s[7];
    this.state = ENTITY_IDLE; this.hitFlash = 0; this.killCounted = false;
    this.animPhase = 0; this.windupTimer = 0; this.fireRequest = false;
    this.targetX = x; this.targetY = y;
  }

  isRanged(): boolean { return this.attackRange > 2.0; }

  // Is a body of radius r centred at (x, y) free of walls? Four-corner test,
  // same recipe as the player's canMoveTo. Enemies used to collide as bare
  // points checking a single cell, which let them squeeze diagonally through
  // wall corners and slip around behind the player.
  bodyFree(x: number, y: number, r = 0.3): boolean {
    for (const dy of [-r, r]) {
      for (const dx of [-r, r]) {
        const gx = Math.floor(x + dx), gy = Math.floor(y + dy);
        if (gx < 0 || gx >= MAP_W || gy < 0 || gy >= MAP_H) return false;
        if (WALL_MAP[gy][gx] > 0) return false;
      }
    }
    return true;
  }

  // Axis-separated grid move with a body radius; returns true if either axis
  // was free (blocked axes simply don't move, so mobs slide along walls)
  private tryMove(dirX: number, dirY: number, speed: number): boolean {
    const nx = this.x + dirX * speed, ny = this.y + dirY * speed;
    let moved = false;
    if (this.bodyFree(nx, this.y)) { this.x = nx; moved = true; }
    if (this.bodyFree(this.x, ny)) { this.y = ny; moved = true; }
    return moved;
  }

  canSeeTarget(tx: number, ty: number): boolean {
    const dx = tx - this.x, dy = ty - this.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist <= 0.01) return true;
    const steps = Math.floor(dist * 4);
    const stepX = dx / steps, stepY = dy / steps;
    let cx = this.x + stepX, cy = this.y + stepY;
    for (let i = 0; i < steps; i++) {
      const gx = Math.floor(cx), gy = Math.floor(cy);
      if (gx < 0 || gx >= MAP_W || gy < 0 || gy >= MAP_H) return false;
      if (WALL_MAP[gy][gx] > 0) return false;
      cx += stepX; cy += stepY;
    }
    return true;
  }

  takeDamage(amount: number) {
    this.health -= amount;
    this.hitFlash = 0.15;
    if (this.health <= 0) {
      this.state = ENTITY_DYING;
      this.deathTimer = 0;
    }
  }

  isDead(): boolean { return this.state === ENTITY_DEAD; }

  update(dt: number, player: Player) {
    if (this.state === ENTITY_DEAD) return;
    if (this.hitFlash > 0) this.hitFlash -= dt;

    if (this.state === ENTITY_DYING) {
      this.deathTimer -= dt;
      if (this.deathTimer <= 0) this.state = ENTITY_DEAD;
      return;
    }

    const dx = player.x - this.x, dy = player.y - this.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const ranged = this.isRanged();

    if (dist < this.sightRange && this.canSeeTarget(player.x, player.y)) {
      if (this.state === ENTITY_IDLE || this.state === ENTITY_WALKING) {
        this.state = ENTITY_WALKING;
      }

      if (this.windupTimer > 0) {
        // Telegraphing an attack: stand still, sprite tints
        this.windupTimer -= dt;
        this.state = ENTITY_ATTACKING;
        if (this.windupTimer <= 0) {
          this.attackCooldown = ENEMY_STATS[this.type][5];
          if (ranged) {
            this.fireRequest = true; // game spawns the fireball toward the player
          } else {
            // Melee release (takeHit respects i-frames; source pos = knockback)
            player.takeHit(this.damage, this.x, this.y);
            this.damageDealt = Math.floor(this.damage);
          }
        }
      } else if (dist <= this.attackRange && this.attackCooldown <= 0) {
        // Start wind-up instead of hitting instantly (fair telegraph)
        this.state = ENTITY_ATTACKING;
        this.windupTimer = ranged ? 0.55 : 0.3;
      } else if (dist <= this.attackRange && dist > this.attackRange * 0.45) {
        this.attackCooldown -= dt;
      } else if (ranged && dist <= this.attackRange * 0.45) {
        // Ranged enemies too close: back away
        this.attackCooldown -= dt;
        const nx = -dx / dist, ny = -dy / dist;
        const speed = this.moveSpeed * 0.8 * dt;
        const nx2 = this.x + nx * speed, ny2 = this.y + ny * speed;
        const gx1 = Math.floor(nx2), gy1 = Math.floor(this.y);
        const gx2 = Math.floor(this.x), gy2 = Math.floor(ny2);
        if (gx1 >= 0 && gx1 < MAP_W && WALL_MAP[gy1][gx1] === 0) this.x = nx2;
        if (gy2 >= 0 && gy2 < MAP_H && WALL_MAP[gy2][gx2] === 0) this.y = ny2;
      } else {
        // Move toward player; if a corner blocks both axes, sidestep
        // perpendicular so obstacles never permanently trap an enemy
        const nx = dx / dist, ny = dy / dist;
        const speed = this.moveSpeed * dt;
        const moved = this.tryMove(nx, ny, speed) ||
          this.tryMove(-ny, nx, speed) || this.tryMove(ny, -nx, speed);
        if (moved) this.animPhase += dt * this.moveSpeed * 3.0;
      }
    } else {
      const wdx = this.targetX - this.x, wdy = this.targetY - this.y;
      const wdist = Math.sqrt(wdx * wdx + wdy * wdy);
      if (wdist < 0.5) {
        this.targetX = this.x + (Math.random() * 20 - 10);
        this.targetY = this.y + (Math.random() * 20 - 10);
      }
      if (wdist > 0.01) {
        const nx = wdx / wdist, ny = wdy / wdist;
        const speed = this.moveSpeed * 0.5 * dt;
        const nx2 = this.x + nx * speed;
        const ny2 = this.y + ny * speed;
        const gx1 = Math.floor(nx2), gy1 = Math.floor(this.y);
        const gx2 = Math.floor(this.x), gy2 = Math.floor(ny2);
        let moved = false;
        if (gx1 >= 0 && gx1 < MAP_W && WALL_MAP[gy1][gx1] === 0) { this.x = nx2; moved = true; }
        if (gy2 >= 0 && gy2 < MAP_H && WALL_MAP[gy2][gx2] === 0) { this.y = ny2; moved = true; }
        if (moved) this.animPhase += dt * this.moveSpeed * 1.5;
      }
      if (this.state === ENTITY_ATTACKING) this.state = ENTITY_WALKING; // lost sight: cancel
    }
    this.attackCooldown = Math.max(0, this.attackCooldown - dt);
  }
}

export class Projectile {
  x = 0; y = 0;
  dx = 0; dy = 0;
  speed = 8; damage = 10;
  lifetime = 3; active = false;
  owner = 0; type = 0;

  update(dt: number) {
    if (!this.active) return;
    this.lifetime -= dt;
    if (this.lifetime <= 0) { this.active = false; return; }
    const nx = this.x + this.dx * this.speed * dt;
    const ny = this.y + this.dy * this.speed * dt;
    const gx = Math.floor(nx), gy = Math.floor(ny);
    if (gx < 0 || gx >= MAP_W || gy < 0 || gy >= MAP_H || WALL_MAP[gy][gx] > 0) {
      this.active = false; return;
    }
    this.x = nx; this.y = ny;
  }
}

export class Pickup {
  x = 0; y = 0;
  active = false; type = 0;
  bobPhase = 0;

  reset(x: number, y: number, t: number) {
    this.x = x; this.y = y; this.type = t; this.active = true; this.bobPhase = 0;
  }

  update(dt: number) {
    if (!this.active) return;
    this.bobPhase += dt * 3;
  }
}

// Simple world-space particle (blood, sparks, smoke) rendered as a billboard square
export class Particle {
  x = 0; y = 0; z = 0;    // position (z = height above floor, 0..1)
  dx = 0; dy = 0; dz = 0; // velocity
  life = 0; maxLife = 1;
  size = 0.06;            // world-space size
  r = 255; g = 0; b = 0;

  update(dt: number) {
    this.life -= dt;
    this.x += this.dx * dt;
    this.y += this.dy * dt;
    this.z += this.dz * dt;
    this.dz -= 3.2 * dt; // gravity
    if (this.z < 0.02) { this.z = 0.02; this.dz = 0; this.dx *= 0.6; this.dy *= 0.6; }
  }
}
