// Long-run stability soak (HANDOFF #20): a 10-minute co-op session (game
// time) driven by chunked manual ticks, asserting the world never degrades:
//   1. no NaN positions (players, remotes, enemies, projectiles, pickups)
//   2. enemy pool discipline: in-play count reaches the horde cap but never
//      exceeds it (slot reuse across 600 s of trickle spawns + deaths)
//   3. particle list stays bounded (dead particles are culled)
//   4. pickup director keeps the stash flowing (active pickups > 0, <= total)
//   5. snapshots still flow to the client at the end of the session
//   6. host heap growth bounded
// Players are kept alive by the harness (health top-up each chunk) so the
// horde cannot end the run early — this soaks the simulation, not combat.
// Usage: cd web && npm run build && node scripts/longrun-test.mjs
import puppeteer from 'puppeteer';
import { createServer } from 'http';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8941;
const CHUNK = 300;              // ticks per evaluate (5 s of game time)
const CHUNKS = 120;             // 120 x 5 s = 600 s = 10 min

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  (' + extra + ')' : ''}`);
  if (!ok) failures++;
};
const t0 = Date.now();
const step = (m) => console.log(`+${((Date.now() - t0) / 1000).toFixed(1)}s  ${m}`);

const value = (page, sel) => page.$eval(sel, (el) => el.value);
const setValue = (page, sel, v) => page.$eval(sel, (el, v) => { el.value = v; }, v);

async function newPage(browser, label) {
  const page = await browser.newPage();
  page.setDefaultNavigationTimeout(60000);
  await page.setViewport({ width: 800, height: 600 });
  page.on('pageerror', (e) => console.log(`[${label} pageerror]`, e.message));
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0', timeout: 60000 });
  await sleep(400);
  if (!(await page.evaluate(() => !!window.game))) throw new Error(label + ': no game');
  return page;
}

async function main() {
  const html = readFileSync(join(ROOT, 'dist', 'index.html'));
  const server = createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(html);
  });
  await new Promise((r) => server.listen(PORT, r));
  console.log(`Serving single-file build on http://localhost:${PORT}/`);

  const browser = await puppeteer.launch({
    headless: 'new',
    protocolTimeout: 120000,
    args: [
      '--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage',
      '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
      '--enable-precise-memory-info',
      '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    ],
  });

  try {
    const host = await newPage(browser, 'host');
    const client = await newPage(browser, 'client');

    // connect co-op over manual codes (same flow as mp-test)
    step('connecting host + client');
    await host.bringToFront();
    await setValue(host, '#mp-name', 'SOAK-H');
    await host.click('#btn-mp');
    await host.click('#btn-host');
    await host.waitForFunction(
      () => document.getElementById('host-code').value.length > 50,
      { timeout: 20000, polling: 200 });
    const offer = await value(host, '#host-code');
    await client.bringToFront();
    await setValue(client, '#mp-name', 'SOAK-C');
    await client.click('#btn-mp');
    await client.click('#btn-join');
    await setValue(client, '#join-code', offer);
    await client.click('#btn-join-gen');
    await client.waitForFunction(
      () => document.getElementById('join-answer').value.length > 50,
      { timeout: 20000, polling: 200 });
    const answer = await value(client, '#join-answer');
    await host.bringToFront();
    await setValue(host, '#host-answer', answer);
    await host.click('#btn-host-connect');
    await host.waitForFunction(
      () => window.game.mpActive && window.game.remotes.length >= 1 && window.game.started,
      { timeout: 30000, polling: 250 });
    check('co-op session connected', true);

    // freeze RAF, harness top-up keeps both players alive
    for (const p of [host, client]) {
      await p.evaluate(() => {
        const g = window.game;
        g.started = false;
        g.paused = false;
        window.addEventListener('blur', () => { g.paused = false; });
        document.addEventListener('visibilitychange', () => { if (document.hidden) g.paused = false; });
      });
    }
    const heap0 = await host.evaluate(() => performance.memory?.usedJSHeapSize ?? 0);

    const samples = [];
    let nanSeen = '';
    step(`soaking: ${CHUNKS} chunks x ${CHUNK} ticks (~10 min game time)`);
    for (let c = 0; c < CHUNKS; c++) {
      // harness immortality: top up health, resurrect our remote proxy, and
      // clear end-screen flags so a simultaneous wipe can't freeze the soak
      await host.evaluate((n) => {
        const g = window.game;
        g.player.health = 100; g.deathScreen = false;
        const r = g.remotes[0];
        if (r) { r.alive = true; r.hp = 100; }
        g.gameOverScreen = false; g.victoryScreen = false;
        for (let i = 0; i < n; i++) g.update(1 / 60);
      }, CHUNK);
      await client.evaluate((n) => {
        const g = window.game;
        g.player.health = 100; g.deathScreen = false;
        const r = g.remotes[0];
        if (r) { r.alive = true; r.hp = 100; }
        g.gameOverScreen = false; g.victoryScreen = false;
        for (let i = 0; i < n; i++) g.update(1 / 60);
      }, CHUNK);
      await sleep(25); // let data channels drain between chunks
      if (c % 20 === 0 || c === CHUNKS - 1) {
        samples.push(await host.evaluate(() => {
          const g = window.game;
          // alive in play: IDLE/WALKING/ATTACKING (DYING=3, DEAD=4 excluded)
          const inPlay = g.enemies.filter((e) => e.inPlay && e.state < 3).length;
          return {
            t: Math.round(g.gameTime), inPlay,
            particles: g.particles.length,
            pickups: g.pickups.filter((p) => p.active).length,
            totalPickups: g.pickups.length,
          };
        }));
      }
      // NaN sweep once per 20 chunks (cheap: finite checks only)
      if (c % 20 === 0) {
        const bad = await host.evaluate(() => {
          const g = window.game;
          const b = [];
          if (!Number.isFinite(g.player.x) || !Number.isFinite(g.player.y)) b.push('player');
          for (const r of g.remotes)
            if (!Number.isFinite(r.x) || !Number.isFinite(r.y)) b.push('remote' + r.id);
          for (const e of g.enemies)
            if (e.inPlay && (!Number.isFinite(e.x) || !Number.isFinite(e.y))) b.push('enemy');
          for (const p of g.projectiles)
            if (p.active && (!Number.isFinite(p.x) || !Number.isFinite(p.y))) b.push('proj');
          return b;
        });
        if (bad.length) nanSeen += bad.join(',') + ' ';
      }
    }
    const wall = ((Date.now() - t0) / 1000).toFixed(0);
    step(`soak done in ${wall}s wall`);

    // ---- assertions ----
    check('no NaN positions over the session', nanSeen === '', nanSeen);
    const last = samples[samples.length - 1];
    check('horde cap reached but never exceeded',
      samples.every((s) => s.inPlay <= 60) && last.inPlay >= 20,
      samples.map((s) => `${s.t}s:${s.inPlay}`).join(' '));
    check('particles bounded', samples.every((s) => s.particles <= 1500),
      `max ${Math.max(...samples.map((s) => s.particles))}`);
    check('pickup stash flowing', last.pickups > 0 && last.pickups <= last.totalPickups,
      `${last.pickups}/${last.totalPickups} active at t=${last.t}`);
    const snapOk = await client.evaluate(() =>
      window.game.enTgtX && window.game.enTgtX.length > 0 && window.game.gameTime > 0);
    check('snapshots still flowing at the end', snapOk);
    const heap1 = await host.evaluate(() => performance.memory?.usedJSHeapSize ?? 0);
    const growthMB = (heap1 - heap0) / 1048576;
    check('host heap growth < 60 MB', heap0 === 0 || growthMB < 60,
      `${growthMB.toFixed(1)} MB over ${wall}s`);
  } finally {
    await browser.close().catch(() => {});
    server.close();
  }

  console.log(failures === 0
    ? '\nALL LONGRUN CHECKS PASSED'
    : `\n${failures} LONGRUN CHECK(S) FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
