// End-to-end SURVIVAL (co-op wave) test for the built web game.
//
// Host page loads with ?mode=survival. Verifies the wave loop:
//   1. both sessions start in survival mode
//   2. the first wave spawns after the opening intermission
//   3. clearing the wave starts the next intermission and a bigger wave 2
//   4. monsters spawn far from the players (smarter spawn placement)
//
// Usage:  cd web && npm run build && node scripts/survival-test.mjs
import puppeteer from 'puppeteer';
import { createServer } from 'http';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const PORT = 8935;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let failures = 0;
function check(name, ok, extra = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  (' + extra + ')' : ''}`);
  if (!ok) failures++;
}

async function newPage(browser, label, url) {
  const page = await browser.newPage();
  page.setDefaultNavigationTimeout(60000);
  await page.setViewport({ width: 1024, height: 768 });
  page.on('pageerror', (e) => console.log(`[${label} pageerror]`, e.message));
  await page.goto(url, { waitUntil: 'networkidle0', timeout: 60000 });
  await sleep(500);
  if (!(await page.evaluate(() => !!window.game))) throw new Error(`${label}: no game`);
  return page;
}

const value = (page, sel) => page.$eval(sel, (el) => el.value);
const setValue = (page, sel, v) => page.$eval(sel, (el, v) => { el.value = v; }, v);

async function main() {
  const html = readFileSync(join(DIST, 'index.html'));
  const server = createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(html);
  });
  await new Promise((r) => server.listen(PORT, r));

  const browser = await puppeteer.launch({
    headless: 'new',
    protocolTimeout: 30000,
    args: [
      '--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
      '--autoplay-policy=no-user-gesture-required',
      '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    ],
  });

  try {
    const host = await newPage(browser, 'host', `http://localhost:${PORT}/?mode=survival`);
    const client = await newPage(browser, 'client', `http://localhost:${PORT}/`);

    let manual = false;
    const tick = async () => {
      if (!manual) return;
      for (const p of [host, client]) {
        await p.evaluate(() => { window.game.update(1 / 60); });
      }
    };
    const poll = async (page, fn, arg, timeoutMs = 15000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        await tick();
        if (await page.evaluate(fn, arg)) return true;
        await sleep(5);
      }
      return false;
    };

    await setValue(host, '#mp-name', 'HOSTY');
    await setValue(client, '#mp-name', 'JOINER');

    await host.bringToFront();
    await host.click('#btn-mp');
    await host.click('#btn-host');
    await host.waitForFunction(
      () => document.getElementById('host-code').value.length > 50,
      { timeout: 15000, polling: 200 });
    const offer = await value(host, '#host-code');

    await client.bringToFront();
    await client.click('#btn-mp');
    await client.click('#btn-join');
    await setValue(client, '#join-code', offer);
    await client.click('#btn-join-gen');
    await client.waitForFunction(
      () => document.getElementById('join-answer').value.length > 50,
      { timeout: 15000, polling: 200 });
    const answer = await value(client, '#join-answer');

    await host.bringToFront();
    await setValue(host, '#host-answer', answer);
    await host.click('#btn-host-connect');

    await host.waitForFunction(
      () => window.game.mpActive && window.game.mpHost && window.game.started,
      { timeout: 20000, polling: 200 });
    await client.waitForFunction(
      () => window.game.mpActive && !window.game.mpHost && window.game.started,
      { timeout: 20000, polling: 200 });
    check('both sessions started', true);

    for (const p of [host, client]) {
      await p.evaluate(() => {
        const g = window.game;
        g.started = false;
        g.paused = false;
        window.addEventListener('blur', () => { g.paused = false; });
        document.addEventListener('visibilitychange', () => { if (document.hidden) g.paused = false; });
      });
    }
    manual = true;

    const hostMode = await host.evaluate(() => window.game.mpMode);
    const clientMode = await poll(client, () => window.game.mpMode === 1);
    check('host in SURVIVAL mode', hostMode === 1, `mode=${hostMode}`);
    check('client inherited SURVIVAL mode', clientMode);

    // opening intermission (~4 s) then wave 1
    const w1 = await poll(host, () => window.game.wave >= 1 &&
      window.game.enemies.some((e) => e.inPlay));
    check('wave 1 spawns after the intermission', w1);
    const n1 = await host.evaluate(() => window.game.enemies.filter((e) => e.inPlay).length);
    check('wave 1 has monsters', n1 >= 6, `count=${n1}`);

    // spawn distance: every monster should be well away from the players
    const far = await host.evaluate(() => {
      const g = window.game;
      let minD = Infinity;
      for (const e of g.enemies) {
        if (!e.inPlay) continue;
        for (const t of [g.player, ...g.remotes]) {
          const d = Math.hypot(e.x - t.x, e.y - t.y);
          if (d < minD) minD = d;
        }
      }
      return minD;
    });
    check('monsters spawn far from players', far > 8, `minDist=${far.toFixed(1)}`);

    // clear wave 1 -> intermission -> wave 2 (bigger)
    await host.evaluate(() => {
      const g = window.game;
      g.enemies.forEach((e, i) => { if (e.inPlay) g.applyEnemyDamage(i, 99999, 1); });
    });
    for (let i = 0; i < 60; i++) await tick(); // corpses settle + intermission starts
    const w2 = await poll(host, () => window.game.wave >= 2 &&
      window.game.enemies.filter((e) => e.inPlay).length > 0);
    const n2 = await host.evaluate(() => window.game.enemies.filter((e) => e.inPlay).length);
    check('wave 2 spawns after clearing wave 1', w2, `count=${n2}`);
    check('wave 2 is bigger than wave 1', n2 > n1, `${n1} -> ${n2}`);

    // client sees the wave through snapshots
    const clientWave = await poll(client, () => window.game.wave >= 2);
    check('client tracks the wave from snapshots', clientWave);

    console.log(failures === 0
      ? '\nALL SURVIVAL CHECKS PASSED'
      : `\n${failures} CHECK(S) FAILED`);
    process.exitCode = failures === 0 ? 0 : 1;
  } catch (err) {
    console.error('TEST ERROR:', err);
    process.exitCode = 1;
  } finally {
    await browser.close();
    server.close();
  }
}

main();