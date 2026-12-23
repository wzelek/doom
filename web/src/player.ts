import { PI, PLAYER_SPEED, KEY_TURN_SPEED, WEAPON_PISTOL } from './types.js';
import { bodyFree } from './map.js';

const JUMP_V = 5.2;   // hop impulse (map units/s)
const JUMP_G = 18;    // gravity (map units/s^2) — apex ~0.75, under wall height

export class Player {
  x = 0; y = 0; angle = 0; speed = PLAYER_SPEED;
  vx = 0; vy = 0;           // world velocity (map units/s) — momentum physics
  // Vertical: hop physics on top of the terrain heightfield (foot height
  // above local ground; collision compares it against obstacle tops).
  jumpZ = 0; jumpVZ = 0; grounded = true;
  health = 100; maxHealth = 100; armor = 0;
  // Every weapon draws from its own stash — no shared pool.
  bullets = 60;      // pistol (key 2)
  shells = 16;       // shotgun (key 3, 2 per shot)
  belts = 60;        // chaingun (key 4)
  rocketAmmo = 0; plasmaAmmo = 0; bfgAmmo = 0;
  currentWeapon = WEAPON_PISTOL;
  weaponFrame = 0; weaponTimer = 0; shootTimer = 0;
  bobPhase = 0; bobAmount = 0; moving = false;
  sprinting = false;          // last sprint flag while moving (viewmodel tilt)
  sprintRamp = 0;             // 0..1 eased sprint wind-up (gait speed follows)
  landT = 0;                  // >0: seconds left of the landing dip (camera sink)
  pitch = 0;               // vertical look offset in pixels (horizon shift)
  kills = 0; totalEnemies = 0;
  frags = 0; deaths = 0;   // deathmatch scoreboard (persist across respawns)
  // Combat feedback / progression
  hurtTimer = 0;          // >0: i-frames after taking damage (drives red flash)
  hitDir = 0;             // relative bearing of the last damage source (deg, 0 = ahead)
  hitDirT = 0;            // seconds left to show the hit-direction arrow
  hitPvp = false;         // last damage came from a player (arrow turns orange/diamond)
  ownsShotgun = true; ownsRocket = false; ownsPlasma = false; ownsBfg = false;
  shotsFired = 0; shotsHit = 0;

  reset(startX: number, startY: number, startAngle: number) {
    this.x = startX; this.y = startY; this.angle = startAngle;
    this.vx = 0; this.vy = 0;
    this.health = this.maxHealth; this.armor = 0;
    this.bullets = 60; this.shells = 16; this.belts = 60;
    this.rocketAmmo = 0; this.plasmaAmmo = 0; this.bfgAmmo = 0;
    this.currentWeapon = WEAPON_PISTOL; this.weaponFrame = 0;
    this.weaponTimer = 0; this.shootTimer = 0;
    this.bobPhase = 0; this.bobAmount = 0; this.moving = false;
    this.sprinting = false; this.sprintRamp = 0; this.landT = 0;
    this.pitch = 0;
    this.jumpZ = 0; this.jumpVZ = 0; this.grounded = true;
    this.kills = 0;
    this.frags = 0; this.deaths = 0;
    this.hurtTimer = 0;
    this.hitDirT = 0;
    this.hitPvp = false;
    this.ownsShotgun = true; this.ownsRocket = false; this.ownsPlasma = false; this.ownsBfg = false;
    this.shotsFired = 0; this.shotsHit = 0;
  }

  takeHit(dmg: number, fromX?: number, fromY?: number) {
    if (this.hurtTimer > 0) return; // i-frames
    if (this.armor > 0) {
      const absorbed = Math.min(dmg * 0.5, this.armor);
      this.armor -= absorbed;
      dmg -= absorbed;
    }
    this.health -= dmg;
    this.hurtTimer = 0.45;
    // knockback: shove away from the damage source, if known
    if (fromX !== undefined && fromY !== undefined) {
      const kx = this.x - fromX, ky = this.y - fromY;
      const kd = Math.hypot(kx, ky);
      if (kd > 0.01) this.kick(kx / kd * 4, ky / kd * 4);
      // hit-direction arrow: bearing of the source relative to where we face
      const srcDeg = Math.atan2(fromY - this.y, fromX - this.x) * 180 / PI;
      let rel = srcDeg - this.angle;
      while (rel > 180) rel -= 360;
      while (rel < -180) rel += 360;
      this.hitDir = rel;
      this.hitDirT = 1.0;
    }
  }

  // Add a velocity impulse on top of walking (knockback, explosion shove)
  kick(ix: number, iy: number) { this.vx += ix; this.vy += iy; }

  canMoveTo(nx: number, ny: number): boolean {
    // walls = cell squares tested circle-vs-rect, tree trunks = tight circles
    // around the bark (see map.bodyFree) — corners round off smoothly and
    // nothing snags on the "air" beside visible geometry. jumpZ lets a hop
    // clear low organic masses while walls stay solid at any height.
    return bodyFree(nx, ny, 0.3, this.jumpZ); // 0.3 = player-vs-mob radius
  }

  // Hop: only from the ground; apex stays under wall height so walls remain
  // hard cover at any point of the arc.
  tryJump() {
    if (!this.grounded) return;
    this.grounded = false;
    this.jumpVZ = JUMP_V;
  }

  // Recovery from an embedded position (explosion shove, crowd push, a stray
  // MP snapshot): step out toward the nearest free spot so the player can
  // never stay stuck inside geometry.
  private unstick() {
    if (this.canMoveTo(this.x, this.y)) return;
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1],
                  [1, 1], [-1, 1], [1, -1], [-1, -1]];
    for (const [ux, uy] of dirs) {
      for (let k = 1; k <= 4; k++) {
        const nx = this.x + ux * 0.3 * k, ny = this.y + uy * 0.3 * k;
        if (this.canMoveTo(nx, ny)) { this.x = nx; this.y = ny; return; }
      }
    }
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

    // Classic FPS scheme: W/S forward-back along view, A/D strafe perpendicular.
    // Momentum physics: velocity eases toward the target velocity (accel) and
    // decays with friction when input is released, so running has weight and
    // releasing keys glides to a stop instead of freezing instantly.
    let tx = (cos * inputForward - sin * inputStrafe);
    let ty = (sin * inputForward + cos * inputStrafe);
    const tl = Math.hypot(tx, ty);
    if (tl > 1) { tx /= tl; ty /= tl; }
    // Sprint wind-up: the fast gait eases in over ~0.25s instead of snapping,
    // so a held Shift reads as building speed rather than a teleport.
    const wantSprint = sprint && tl > 0.01;
    this.sprintRamp += ((wantSprint ? 1 : 0) - this.sprintRamp) * Math.min(1, 4 * dt);
    const spd = this.speed * (1 + 0.6 * this.sprintRamp);
    // Accel curve: strong pull at low speed (direction changes answer
    // instantly), easing off near top speed so momentum carries through and
    // strafe-cuts feel like weight, not keyboard snapping.
    const vlen0 = Math.hypot(this.vx, this.vy);
    const rate = tl > 0.01
      ? 14 - 6 * Math.min(1, vlen0 / Math.max(1, spd))  // 14 -> 8 near top
      : 9;                                              // foot-brake glide
    const k = Math.min(1, rate * dt);
    this.vx += (tx * spd - this.vx) * k;
    this.vy += (ty * spd - this.vy) * k;
    if (Math.abs(this.vx) < 0.02) this.vx = 0;
    if (Math.abs(this.vy) < 0.02) this.vy = 0;

    const dx = this.vx * dt;
    const dy = this.vy * dt;
    const vlen = Math.hypot(this.vx, this.vy);

    this.moving = vlen > 0.15;
    this.sprinting = sprint && this.moving;

    if (this.moving) {
      this.bobPhase += dt * (sprint ? 13 : 9) * Math.min(1.5, vlen / this.speed);
      this.bobAmount = Math.min(this.bobAmount + dt * 24, sprint ? 9 : 6);
    } else {
      this.bobAmount = Math.max(this.bobAmount - dt * 30, 0);
    }

    // Axis-separated collision with substeps: slide along walls; velocity
    // into a wall dies. Steps are capped at 0.2 world units so sprint speed
    // on a slow frame can never tunnel through a 1-cell wall, and the
    // circle-based body test lets the player round corners instead of
    // snagging on them.
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 0.2));
    const sx = dx / steps, sy = dy / steps;
    let hitX = false, hitY = false;
    for (let i = 0; i < steps; i++) {
      if (sx !== 0) {
        if (this.canMoveTo(this.x + sx, this.y)) this.x += sx; else hitX = true;
      }
      if (sy !== 0) {
        if (this.canMoveTo(this.x, this.y + sy)) this.y += sy; else hitY = true;
      }
    }
    if (hitX) this.vx = 0;
    if (hitY) this.vy = 0;
    this.unstick();

    // Hop physics: gravity eases the arc back to the local ground height.
    if (!this.grounded) {
      this.jumpVZ -= JUMP_G * dt;
      this.jumpZ += this.jumpVZ * dt;
      if (this.jumpZ <= 0) {
        this.jumpZ = 0; this.jumpVZ = 0; this.grounded = true;
        // Landing sink: a short camera/viewmodel dip + bob bump so the hop
        // lands with weight instead of snapping back to ground height.
        this.landT = 0.16;
        this.bobAmount = Math.min(this.bobAmount + 3.5, 9);
      }
    }
    if (this.landT > 0) this.landT -= dt;

    if (this.hurtTimer > 0) this.hurtTimer -= dt;
    if (this.hitDirT > 0) this.hitDirT -= dt;
    if (this.shootTimer > 0) this.shootTimer -= dt;
    if (this.weaponTimer > 0) {
      this.weaponTimer -= dt;
      if (this.weaponTimer <= 0) { this.weaponFrame = 0; this.weaponTimer = 0; }
    }
  }
}
