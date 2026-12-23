// Zero-dependency unit tests (P3 #16): pure-module invariants that need no
// browser. Bundled with esbuild and run under node by scripts/unit-test.mjs.
// Failures throw / set process.exitCode; passes print a line per group.
import {
  MAP_W, MAP_H, NUM_SPRITE_TYPES, DIFFICULTY_MUL, RES_STEPS,
  ENEMY_STATS, ENEMY_SCALE, ENEMY_FLUFF, ENEMY_BUNNY,
  ENTITY_DEAD, ENTITY_DYING, ENTITY_WALKING,
  TEX_ENEMY_BASE, TEX_PICKUP_BASE, TEX_PROJ_BASE, TEX_FLOOR_BASE,
  TEX_PLAYER_BASE, TEX_ATLAS_COUNT, TEX_WALL_BASE, NUM_WALL_TYPES,
} from '../src/types.js';
import {
  PROPS, PROP_SOLID, PICKUP_SPAWNS, ENEMY_SPAWNS, RESPAWN_POINTS,
  PLAYER_START, solidAt, bodyFree, zoneAt, WALL_MAP, rayHit, sightFree, TRUNK_R,
  ZONE_FORTRESS, ZONE_LAVA, ZONE_FOREST, ZONE_INDUSTRIAL, ZONE_PLAZA,
  regenerateWorld,
  BLOBS, distToBlob, terrainH, H_AMP, LAVA_POOLS, lavaAt, validateWorld,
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
import { hitscanFrom } from '../src/combat.js';
import { glyphKey } from '../src/renderer.js';
import {
  vbiEncode, encodeConnect, encodeSubscribe, encodePublish, encodePingReq,
  decode, parseListing, filterFresh, ROOMS_TOPIC, FRESH_MS,
} from '../src/rooms.js';
import { avatarHue, avatarNum } from '../src/models3d.js';
import { THEMES, THEME_IDS, setThemeId, activeTheme } from '../src/themes.js';
import { CHAPTERS } from '../src/story.js';
import { rollPickupType } from '../src/game.js';
import { mpApplySnap } from '../src/mp.js';
import {
  levelFromXp, levelNeed, addXp, newProgress, loadProgress, saveProgress,
  pendingAchievements, unlockAchievements, newRunContext, rankKey, xpWave,
  PROGRESS_KEY, MAX_LEVEL,
  masteryTier, masteryMul, masteryHitPoints, MASTERY_TIERS, MASTERY_MAX,
} from '../src/progress.js';
import {
  CHAPTERS, STORY_KEY, newStoryState, startChapter, startCampaign, retryChapter,
  updateStory, storyOnEnemyKilled, zonePoint, saveStoryProgress, loadStoryProgress,
  campaignSummary, goalTarget, chapterLoadout, applyChapterLoadout,
} from '../src/story.js';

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

// ---- wall collision: circle-vs-square model (smooth corners, no snagging) ----
{
  // find an isolated solid cell (all 8 neighbours walkable): scattered crates
  let iso: [number, number] | null = null;
  outer:
  for (let y = 1; y < MAP_H - 1; y++) {
    for (let x = 1; x < MAP_W - 1; x++) {
      if (WALL_MAP[y][x] <= 0) continue;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++)
          if ((dx || dy) && WALL_MAP[y + dy][x + dx] > 0) continue outer;
      iso = [x, y];
      break outer;
    }
  }
  ok('isolated wall cell found for collision probes', !!iso);
  if (iso) {
    const [x, y] = iso;
    // diagonal squeeze past the corner: 0.31 from the corner point beats the
    // 0.30 radius (the old box test snagged the player on corner "air")
    ok('corner clearance: diagonal squeeze is free, hugging corner is not',
      bodyFree(x + 1.22, y + 1.22, 0.3) && !bodyFree(x + 1.15, y + 1.15, 0.3));
    // wall face distance: radius measured to the face, not the cell box
    ok('wall face: blocked at 0.29, free at 0.31',
      !bodyFree(x + 1.29, y + 0.5, 0.3) && bodyFree(x + 1.31, y + 0.5, 0.3));
    // player slides along the wall face instead of sticking to it (short
    // slide: stays within the isolated cell's row, before its corner)
    const p = new Player();
    p.reset(x + 1.4, y + 0.5, 90); // facing +y, wall face on the left
    const y0 = p.y;
    for (let i = 0; i < 15; i++) p.update(1 / 60, 1, 1, 0);
    ok('wall slide: keeps tangential motion, never embeds',
      p.y > y0 + 0.2 && p.y < y + 1 && p.canMoveTo(p.x, p.y) && p.x >= x + 1.3 - 1e-6,
      `x=${p.x.toFixed(2)} dy=${(p.y - y0).toFixed(2)}`);
    // knockback into a wall never embeds the player
    const q = new Player();
    q.reset(x + 1.4, y + 0.5, 0);
    q.kick(-6, 0);
    let embedded = false;
    for (let i = 0; i < 40; i++) {
      q.update(1 / 60, 0, 0, 0);
      if (!q.canMoveTo(q.x, q.y)) embedded = true;
    }
    ok('knockback into a wall never embeds',
      !embedded && q.x >= x + 1.3 - 1e-6, `x=${q.x.toFixed(2)}`);
    // unstick: a player dropped inside geometry steps out on the next tick
    const r = new Player();
    r.reset(x + 0.5, y + 0.5, 0); // dead centre of the solid cell
    r.update(1 / 60, 0, 0, 0);
    ok('unstick: embedded player escapes the wall', r.canMoveTo(r.x, r.y));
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

  // sprint wind-up: the fast gait eases in, it never snaps to full speed
  const ps = new Player();
  ps.reset(PLAYER_START.x, PLAYER_START.y, 0);
  ps.update(1 / 60, 1, 0, 0, true);
  ok('physics: sprint ramps in instead of snapping',
    ps.sprintRamp > 0 && ps.sprintRamp < 0.2);
  for (let i = 0; i < 60; i++) ps.update(1 / 60, 1, 0, 0, true);
  ok('physics: sprint ramp saturates while held', ps.sprintRamp > 0.95);

  // landing dip: a hop sets landT on touchdown and it decays back to zero
  const pl = new Player();
  pl.reset(PLAYER_START.x, PLAYER_START.y, 0);
  pl.tryJump();
  let landed = false;
  for (let i = 0; i < 240; i++) {
    pl.update(1 / 60, 0, 0, 0);
    if (pl.grounded && pl.landT > 0) { landed = true; break; }
  }
  ok('physics: hop lands with a dip timer', landed);
  for (let i = 0; i < 30; i++) pl.update(1 / 60, 0, 0, 0);
  ok('physics: landing dip decays away', pl.landT <= 0);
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
    hostile.left === 'KeyA' && hostile.fire === KEYBINDS_DEFAULT.fire);
  ok('keybinds: PC defaults bind Space to jump and Ctrl to fire',
    KEYBINDS_DEFAULT.jump === 'Space' && KEYBINDS_DEFAULT.fire === 'ControlLeft');
  resetSettings();
  setKeybind('fire', 'KeyW');
  ok('keybinds: rebinding to a used key swaps the other action',
    settings.keybinds.fire === 'KeyW' &&
    settings.keybinds.forward === KEYBINDS_DEFAULT.fire);
  setKeybind('fire', 'Escape');
  ok('keybinds: Escape cannot be bound', settings.keybinds.fire === 'KeyW');
  setKeybind('forward', 'KeyW'); // already taken by fire -> swaps back
  ok('keybinds: swap restores forward to W and fire to Ctrl',
    settings.keybinds.forward === 'KeyW' &&
    settings.keybinds.fire === KEYBINDS_DEFAULT.fire);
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

// ---- story campaign: 7 chapters, 5 bosses, goals, checkpoints, persistence ----
{
  const bosses = CHAPTERS.flatMap(c => c.goals.filter(g => g.kind === 'boss'));
  ok('story: seven chapters with intro, goals and outro',
    CHAPTERS.length === 7 && CHAPTERS.every(c =>
      c.intro.length > 0 && c.goals.length > 0 && c.outro.length > 0));
  ok('story: seven named bosses across the chapters', bosses.length === 7 &&
    bosses.every(b => !!b.bossName && (b.bossHp ?? 0) >= 800));

  // mock localStorage for progress persistence checks
  const store = new Map<string, string>();
  const fakeLS = {
    getItem: (k: string) => store.has(k) ? store.get(k)! : null,
    setItem: (k: string, v: string) => { store.set(k, String(v)); },
    removeItem: (k: string) => { store.delete(k); },
    clear: () => { store.clear(); },
  };
  const gs = globalThis as any;
  const prevLS = gs.localStorage;
  gs.localStorage = fakeLS;

  ok('story: fresh progress starts at chapter 1',
    loadStoryProgress().chapter === 0 && !loadStoryProgress().completed);
  saveStoryProgress(3, false);
  ok('story: progress persists and summary reflects it',
    loadStoryProgress().chapter === 3 &&
    campaignSummary().includes('CHAPTER 4/7'));
  store.set(STORY_KEY, '{bad json');
  ok('story: corrupt stored progress falls back safely',
    loadStoryProgress().chapter === 0 && !loadStoryProgress().completed);
  store.set(STORY_KEY, JSON.stringify({ chapter: 99, completed: false }));
  ok('story: out-of-range chapter clamps to the last chapter',
    loadStoryProgress().chapter === CHAPTERS.length - 1);
  store.clear();

  // every chapter starts on a walkable district anchor
  const anchorsOk = CHAPTERS.every(c => {
    const pt = zonePoint(c.zone, 0);
    return !solidAt(Math.floor(pt.x), Math.floor(pt.y)) && bodyFree(pt.x, pt.y, 0.3);
  });
  ok('story: every chapter zone has a walkable start anchor', anchorsOk);

  // minimal fake game with a one-slot enemy pool (story imports types only)
  const mkGame = () => {
    const mkEnemy = () => ({
      x: 0, y: 0, type: 0, state: 0, health: 0, maxHealth: 0, damage: 0,
      moveSpeed: 0, sightRange: 0, alerted: false, elite: false, boss: false,
      inPlay: false,
      reset(x: number, y: number, type: number) {
        this.x = x; this.y = y; this.type = type;
        this.inPlay = true; this.state = 1; this.elite = false; this.boss = false;
      },
    });
    const g: any = {
      story: newStoryState(),
      player: { x: 0, y: 0, vx: 0, vy: 0 },
      enemies: [mkEnemy(), mkEnemy()],
      mpActive: false, deathScreen: false, victoryScreen: false, gameActive: true,
      msgs: [] as string[],
      addMessage(t: string) { this.msgs.push(t); },
      resetGame() {
        this.story = newStoryState();
        this.deathScreen = false; this.victoryScreen = false; this.gameActive = true;
      },
      nudgeSpawn(_e: any, sx: number, sy: number) { return [sx, sy]; },
      soundManager: { playPickup() { }, playVictory() { } },
      saveBest() { },
      // theme recolour is a no-op on the stub (no 3D world in node tests)
      setTheme(_id: string) { },
    };
    return g;
  };

  // chapter 1: survive countdown, outro auto-advances into chapter 2
  const g = mkGame();
  startChapter(g, 0);
  ok('story: chapter start resets the world and plays intro',
    g.story.active && g.story.phase === 'intro' && g.story.chapter === 0 &&
    g.msgs.some(m => m.includes('CHAPTER 1/7')));
  // zone anchors: player placed at the chapter zone anchor
  const a0 = zonePoint(CHAPTERS[0].zone, 0);
  ok('story: start places the player at the chapter anchor',
    g.player.x === a0.x && g.player.y === a0.y);
  updateStory(g, 2);
  ok('story: intro elapses into the first goal',
    g.story.phase === 'goal' && g.story.goal === 0);
  updateStory(g, 44);
  ok('story: survive goal waits for the full timer',
    g.story.phase === 'goal' && g.story.goal === 0);
  updateStory(g, 2);
  // ch0 grew its own boss (winter identity): survive hands over to it
  ok('story: survive goal hands over to the chapter boss',
    g.story.phase === 'goal' && g.story.goal === 1);
  const b0 = g.story.bossSlot >= 0 ? g.enemies[g.story.bossSlot] : null;
  ok('story: ch0 boss carries its name and hp',
    !!b0 && !!b0.boss && b0.bossName === CHAPTERS[0].goals[1].bossName &&
    b0.maxHealth === CHAPTERS[0].goals[1].bossHp);
  storyOnEnemyKilled(g, b0);
  ok('story: survive goal completes into the outro',
    g.story.phase === 'outro');
  updateStory(g, 5);
  ok('story: outro advances to the next chapter and persists progress',
    g.story.active && g.story.chapter === 1 && g.story.phase === 'intro' &&
    loadStoryProgress().chapter === 1);

  // chapter 2: reach goals use walkable zone points
  updateStory(g, 2); // intro over -> goal 0 (reach beacon alpha)
  const pt0 = zonePoint(CHAPTERS[1].zone, CHAPTERS[1].goals[0].point ?? 1);
  g.player.x = pt0.x; g.player.y = pt0.y;
  updateStory(g, 0.016);
  ok('story: reach goal completes at its beacon',
    g.story.goal === 1);
  const pt1 = zonePoint(CHAPTERS[1].zone, CHAPTERS[1].goals[1].point ?? 1);
  g.player.x = pt1.x; g.player.y = pt1.y;
  updateStory(g, 0.016);
  const pt2 = zonePoint(CHAPTERS[1].zone, CHAPTERS[1].goals[2].point ?? 1);
  g.player.x = pt2.x; g.player.y = pt2.y;
  updateStory(g, 0.016);
  // ch1 grew its own boss (ice identity): beacons hand over to it
  ok('story: all reach beacons hand over to the chapter boss',
    g.story.phase === 'goal' && g.story.goal === 3);
  const b1 = g.story.bossSlot >= 0 ? g.enemies[g.story.bossSlot] : null;
  storyOnEnemyKilled(g, b1);
  ok('story: all reach beacons move the chapter to outro',
    g.story.phase === 'outro');

  // chapter 3: kill quota then boss spawn (flags + hp) and boss kill
  const g3 = mkGame();
  startChapter(g3, 2);
  updateStory(g3, 2); // -> kill goal
  ok('story: kill goal starts at zero',
    g3.story.phase === 'goal' && g3.story.goal === 0 && g3.story.progress === 0);
  const grunt = { boss: false };
  for (let i = 0; i < 15; i++) storyOnEnemyKilled(g3, grunt);
  updateStory(g3, 0.016);
  const bossSlot = g3.story.bossSlot;
  const boss = bossSlot >= 0 ? g3.enemies[bossSlot] : null;
  ok('story: kill quota advances to the boss goal and spawns it',
    g3.story.goal === 1 && !!boss && boss.inPlay && boss.boss &&
    boss.elite && boss.health === CHAPTERS[2].goals[1].bossHp &&
    boss.type === CHAPTERS[2].goals[1].bossType);
  const beforeKills = g3.story.totalKills;
  storyOnEnemyKilled(g3, boss);
  ok('story: killing the boss completes the chapter'
    , g3.story.phase === 'outro' && g3.story.totalKills === beforeKills + 1);

  // death checkpoint: retry resumes the same goal, not the intro
  const gc = mkGame();
  startChapter(gc, 1, 2);
  ok('story: checkpoint start skips intro at the saved goal',
    gc.story.phase === 'goal' && gc.story.goal === 2 && gc.story.chapter === 1);
  gc.deathScreen = true;
  retryChapter(gc);
  ok('story: death retry resumes the current goal',
    gc.story.phase === 'goal' && gc.story.goal === 2 && !gc.deathScreen);

  // final chapter: boss kill -> outro -> complete, replay resets chapter
  const gf = mkGame();
  saveStoryProgress(CHAPTERS.length - 1, false);
  startCampaign(gf);
  ok('story: campaign resumes from the persisted chapter',
    gf.story.chapter === CHAPTERS.length - 1);
  updateStory(gf, 2);
  const finalBoss = gf.enemies[gf.story.bossSlot];
  ok('story: final boss spawns with the configured name/hp',
    !!finalBoss && finalBoss.boss && finalBoss.health === CHAPTERS[6].goals[0].bossHp);
  storyOnEnemyKilled(gf, finalBoss);
  updateStory(gf, 5);
  ok('story: final outro sets victory and marks the campaign complete',
    gf.story.completed && gf.story.phase === 'done' && gf.victoryScreen &&
    loadStoryProgress().completed);
  retryChapter(gf);
  ok('story: replaying a completed campaign returns to chapter 1',
    gf.story.chapter === 0 && gf.story.phase === 'intro');

  // loadout progression: later chapters grant heavier hardware, never take away
  const lp = new Player();
  lp.reset(PLAYER_START.x, PLAYER_START.y, 0);
  ok('story: chapter 1 keeps the base loadout',
    applyChapterLoadout(lp, 0).length === 0 &&
    !lp.ownsRocket && !lp.ownsPlasma && !lp.ownsBfg);
  const l1 = chapterLoadout(1), l6 = chapterLoadout(6);
  ok('story: loadout progression grows rocket/plasma/bfg/armor',
    l1.rockets > 0 && l6.rockets >= l1.rockets && l6.plasma >= l1.plasma &&
    l6.bfg > 0 && l6.armor >= chapterLoadout(2).armor);
  const lnames = applyChapterLoadout(lp, 6);
  ok('story: final chapter loadout unlocks all heavy weapons',
    lp.ownsRocket && lp.ownsPlasma && lp.ownsBfg &&
    lp.rocketAmmo === l6.rockets && lp.plasmaAmmo === l6.plasma &&
    lp.bfgAmmo === l6.bfg && lp.armor === l6.armor &&
    lnames.includes('ROCKET LAUNCHER') && lnames.includes('PLASMA') &&
    lnames.includes('BFG'));
  lp.rocketAmmo = 99;
  const lagain = applyChapterLoadout(lp, 6);
  ok('story: loadout is idempotent and never takes ammo away',
    lp.rocketAmmo === 99 && lagain.length === 0);

  // campaign totalKills survives chapter transitions and checkpoint retries
  const gk = mkGame();
  startChapter(gk, 0);
  storyOnEnemyKilled(gk, { boss: false });
  storyOnEnemyKilled(gk, { boss: false });
  updateStory(gk, 2);   // intro -> goal
  updateStory(gk, 44);
  updateStory(gk, 2);   // survive completes -> ch0 boss goal
  const bk = gk.story.bossSlot >= 0 ? gk.enemies[gk.story.bossSlot] : null;
  storyOnEnemyKilled(gk, bk);   // boss down -> outro
  updateStory(gk, 5);   // next chapter starts
  ok('story: campaign totalKills carries across chapters',
    gk.story.chapter === 1 && gk.story.totalKills === 3);
  ok('story: chapter start grants its loadout to the player',
    !!(gk.player as any).ownsRocket && ((gk.player as any).rocketAmmo || 0) > 0);
  updateStory(gk, 2);   // intro -> reach goal 0
  gk.deathScreen = true;
  retryChapter(gk);
  ok('story: death retry keeps campaign totalKills',
    gk.story.chapter === 1 && gk.story.totalKills === 3 &&
    gk.story.phase === 'goal' && gk.story.goal === 0);

  // goalTarget: reach objective exposes its world target for beacon/HUD
  const gt = mkGame();
  startChapter(gt, 1);
  ok('story: no waypoint while intro is playing', goalTarget(gt) === null);
  updateStory(gt, 2);
  const wpt = zonePoint(CHAPTERS[1].zone, CHAPTERS[1].goals[0].point ?? 1);
  const tgt = goalTarget(gt);
  ok('story: reach goal exposes its world beacon target',
    !!tgt && tgt.x === wpt.x && tgt.y === wpt.y && tgt.r > 0);
  const gw = mkGame();
  startChapter(gw, 0); // survive goal
  updateStory(gw, 2);
  ok('story: survive goal has no beacon target', goalTarget(gw) === null);

  // boss spawn must never softlock when the whole enemy pool is occupied
  const gb = mkGame();
  for (const e of gb.enemies) { e.inPlay = true; e.state = 1; e.x = 10; e.y = 10; }
  startChapter(gb, 2);
  updateStory(gb, 2); // -> kill quota goal
  for (let i = 0; i < 15; i++) storyOnEnemyKilled(gb, { boss: false });
  updateStory(gb, 0.016); // boss goal begins: recycles a busy slot
  const bs = gb.story.bossSlot;
  const b = bs >= 0 ? gb.enemies[bs] : null;
  ok('story: boss spawns even with a full enemy pool',
    bs >= 0 && !!b && b.boss && b.inPlay && b.health === CHAPTERS[2].goals[1].bossHp);
  gb.story.bossSlot = -1;
  updateStory(gb, 0.016);
  ok('story: missing boss slot is respawned on the next tick',
    gb.story.bossSlot >= 0 && gb.enemies[gb.story.bossSlot].boss);
  gb.story.bossSlot = 0;
  gb.enemies[0].boss = false;
  updateStory(gb, 0.016);
  ok('story: missing/recycled boss slot completes the goal',
    gb.story.phase === 'outro');

  if (prevLS === undefined) delete gs.localStorage;
  else gs.localStorage = prevLS;
}

// ---- MP client: snapshots revive recycled enemy slots ----
// The horde director reuses dead slots; without the revive path the local
// copy stays in ENTITY_DEAD and the new critter is invisible on that
// client (player 2 never sees what player 1's kills freed up).
{
  const g: any = {
    wave: 0,
    enemies: [{
      inPlay: false, state: ENTITY_DEAD, type: ENEMY_BUNNY, elite: false,
      x: 0, y: 0, health: 0, deathTimer: 0, hitFlash: 0, animPhase: 0,
    }],
    enSeen: new Uint8Array(1),
    enTgtX: [0], enTgtY: [0],
    remotes: [], projectiles: [], pickups: [], pkPending: new Set(),
    addMessage: () => {},
  };
  mpApplySnap(g, { t: 'snap', ps: [], es: [[0, 5.5, 6.5, ENTITY_WALKING, 40, ENEMY_BUNNY, 0]], pr: [] });
  const e = g.enemies[0];
  ok('mp snap revives a recycled enemy slot',
    e.inPlay === true && e.state === ENTITY_WALKING && e.deathTimer === 0 && e.health === 40);
  // a dying slot keeps its local death animation (state gate below DYING)
  mpApplySnap(g, { t: 'snap', ps: [], es: [[0, 5.5, 6.5, ENTITY_DYING, 0, ENEMY_BUNNY, 0]], pr: [] });
  ok('mp snap lets the host start a local death animation',
    g.enemies[0].state === ENTITY_DYING);
  // and a slot missing from the snapshot dies again
  mpApplySnap(g, { t: 'snap', ps: [], es: [], pr: [] });
  ok('mp snap kills slots missing from the snapshot',
    g.enemies[0].inPlay === false && g.enemies[0].state === ENTITY_DEAD);
  // a stale killCounted from the previous occupant must not swallow the new
  // critter's kill credit (the 'dmg' handler gates kills++ on !killCounted)
  g.enemies[0].killCounted = true;
  g.enemies[0].x = 30; g.enemies[0].y = 30; // far-away corpse spot
  mpApplySnap(g, { t: 'snap', ps: [], es: [[0, 5.5, 6.5, ENTITY_WALKING, 40, ENEMY_BUNNY, 0]], pr: [] });
  ok('mp snap clears stale kill credit on a recycled slot',
    g.enemies[0].killCounted === false);
  // ...and the revive snaps to the host position instead of gliding in from
  // the old corpse spot
  g.enemies[0].state = ENTITY_DEAD;
  g.enemies[0].x = 40; g.enemies[0].y = 40;
  mpApplySnap(g, { t: 'snap', ps: [], es: [[0, 5.5, 6.5, ENTITY_WALKING, 40, ENEMY_BUNNY, 0]], pr: [] });
  ok('mp snap repositions a recycled slot to the host position',
    g.enemies[0].x === 5.5 && g.enemies[0].y === 6.5);
  // clients never run Enemy.reset(): maxHealth is derived from the species
  // (elite x4) so 3D health bars show the right fraction
  mpApplySnap(g, { t: 'snap', ps: [], es: [[0, 5.5, 6.5, ENTITY_WALKING, 160, ENEMY_BUNNY, 1]], pr: [] });
  ok('mp snap derives maxHealth from species (elite x4)',
    g.enemies[0].maxHealth === ENEMY_STATS[ENEMY_BUNNY][0] * 4);
}

// ---- organic solids: shape colliders block movement -------------------------
// Boulders / mounds / logs / brambles live outside the grid: BLOBS is the shape
// registry bodyFree consults, so a body must never sit inside one while the
// protected start area stays clear.
{
  ok('map scatters organic shape solids', BLOBS.length > 0);
  let blocked = 0;
  for (const b of BLOBS) if (!bodyFree(b.x, b.y, 0.3)) blocked++;
  ok('bodyFree blocks inside every organic blob', blocked === BLOBS.length);
  ok('start area stays free of organic blobs',
    bodyFree(PLAYER_START.x, PLAYER_START.y, 0.3));
  // log capsules: the midpoint of the segment is inside the shape too
  const log = BLOBS.find(b => b.kind === 1);
  ok('log capsule blocks at its midpoint',
    !log || !bodyFree((log.x + log.x2) / 2, (log.y + log.y2) / 2, 0.3));
  // and just outside the shape radius the body is free again. A probe counts
  // only where the world is provably clear (no wall / trunk / other blob in
  // the 5x5 neighbourhood), so the assertion is layout-independent.
  let outside = 0, expect = 0;
  for (const b of BLOBS) {
    if (b.kind !== 0) continue;
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4;
      const px = b.x + Math.cos(a) * (b.r + 0.35), py = b.y + Math.sin(a) * (b.r + 0.35);
      let clean = true;
      for (const o of BLOBS)
        if (o !== b && distToBlob(px, py, o) < o.r + 0.15) { clean = false; break; }
      if (clean) {
        const gx = Math.floor(px), gy = Math.floor(py);
        for (let dy = -2; dy <= 2 && clean; dy++)
          for (let dx = -2; dx <= 2; dx++) {
            const xx = gx + dx, yy = gy + dy;
            if (xx < 0 || yy < 0 || xx >= MAP_W || yy >= MAP_H ||
                WALL_MAP[yy][xx] > 0 || PROP_SOLID[yy * MAP_W + xx]) { clean = false; break; }
          }
      }
      if (!clean) continue;
      expect++;
      if (bodyFree(px, py, 0.05)) outside++;
    }
  }
  ok('bodyFree agrees with shape math at clean probes', expect > 0 && outside === expect);
}

// ---- terrain heightfield + hop physics ---------------------------------------
// Hills live in the open country; the mask keeps walls' bases and the start
// area flat, and a hop clears every organic mass but never a wall.
{
  ok('terrain is deterministic and bounded',
    terrainH(12.3, 45.6) === terrainH(12.3, 45.6) &&
    Math.abs(terrainH(12.3, 45.6)) <= H_AMP + 1e-6);
  ok('terrain is flat at walls and the start',
    terrainH(PLAYER_START.x, PLAYER_START.y) === 0 &&
    terrainH(PLAYER_START.x + 1, PLAYER_START.y) === 0);
  // Bilinear mask keeps the ground continuous across grid-cell borders (the
  // old nearest-cell lookup popped a step at every cell edge).
  let borderJump = 0;
  for (let y = 3; y < MAP_H - 3; y += 2)
    for (let x = 3; x < MAP_W - 3; x += 2) {
      if (WALL_MAP[y][x] > 0) continue;
      borderJump = Math.max(borderJump,
        Math.abs(terrainH(x + 0.5, y + 0.001) - terrainH(x + 0.5, y - 0.001)),
        Math.abs(terrainH(x + 0.001, y + 0.5) - terrainH(x - 0.001, y + 0.5)));
    }
  ok('terrain height is continuous across cell borders', borderJump < 0.02,
    borderJump.toFixed(4));
  let hill = 0;
  for (let y = 2; y < MAP_H; y += 3)
    for (let x = 2; x < MAP_W; x += 3)
      if (WALL_MAP[y][x] === 0 && Math.abs(terrainH(x + 0.5, y + 0.5)) > 0.05) hill++;
  ok('open country actually rolls', hill > 50);
  let clear = 0;
  for (const b of BLOBS)
    if (!bodyFree(b.x, b.y, 0.3, 0) && bodyFree(b.x, b.y, 0.3, 1.2)) clear++;
  ok('hop clears every organic mass, walls stay solid',
    clear === BLOBS.length && bodyFree(PLAYER_START.x, PLAYER_START.y, 0.3, 0.9));
  // a point inside a wall cell stays blocked at hop height (walls are 1 tall)
  let wallFound = 0, wallBlocked = true;
  outer:
  for (let y = 1; y < MAP_H - 1; y++)
    for (let x = 1; x < MAP_W - 1; x++) {
      if (WALL_MAP[y][x] === 0 || WALL_MAP[y][x + 1] !== 0) continue;
      wallFound = 1;
      if (bodyFree(x + 0.75, y + 0.5, 0.3, 0.9)) wallBlocked = false;
      break outer;
    }
  ok('walls stay solid at hop height', wallFound > 0 && wallBlocked);
  const pl = new Player();
  pl.reset(PLAYER_START.x, PLAYER_START.y, 0);
  pl.tryJump();
  let apex = 0;
  for (let i = 0; i < 240 && !pl.grounded; i++) {
    pl.update(1 / 60, 0, 0, 0);
    apex = Math.max(apex, pl.jumpZ);
  }
  ok('hop arcs near 0.75 and lands grounded',
    apex > 0.6 && apex < 0.9 && pl.grounded && pl.jumpZ === 0);
}

// ---- enemy melee routes through the owner callback ---------------------------
// Game passes a callback that calls damagePlayer (so crystal invulnerability
// still blocks melee); the default direct path stays for test helpers.
{
  let ax = 0, ay = 0, found = false;
  outer: for (let y = 2; y < MAP_H - 2; y++) {
    for (let x = 2; x < MAP_W - 2; x++) {
      if (!bodyFree(x + 0.5, y + 0.5, 0.3) ||
          !bodyFree(x + 1.5, y + 0.5, 0.3)) continue;
      if (solidAt(x, y) || solidAt(x + 1, y)) continue;
      ax = x + 0.5; ay = y + 0.5; found = true; break outer;
    }
  }
  ok('melee test spot found', found);
  const pl = new Player();
  pl.reset(ax + 1, ay, 0);
  const e = new EnemyCls();
  e.reset(ax, ay, 0);
  e.sightRange = 99; e.attackRange = 1.5; e.damage = 20; e.dmgMul = 1;
  e.windupTimer = 0.05;
  let hitDmg = -1, hitX = 0, hitY = 0;
  e.update(0.1, pl, (dmg, fx, fy) => { hitDmg = dmg; hitX = fx; hitY = fy; });
  ok('enemy melee routes through callback instead of direct takeHit',
    hitDmg === 20 && hitX === ax && hitY === ay &&
    pl.health === 100 && e.damageDealt > 0 &&
    e.lavaBurnT === 0);
  const pl2 = new Player();
  pl2.reset(ax + 1, ay, 0);
  const e2 = new EnemyCls();
  e2.reset(ax, ay, 0);
  e2.sightRange = 99; e2.attackRange = 1.5; e2.damage = 20; e2.dmgMul = 1;
  e2.windupTimer = 0.05;
  e2.update(0.1, pl2);
  ok('enemy melee direct path still damages player when no callback',
    pl2.health === 80);
}

// ---- boss variants: enrage phase + trait timers --------------------------------
{
  const pl = new Player();
  pl.reset(10.5, 10.5, 0); // placement only matters for the charger's range gate
  const mkBoss = (trait: number) => {
    const e = new EnemyCls();
    e.reset(10.5, 10.5, 0);
    e.boss = true; e.bossTrait = trait;
    e.maxHealth = 100; e.health = 100;
    e.moveSpeed = 2; e.dmgMul = 1; e.damage = 10;
    e.sightRange = 99; e.attackRange = 1.5;
    return e;
  };
  // enrage below 35% HP: one-shot speed/damage boost + pending announcement
  const b = mkBoss(0);
  b.health = 30;
  b.update(0.016, pl);
  ok('boss: enrages below the HP threshold (faster, harder, announced)',
    b.enraged && b.enragePending &&
    Math.abs(b.moveSpeed - 2.6) < 1e-9 && Math.abs(b.dmgMul - 1.25) < 1e-9);
  b.enragePending = false;
  b.update(0.016, pl);
  ok('boss: enrage never stacks', !b.enragePending &&
    Math.abs(b.moveSpeed - 2.6) < 1e-9);
  // charger: the dash window opens when the cooldown expires at range
  const c = mkBoss(1);
  c.dashT = 0.01;
  pl.reset(14.5, 10.5, 0); // 4 units away: > attackRange, < 12
  c.update(0.016, pl);
  ok('boss charger: dash burst fires at range and resets the cooldown',
    c.dashUntil > 0 && c.dashT > 3.9);
  // summoner: the brood call flags game.ts and rearms the timer
  const s = mkBoss(2);
  s.summonT = 0.01;
  s.update(0.016, pl);
  ok('boss summoner: brood call flags the game and rearms the timer',
    s.summonRequest && Math.abs(s.summonT - 11) < 1e-9);
  // every campaign boss carries a variant gimmick; MATKA enrages early
  const bossGoals = CHAPTERS.flatMap(ch => ch.goals.filter(gl => gl.kind === 'boss'));
  ok('story: every boss has a trait and MATKA enrages at half HP',
    bossGoals.length === 7 &&
    bossGoals.every(gl => gl.bossTrait === 1 || gl.bossTrait === 2 ||
      gl.bossTrait === 3) &&
    bossGoals[6].bossEnrageAt === 0.5);
}

// ---- ground lava + single-target hitscan -------------------------------------
{
  ok('lava pools exist and stay localised',
    LAVA_POOLS.length > 0 && lavaAt(LAVA_POOLS[0].x, LAVA_POOLS[0].y) &&
    !lavaAt(PLAYER_START.x, PLAYER_START.y));
  // a shot stops at the nearest critter: the one behind takes nothing
  const mk = (x: number, hp: number) => ({
    inPlay: true, state: 0, x, y: 0, health: hp, elite: false, killCounted: false,
    takeDamage(d: number) { this.health -= d; if (this.health <= 0) this.state = 3; },
  });
  const e1 = mk(3, 30), e2 = mk(6, 30);
  const g: any = {
    enemies: [e1, e2], myId: 1, mpActive: false,
    lineOfSight: () => true,
    player: { shotsFired: 0, shotsHit: 0, kills: 0, hitMarker: 0 },
    soundManager: { playHit() {}, playEnemyDeathAt() {} },
    spawnBlood() {}, spawnCritterPop() {},
    story: { active: false },
  };
  hitscanFrom(g, 0, 0, 0, 10, 20, 20, 1);
  ok('hitscan stops at the nearest enemy',
    e1.health === 10 && e2.health === 30);

  // cone edges: on-axis takes the hit, 25 deg off-axis is outside a 20 deg
  // half-cone (the acos dot-product gate), beyond-range is skipped outright
  const mk2 = (x: number, y: number) => ({
    inPlay: true, state: 0, x, y, health: 30, elite: false, killCounted: false,
    takeDamage(d: number) { this.health -= d; if (this.health <= 0) this.state = 3; },
  });
  const g2: any = {
    enemies: [], myId: 1, mpActive: false,
    lineOfSight: () => true,
    player: { shotsFired: 0, shotsHit: 0, kills: 0, hitMarker: 0 },
    soundManager: { playHit() {}, playEnemyDeathAt() {} },
    spawnBlood() {}, spawnCritterPop() {}, spawnImpactFx() {},
    story: { active: false },
  };
  const off = mk2(3 * Math.cos(25 * Math.PI / 180), 3 * Math.sin(25 * Math.PI / 180));
  const on = mk2(3, 0);
  g2.enemies = [off, on];
  hitscanFrom(g2, 0, 0, 0, 20, 20, 20, 1);
  ok('hitscan cone: on-axis hit, 25 deg off-axis missed',
    on.health === 10 && off.health === 30 && g2.player.shotsHit === 1);
  const far = mk2(30, 0);
  g2.enemies = [far];
  hitscanFrom(g2, 0, 0, 0, 20, 20, 20, 1);
  ok('hitscan range gate: on-axis but out of range takes nothing',
    far.health === 30);
  const corpse = mk2(2, 0);
  corpse.state = 3; // ENTITY_DYING: corpses are never re-hit
  g2.enemies = [corpse];
  hitscanFrom(g2, 0, 0, 0, 20, 20, 20, 1);
  ok('hitscan corpse gate: dying enemies take no damage',
    corpse.health === 30 && g2.player.shotsHit === 1);
}

// ---- pixel font: Polish diacritics have real glyphs --------------------------
{
  // Every Polish letter (both cases) must resolve to its uppercase glyph key —
  // i.e. a real diacritic glyph, never the ASCII fold fallback.
  const pl = 'ĄĆĘŁŃÓŚŹŻąćęłńóśźż';
  let folded = '';
  for (const ch of pl) {
    const key = glyphKey(ch);
    if (key !== ch.toUpperCase()) folded += ch + '->' + key + ' ';
  }
  ok('font: Polish diacritics resolve to real glyphs (no ASCII fold)',
    folded === '');
  // characters outside the font's coverage pass through untouched (the draw
  // path falls back to '?'), and Ć — which the old fold map missed entirely —
  // now resolves like the rest
  ok('font: unknown chars pass through; Ć covered',
    glyphKey('☃') === '☃' && glyphKey('ć') === 'Ć' && glyphKey('Ć') === 'Ć');
}

// ---- public room directory: MQTT codec + listing helpers ---------------------
{
  // remaining-length VBI: 1-byte boundary cases and the 2-byte rollover
  ok('mqtt: vbiEncode boundaries',
    JSON.stringify(vbiEncode(0)) === '[0]' &&
    JSON.stringify(vbiEncode(127)) === '[127]' &&
    JSON.stringify(vbiEncode(128)) === '[128,1]' &&
    JSON.stringify(vbiEncode(16383)) === '[255,127]');

  // CONNECT: fixed header 0x10, "MQTT" proto name, level 4, keepalive 60
  const conn = encodeConnect('dmc-test');
  ok('mqtt: connect packet shape',
    conn[0] === 0x10 && conn.indexOf(0x4d) > 0 &&  // 'M' of "MQTT"
    Array.from(conn).includes(60));

  // PUBLISH: retained flag flips bit 0 of the fixed header; QoS 0 has no pid
  const pub = encodePublish(ROOMS_TOPIC + 'ABC123', '{"m":0,"p":1,"t":5}', true);
  ok('mqtt: publish retained bit',
    (pub[0] & 1) === 1 && (encodePublish('t', 'x', false)[0] & 1) === 0);
  const back = decode(pub);
  ok('mqtt: publish roundtrip',
    back.length === 1 && back[0].kind === 'publish' &&
    back[0].topic === ROOMS_TOPIC + 'ABC123' &&
    back[0].payload === '{"m":0,"p":1,"t":5}');

  // multi-byte remaining length (>125 bytes of body) must survive the VBI split
  const big = encodePublish(ROOMS_TOPIC + 'BIG', 'x'.repeat(200), true);
  const bigBack = decode(big);
  ok('mqtt: multi-byte remaining length',
    bigBack.length === 1 && bigBack[0].payload === 'x'.repeat(200));

  // concatenated packets in one WebSocket frame decode independently
  const joined = new Uint8Array([...encodePingReq(), ...encodeSubscribe(7, 'doomcraft/v1/rooms/+')]);
  const dec = decode(joined);
  ok('mqtt: concatenated packets',
    dec.length === 2 && dec[0].kind === 'pingresp' && dec[1].kind === 'other');

  // SUBSCRIBE fixed header (type 8, requested-QoS bit set)
  ok('mqtt: subscribe header', encodeSubscribe(1, 'doomcraft/v1/rooms/+')[0] === 0x82);

  // listing parse + freshness filter
  const now = 1_000_000;
  const fresh = { code: 'ABC123', mode: 1, players: 2, t: now - 100 };
  const stale = { code: 'OLD123', mode: 0, players: 1, t: now - FRESH_MS - 1 };
  ok('rooms: parseListing accepts valid heartbeat',
    JSON.stringify(parseListing(ROOMS_TOPIC + 'ABC123',
      '{"m":1,"p":2,"t":' + (now - 100) + '}')) === JSON.stringify(fresh));
  ok('rooms: parseListing rejects junk',
    parseListing(ROOMS_TOPIC + 'X', 'not json') === null &&
    parseListing('other/topic', '{}') === null &&
    parseListing(ROOMS_TOPIC + 'X', '') === null);
  ok('rooms: filterFresh drops stale heartbeats',
    JSON.stringify(filterFresh([fresh, stale], now)) === JSON.stringify([fresh]));
}

// ---- per-player avatar palette (hue from nickname) ---------------------------
{
  // stable + case-insensitive: the same name wears the same hue on every peer
  ok('avatar: hue is stable and case-insensitive',
    avatarHue('ŁÓDŹ') === avatarHue('łódź') && avatarHue('ŁÓDŹ') >= 0 && avatarHue('ŁÓDŹ') < 360);
  // distinct names spread across the wheel (fixed pair, deterministic hash)
  ok('avatar: different names get different hues',
    avatarHue('ALPHA') !== avatarHue('BETA'));
  // HUD packing: channels land where css() reads them (r in the low byte)
  const n = avatarNum('TEST');
  const rgb = { r: n & 255, g: (n >> 8) & 255, b: (n >> 16) & 255 };
  ok('avatar: roster tint packs rgb channels',
    rgb.r >= 0 && rgb.r <= 255 && rgb.g >= 0 && rgb.g <= 255 && rgb.b >= 0 && rgb.b <= 255 &&
    (rgb.r + rgb.g + rgb.b) > 0);
}

// ---- world themes: every identity regenerates a validated world -------------
{
  // regenerateWorld mutates the module world in place; run every identity
  // through the full invariant set (connectivity, walkable spawns, trunk
  // rings) and restore the shipped briar world afterwards.
  let bad = '';
  for (const id of THEME_IDS) {
    regenerateWorld(id);
    const issues = validateWorld();
    if (issues.length) bad += id + ':' + issues[0] + ' ';
  }
  regenerateWorld('briar');
  ok('themes: every identity regenerates a validated world', bad === '');
}

// ---- world themes: eight unique map identities -------------------------------
{
  ok('themes: every identity has a unique id',
    THEME_IDS.length === 9 && new Set(THEME_IDS).size === 9);
  let bad = '';
  for (const id of THEME_IDS) {
    const th = THEMES[id];
    if (th.id !== id) bad += id + ':id ';
    if (th.sky.length !== 5) bad += id + ':sky ';
    for (const rgb of [...th.sky, th.sun, th.fog, th.ground, th.wall,
      ...Object.values(th.veg), th.hazard.base, th.hazard.glow,
      th.hemi.sky, th.hemi.ground]) {
      if (rgb.length !== 3 || rgb.some(v => v < 0 || v > 255 || !Number.isFinite(v)))
        bad += id + ':rgb ';
    }
    if (!['rain', 'snow', 'embers', 'none'].includes(th.precip)) bad += id + ':precip ';
  }
  ok('themes: palettes are finite 0..255 RGB triples', bad === '');
  // campaign: every chapter carries its own identity, no two chapters share
  ok('themes: chapters map to distinct themes',
    CHAPTERS.length === 7 &&
    new Set(CHAPTERS.map(c => c.theme)).size === 7 &&
    CHAPTERS.every(c => THEME_IDS.includes(c.theme)));
  // briar is the shipped reference palette (suites/screenshots depend on it)
  ok('themes: briar keeps the original white-multiplier look',
    THEMES.briar.ground.every(v => v === 255) &&
    THEMES.briar.wall.every(v => v === 255) &&
    THEMES.briar.veg.canopy.every(v => v === 255) &&
    THEMES.briar.precip === 'rain');
  setThemeId('cosmic');
  ok('themes: setThemeId roundtrips', activeTheme().id === 'cosmic');
  setThemeId('briar');
}

// ---- pickup roll table (exported weights) ------------------------------------
{
  let dmCrystal = false, spCrystal = false, bad = false;
  for (let i = 0; i < 400; i++) {
    const t1 = rollPickupType(true), t2 = rollPickupType(false);
    if (t1 === 13) dmCrystal = true;
    if (t2 === 13) spCrystal = true;
    if (t1 < 1 || t1 > 14 || t2 < 1 || t2 > 14 ||
        (t1 | 0) !== t1 || (t2 | 0) !== t2) bad = true;
  }
  ok('pickups: rolls stay inside the pickup id range', !bad);
  ok('pickups: deathmatch never drops the crystal (PvP must always land)',
    !dmCrystal);
  ok('pickups: single-player crystal is rare but reachable', spCrystal);
}

// ---- bullet-ray impact queries (map.rayHit) ----------------------------------
{
  // connectivity proof: the generator must place every spawn/respawn/pickup
  // inside the world AND reachable from the start (flood fill). The module
  // already warns at load; this pins it as a hard failure instead.
  ok('map: generated world validates (all spawns reachable, none in lava)',
    validateWorld().length === 0);

  // the world is enclosed by walls: every ray from a validated walkable
  // anchor must land on something well inside the 120-unit search radius
  let allHit = true, matsOk = true;
  for (const [gx, gy] of RESPAWN_POINTS) {
    for (let k = 0; k < 8 && allHit; k++) {
      const a = k * Math.PI / 4;
      const h = rayHit(gx + 0.5, gy + 0.5, Math.cos(a), Math.sin(a), 120);
      if (!h) { allHit = false; break; }
      if (!(h.mat >= 0 && h.mat <= 7) || !Number.isFinite(h.x) || !Number.isFinite(h.y))
        matsOk = false;
    }
  }
  ok('map: every ray from a respawn anchor lands inside the world', allHit);
  ok('map: rayHit material codes and points stay sane', matsOk);
  // anchors are walkable with a 0.3 body radius, so a short ray cannot hit
  // anything: null = the shot would fly on (no impact FX)
  ok('map: rayHit returns null in clear space',
    rayHit(PLAYER_START.x, PLAYER_START.y, 1, 0, 0.2) === null);
  // aim at a known solid neighbour cell: the hit must land right at the
  // boundary (~0.5-0.8 out), proving the ray reads real geometry
  let aimOk = false;
  for (let gy = 1; gy < MAP_H - 1 && !aimOk; gy++) {
    for (let gx = 1; gx < MAP_W - 1 && !aimOk; gx++) {
      if (solidAt(gx + 1, gy) && !solidAt(gx, gy) && !solidAt(gx - 1, gy)) {
        const h = rayHit(gx + 0.5, gy + 0.5, 1, 0, 4);
        const d = h ? h.x - (gx + 0.5) : -1;
        aimOk = d >= 0.2 && d <= 1.6;
      }
    }
  }
  ok('map: rayHit lands on the adjacent solid cell', aimOk);
}

// ---- geometric sight: bark-circle trunks, not whole cells -------------------
{
  const trunk = PROPS.find(p => p.type === 0 || p.type === 1);
  ok('map: a trunk exists for the sight test', !!trunk);
  if (trunk) {
    const tx = Math.floor(trunk.x) + 0.5, ty = Math.floor(trunk.y) + 0.5;
    // both segments stay inside the trunk cell: grazing the bark circle must
    // be free (the eye sees past a thin trunk), through the centre blocked
    ok('map: sight grazes a trunk bark circle',
      sightFree(tx + TRUNK_R + 0.06, ty - 0.4, tx + TRUNK_R + 0.06, ty + 0.4));
    ok('map: sight through the trunk centre is blocked',
      !sightFree(tx, ty - 0.4, tx, ty + 0.4));
    // and the body test still collides with the bark circle up close, while
    // a body a step further out slides free — collision vs sight, on purpose
    ok('map: grazing body collides with bark, one step out slides free',
      !bodyFree(tx + TRUNK_R + 0.06, ty, 0.3) && bodyFree(tx + 0.62, ty, 0.3));
  }
}

// ---- gamification: XP curve, ranks, achievements, persistence ---------------
{
  const gs = globalThis as any;
  const prevLS = gs.localStorage;
  const store = new Map<string, string>();
  gs.localStorage = {
    getItem: (k: string) => store.has(k) ? store.get(k)! : null,
    setItem: (k: string, v: string) => { store.set(k, String(v)); },
    removeItem: (k: string) => { store.delete(k); },
    clear: () => { store.clear(); },
  };
  try {
    ok('progress: level 1 starts at 0/100',
      levelFromXp(0).level === 1 && levelFromXp(0).into === 0 && levelFromXp(0).need === 100);
    ok('progress: level thresholds ascend',
      levelNeed(1) < levelNeed(2) && levelNeed(5) > levelNeed(2));
    const cum = levelNeed(1) + levelNeed(2) + levelNeed(3) + levelNeed(4);
    const l5 = levelFromXp(cum);
    ok('progress: cumulative xp maps to the right level',
      l5.level === 5 && l5.into === 0);
    ok('progress: level caps at MAX_LEVEL', levelFromXp(1e9).level === MAX_LEVEL);
    ok('progress: negative xp floors to level 1', levelFromXp(-50).level === 1);

    const p = newProgress();
    ok('progress: addXp below the threshold returns null',
      addXp(p, 50) === null && p.xp === 50);
    ok('progress: addXp crossing a level returns the new level',
      addXp(p, 60) === 2 && p.xp === 110);
    ok('progress: rank bands map levels to keys',
      rankKey(1) === 'rank.recruit' && rankKey(3) === 'rank.gunner' &&
      rankKey(7) === 'rank.warden' && rankKey(20) === 'rank.legend');
    ok('progress: wave xp grows with the wave', xpWave(10) > xpWave(1) && xpWave(1) > 0);

    // achievements: first blood -> unlock -> no repeat; run-context gates
    const run = newRunContext();
    p.kills = 1; run.kills = 1;
    let pend = pendingAchievements(p, run);
    ok('progress: first blood unlocks on the first kill', pend.includes('first_blood'));
    unlockAchievements(p, pend);
    ok('progress: unlocked achievements never repeat',
      !pendingAchievements(p, run).includes('first_blood') && p.achievements.first_blood > 0);
    run.coins = 149;
    ok('progress: hoarder stays locked at 149 run coins',
      !pendingAchievements(p, run).includes('hoarder'));
    run.coins = 150;
    ok('progress: hoarder unlocks at 150 run coins',
      pendingAchievements(p, run).includes('hoarder'));
    p.kills = 250;
    ok('progress: exterminator tracks lifetime kills',
      pendingAchievements(p, run).includes('exterminator'));
    p.kills = 1000; p.bosses = 1; p.novas = 1; p.playtime = 3600; run.pickups = 75;
    const many = pendingAchievements(p, run);
    ok('progress: lifetime milestones all pending at once',
      ['fluffpocalypse', 'boss_slayer', 'nova_awake', 'time_veteran', 'collector']
        .every(id => many.includes(id)));

    // persistence: round-trip + sanitizing of a corrupt/hand-edited blob
    saveProgress(p);
    const rt = loadProgress();
    ok('progress: round-trips through storage',
      rt.xp === p.xp && rt.kills === p.kills && rt.achievements.first_blood === p.achievements.first_blood);
    store.set(PROGRESS_KEY,
      '{"xp":-5,"kills":"x","playtime":1e99,"bestWave":3.7,"achievements":{"fake":1,"first_blood":123,"boss_slayer":"no"}}');
    const clean = loadProgress();
    ok('progress: corrupt values sanitize safely',
      clean.xp === 0 && clean.kills === 0 && clean.bestWave === 3 &&
      clean.achievements.fake === undefined && clean.achievements.first_blood === 123 &&
      clean.achievements.boss_slayer === undefined);
    store.set(PROGRESS_KEY, '{bad json');
    ok('progress: corrupt json falls back to fresh progress',
      loadProgress().xp === 0 && Object.keys(loadProgress().achievements).length === 0);

    // weapon mastery: tier thresholds, damage multipliers, hit points
    ok('mastery: fresh progress has a zeroed 7-slot table',
      newProgress().mastery.length === 7 && newProgress().mastery.every(v => v === 0));
    ok('mastery: tier thresholds are exact and monotonic',
      masteryTier(0) === 0 && masteryTier(MASTERY_TIERS[1] - 1) === 0 &&
      masteryTier(MASTERY_TIERS[1]) === 1 && masteryTier(MASTERY_TIERS[2]) === 2 &&
      masteryTier(MASTERY_TIERS[3]) === 3 && masteryTier(1e9) === 3);
    ok('mastery: multiplier is +15% per tier, capped at III',
      masteryMul(0) === 1 && Math.abs(masteryMul(1) - 1.15) < 1e-9 &&
      Math.abs(masteryMul(3) - 1.45) < 1e-9 && masteryMul(9) === masteryMul(3));
    ok('mastery: hit points scale with damage, floor of 2',
      masteryHitPoints(25) === 5 && masteryHitPoints(12) === 2 &&
      masteryHitPoints(50) === 10 && masteryHitPoints(0) === 2);
    // persistence: mastery rides the save round-trip and sanitizes garbage
    p.mastery[2] = 250; p.mastery[5] = 700;
    saveProgress(p);
    const mrt = loadProgress();
    ok('mastery: points round-trip through storage',
      mrt.mastery[2] === 250 && mrt.mastery[5] === 700);
    store.set(PROGRESS_KEY,
      '{"mastery":["x",-5,1e9,null,250],"xp":1}');
    const mclean = loadProgress();
    ok('mastery: corrupt table sanitizes (zeros, clamps to cap)',
      mclean.mastery.length === 7 && mclean.mastery[0] === 0 &&
      mclean.mastery[1] === 0 && mclean.mastery[2] === MASTERY_MAX &&
      mclean.mastery[3] === 0 && mclean.mastery[4] === 250);
    store.clear();
  } finally {
    if (prevLS === undefined) delete gs.localStorage;
    else gs.localStorage = prevLS;
  }
}

if (failures > 0) {
  console.log(`\n${failures} UNIT CHECK(S) FAILED`);
  process.exitCode = 1;
} else {
  console.log('\nALL UNIT CHECKS PASSED');
}
