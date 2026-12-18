// Mobile viewport e2e (HANDOFF #19): phone emulation, portrait AND landscape.
// Verifies the aspect fix (setRenderAspect follows the stage shape — no
// letterbox, no stretch), the touch layer (floating joystick moves the
// player, drag-look turns, FIRE button shoots), that the in-game menu fits
// the landscape viewport, and that nothing crashes across the rotation. Usage:
//   cd web && npm run build && node scripts/mobile-test.mjs
import puppeteer from 'puppeteer';
import { createServer } from 'http';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const PORT = 8935;
const PORTRAIT = { width: 390, height: 844 };
const LANDSCAPE = { width: 844, height: 390 };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  (' + extra + ')' : ''}`);
  if (!ok) failures++;
};
const t0 = Date.now();
const step = (m) => console.log(`+${((Date.now() - t0) / 1000).toFixed(1)}s  ${m}`);

async function main() {
  let html;
  try {
    html = readFileSync(join(DIST, 'index.html'));
  } catch {
    console.error('dist/index.html missing — run `npm run build` first');
    process.exit(1);
  }
  const server = createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(html);
  });
  await new Promise((r) => server.listen(PORT, r));
  console.log(`Serving single-file build on http://localhost:${PORT}/`);

  const browser = await puppeteer.launch({
    headless: 'new',
    protocolTimeout: 60000,
    args: [
      '--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage',
      '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
      '--autoplay-policy=no-user-gesture-required',
      '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    ],
  });

  try {
    const page = await browser.newPage();
    page.setDefaultNavigationTimeout(60000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));

    // Phones report a coarse pointer; emulate it BEFORE the app scripts run
    // (isTouchDevice() gates the whole touch layer).
    await page.evaluateOnNewDocument(() => {
      const orig = window.matchMedia.bind(window);
      window.matchMedia = (q) => (/pointer:\s*coarse/.test(q)
        ? { matches: true, media: q, onchange: null,
            addListener() {}, removeListener() {},
            addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false }
        : orig(q));
    });
    await page.setViewport({ ...PORTRAIT, isMobile: true, hasTouch: true });
    await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0', timeout: 60000 });
    await sleep(600);

    // ---- touch layer is active ----
    const touchOn = await page.evaluate(() => ({
      bodyClass: document.body.classList.contains('touch'),
      touchDevice: window.game.touchDevice === true,
    }));
    check('body.touch + game.touchDevice', touchOn.bodyClass && touchOn.touchDevice);

    // ---- real tap on SINGLE PLAYER starts the run ----
    step('tapping START');
    const box = await page.$eval('#btn-sp', (el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
    await page.touchscreen.tap(box.x, box.y);
    await page.waitForFunction(() => window.game.started, { timeout: 15000, polling: 200 });
    check('START tap starts the game', true);
    await sleep(800);

    const uiVisible = await page.evaluate(() => {
      const ui = document.getElementById('touch-ui');
      return {
        ui: getComputedStyle(ui).display !== 'none',
      };
    });
    check('touch-ui visible while playing', uiVisible.ui);

    // HUD-vs-controls overlap: the ammo plate (render space, remembered by
    // the renderer) must not intersect any touch button rect
    const hudOverlap = () => page.evaluate(() => {
      const cv = document.getElementById('game-canvas').getBoundingClientRect();
      const rs = window.getRenderSize();
      const r = window.getHudAmmoRect();
      const sx = cv.width / rs.w, sy = cv.height / rs.h;
      const plate = { x: cv.x + r.x * sx, y: cv.y + r.y * sy,
                      w: r.w * sx, h: r.h * sy };
      const hits = {};
      for (const id of ['btn-fire', 'btn-weapon', 'btn-menu']) {
        const b = document.getElementById(id).getBoundingClientRect();
        hits[id] = !(b.right <= plate.x || b.left >= plate.x + plate.w ||
                     b.bottom <= plate.y || b.top >= plate.y + plate.h);
      }
      return hits;
    });
    let ov = await hudOverlap();
    check('ammo plate clear of touch buttons (portrait)',
      !ov['btn-fire'] && !ov['btn-weapon'] && !ov['btn-menu'], JSON.stringify(ov));

    // HUD stack: on portrait the compact left column starts below the story
    // plates and ends above the bottom ammo plate (no overlap / no FPS).
    const portraitHud = await page.evaluate(() => {
      const g = window.game, r = g.renderer;
      const prev = { active: g.story.active, phase: g.story.phase, chapter: g.story.chapter };
      g.story.active = true; g.story.phase = 'intro'; g.story.chapter = 0;
      g.player.health = 88;
      g.render();
      const out = {
        storyBottom: r.storyBottom, colTop: r.hudColTop, colBottom: r.hudColBottom,
        ammoY: r.lastAmmoRect.y, renderW: window.getRenderSize().w,
      };
      g.story.active = prev.active; g.story.phase = prev.phase; g.story.chapter = prev.chapter;
      g.render();
      return out;
    });
    check('portrait HUD column sits below story plates, above ammo plate',
      portraitHud.renderW < 480 && portraitHud.colTop > portraitHud.storyBottom &&
      portraitHud.colBottom < portraitHud.ammoY, JSON.stringify(portraitHud));

    // ---- aspect fix: internal resolution follows the stage shape ----
    const aspectOk = async (vw, vh, label) => {
      const s = await page.evaluate(() => window.getRenderSize());
      const want = vw / vh, got = s.w / s.h;
      check(`render aspect matches ${label}`,
        Math.abs(got - want) / want < 0.03,
        `${s.w}x${s.h} (got ${got.toFixed(3)} vs ${want.toFixed(3)})`);
    };
    await aspectOk(PORTRAIT.width, PORTRAIT.height, 'portrait');

    // Headless RAF is throttled for non-focused pages (same quirk mp-test
    // documents): freeze the loop and drive update() manually so touch input
    // is consumed deterministically.
    await page.evaluate(() => {
      const g = window.game;
      g.started = false;
      g.paused = false;
      window.addEventListener('blur', () => { g.paused = false; });
      document.addEventListener('visibilitychange', () => { if (document.hidden) g.paused = false; });
    });
    const tick = async (n) => {
      for (let i = 0; i < n; i++) await page.evaluate(() => window.game.update(1 / 60));
    };

    // ---- FIRE button shoots ----
    const fired0 = await page.evaluate(() => window.game.player.shotsFired);
    const fb = await page.$eval('#btn-fire', (el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
    await page.touchscreen.touchStart(fb.x, fb.y);
    await tick(12);
    await page.touchscreen.touchEnd();
    const fired1 = await page.evaluate(() => window.game.player.shotsFired);
    check('FIRE button shoots', fired1 > fired0, `${fired0} -> ${fired1}`);

    // ---- floating joystick moves the player ----
    const p0 = await page.evaluate(() => ({ x: window.game.player.x, y: window.game.player.y }));
    await page.touchscreen.touchStart(70, 650);       // left 45% zone anchors the joy
    await page.touchscreen.touchMove(70, 590);        // push up = forward
    await tick(36);                                   // 0.6 s of game time
    await page.touchscreen.touchEnd();
    const p1 = await page.evaluate(() => ({ x: window.game.player.x, y: window.game.player.y }));
    const moved = Math.hypot(p1.x - p0.x, p1.y - p0.y);
    check('joystick drag moves the player', moved > 0.3, `moved ${moved.toFixed(2)}`);

    // ---- right-side drag turns the view ----
    const a0 = await page.evaluate(() => window.game.player.angle);
    await page.touchscreen.touchStart(300, 400);
    await page.touchscreen.touchMove(220, 400);
    await tick(6);
    await page.touchscreen.touchEnd();
    const a1 = await page.evaluate(() => window.game.player.angle);
    check('look drag turns the view', Math.abs(a1 - a0) > 0.5,
      `${a0.toFixed(1)} -> ${a1.toFixed(1)}`);

    // ---- rotate to landscape ----
    step('rotating to landscape');
    await page.setViewport({ ...LANDSCAPE, isMobile: true, hasTouch: true });
    // Headless viewport emulation reflows the layout but does not always
    // deliver the resize event; a real rotation always fires one (plus
    // orientationchange), so dispatching it here mirrors reality.
    await page.evaluate(() => window.dispatchEvent(new Event('resize')));
    await sleep(300);
    await aspectOk(LANDSCAPE.width, LANDSCAPE.height, 'landscape');
    // The in-game menu must fit on screen in landscape (short viewport):
    // open it, measure the panel and the settings pop, then resume the run
    const menuFits = await page.evaluate(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const g = window.game;
      g.started = true; // pause menu only opens for a live run
      g.togglePause();
      await sleep(120);
      const pm = document.querySelector('#pause-menu > .menu').getBoundingClientRect();
      const vh = window.innerHeight, vw = window.innerWidth;
      const pauseOk = pm.top >= -1 && pm.bottom <= vh + 1 &&
        pm.left >= -1 && pm.right <= vw + 1;
      document.getElementById('btn-pause-settings').click();
      await sleep(120);
      const sp = document.querySelector('#settings-pop > .menu').getBoundingClientRect();
      const settingsOk = sp.top >= -1 && sp.bottom <= vh + 1 &&
        sp.left >= -1 && sp.right <= vw + 1;
      document.getElementById('btn-settings-back').click();
      g.togglePause();
      await sleep(80);
      const paused = g.isPaused;
      g.started = false; // keep driving the rest of the test manually
      return { pauseOk, settingsOk, paused };
    });
    check('in-game menu fits landscape viewport',
      menuFits.pauseOk && menuFits.settingsOk, JSON.stringify(menuFits));
    check('menu resumes the run', !menuFits.paused);
    // Touch-handler regression (the window touchstart used to hijack
    // menu-button taps on end screens into screenTap/restart): dispatch
    // real TouchEvents at handler level — headless click synthesis for
    // touchscreen.tap is flaky under swiftshader load.
    const dispatchTouch = (x, y) => page.evaluate((x, y) => {
      const el = document.elementFromPoint(x, y) || document.body;
      const t = new Touch({ identifier: 99, target: el, clientX: x, clientY: y });
      el.dispatchEvent(new TouchEvent('touchstart', {
        changedTouches: [t], touches: [t], targetTouches: [t],
        bubbles: true, cancelable: true,
      }));
    }, x, y);
    // 1) on the death screen with the menu open, a tap on RESUME must NOT
    //    be hijacked into screenTap (the run stays dead, menu stays open)
    await page.evaluate(() => {
      window.game.resetGame();
      window.game.started = true; // a live run can open the pause menu
      window.game.deathScreen = true;
      window.game.togglePause();
    });
    await sleep(120);
    const rb = await page.$eval('#btn-resume', (el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
    await dispatchTouch(rb.x, rb.y);
    await sleep(120);
    const hijack = await page.evaluate(() => ({
      death: window.game.deathScreen,
      paused: window.game.isPaused,
      menu: document.getElementById('pause-menu').style.display,
    }));
    check('menu-button tap is not hijacked on end screens',
      hijack.death === true && hijack.paused === true && hijack.menu === 'flex',
      JSON.stringify(hijack));
    // 2) with the menu closed, a tap anywhere restarts the run
    await page.evaluate(() => window.game.togglePause());
    await sleep(120);
    await dispatchTouch(LANDSCAPE.width / 2, LANDSCAPE.height / 2);
    await sleep(120);
    const afterTap = await page.evaluate(() => {
      const dead = window.game.deathScreen;
      window.game.started = false; // back to manual ticking for the checks below
      return dead;
    });
    check('end-screen tap restarts', afterTap === false);
    await page.evaluate(() => window.game.render()); // refresh HUD rects for the new aspect
    ov = await hudOverlap();
    check('ammo plate clear of touch buttons (landscape)',
      !ov['btn-fire'] && !ov['btn-weapon'] && !ov['btn-menu'], JSON.stringify(ov));
    // the sim we drive manually must still tick cleanly after the rotation
    const gt0 = await page.evaluate(() => window.game.gameTime);
    await tick(10);
    const stillRunning = await page.evaluate((t0) => {
      const p = window.game.player;
      return !window.game.paused && window.game.gameTime > t0
        && Number.isFinite(p.x) && Number.isFinite(p.y);
    }, gt0);
    check('game keeps ticking after rotation', stillRunning);

    // Nova button lifecycle: hidden until a charge is earned, tap consumes it;
    // crystal invulnerability blocks damage and ends with the timer
    const nova = await page.evaluate(() => {
      const g = window.game;
      const btn = document.getElementById('btn-nova');
      const hidden = getComputedStyle(btn).display === 'none';
      g.novaCharges = 1;
      g.update(1 / 60); // update() toggles the body.has-nova class
      const shown = getComputedStyle(btn).display !== 'none';
      btn.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true }));
      return { hidden, shown, chargesAfter: g.novaCharges };
    });
    check('nova button hidden without charges', nova.hidden);
    check('nova button appears with a charge', nova.shown, JSON.stringify(nova));
    check('nova tap consumes the charge', nova.chargesAfter === 0, JSON.stringify(nova));
    const inv = await page.evaluate(() => {
      const g = window.game;
      g.player.health = 50; g.invulnTimer = 5;
      g.damagePlayer(30);
      const hp = g.player.health;
      g.invulnTimer = 0; g.damagePlayer(30);
      return { hp, hp2: g.player.health };
    });
    check('crystal invulnerability blocks damage', inv.hp === 50, JSON.stringify(inv));
    check('damage lands once invulnerability ends', inv.hp2 === 20, JSON.stringify(inv));

    // end-screen MAIN MENU tap target (converted from render space to CSS px)
    await page.evaluate(() => {
      const g = window.game;
      g.resetGame();
      g.started = true;
      g.deathScreen = true;
      g.render();
    });
    const menuTap = await page.evaluate(() => {
      const g = window.game;
      const mr = g.menuRect;
      const cv = document.getElementById('game-canvas').getBoundingClientRect();
      const rs = window.getRenderSize();
      return {
        rect: mr,
        x: cv.x + (mr.x + mr.w / 2) / rs.w * cv.width,
        y: cv.y + (mr.y + mr.h / 2) / rs.h * cv.height,
      };
    });
    await dispatchTouch(menuTap.x, menuTap.y);
    await sleep(120);
    const menuTapRes = await page.evaluate(() => ({
      overlay: document.getElementById('overlay').style.display !== 'none',
      viewMain: document.getElementById('view-main').style.display !== 'none',
      started: window.game.started,
      death: window.game.deathScreen,
      playing: document.body.classList.contains('playing'),
    }));
    check('end-screen MAIN MENU tap returns to menu',
      !!menuTap.rect && menuTapRes.overlay && menuTapRes.viewMain &&
      !menuTapRes.started && !menuTapRes.death && !menuTapRes.playing,
      JSON.stringify(menuTapRes));

    check('no page errors', errors.length === 0, errors.join(' | '));
  } finally {
    await browser.close().catch(() => {});
    server.close();
  }

  console.log(failures === 0
    ? '\nALL MOBILE CHECKS PASSED'
    : `\n${failures} MOBILE CHECK(S) FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
