// World directors (P3 #15 split, module 2): the continuous horde director,
// its spawn math and the elite/loot rules. Pure-ish: reads/mutates Game
// state through the passed instance, never imports runtime pieces of game.ts
// (type-only import keeps the cycle out; helpers like pickSpawnPoints stay
// methods on Game for now).
import type { Game } from './game.js';
import type { Enemy } from './entities.js';
import { ENTITY_DYING, ENTITY_DEAD, MAX_ENEMIES, DIFFICULTY_MUL, DIFF_NORMAL } from './types.js';

// ---- continuous horde director (single player + co-op) -------------------
// There is no fixed monster count: monsters trickle in forever and the pace
// ramps up the longer the game runs — early on one critter every few
// seconds, later on bursts arrive roughly every second.
export function updateSpawnDirector(g: Game, dt: number) {
  g.spawnTimer -= dt;
  if (g.spawnTimer > 0) return;
  const live = g.enemies.filter(e => e.inPlay && e.state < ENTITY_DYING).length;
  const cap = hordeCap(g);
  const burst = Math.min(cap - live, 2 + Math.floor(g.gameTime / 75));
  if (burst > 0) {
    const pts = g.pickSpawnPoints(burst, 12);
    const spawned: Enemy[] = [];
    for (const [x, y] of pts) {
      const slot = g.enemies.find(e => !e.inPlay || e.state === ENTITY_DEAD);
      if (!slot) break;
      const [sx, sy] = g.nudgeSpawn(slot, x, y);
      slot.reset(sx, sy, g.hordeType());
      applyDifficulty(g, slot);
      spawned.push(slot);
    }
    // after the opening minutes a bigger, tougher "elite" variant joins a
    // burst now and then (it drops loot when finally put down)
    if (spawned.length > 0 && g.gameTime > 75 &&
        Math.random() < Math.min(0.4, g.gameTime / 480)) {
      applyElite(spawned[(Math.random() * spawned.length) | 0]);
    }
  }
  g.spawnTimer = spawnInterval(g);
}

// Elite critter: 4x HP, hits 60% harder, slightly slower, 1.7x sprite
// (scale applied at render time). Reset restores base stats, so this is
// always applied right after reset() — never compounded.
export function applyElite(e: Enemy) {
  e.elite = true;
  e.maxHealth = Math.round(e.maxHealth * 4);
  e.health = e.maxHealth;
  e.damage = Math.round(e.damage * 1.6);
  e.moveSpeed *= 0.9;
}

// Elite loot: wake the nearest resting pickup slot where it fell.
export function dropLoot(g: Game, e: Enemy) {
  let best = -1, bd = Infinity;
  g.pickups.forEach((p, i) => {
    if (p.active || g.pkCooldown[i] > g.gameTime) return;
    const d = (p.x - e.x) ** 2 + (p.y - e.y) ** 2;
    if (d < bd) { bd = d; best = i; }
  });
  if (best >= 0) {
    g.activatePickup(best);
    g.addMessage('ELITE DROPPED LOOT!', 0xffffc040);
  }
}

// Seconds between spawns: starts relaxed, tightens the longer you survive.
export function spawnInterval(g: Game): number {
  const base = Math.max(0.8, 4.5 - g.gameTime * 0.035);
  return Math.max(0.4, base * diffMul(g)[1]);
}

// Concurrent monster cap grows with time (and with every extra player).
export function hordeCap(g: Game): number {
  const players = g.mpActive ? g.aliveTargets().length : 1;
  const raw = 18 + 3 * Math.max(0, players - 1) + Math.floor(g.gameTime / 30);
  return Math.min(MAX_ENEMIES, Math.max(4, Math.round(raw * diffMul(g)[0])));
}

// [cap, interval, speed, damage] multipliers for the selected difficulty.
export function diffMul(g: Game): [number, number, number, number] {
  return DIFFICULTY_MUL[g.difficulty] ?? DIFFICULTY_MUL[DIFF_NORMAL];
}

// Re-tune a freshly spawned critter for the current difficulty. Called
// right after reset() (which restores base stats), so no compounding.
export function applyDifficulty(g: Game, e: Enemy) {
  const m = diffMul(g);
  e.moveSpeed *= m[2];
  e.dmgMul = m[3];
}
