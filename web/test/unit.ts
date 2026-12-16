// Zero-dependency unit tests (P3 #16): pure-module invariants that need no
// browser. Bundled with esbuild and run under node by scripts/unit-test.mjs.
// Failures throw / set process.exitCode; passes print a line per group.
import {
  MAP_W, MAP_H, NUM_SPRITE_TYPES, DIFFICULTY_MUL, RES_STEPS,
  ENEMY_STATS, ENEMY_SCALE, ENEMY_FLUFF,
  TEX_ENEMY_BASE, TEX_PICKUP_BASE, TEX_PROJ_BASE, TEX_FLOOR_BASE,
  TEX_PLAYER_BASE, TEX_ATLAS_COUNT, TEX_WALL_BASE, NUM_WALL_TYPES,
} from '../src/types.js';
import {
  PROPS, PROP_SOLID, PICKUP_SPAWNS, ENEMY_SPAWNS, RESPAWN_POINTS,
  PLAYER_START, solidAt, bodyFree, zoneAt,
  ZONE_FORTRESS, ZONE_LAVA, ZONE_FOREST, ZONE_INDUSTRIAL, ZONE_PLAZA,
} from '../src/map.js';
import { Player } from '../src/player.js';
import { spawnInterval, hordeCap, applyElite } from '../src/directors.js';
import type { Enemy } from '../src/entities.js';
import { Enemy as EnemyCls, separateEnemies } from '../src/entities.js';
import {
  settings, sanitizeSettings, sanitizeKeybinds, setSetting, setKeybind, resetSettings,
  keyLabel, SETTINGS_DEFAULT, KEYBINDS_DEFAULT, KEYBIND_ACTIONS,
  QUALITY_LOW, QUALITY_MED, QUALITY_HIGH,
  MOUSE_SENS_MIN, MOUSE_SENS_MAX, TOUCH_SENS_MIN, TOUCH_SENS_MAX,
  PAD_SENS_MIN, FOV_MIN, FOV_MAX,
} from '../src/settings.js';
import { mapGamepad, deadzone } from '../src/gamepad.js';

let failures = 0;
const ok = (name: string, cond: boolean, extra = '') => {
  if (!cond) failures++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`);
};

// ---- texture atlas layout stays contiguous (no overlaps after adds) ----
ok('atlas: enemies fit before pickups',
  TEX_ENEMY_BASE + NUM_SPRITE_TYPES * 2 <= TEX_PICKUP_BASE);
ok('atlas: 14 pickup slots fit before projectiles',
  TEX_PICKUP_BASE + 14 <= TEX_PROJ_BASE);
ok('atlas: 3 projectiles fit before floor', TEX_PROJ_BASE + 3 <= TEX_FLOOR_BASE);
ok('atlas: floor+mips fit before players', TEX_FLOOR_BASE + 3 <= TEX_PLAYER_BASE);
ok('atlas: players fit inside atlas', TEX_PLAYER_BASE + 2 <= TEX_ATLAS_COUNT);
ok('atlas: walls start the atlas', TEX_WALL_BASE === 0 && NUM_WALL_TYPES === 16);

// ---- per-species tables cover every species ----
{
  const missing: number[] = [];
  for (let t = 0; t < NUM_SPRITE_TYPES; t++) {
    if (!ENEMY_STATS[t] || !ENEMY_SCALE[t] && ENEMY_SCALE[t] !== 0) missing.push(t);
    if (!ENEMY_FLUFF[t]) missing.push(t);
  }
  ok('species tables cover all ' + NUM_SPRITE_TYPES + ' species', missing.length === 0,
    missing.length ? 'missing: ' + missing.join(',') : '');
}

// ---- difficulty ordering: easy chill, nightmare harsh ----
{
  const e = DIFFICULTY_MUL[0], n = DIFFICULTY_MUL[1], h = DIFFICULTY_MUL[2];
  ok('difficulty caps ascend easy<normal<nightmare', e[0] < n[0] && n[0] < h[0]);
  ok('difficulty spawn gaps descend', e[1] > n[1] && n[1] > h[1]);
  ok('difficulty damage ascends', e[3] < n[3] && n[3] < h[3]);
}

// ---- dynamic resolution steps sane ----
ok('RES_STEPS descend within (0,1]',
  RES_STEPS.every((s, i) => s > 0 && s <= 1 && (i === 0 || s < RES_STEPS[i - 1])));

// ---- spawn points: in bounds, never solid, never inside a trunk circle ----
{
  const lists: [string, [number, number][]][] = [
    ['enemy spawns', ENEMY_SPAWNS.map(p => [p[0], p[1]] as [number, number])],
    ['pickup spawns', PICKUP_SPAWNS.map(p => [p[0], p[1]] as [number, number])],
    ['respawn points', RESPAWN_POINTS.map(p => [p[0], p[1]] as [number, number])],
  ];
  let bad = 0;
  for (const [, list] of lists)
    for (const [x, y] of list) {
      if (x < 0 || x >= MAP_W || y < 0 || y >= MAP_H) { bad++; continue; }
      if (solidAt(x, y)) { bad++; continue; }
      if (!bodyFree(x + 0.5, y + 0.5, 0.3)) bad++;
    }
  ok('all spawn/respawn cells walkable', bad === 0, bad ? bad + ' bad cells' : '');
  ok('player start walkable',
    !solidAt(PLAYER_START.x | 0, PLAYER_START.y | 0) &&
    bodyFree(PLAYER_START.x, PLAYER_START.y, 0.3));
}

// ---- PROP_SOLID marks exactly the trunk props ----
{
  let mismatch = 0;
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const solid = PROP_SOLID[y * MAP_W + x] === 1;
      const trunk = PROPS.some(p => (p.type === 0 || p.type === 1) &&
        (p.x | 0) === x && (p.y | 0) === y);
      if (solid !== trunk) mismatch++;
    }
  }
  ok('PROP_SOLID == trunk prop cells', mismatch === 0, mismatch ? mismatch + ' mismatch' : '');
}

// ---- trunk collision hugs the bark: free just outside, blocked inside ----
{
  const trunk = PROPS.find(p => (p.type === 0 || p.type === 1) &&
    !solidAt((p.x | 0) + 1, p.y | 0));
  if (!trunk) {
    ok('trunk collision probe found', false, 'no trunk with a free right neighbour');
  } else {
    ok('trunk collision: free at 0.55, blocked at 0.4',
      bodyFree(trunk.x + 0.55, trunk.y, 0.3) && !bodyFree(trunk.x + 0.4, trunk.y, 0.3));
  }
}

// ---- district zones: quadrants + central plaza ----
{
  ok('zoneAt: NW fortress', zoneAt(10, 10) === ZONE_FORTRESS);
  ok('zoneAt: NE lava', zoneAt(50, 10) === ZONE_LAVA);
  ok('zoneAt: SW forest', zoneAt(10, 50) === ZONE_FOREST);
  ok('zoneAt: SE industrial', zoneAt(50, 50) === ZONE_INDUSTRIAL);
  ok('zoneAt: central plaza', zoneAt(32, 32) === ZONE_PLAZA);
  ok('zoneAt: player start in forest', zoneAt(PLAYER_START.x, PLAYER_START.y) === ZONE_FOREST);
}

// ---- momentum physics: forward input moves the player ----
{
  const p = new Player();
  p.reset(PLAYER_START.x, PLAYER_START.y, 0);
  const x0 = p.x, y0 = p.y;
  for (let i = 0; i < 60; i++) p.update(1 / 60, 1, 0, 0);
  ok('momentum: W moves forward along facing', p.x > x0 + 0.5 && Math.abs(p.y - y0) < 1.5,
    `dx=${(p.x - x0).toFixed(2)} dy=${(p.y - y0).toFixed(2)}`);
  for (let i = 0; i < 120; i++) p.update(1 / 60, 0, 0, 0);
  ok('momentum: released keys glide to a stop', Math.abs(p.vx) < 0.05 && Math.abs(p.vy) < 0.05);
}

// ---- director math (directors.ts): pace ramps, cap grows, elite buff ----
{
  const gAt = (t: number, mpActive = false, targets = 1) => ({
    gameTime: t, difficulty: 1, mpActive, remotes: [],
    aliveTargets: () => new Array(targets).fill(null),
  }) as any;
  ok('spawnInterval tightens over time',
    spawnInterval(gAt(0)) > spawnInterval(gAt(300)) && spawnInterval(gAt(600)) >= 0.4);
  ok('hordeCap grows with time', hordeCap(gAt(0)) < hordeCap(gAt(300)));
  ok('hordeCap grows with players',
    hordeCap(gAt(0, true, 4)) > hordeCap(gAt(0, true, 1)));
  ok('hordeCap never exceeds the pool', hordeCap(gAt(100000, true, 8)) <= 60);
  const e = new EnemyCls();
  e.reset(0, 0, 0);
  const baseHp = e.maxHealth;
  applyElite(e as Enemy);
  ok('applyElite quadruples HP and flags elite',
    e.elite && e.maxHealth === baseHp * 4 && e.health === e.maxHealth);
}

// ---- object physics: crowd separation + hit knockback ----
{
  // find a horizontal stretch open enough for both mobs and their push:
  // every sample from ax-0.25 to ax+0.55 (step 0.05) must be body-free
  let ax = 0, ay = 0, found = false;
  outer: for (let y = 2; y < MAP_H - 2; y++) {
    for (let x = 2; x < MAP_W - 4; x++) {
      let open = true;
      for (let o = -0.25; o <= 0.551; o += 0.05) {
        if (!bodyFree(x + 0.5 + o, y + 0.5, 0.3)) { open = false; break; }
      }
      if (open) { ax = x + 0.5; ay = y + 0.5; found = true; break outer; }
    }
  }
  ok('physics: open test spot found', found);
  const a = new EnemyCls(), b = new EnemyCls();
  a.reset(ax, ay, 0); b.reset(ax + 0.3, ay, 0);
  separateEnemies([a, b]);
  ok('physics: overlapping mob bodies push apart',
    Math.hypot(b.x - a.x, b.y - a.y) >= 0.59,
    `d=${Math.hypot(b.x - a.x, b.y - a.y).toFixed(2)}`);
  const c = new EnemyCls();
  c.reset(ax, ay, 0);
  c.takeDamage(10, ax - 1, ay); // small hit from the left: shove to the right
  ok('physics: hits knock mobs away from the source', c.knX > 0 && c.knT > 0,
    `knX=${c.knX.toFixed(2)} hp=${c.health}`);
  const d = new EnemyCls();
  d.reset(ax, ay, 0);
  d.takeDamage(999, ax - 1, ay); // lethal: no knockback on the killing blow
  ok('physics: killing blow skips knockback', d.knT === 0 && d.knX === 0);
}

// ---- settings: defaults survive, hostile storage values get clamped ----
{
  const d = sanitizeSettings(null);
  ok('settings: null input falls back to defaults',
    d.mouseSens === SETTINGS_DEFAULT.mouseSens && d.fov === SETTINGS_DEFAULT.fov &&
    d.invertY === SETTINGS_DEFAULT.invertY && d.quality === SETTINGS_DEFAULT.quality);
  const bad = sanitizeSettings({
    mouseSens: 'x', touchSens: -5, invertY: 'yes', fov: 9999, quality: 77,
  });
  ok('settings: string/garbage fields fall back or clamp',
    bad.mouseSens === SETTINGS_DEFAULT.mouseSens && bad.touchSens === TOUCH_SENS_MIN &&
    bad.invertY === false && bad.fov === FOV_MAX && bad.quality === QUALITY_HIGH);
  const low = sanitizeSettings({ mouseSens: 0, touchSens: 0, fov: 0, quality: -3 });
  ok('settings: low values clamp to minimums',
    low.mouseSens === MOUSE_SENS_MIN && low.touchSens === TOUCH_SENS_MIN &&
    low.fov === FOV_MIN && low.quality === QUALITY_LOW);
  ok('settings: NaN does not leak through',
    sanitizeSettings({ mouseSens: NaN, fov: Infinity }).mouseSens === SETTINGS_DEFAULT.mouseSens &&
    sanitizeSettings({ fov: Infinity }).fov === SETTINGS_DEFAULT.fov);
  setSetting('fov', 500);
  ok('settings: setSetting clamps live value', settings.fov === FOV_MAX);
  setSetting('quality', QUALITY_MED);
  ok('settings: quality persists in live object', settings.quality === QUALITY_MED);
  resetSettings();
  ok('settings: reset restores defaults',
    settings.fov === SETTINGS_DEFAULT.fov && settings.quality === SETTINGS_DEFAULT.quality &&
    settings.invertY === SETTINGS_DEFAULT.invertY &&
    settings.keybinds.forward === KEYBINDS_DEFAULT.forward);
  const padBad = sanitizeSettings({ padSens: 0 });
  ok('settings: padSens clamps to minimum', padBad.padSens === PAD_SENS_MIN);
}

// ---- keybinds: defaults cover every action, rebinding swaps conflicts ----
{
  ok('keybinds: every action has a default',
    KEYBIND_ACTIONS.every(a => typeof KEYBINDS_DEFAULT[a] === 'string' &&
      KEYBINDS_DEFAULT[a].length > 0));
  const hostile = sanitizeKeybinds({ forward: 'Escape', back: '', left: 42, fire: 'x'.repeat(40) });
  ok('keybinds: Escape/empty/oversize/garbage fall back to defaults',
    hostile.forward === 'KeyW' && hostile.back === 'KeyS' &&
    hostile.left === 'KeyA' && hostile.fire === 'Space');
  resetSettings();
  setKeybind('fire', 'KeyW');
  ok('keybinds: rebinding to a used key swaps the other action',
    settings.keybinds.fire === 'KeyW' && settings.keybinds.forward === 'Space');
  setKeybind('fire', 'Escape');
  ok('keybinds: Escape cannot be bound', settings.keybinds.fire === 'KeyW');
  setKeybind('forward', 'KeyW'); // already taken by fire -> swaps back
  ok('keybinds: swap restores forward to W and fire to Space',
    settings.keybinds.forward === 'KeyW' && settings.keybinds.fire === 'Space');
  ok('keybinds: labels are human readable',
    keyLabel('KeyW') === 'W' && keyLabel('ArrowLeft') === '\u25c0' &&
    keyLabel('Space') === 'SPACE' && keyLabel('Digit3') === '3');
  resetSettings();
  ok('keybinds: reset restores all defaults',
    KEYBIND_ACTIONS.every(a => settings.keybinds[a] === KEYBINDS_DEFAULT[a]));
}

// ---- gamepad mapping: deadzone, sticks and triggers ----
{
  ok('gamepad: deadzone zero inside, full outside, signed',
    deadzone(0.05) === 0 && deadzone(1) === 1 && deadzone(-1) === -1 &&
    deadzone(0.6) > 0 && deadzone(0.6) < 1 && deadzone(NaN) === 0);
  const idle = mapGamepad(null);
  ok('gamepad: no pad reports inactive', idle.active === false && idle.fwd === 0);
  const btns: any[] = new Array(10).fill(null).map(() => ({ pressed: false, value: 0 }));
  btns[7] = { pressed: false, value: 0.6 };  // RT fire
  btns[6] = { pressed: true, value: 1 };     // LT sprint
  btns[2] = { pressed: true, value: 1 };     // X nova
  const pad = mapGamepad({ axes: [0.5, -1, 0.05, 1], buttons: btns });
  ok('gamepad: sticks map with deadzone and invert Y axis',
    pad.active && pad.strafe > 0 && pad.fwd === 1 &&
    pad.lookX === 0 && pad.lookY === 1);
  ok('gamepad: triggers and face buttons map to actions',
    pad.fire && pad.sprint && pad.buttons[6] && pad.buttons[2] && !pad.buttons[0]);
}

if (failures > 0) {
  console.log(`\n${failures} UNIT CHECK(S) FAILED`);
  process.exitCode = 1;
} else {
  console.log('\nALL UNIT CHECKS PASSED');
}