// Combat module (P3 #15 split, module 3): shooting, hitscan/projectiles,
// explosions, PvP damage and enemy damage bookkeeping. Pure functions over
// the Game instance (type-only import keeps the runtime graph acyclic);
// Game keeps the FX generators, ammo, line-of-sight and damagePlayer as
// methods it exposes to here.
import type { Game, RemotePlayer } from './game.js';
import { Player } from './player.js';
import { Projectile, type Enemy } from './entities.js';
import { dropLoot } from './directors.js';
import { storyOnEnemyKilled } from './story.js';
import { rayHit } from './map.js';
import {
  PI, MODE_DM, ENTITY_DEAD, ENTITY_DYING,
  WEAPON_FIRE_RATE, WEAPON_BFG, WEAPON_ROCKET_LAUNCHER, HITSCAN_PARAMS,
  WEAPON_SHOTGUN, WEAPON_CHAINGUN, TRACER_COLORS, WEAPON_PLASMA,
} from './types.js';
import { masteryHitPoints, MASTERY_KILL_BONUS } from './progress.js';

export function shoot(g: Game) {
  if (g.paused || !g.gameActive || g.deathScreen || g.victoryScreen
    || g.gameOverScreen) return;
  if (g.player.shootTimer > 0) return;

  const wp = g.player.currentWeapon;
  if (!g.consumeAmmo(wp)) return;
  g.player.shootTimer = WEAPON_FIRE_RATE[wp] ?? 0.25;

  if (g.mpActive && !g.mpHost) {
    // MP client: the host is authoritative — send the shot, run FX locally
    mpSendShot(g, wp);
    // Hitscan-miss prediction: the host decides damage, but the shooter still
    // sees their own shot die on the wall in front of them (impact FX are
    // local cosmetics; the relayed shotfx covers everyone else).
    const hp = HITSCAN_PARAMS[wp];
    if (hp) {
      const rad = g.player.angle * PI / 180;
      const dx = Math.cos(rad), dy = Math.sin(rad);
      const hit = rayHit(g.player.x, g.player.y, dx, dy, hp[1]);
      if (hit) g.spawnImpactFx(hit.x, hit.y, 0.5, hit.mat, dx, dy);
      const ex = hit ? hit.x : g.player.x + dx * hp[1] * 0.85;
      const ey = hit ? hit.y : g.player.y + dy * hp[1] * 0.85;
      g.tracerFx?.(g.player.x + dx * 0.4, g.player.y + dy * 0.4, 0.5, ex, ey, 0.45,
        TRACER_COLORS[wp] ?? 0xffe9a8);
    }
    if (wp === WEAPON_SHOTGUN || wp === WEAPON_CHAINGUN)
      g.spawnCasings?.(g.player.x, g.player.y, g.player.angle);
  } else {
    const p = g.player;
    fireWeapon(g, wp, g.myId, p.x, p.y, p.angle);
    if (wp === WEAPON_BFG) { g.shakeTimer = 0.25; g.shakeMag = 2.0; }
    if (wp === WEAPON_SHOTGUN || wp === WEAPON_CHAINGUN)
      g.spawnCasings?.(p.x, p.y, p.angle);
    // x/y/a ride along so receiving peers can draw the same impact FX
    if (g.mpActive)
      g.net!.send({ t: 'shotfx', by: g.myId, w: wp,
        x: +p.x.toFixed(2), y: +p.y.toFixed(2), a: +p.angle.toFixed(1) });
  }
  g.soundManager.playShoot(wp);
  g.player.weaponFrame = 1;
  g.player.weaponTimer = 0.15;
  if (wp !== 0) g.spawnMuzzleSmoke(g.player.x, g.player.y, g.player.angle); // no smoke for the fist
}

// Tell the host about a shot (MP client). Hitscan weapons send origin+angle,
// projectile weapons send spawn direction; the host validates and simulates.
export function mpSendShot(g: Game, wp: number) {
  const p = g.player;
  if (HITSCAN_PARAMS[wp]) {
    g.net!.send({ t: 'shot', w: wp, x: p.x, y: p.y, a: p.angle });
  } else {
    const rad = p.angle * PI / 180;
    g.net!.send({
      t: 'proj', kind: wp === WEAPON_ROCKET_LAUNCHER ? 0 : 1,
      x: p.x, y: p.y, dx: Math.cos(rad), dy: Math.sin(rad),
    });
  }
}

// Fire a weapon from (ox, oy) along angleDeg. shooterId: 1 = host/self,
// 2+ = remote player (host applies their shots authoritatively).
export function fireWeapon(g: Game, wp: number, shooterId: number,
                           ox: number, oy: number, angleDeg: number) {
  // Mastery tier boosts the shooter's OWN damage (SP + host's own fire;
  // remote MP shots keep base damage — see Game.weaponDamageMul)
  const mul = shooterId === g.myId ? (g.weaponDamageMul?.(wp) ?? 1) : 1;
  const hp = HITSCAN_PARAMS[wp];
  if (hp) {
    hitscanFrom(g, ox, oy, angleDeg, hp[0], hp[1], hp[2] * mul, shooterId,
      TRACER_COLORS[wp] ?? 0xffe9a8, wp);
    return;
  }
  const rad = angleDeg * PI / 180;
  const p = new Projectile();
  p.x = ox; p.y = oy;
  p.dx = Math.cos(rad); p.dy = Math.sin(rad);
  if (wp === WEAPON_ROCKET_LAUNCHER) { p.speed = 6; p.damage = 50 * mul; p.lifetime = 6; p.type = 0; }
  else { p.speed = 10; p.damage = 15 * mul; p.lifetime = 4.5; p.type = 1; }
  p.active = true; p.owner = shooterId;
  g.projectiles.push(p);
}

// Hitscan: damage all alive enemies within a cone (half-angle deg) and range,
// with wall occlusion check. In deathmatch the same cone also shreds other
// players. Broadcasts damage events in multiplayer.
export function hitscanFrom(g: Game, ox: number, oy: number, angleDeg: number,
                            halfAngleDeg: number, range: number, damage: number,
                            shooterId: number, tracerColor = 0xffe9a8,
                            wp = -1) {
  const rad = angleDeg * PI / 180;
  const cosA = Math.cos(rad), sinA = Math.sin(rad);
  const local = shooterId === g.myId;
  if (local) g.player.shotsFired++;
  // Single target per shot: the shot stops at the nearest critter in the
  // cone — a second one standing behind the first no longer takes the hit.
  let bestI = -1, bestD = Infinity;
  for (let i = 0; i < g.enemies.length; i++) {
    const e = g.enemies[i];
    // dying corpses are already dead: no re-hits, no wasted ammo
    if (!e.inPlay || e.state >= ENTITY_DYING) continue;
    const edx = e.x - ox, edy = e.y - oy;
    const edist = Math.hypot(edx, edy);
    if (edist > range || edist < 0.01) continue;
    const dot = (edx * cosA + edy * sinA) / edist;
    const angDiff = Math.acos(Math.max(-1, Math.min(1, dot))) * 180 / PI;
    if (angDiff <= halfAngleDeg && edist < bestD && g.lineOfSight(ox, oy, e.x, e.y)) {
      bestD = edist; bestI = i;
    }
  }
  const dx = Math.cos(rad), dy = Math.sin(rad);
  // stop point for the tracer: nearest critter, else the geometry the ray
  // touches, else a point short of max range (shot into open sky)
  let endX = ox + dx * range * 0.85, endY = oy + dy * range * 0.85;
  if (bestI >= 0) {
    const e = g.enemies[bestI];
    applyEnemyDamage(g, bestI, damage, shooterId, ox, oy, wp);
    if (local) {
      g.player.shotsHit++;
      g.hitMarker = 0.18;
      g.soundManager.playHit();
    }
    g.spawnBlood(e.x, e.y, 6);
    endX = e.x; endY = e.y;
  } else {
    // Missed everything: the shot dies on whatever geometry it touched —
    // material-flavoured impact FX at the exact stop point. Runs on the
    // simulating side (SP / host) and the shooter's own client prediction.
    const hit = rayHit(ox, oy, dx, dy, range);
    if (hit) {
      endX = hit.x; endY = hit.y;
      g.spawnImpactFx(hit.x, hit.y, 0.5, hit.mat, dx, dy);
    }
  }
  // bullet tracer from the muzzle to the stop point (the fist's jab is too
  // short to read as a streak — range gates it, not the cone angle)
  if (range >= 5)
    g.tracerFx?.(ox + dx * 0.4, oy + dy * 0.4, 0.5, endX, endY, 0.45, tracerColor);
  // deathmatch: players in the cone take the hit too (host-authoritative;
  // victims learn about it through phit / dmkill events)
  if (g.mpActive && g.mpMode === MODE_DM) {
    // same single-target rule for players: the nearest one in the cone eats it
    let bestT: Player | RemotePlayer | null = null;
    let bestTd = Infinity;
    for (const tgt of pvpTargets(g, shooterId)) {
      const tx = tgt.x, ty = tgt.y;
      const tdx = tx - ox, tdy = ty - oy;
      const td = Math.hypot(tdx, tdy);
      if (td > range || td < 0.01) continue;
      const dot = (tdx * cosA + tdy * sinA) / td;
      const angDiff = Math.acos(Math.max(-1, Math.min(1, dot))) * 180 / PI;
      if (angDiff > halfAngleDeg) continue;
      if (td >= bestTd) continue;
      if (!g.lineOfSight(ox, oy, tx, ty)) continue;
      bestTd = td; bestT = tgt;
    }
    if (bestT) {
      pvpDamage(g, bestT, damage, shooterId, ox, oy);
      g.spawnBlood(bestT.x, bestT.y, 5);
      if (local) {
        g.player.shotsHit++;
        g.hitMarker = 0.18;
        g.soundManager.playHit();
      }
    }
  }
}

export function sendEnemyDmg(g: Game, idx: number, byId: number) {
  const e = g.enemies[idx];
  g.net!.send({
    t: 'dmg', e: idx, hp: Math.max(0, Math.round(e.health)),
    dead: e.state >= ENTITY_DYING ? 1 : 0, by: byId,
  });
}

export function explodeRocket(g: Game, x: number, y: number, byId: number) {
  g.soundManager.playExplosionAt(x, y);
  g.spawnExplosion(x, y);
  g.ringFx?.(x, y, 0xffa050, 0.4, 2.4, 0.35); // ground shockwave
  g.shakeTimer = 0.3; g.shakeMag = 3.0;
  if (g.mpActive) g.net!.send({ t: 'boom', x, y });
  // every rocket is the launcher: mastery scales the shooter's own splash
  const mul = byId === g.myId ? (g.weaponDamageMul?.(WEAPON_ROCKET_LAUNCHER) ?? 1) : 1;
  for (let i = 0; i < g.enemies.length; i++) {
    const e = g.enemies[i];
    if (!e.inPlay || e.state >= ENTITY_DYING) continue;
    const d = Math.hypot(e.x - x, e.y - y);
    if (d < 1.6) {
      applyEnemyDamage(g, i, 50 * mul * (1 - d / 1.6 * 0.6), byId, x, y,
        WEAPON_ROCKET_LAUNCHER);
      if (byId === g.myId) { g.hitMarker = 0.18; g.player.shotsHit++; }
    }
  }
  // deathmatch: splash also hurts every other player
  if (g.mpActive && g.mpMode === MODE_DM) {
    const R = 1.8;
    for (const tgt of pvpTargets(g, byId)) {
      const d = Math.hypot(tgt.x - x, tgt.y - y);
      if (d < R) pvpDamage(g, tgt, 40 * (1 - d / R * 0.6), byId, x, y);
    }
  }
  blastShove(g, x, y);
}

// Every living player EXCEPT the shooter (deathmatch PvP targets).
// The host simulates itself + remotes; clients never run this.
export function pvpTargets(g: Game, shooterId: number): (Player | RemotePlayer)[] {
  const out: (Player | RemotePlayer)[] = [];
  if (shooterId !== g.myId && g.player.health > 0 && !g.deathScreen)
    out.push(g.player);
  for (const r of g.remotes)
    if (r.id !== shooterId && r.alive) out.push(r);
  return out;
}

export function pvpDamage(g: Game, tgt: Player | RemotePlayer, dmg: number,
                          byId: number, fx?: number, fy?: number) {
  if (tgt instanceof Player) g.damagePlayer(dmg, fx, fy, byId);
  else tgt.takeHit(dmg, fx, fy, byId);
}

// Apply damage to enemy `idx` from shooter `byId`, with kill bookkeeping
// (attribution: only the actual killer's client counts the kill) and, in
// multiplayer, a damage event broadcast so every peer sees the same HP.
// `wp` (when known) credits weapon mastery for the shooter's own hits.
export function applyEnemyDamage(g: Game, idx: number, dmg: number, byId: number,
                                fx?: number, fy?: number, wp = -1) {
  const e = g.enemies[idx];
  e.takeDamage(dmg, fx, fy);
  const killed = e.state >= ENTITY_DYING && !e.killCounted;
  if (killed) {
    e.killCounted = true;
    g.soundManager.playEnemyDeathAt(e.x, e.y);
    g.spawnCritterPop(e);
    if (e.elite) dropLoot(g, e); // elites leave loot behind (host/SP)
    if (byId === g.myId) {
      g.player.kills++;
      g.progressKill?.(e.type, e.elite, e.boss); // gamification: XP + achievements
    }
    storyOnEnemyKilled(g, e); // campaign goals (SP only; ignores MP)
  }
  // Weapon mastery: points for landing the hit (+ kill bonus), own shots only
  if (byId === g.myId && wp >= 0)
    g.addMastery?.(wp, masteryHitPoints(dmg) + (killed ? MASTERY_KILL_BONUS : 0));
  if (g.mpActive) sendEnemyDmg(g, idx, byId);
}

// Blast shove: push the local player away from an explosion (physics only,
// rockets stay friendly-fire-free). Shared by local blasts and MP 'boom'.
export function blastShove(g: Game, x: number, y: number) {
  const dx = g.player.x - x, dy = g.player.y - y;
  const d = Math.hypot(dx, dy);
  if (d < 1.6 && d > 0.01) {
    const f = (1 - d / 1.6) * 6;
    g.player.kick(dx / d * f, dy / d * f);
  }
}
