import {
  ENTITY_IDLE, ENTITY_WALKING, ENTITY_ATTACKING, ENTITY_DYING, ENTITY_DEAD,
  PI, ENEMY_STATS, ENEMY_BUNNY,
  BOSS_TRAIT_CHARGER, BOSS_TRAIT_SUMMONER,
} from './types.js';
import { Player } from './player.js';
import { sightFree, bodyFree as bodyFreeAt } from './map.js';

export class Enemy {
  x = 0; y = 0;
  health = 100; maxHealth = 100;
  type = ENEMY_BUNNY;
  state = ENTITY_IDLE;
  inPlay = false;        // slot occupied by a live/wave monster (pool slots idle otherwise)
  damage = 8; moveSpeed = 1.5;
  dmgMul = 1;            // difficulty multiplier applied to this critter's hits
  elite = false;         // horde director's big variant: 4x HP, hits harder, drops loot
  boss = false;          // campaign boss: giant sprite, bar HUD, heavy knockback resist
  // Boss variants (story goals assign one per boss; see BOSS_TRAIT_* in types):
  bossTrait = 0;         // 0 none, 1 charger (dash bursts), 2 summoner (brood), 3 quaker (slam shove)
  bossName = '';         // feed messages ("X IS ENRAGED!")
  enraged = false;       // below enrageAt HP: faster + harder hitting, red pulse tint
  enragePending = false; // one-frame flag: game.ts announces the enrage, then clears
  enrageAt = 0.35;       // HP fraction that triggers the enrage phase
  dashT = 3;             // charger: seconds until the next dash burst
  dashUntil = 0;         // charger: remaining dash window (speed burst)
  summonT = 8;           // summoner: seconds until the next brood call
  summonRequest = false; // set when the summoner wants game.ts to wake minions
  sightRange = 15; attackRange = 1.5;
  attackCooldown = 0;
  damageDealt = 0;
  deathTimer = 0; hitFlash = 0;
  killCounted = false;
  animPhase = 0;       // walk cycle phase (drives 2-frame sprite anim)
  windupTimer = 0;     // >0: winding up an attack (telegraph)
  fireRequest = false; // set when a ranged enemy releases a fireball
  targetX = 0; targetY = 0;
  alerted = false;        // has spotted a player at least once this life
  alertNotified = false;  // game.ts already propagated the alarm for this wake
  wanderT = 0;             // idle drift: seconds until the next wander pick
  wanderX = 0; wanderY = 0; // idle drift target (near the player, never in a wall)
  stuckT = 0;              // how long we've been trying to move without moving
  knX = 0; knY = 0; knT = 0; // hit knockback: velocity + remaining time
  lavaBurnT = 0;             // ground-melt burn cadence (host/SP side)

  reset(x: number, y: number, type: number) {
    this.x = x; this.y = y; this.type = type;
    const s = ENEMY_STATS[type] ?? ENEMY_STATS[ENEMY_BUNNY];
    this.maxHealth = this.health = s[0];
    this.damage = s[1]; this.moveSpeed = s[8];
    this.sightRange = s[3]; this.attackRange = s[4];
    this.attackCooldown = s[5]; this.deathTimer = s[7];
    this.state = ENTITY_IDLE; this.hitFlash = 0; this.killCounted = false;
    this.animPhase = 0; this.windupTimer = 0; this.fireRequest = false;
    this.dmgMul = 1; // spawn sites re-apply the difficulty multiplier
    this.elite = false;   // spawn sites may promote the slot via applyElite()
    this.boss = false;    // campaign boss spawns set this explicitly
    this.bossTrait = 0; this.bossName = '';
    this.enraged = false; this.enragePending = false; this.enrageAt = 0.35;
    this.dashT = 3; this.dashUntil = 0;
    this.summonT = 8; this.summonRequest = false;
    this.targetX = x; this.targetY = y;
    this.inPlay = true; this.alerted = false; this.alertNotified = false;
    this.wanderT = 0; this.wanderX = x; this.wanderY = y; this.stuckT = 0;
    this.lavaBurnT = 0;
  }

  // Return the slot to the pool (wave system recycles it)
  release() {
    this.inPlay = false;
    this.state = ENTITY_DEAD;
    this.health = 0;
    this.lavaBurnT = 0;
  }

  isRanged(): boolean { return this.attackRange > 2.0; }

  // Is a body of radius r centred at (x, y) free of walls AND tree trunks?
  // Walls block by cell, trunks by a tight circle around the bark (map.bodyFree)
  // — the old full-cell test let trees hold mobs an arm's length away from
  // their visible trunks.
  bodyFree(x: number, y: number, r = 0.3): boolean {
    return bodyFreeAt(x, y, r);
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
    // geometric sight shared with the player's hitscan (map.sightFree):
    // walls block as cells, trunks only via their bark circle
    return sightFree(this.x, this.y, tx, ty);
  }

  takeDamage(amount: number, fx?: number, fy?: number) {
    this.health -= amount;
    this.hitFlash = 0.15;
    // hit knockback: shove away from the damage source (elites barely budge;
    // the killing blow skips the shove so death animations play clean)
    if (fx !== undefined && fy !== undefined && this.health > 0) {
      const kx = this.x - fx, ky = this.y - fy;
      const d = Math.hypot(kx, ky);
      if (d > 0.01) {
        const power = Math.min(1, amount / 40) * (this.boss ? 0.05 : this.elite ? 0.35 : 1);
        this.knX = kx / d * 3.2 * power;
        this.knY = ky / d * 3.2 * power;
        this.knT = 0.18;
      }
    }
    if (this.health <= 0) {
      this.state = ENTITY_DYING;
      // per-species dying duration (the renderer's death topple plays out
      // over it) — zeroing it here collapsed DYING to a single frame
      this.deathTimer = ENEMY_STATS[this.type]?.[7] ?? 1.0;
    }
  }

  isDead(): boolean { return this.state === ENTITY_DEAD; }

  update(dt: number, player: Player,
         onMelee?: (dmg: number, fromX: number, fromY: number) => void) {
    if (this.state === ENTITY_DEAD) return;
    if (this.hitFlash > 0) this.hitFlash -= dt;

    if (this.state === ENTITY_DYING) {
      this.deathTimer -= dt;
      if (this.deathTimer <= 0) this.state = ENTITY_DEAD;
      return;
    }

    // hit knockback: axis-separated shove that decays over ~0.18 s
    if (this.knT > 0) {
      this.knT -= dt;
      const nx = this.x + this.knX * dt, ny = this.y + this.knY * dt;
      if (this.bodyFree(nx, this.y)) this.x = nx;
      if (this.bodyFree(this.x, ny)) this.y = ny;
      const f = Math.max(0, 1 - 8 * dt);
      this.knX *= f; this.knY *= f;
    }

    const dx = player.x - this.x, dy = player.y - this.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const ranged = this.isRanged();

    // Boss enrage phase: below the threshold the boss speeds up and hits
    // harder — one-shot (the guard makes reset() the only way back). The
    // pending flag lets game.ts announce it (message + growl + shake).
    if (this.boss && !this.enraged && this.health > 0 &&
        this.health < this.maxHealth * this.enrageAt) {
      this.enraged = true;
      this.enragePending = true;
      this.moveSpeed *= 1.3;
      this.dmgMul *= 1.25;
    }
    // Boss trait timers run regardless of sight — a boss is always fighting.
    if (this.bossTrait === BOSS_TRAIT_CHARGER) {
      if (this.dashUntil > 0) this.dashUntil -= dt;
      else {
        this.dashT -= dt;
        if (this.dashT <= 0 && dist > this.attackRange && dist < 12) {
          this.dashT = 4; this.dashUntil = 0.55; // burst toward the player
        }
      }
    } else if (this.bossTrait === BOSS_TRAIT_SUMMONER) {
      this.summonT -= dt;
      if (this.summonT <= 0) {
        this.summonT = 11;
        this.summonRequest = true; // game.ts wakes brood minions near the boss
      }
    }

    if (dist < this.sightRange && this.canSeeTarget(player.x, player.y)) {
      if (this.state === ENTITY_IDLE || this.state === ENTITY_WALKING) {
        this.state = ENTITY_WALKING;
      }
      this.alerted = true; // game.ts propagates the alarm to nearby mobs once

      if (this.windupTimer > 0) {
        // Telegraphing an attack: stand still, sprite tints
        this.windupTimer -= dt;
        this.state = ENTITY_ATTACKING;
        if (this.windupTimer <= 0) {
          this.attackCooldown = ENEMY_STATS[this.type][5];
          if (ranged) {
            this.fireRequest = true; // game spawns the fireball toward the player
          } else {
            // Melee release: the owner (Game) routes local-player hits
            // through damagePlayer so crystal invulnerability still applies.
            const hitDmg = this.damage * this.dmgMul;
            if (onMelee) onMelee(hitDmg, this.x, this.y);
            else player.takeHit(hitDmg, this.x, this.y);
            this.damageDealt = Math.floor(hitDmg);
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
        if (this.bodyFree(this.x + nx * speed, this.y)) this.x += nx * speed;
        if (this.bodyFree(this.x, this.y + ny * speed)) this.y += ny * speed;
      } else {
        // Move toward player; if a corner blocks both axes, sidestep
        // perpendicular so obstacles never permanently trap an enemy
        const nx = dx / dist, ny = dy / dist;
        // charger bosses burst ~2.8x inside their dash window
        const speed = this.moveSpeed * (this.dashUntil > 0 ? 2.8 : 1) * dt;
        const moved = this.tryMove(nx, ny, speed) ||
          this.tryMove(-ny, nx, speed) || this.tryMove(ny, -nx, speed);
        if (moved) this.animPhase += dt * this.moveSpeed * 3.0;
      }
    } else {
      // Never spotted (or lost sight): the horde keeps converging — drift
      // toward the player's neighbourhood instead of standing around. The
      // wander target is always a free cell near the player, and a stuck
      // critter hops free instead of grinding against a wall forever.
      this.wanderT -= dt;
      if (this.wanderT <= 0) {
        this.wanderT = 2 + Math.random() * 3;
        const ang = Math.random() * 2 * PI;
        const r = Math.random() * 3;
        let wx = player.x + Math.cos(ang) * r;
        let wy = player.y + Math.sin(ang) * r;
        if (!this.bodyFree(wx, wy)) { wx = this.x; wy = this.y; }
        this.wanderX = wx; this.wanderY = wy;
      }
      const wdx = this.wanderX - this.x, wdy = this.wanderY - this.y;
      const wdist = Math.sqrt(wdx * wdx + wdy * wdy);
      if (wdist > 0.3) {
        const nx = wdx / wdist, ny = wdy / wdist;
        const speed = this.moveSpeed * 0.55 * dt;
        const moved = this.tryMove(nx, ny, speed) ||
          this.tryMove(-ny, nx, speed) || this.tryMove(ny, -nx, speed);
        if (moved) {
          this.animPhase += dt * this.moveSpeed * 2;
          this.stuckT = 0;
        } else {
          this.stuckT += dt;
        }
        // unstick: no progress for a while -> hop free. Six candidate angles
        // (random base + 60° fan) so a mob wedged trunk-vs-wall can find the
        // gap instead of grinding against the same blocked direction.
        if (this.stuckT > 1.2) {
          this.stuckT = 0;
          const base = Math.random() * 2 * PI;
          for (let k = 0; k < 6; k++) {
            const ha = base + k * (PI / 3);
            const hx = this.x + Math.cos(ha) * 0.7, hy = this.y + Math.sin(ha) * 0.7;
            if (this.bodyFree(hx, hy)) { this.x = hx; this.y = hy; break; }
          }
        }
        this.state = ENTITY_WALKING; // drifting counts as walking for the anim
      } else {
        this.stuckT = 0;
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
  // wall-impact bookkeeping (drives the impact-FX burst): impHit marks "died
  // on geometry this tick" (vs. lifetime expiry) and impX/impY hold the
  // blocked sample point, i.e. where the shot visually stopped.
  impHit = false;
  impX = 0; impY = 0;

  update(dt: number) {
    if (!this.active) return;
    this.lifetime -= dt;
    if (this.lifetime <= 0) { this.active = false; return; }
    const nx = this.x + this.dx * this.speed * dt;
    const ny = this.y + this.dy * this.speed * dt;
    // walls and tree trunks both stop projectiles (trunks by their bark
    // circle, so shots skim past a thin trunk instead of dying on air).
    // z = 0.4 = flight height: shots pass over mounds / brambles / logs and
    // die on boulders and walls, matching what the eye sees.
    if (!bodyFreeAt(nx, ny, 0.08, 0.4)) {
      this.active = false;
      this.impHit = true;
      this.impX = nx; this.impY = ny;
      return;
    }
    this.x = nx; this.y = ny;
  }
}

export class Pickup {
  x = 0; y = 0;
  active = false; type = 0;
  bobPhase = 0;
  popT = 0;               // spawn pop: grows in over a quarter second

  reset(x: number, y: number, t: number) {
    this.x = x; this.y = y; this.type = t; this.active = true;
    this.bobPhase = 0; this.popT = 0.25;
  }

  update(dt: number) {
    if (!this.active) return;
    this.bobPhase += dt * 3;
    if (this.popT > 0) this.popT -= dt;
  }
}

// Crowd physics: push overlapping enemy bodies apart so the horde reads as a
// crowd instead of a stack. Half the overlap each, wall-checked; one pass per
// frame is plenty at pool scale (<= 60).
export function separateEnemies(enemies: Enemy[]) {
  const MIN_D = 0.6; // two mob radii, a touch tighter than 0.7 to keep it lively
  for (let i = 0; i < enemies.length; i++) {
    const a = enemies[i];
    if (!a.inPlay || a.state === ENTITY_DEAD || a.state === ENTITY_DYING) continue;
    for (let j = i + 1; j < enemies.length; j++) {
      const b = enemies[j];
      if (!b.inPlay || b.state === ENTITY_DEAD || b.state === ENTITY_DYING) continue;
      const dx = b.x - a.x, dy = b.y - a.y;
      const d2 = dx * dx + dy * dy;
      if (d2 >= MIN_D * MIN_D || d2 < 1e-6) continue;
      const d = Math.sqrt(d2);
      const push = (MIN_D - d) * 0.5;
      const nx = dx / d, ny = dy / d;
      if (a.bodyFree(a.x - nx * push, a.y - ny * push)) { a.x -= nx * push; a.y -= ny * push; }
      if (b.bodyFree(b.x + nx * push, b.y + ny * push)) { b.x += nx * push; b.y += ny * push; }
    }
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
