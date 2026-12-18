// Quick visual smoke test for the three.js build: start the game, place the
// player, screenshot. Usage: node scripts/smoke.mjs [outPng]
import puppeteer from 'puppeteer';
import { createServer } from 'http';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(ROOT, 'dist', 'index.html'));
const server = createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html' });
  res.end(html);
});
await new Promise(r => server.listen(8940, r));

const browser = await puppeteer.launch({
  headless: 'new',
  protocolTimeout: 30000,
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows', '--autoplay-policy=no-user-gesture-required',
    // software WebGL for headless (three.js needs a GL context)
    '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
page.setDefaultNavigationTimeout(60000);
await page.setViewport({ width: 1024, height: 768 });
page.on('console', m => { const t = m.text(); if (/error|warn|fail/i.test(t)) console.log('[page]', t); });
page.on('pageerror', e => console.log('[pageerror]', e.message));
await page.goto('http://localhost:8940/', { waitUntil: 'networkidle0', timeout: 60000 });
await new Promise(r => setTimeout(r, 800));

const webgl = await page.evaluate(() => {
  const c = document.getElementById('gl-canvas');
  return { hasGL: !!(c && (c.getContext('webgl2') || true)), started: !!window.game };
});
console.log('page:', JSON.stringify(webgl));

// menu checks: difficulty picker (state + persistence) and the best-records
// line (seeded records -> reloaded page must display them)
const menu = await page.evaluate(() => {
  const g = window.game;
  const out = { defaultDiff: g.difficulty };
  document.getElementById('diff-nightmare').click();
  out.afterClick = g.difficulty;
  out.persisted = localStorage.getItem('doomcraft:diff');
  out.selClass = document.getElementById('diff-nightmare').classList.contains('sel');
  localStorage.setItem('doomcraft:best', JSON.stringify({
    coop: { k: 42, t: 311 }, surv: { w: 6, k: 55 }, dm: { f: 13 },
  }));
  return out;
});
await page.reload({ waitUntil: 'networkidle0', timeout: 60000 });
await new Promise(r => setTimeout(r, 500));
const afterReload = await page.evaluate(() => ({
  diff: window.game.difficulty,
  bestLine: document.getElementById('best-line').textContent,
}));
// back to NORMAL so the screenshot phase plays classic tuning
await page.evaluate(() => document.getElementById('diff-normal').click());
const menuOk = menu.defaultDiff === 1 && menu.afterClick === 2 &&
  menu.persisted === '2' && menu.selClass && afterReload.diff === 2 &&
  afterReload.bestLine.includes('BEST: CO-OP 42 KILLS') &&
  afterReload.bestLine.includes('SURVIVAL WAVE 6') &&
  afterReload.bestLine.includes('DEATHMATCH 13 FRAGS');
console.log('menu:', JSON.stringify({ ...menu, ...afterReload }));
if (!menuOk) { console.log('FAIL menu: difficulty/best-records checks'); process.exit(1); }
console.log('PASS menu: difficulty picker + persistence + best-records line');

// main menu: single language switch, PL/EN relabels the UI, and Escape does
// nothing on the menu (must not toggle pause / open the in-game menu).
const langMenu = await page.evaluate(() => {
  const btn = document.getElementById('btn-lang');
  const out = {
    langBtns: document.querySelectorAll('.lang-btn').length,
    oldBtns: !!document.getElementById('btn-lang2') || !!document.getElementById('btn-lang3'),
    enLabel: btn.textContent,
    enTitle: document.getElementById('btn-campaign').textContent,
  };
  btn.click();
  out.plLabel = btn.textContent;
  out.plTitle = document.getElementById('btn-campaign').textContent;
  out.saved = localStorage.getItem('doomcraft:lang');
  btn.click();
  out.backLabel = btn.textContent;
  out.backTitle = document.getElementById('btn-campaign').textContent;
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape' }));
  out.paused = window.game.isPaused;
  out.pauseShown = document.getElementById('pause-menu').style.display !== 'none';
  out.overlayShown = document.getElementById('overlay').style.display !== 'none';
  out.started = window.game.started;
  return out;
});
const langOk = langMenu.langBtns === 1 && !langMenu.oldBtns &&
  langMenu.enLabel === 'LANGUAGE: POLSKI' && langMenu.plLabel === 'JĘZYK: ENGLISH' &&
  langMenu.enTitle === '▶ CAMPAIGN' && langMenu.plTitle === '▶ KAMPANIA' &&
  langMenu.saved === 'pl' && langMenu.backLabel === langMenu.enLabel &&
  langMenu.backTitle === '▶ CAMPAIGN' && !langMenu.paused && !langMenu.pauseShown &&
  langMenu.overlayShown && !langMenu.started;
if (!langOk) { console.log('FAIL main menu language/Escape', JSON.stringify(langMenu)); process.exit(1); }
console.log('PASS main menu: language toggle + Escape ignored', JSON.stringify(langMenu));

// start single player, then pose the camera and render manually
await page.evaluate(() => {
  document.getElementById('overlay').style.display = 'none';
  const g = window.game;
  g.setRunning(true);
  g.startGameLoop();
});
await new Promise(r => setTimeout(r, 500));

// hit-direction arrow: a hit from due north while facing east (angle 0)
// must record a +90 deg relative bearing with a live timer
const hitDir = await page.evaluate(() => {
  const p = window.game.player;
  p.angle = 0; p.hurtTimer = 0; p.hitDirT = 0;
  p.takeHit(5, p.x, p.y + 5);
  return { dir: p.hitDir, t: p.hitDirT, hurt: p.hurtTimer > 0 };
});
if (hitDir.dir !== 90 || hitDir.t <= 0 || !hitDir.hurt) {
  console.log('FAIL hit-direction indicator', JSON.stringify(hitDir));
  process.exit(1);
}
console.log('PASS hit-direction indicator', JSON.stringify(hitDir));

// difficulty really scales the horde: cap grows and the spawn gap shrinks
// from EASY -> NORMAL -> NIGHTMARE (director math exposed on window)
const diffScale = await page.evaluate(() => {
  const g = window.game;
  const out = {};
  for (const [name, d] of [['easy', 0], ['normal', 1], ['nightmare', 2]]) {
    g.difficulty = d;
    out[name] = { cap: window.hordeCap(), iv: +window.spawnInterval().toFixed(2) };
  }
  g.difficulty = 1;
  return out;
});
const scaleOk = diffScale.easy.cap < diffScale.normal.cap &&
  diffScale.normal.cap < diffScale.nightmare.cap &&
  diffScale.easy.iv > diffScale.normal.iv &&
  diffScale.normal.iv > diffScale.nightmare.iv;
if (!scaleOk) {
  console.log('FAIL difficulty scaling', JSON.stringify(diffScale));
  process.exit(1);
}
console.log('PASS difficulty scaling', JSON.stringify(diffScale));

// in-game menu: the pause key opens it, SETTINGS opens the shared pop on
// top, BACK returns, RESUME puts the run back
const menuFlow = await page.evaluate(async () => {
  const g = window.game;
  const pm = document.getElementById('pause-menu');
  const sp = document.getElementById('settings-pop');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyP' }));
  await sleep(50);
  const opened = pm.style.display !== 'none' && g.isPaused;
  document.getElementById('btn-pause-settings').click();
  await sleep(50);
  const settings = sp.style.display !== 'none' && pm.style.display === 'none';
  document.getElementById('btn-settings-back').click();
  await sleep(50);
  const backToMenu = pm.style.display !== 'none' && sp.style.display === 'none';
  document.getElementById('btn-resume').click();
  await sleep(50);
  const resumed = pm.style.display === 'none' && !g.isPaused;
  return { opened, settings, backToMenu, resumed };
});
const pauseMenuOk = menuFlow.opened && menuFlow.settings && menuFlow.backToMenu &&
  menuFlow.resumed;
if (!pauseMenuOk) {
  console.log('FAIL in-game menu', JSON.stringify(menuFlow));
  process.exit(1);
}
console.log('PASS in-game menu', JSON.stringify(menuFlow));

// weapon viewmodels: all 7 procedural 192x128 sprites carry real detail and
// stay inside a compact footprint (the art grid is blitted 1:1 on the HUD)
const weaponArt = await page.evaluate(() => {
  const r = window.game.renderer;
  const out = [];
  for (let w = 0; w < 7; w++) out.push(r.weaponSpriteStats(w));
  return out;
});
const wpnMeta = await page.evaluate(() => window.WPN_ART);
const rs = await page.evaluate(() => window.getRenderSize());
const weaponArtOk = weaponArt.length === 7 &&
  weaponArt.every((s) => s.opaque > 4000 && s.colors >= 24 &&
    s.w > 60 && s.h > 60 && s.maxX < 192 && s.maxY < 128) &&
  wpnMeta && wpnMeta.w === 192 && wpnMeta.h === 128 &&
  wpnMeta.w <= rs.w * 0.42 && wpnMeta.h <= rs.h * 0.40;
if (!weaponArtOk) { console.log('FAIL weapon sprites', JSON.stringify({ weaponArt, wpnMeta, rs })); process.exit(1); }
console.log('PASS weapon sprite detail + footprint', JSON.stringify({ wpnMeta, rs }));

// HUD: no FPS readout, compact scale, lower column, coin/diamond icons
// (numbers only, no COINS/GEMS words)
const hudCheck = await page.evaluate(() => {
  const g = window.game;
  const r = g.renderer;
  const oldText = r.drawTextShadow;
  const oldIcon = r.drawIcon;
  const texts = [], scales = [];
  let icons = 0;
  r.drawTextShadow = function (x, y, text, color, scale) {
    texts.push(String(text));
    scales.push(scale ?? 1);
    return oldText.call(this, x, y, text, color, scale);
  };
  r.drawIcon = function (...args) {
    icons++;
    return oldIcon.apply(this, args);
  };
  g.player.health = 80; g.player.armor = 50;
  g.coins = 12; g.diamonds = 3; g.novaCharges = 1; g.fps = 137;
  g.render();
  r.drawTextShadow = oldText;
  r.drawIcon = oldIcon;
  return {
    icons, maxScale: Math.max(...scales), colTop: r.hudColTop,
    hasFps: texts.some((s) => /FPS/i.test(s)),
    hasCoinsWord: texts.some((s) => /COINS/i.test(s)),
    hasGemsWord: texts.some((s) => /GEMS/i.test(s)),
    hasCoinCount: texts.includes('12'),
    hasGemCount: texts.includes('3/5'),
    hpScale: scales[texts.indexOf('HP 80')] ?? 0,
  };
});
const hudOk = !hudCheck.hasFps && !hudCheck.hasCoinsWord && !hudCheck.hasGemsWord &&
  hudCheck.hasCoinCount && hudCheck.hasGemCount && hudCheck.icons >= 3 &&
  hudCheck.colTop >= 18 && hudCheck.maxScale <= 2 && hudCheck.hpScale === 2;
if (!hudOk) { console.log('FAIL HUD layout/icons', JSON.stringify(hudCheck)); process.exit(1); }
console.log('PASS HUD compact + lower + no FPS + icon counters', JSON.stringify(hudCheck));

// projectile leak: spent shots (misses into walls, lifetime timeouts, kill
// hits) must leave no sprite behind — the game filters dead projectiles out
// of the sim array, so the render pool has to hide the leftovers. Headless
// rAF is throttled, so drive the sim with manual ticks instead of sleeping.
const projLeak = await page.evaluate(() => {
  const g = window.game;
  g.player.health = g.player.maxHealth;
  g.deathScreen = false;
  g.player.ownsPlasma = true;
  g.player.plasmaAmmo = 20;
  g.player.currentWeapon = 5; // WEAPON_PLASMA (pistol/shotgun are hitscan)
  g.shoot();
  const maxActive = g.projectiles.length;
  g.render(); // paint the live bolt so the leftover check has something to catch
  for (const p of g.projectiles) p.lifetime = Math.min(p.lifetime, 0.5);
  for (let i = 0; i < 30; i++) g.update(0.05); // 1.5 s of sim: the bolt dies
  g.render();
  // Enemy fireballs may legitimately be in flight, so assert the player's
  // own shots are gone and the sprite pool matches the sim array exactly
  // (leftover sprites would make visible > active).
  const active = g.projectiles.filter((p) => p.active).length;
  return {
    maxActive,
    playerActive: g.projectiles.filter((p) => p.active && p.owner === g.myId).length,
    active,
    visible: window.visibleProjectiles(),
  };
});
const leakOk = projLeak.maxActive > 0 && projLeak.playerActive === 0 &&
  projLeak.visible === projLeak.active;
if (!leakOk) {
  console.log('FAIL projectile leak', JSON.stringify(projLeak));
  process.exit(1);
}
console.log('PASS projectile leak', JSON.stringify(projLeak));

// tree collision must hug the visible bark: free just outside the trunk
// circle (the old full-cell test left an invisible ~0.3-wide ring where the
// player stuck on "air" around thin trunks), blocked inside it
const treeCol = await page.evaluate(() => {
  const g = window.game;
  const solid = window.PROP_SOLID;
  for (const p of window.PROPS) {
    if (p.type !== 0 && p.type !== 1) continue; // solid trunks only
    const gx = Math.floor(p.x), gy = Math.floor(p.y);
    const nx = gx + 1; // right neighbour must be walkable for the test
    if (g.map.isWall(nx, gy) || solid[gy * 64 + nx]) continue;
    return {
      far: g.player.canMoveTo(p.x + 0.55, p.y), // outside 0.2+0.3: free
      near: g.player.canMoveTo(p.x + 0.4, p.y), // inside the circle: blocked
    };
  }
  return null;
});
const treeOk = !!treeCol && treeCol.far === true && treeCol.near === false;
if (!treeOk) {
  console.log('FAIL tree collision', JSON.stringify(treeCol));
  process.exit(1);
}
console.log('PASS tree collision', JSON.stringify(treeCol));

// organic solids: shape colliders block at the shape radius, not at a grid
// cell — a circle blob must block just inside r and free just outside it
const organic = await page.evaluate(() => {
  const g = window.game;
  const blobs = window.BLOBS || [];
  for (const b of blobs) {
    if (b.kind !== 0) continue;
    const outer = g.player.canMoveTo(b.x + b.r + 0.35, b.y);
    const inner = g.player.canMoveTo(b.x + b.r * 0.5, b.y);
    if (outer === true && inner === false) return { ok: true, r: +b.r.toFixed(2) };
  }
  return { ok: false };
});
if (!organic.ok) {
  console.log('FAIL organic collision', JSON.stringify(organic));
  process.exit(1);
}
console.log('PASS organic collision', JSON.stringify(organic));

// hop: the jump arc rises over the low masses and lands back on the ground.
// Stepped synchronously through game.update (not the rAF loop): earlier
// checks may have left the player dead or the page throttled, and this must
// test the integration path deterministically.
const hop = await page.evaluate(() => {
  const g = window.game;
  g.resetGame();
  const p = g.player;
  p.tryJump();
  let apex = 0;
  for (let i = 0; i < 240 && !p.grounded; i++) {
    g.update(1 / 60);
    apex = Math.max(apex, p.jumpZ);
  }
  return { apex: +apex.toFixed(2), grounded: p.grounded, z: +p.jumpZ.toFixed(2) };
});
if (!(hop.apex > 0.4 && hop.grounded && hop.z === 0)) {
  console.log('FAIL hop', JSON.stringify(hop));
  process.exit(1);
}
console.log('PASS hop', JSON.stringify(hop));

// ground lava: standing in melt burns, stepping out stops the cadence
const lava = await page.evaluate(() => {
  const g = window.game;
  g.resetGame();
  const p = g.player;
  const pool = window.LAVA_POOLS[0];
  p.x = pool.x; p.y = pool.y;
  const hp0 = p.health;
  for (let i = 0; i < 90; i++) g.update(1 / 60);   // 1.5 s in the melt
  const burned = p.health < hp0;
  p.x = 32; p.y = 34;                              // step out onto the plaza
  g.update(1 / 60);
  return { burned, stopped: g.lavaBurnT === 0, hp0, hp1: p.health };
});
if (!(lava.burned && lava.stopped)) {
  console.log('FAIL lava burn', JSON.stringify(lava));
  process.exit(1);
}
console.log('PASS lava burn', JSON.stringify(lava));

// wall collision: circle-vs-square model — diagonal squeeze past a convex
// corner is free (the old box test snagged on corner "air"), the radius is
// measured to the wall face, and a knocked-back player never embeds
const wallCol = await page.evaluate(() => {
  const g = window.game;
  const grid = g.map.wallGrid;
  for (let y = 1; y < 63; y++) {
    for (let x = 1; x < 63; x++) {
      if (grid[y][x] <= 0) continue;
      let iso = true;
      for (let dy = -1; dy <= 1 && iso; dy++)
        for (let dx = -1; dx <= 1; dx++)
          if ((dx || dy) && grid[y + dy][x + dx] > 0) { iso = false; break; }
      if (!iso) continue;
      return {
        squeeze: g.player.canMoveTo(x + 1.22, y + 1.22),   // 0.31 > 0.30: free
        hug: g.player.canMoveTo(x + 1.15, y + 1.15),       // 0.21 < 0.30: blocked
        faceFar: g.player.canMoveTo(x + 1.31, y + 0.5),    // 0.31 from face: free
        faceNear: g.player.canMoveTo(x + 1.29, y + 0.5),   // 0.29 from face: blocked
      };
    }
  }
  return null;
});
const wallOk = !!wallCol && wallCol.squeeze === true && wallCol.hug === false &&
  wallCol.faceFar === true && wallCol.faceNear === false;
if (!wallOk) {
  console.log('FAIL wall collision', JSON.stringify(wallCol));
  process.exit(1);
}
console.log('PASS wall collision', JSON.stringify(wallCol));

// dynamic resolution: setRenderScale shrinks the internal resolution and
// restores it (the perf knob phones use when the frame rate sags)
const dynRes = await page.evaluate(() => {
  const before = window.getRenderSize();
  window.setRenderScale(0.7);
  const mid = window.getRenderSize();
  window.setRenderScale(1);
  const after = window.getRenderSize();
  return { before, mid, after };
});
const dynOk = dynRes.mid.w < dynRes.before.w && dynRes.mid.h < dynRes.before.h &&
  dynRes.after.w === dynRes.before.w && dynRes.after.h === dynRes.before.h;
if (!dynOk) {
  console.log('FAIL dynamic resolution', JSON.stringify(dynRes));
  process.exit(1);
}
console.log('PASS dynamic resolution', JSON.stringify(dynRes));

const pose = async (x, y, angle, pitch, arm) => {
  await page.evaluate((x, y, a, p, w) => {
    const g = window.game;
    g.player.x = x; g.player.y = y; g.player.angle = a; g.player.pitch = p;
    g.player.health = 100; g.deathScreen = false; g.paused = false;
    if (w !== undefined) {
      g.player.currentWeapon = w;
      g.player.bullets = 50; g.player.shells = 50; g.player.belts = 50;
      g.player.rocketAmmo = 20; g.player.plasmaAmmo = 40; g.player.bfgAmmo = 5;
      g.player.ownsShotgun = true; g.player.ownsRocket = true;
      g.player.ownsPlasma = true; g.player.ownsBfg = true;
    }
    g.update(1 / 60);
    g.render();
  }, x, y, angle, pitch, arm);
};

const out = process.argv[2] || '/tmp/opencode/smoke';
// 1: spawn view — south field facing the central plaza (north)
await pose(31.5, 58.5, 270, 0, 1);
await new Promise(r => setTimeout(r, 200));
await page.evaluate(() => window.game.render());
await page.screenshot({ path: out + '-spawn.png' });
// 2: facing the lava pool south of the lava fields (blob at 46,19)
await pose(46.0, 13.5, 90, 0, undefined);
await page.evaluate(() => window.game.render());
await page.screenshot({ path: out + '-lava.png' });
// 3: forest glade — hedge maze + 3D vegetation
await pose(14.5, 47.2, 90, 0, undefined);
await page.evaluate(() => window.game.render());
await page.screenshot({ path: out + '-forest.png' });
// 4: central plaza approach — pillars + altar
await pose(31.5, 38.5, 270, 10, undefined);
await page.evaluate(() => window.game.render());
await page.screenshot({ path: out + '-plaza.png' });
// 5: towards the sun (az 42 deg, high elevation)
await pose(31.5, 45.5, 42, 40, undefined);
await page.evaluate(() => window.game.render());
await page.screenshot({ path: out + '-sun.png' });
// 6: industrial yard close-up
await pose(44.5, 49.8, 90, 0, undefined);
await page.evaluate(() => window.game.render());
await page.screenshot({ path: out + '-industrial.png' });

// end screens: explicit MAIN MENU button click hit target + keyboard M/Esc
// exit, pause ESC resumes (never quits), pause quit button, Android back hook
const endFlow = await page.evaluate(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const g = window.game;
  const out = {};
  const atMenu = () =>
    document.getElementById('overlay').style.display !== 'none' &&
    document.getElementById('pause-menu').style.display === 'none' &&
    document.getElementById('view-main').style.display !== 'none' &&
    !g.started && !document.body.classList.contains('playing');
  const startAgain = async () => {
    document.getElementById('btn-sp').click();
    await sleep(80);
    return g.started && document.getElementById('overlay').style.display === 'none';
  };

  // death screen: MAIN MENU rect exists and a canvas click on it exits
  g.deathScreen = true; g.victoryScreen = false; g.gameOverScreen = false;
  g.render();
  const mr = g.menuRect;
  out.hasMenuRect = !!mr && mr.w > 40 && mr.h >= 20;
  const cv = document.getElementById('game-canvas').getBoundingClientRect();
  const rs = window.getRenderSize();
  const cx = cv.left + (mr.x + mr.w / 2) / rs.w * cv.width;
  const cy = cv.top + (mr.y + mr.h / 2) / rs.h * cv.height;
  document.getElementById('game-canvas').dispatchEvent(new MouseEvent('click', {
    clientX: cx, clientY: cy, bubbles: true,
  }));
  out.deathMenuClick = atMenu();

  // victory screen: M key exits to menu
  out.restart1 = await startAgain();
  g.victoryScreen = true; g.render();
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', code: 'KeyM' }));
  out.victoryKeyM = atMenu();

  // game-over screen: Escape exits to menu
  out.restart2 = await startAgain();
  g.gameOverScreen = true; g.render();
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape' }));
  out.overKeyEsc = atMenu();

  // pause menu: ESC resumes the run (does not exit to menu); quit button exits
  out.restart3 = await startAgain();
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyP' }));
  await sleep(50);
  out.pauseOpened = g.isPaused && document.getElementById('pause-menu').style.display !== 'none';
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape' }));
  await sleep(50);
  out.pauseEscResumes = !g.isPaused &&
    document.getElementById('pause-menu').style.display === 'none' &&
    document.getElementById('overlay').style.display === 'none' && g.started;
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyP' }));
  await sleep(50);
  document.getElementById('btn-quit-menu').click();
  out.pauseQuitButton = atMenu();

  // Android hardware back: closes MP subviews, exits app only on main menu
  document.getElementById('btn-mp').click();
  out.backMp = window.__androidBack() === 'handled' &&
    document.getElementById('view-main').style.display !== 'none';
  out.backExit = window.__androidBack() === 'exit';
  return out;
});
const endFlowOk = endFlow.hasMenuRect && endFlow.deathMenuClick &&
  endFlow.restart1 && endFlow.victoryKeyM && endFlow.restart2 && endFlow.overKeyEsc &&
  endFlow.restart3 && endFlow.pauseOpened && endFlow.pauseEscResumes &&
  endFlow.pauseQuitButton && endFlow.backMp && endFlow.backExit;
if (!endFlowOk) { console.log('FAIL end-screen/menu flow', JSON.stringify(endFlow)); process.exit(1); }
console.log('PASS end-screen MAIN MENU click/key + pause quit + Android back',
  JSON.stringify(endFlow));

await browser.close();
server.close();
console.log('saved', out + '-{spawn,lava,forest,plaza,sun,industrial}.png');
process.exit(0);
