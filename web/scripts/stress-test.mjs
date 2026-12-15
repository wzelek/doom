// 8-player stress test (HANDOFF #18): one host + seven joiners over REAL
// WebRTC data channels (manual LAN codes), then a manual-tick soak:
//   1. all 8 sessions connect, rosters + ids are complete and unique
//   2. 20 Hz world snapshots flow to every client (throughput + loss bounds)
//   3. no NaN positions anywhere after the soak (players, enemies, remotes)
//   4. host update() stays cheap with a full roster (perf probe)
//   5. host heap growth over the soak stays bounded (pool reuse sanity)
//
// Like mp-test, headless pages other than the foreground one get throttled
// RAF, so the soak drives game.update(1/60) manually across all pages.
// NOT wired into CI (8 swiftshader contexts are heavy) — run it locally:
//   cd web && npm run build && node scripts/stress-test.mjs
import puppeteer from 'puppeteer';
import { createServer } from 'http';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const PORT = 8934;
const JOINERS = 7;          // + host = 8 = MAX_PLAYERS
const TICKS = 420;          // ~7 s of game time at 1/60 → ~140 snapshots

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let failures = 0;
function check(name, ok, extra = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  (' + extra + ')' : ''}`);
  if (!ok) failures++;
}

const t0 = Date.now();
const step = (m) => console.log(`+${((Date.now() - t0) / 1000).toFixed(1)}s  ${m}`);

async function newPage(browser, label) {
  const page = await browser.newPage();
  page.setDefaultNavigationTimeout(60000);
  await page.setViewport({ width: 800, height: 600 });
  page.on('pageerror', (e) => console.log(`[${label} pageerror]`, e.message));
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0', timeout: 60000 });
  await sleep(400);
  const has = await page.evaluate(() => !!window.game);
  if (!has) throw new Error(`${label}: window.game missing`);
  return page;
}

const value = (page, sel) => page.$eval(sel, (el) => el.value);
const setValue = (page, sel, v) => page.$eval(sel, (el, v) => { el.value = v; }, v);

// Click + read through the DOM: works on hidden views too (the host menu is
// gone once the game auto-starts on the first joiner).
const clickEl = (page, sel) => page.evaluate((s) => document.querySelector(s).click(), sel);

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
    protocolTimeout: 120000,
    args: [
      '--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
      '--autoplay-policy=no-user-gesture-required',
      '--enable-precise-memory-info',
      '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    ],
  });

  const pages = [];
  try {
    // ---- load all pages (sequentially: 8 three.js inits at once is slow) ----
    step(`loading 1 host + ${JOINERS} joiner pages`);
    const host = await newPage(browser, 'host');
    pages.push(host);
    for (let i = 1; i <= JOINERS; i++) {
      pages.push(await newPage(browser, 'j' + i));
    }

    // ---- host: one offer per joiner, in order (pendingAnswers is a queue) ----
    step('host: generating 7 offer codes');
    await host.bringToFront();
    await setValue(host, '#mp-name', 'STRESS-H');
    await host.click('#btn-mp');
    await host.click('#btn-host');
    await host.waitForFunction(
      () => document.getElementById('host-code').value.length > 50,
      { timeout: 20000, polling: 200 },
    );
    const offers = [await value(host, '#host-code')];
    for (let i = 1; i < JOINERS; i++) {
      await clickEl(host, '#btn-host-next');
      await host.waitForFunction(
        (prev) => {
          const v = document.getElementById('host-code').value;
          return v.length > 50 && v !== prev;
        },
        { timeout: 20000, polling: 200 },
        offers[i - 1],
      );
      offers.push(await value(host, '#host-code'));
    }
    check('7 distinct offer codes', new Set(offers).size === JOINERS);

    // ---- joiners: paste offer, generate reply ----
    const answers = [];
    for (let i = 0; i < JOINERS; i++) {
      const j = pages[i + 1];
      await j.bringToFront();
      await setValue(j, '#mp-name', 'JOINER' + (i + 1));
      await j.click('#btn-mp');
      await j.click('#btn-join');
      await setValue(j, '#join-code', offers[i]);
      await j.click('#btn-join-gen');
      await j.waitForFunction(
        () => document.getElementById('join-answer').value.length > 50,
        { timeout: 20000, polling: 200 },
      );
      answers.push(await value(j, '#join-answer'));
    }
    check('7 reply codes generated', answers.every((a) => a.length > 50));

    // ---- host: paste answers back in order (queue shifts oldest first) ----
    step('host: accepting 7 answers');
    await host.bringToFront();
    for (const ans of answers) {
      await host.evaluate((a) => {
        const ta = document.getElementById('host-answer');
        ta.value = a;
        document.getElementById('btn-host-connect').click();
      }, ans);
      await sleep(150);
    }

    // ---- host (foreground) reaches the full roster ----
    step('waiting for host roster to fill');
    await host.waitForFunction(
      () => window.game.mpActive && window.game.mpHost &&
            window.game.remotes.length === 7 && window.game.started,
      { timeout: 30000, polling: 250 },
    );
    check('host roster full (7 remotes)', true);

    // ---- freeze RAF everywhere, take over the simulation ----
    for (const p of pages) {
      await p.evaluate(() => {
        const g = window.game;
        g.started = false;
        g.paused = false;
        window.addEventListener('blur', () => { g.paused = false; });
        document.addEventListener('visibilitychange', () => { if (document.hidden) g.paused = false; });
      });
    }

    // ---- snapshot counters: host sends, every client applies ----
    const heap0 = await host.evaluate(() => performance.memory?.usedJSHeapSize ?? 0);
    await host.evaluate(() => {
      const g = window.game;
      const orig = g.mpSendSnap.bind(g);
      window.__sent = 0;
      g.mpSendSnap = () => { window.__sent++; return orig(); };
    });
    for (const j of pages.slice(1)) {
      await j.evaluate(() => {
        const g = window.game;
        const orig = g.mpApplySnap.bind(g);
        window.__recvd = 0;
        g.mpApplySnap = (m) => { window.__recvd++; return orig(m); };
      });
    }

    // ---- soak ----
    step(`soaking: ${TICKS} manual ticks across 8 pages`);
    const soakStart = Date.now();
    for (let t = 0; t < TICKS; t++) {
      for (const p of pages) {
        if (!p.isClosed()) await p.evaluate(() => window.game.update(1 / 60));
      }
      if (t % 60 === 59) await sleep(30); // let data channels drain
    }
    await sleep(600);
    const soakMs = Date.now() - soakStart;

    // ---- 1. rosters + ids ----
    const hostView = await host.evaluate(() => ({
      remotes: window.game.remotes.map((r) => ({ id: r.id, name: r.name })),
      myId: window.game.myId,
    }));
    check('host sees all 7 joiners', hostView.remotes.length === 7,
      JSON.stringify(hostView.remotes.map((r) => r.name)));
    check('joiner names correct',
      hostView.remotes.every((r, i) => r.name === 'JOINER' + (i + 1)));

    const clientViews = [];
    for (const j of pages.slice(1)) {
      clientViews.push(await j.evaluate(() => ({
        myId: window.game.myId,
        n: window.game.remotes.length,
        seesHost: window.game.remotes.some((r) => r.id === 1),
        sent: window.__sent ?? -1,
        recvd: window.__recvd ?? -1,
        started: window.game.started,
      })));
    }
    const ids = [hostView.myId, ...clientViews.map((c) => c.myId)];
    check('ids unique 1..8', new Set(ids).size === 8 && ids.every((id, i) => id === i + 1),
      ids.join(','));
    check('every client sees 7 remotes incl. host',
      clientViews.every((c) => c.n === 7 && c.seesHost),
      clientViews.map((c) => c.n).join(','));

    // ---- 2. snapshot throughput + loss bounds ----
    const sent = await host.evaluate(() => window.__sent);
    const recvd = clientViews.map((c) => c.recvd);
    const expect = Math.floor(TICKS / 3); // 20 Hz snapshots, 60 Hz ticks
    check('host sent ~20 Hz snapshots', sent >= expect * 0.9,
      `${sent} sent / ~${expect} expected`);
    check('every client received snapshots', recvd.every((r) => r > 0),
      recvd.join(','));
    const minRatio = Math.min(...recvd) / Math.max(1, sent);
    check('fast-channel loss < 20%', minRatio > 0.8,
      `min recvd/sent = ${(minRatio * 100).toFixed(0)}%`);

    // ---- 3. no NaN positions after the soak ----
    const nan = await host.evaluate(() => {
      const g = window.game;
      const bad = [];
      if (!Number.isFinite(g.player.x) || !Number.isFinite(g.player.y)) bad.push('player');
      for (const r of g.remotes)
        if (!Number.isFinite(r.x) || !Number.isFinite(r.y) || !Number.isFinite(r.angle))
          bad.push('remote' + r.id);
      for (const e of g.enemies)
        if (e.inPlay && (!Number.isFinite(e.x) || !Number.isFinite(e.y)))
          bad.push('enemy' + e.type);
      return bad;
    });
    check('no NaN positions (host)', nan.length === 0, nan.join(','));
    for (let i = 0; i < pages.length - 1; i++) {
      const bad = await pages[i + 1].evaluate(() => {
        const g = window.game;
        const b = [];
        if (!Number.isFinite(g.player.x) || !Number.isFinite(g.player.y)) b.push('player');
        for (const r of g.remotes)
          if (!Number.isFinite(r.x) || !Number.isFinite(r.y)) b.push('remote' + r.id);
        return b;
      });
      if (bad.length) check(`no NaN positions (joiner${i + 1})`, false, bad.join(','));
    }
    check('no NaN positions (all joiners)', true);

    // ---- 4. host update perf with a full roster (pure sim, no render) ----
    const probe = await host.evaluate(() => {
      const g = window.game;
      const t = performance.now();
      for (let i = 0; i < 30; i++) g.update(1 / 60);
      return (performance.now() - t) / 30;
    });
    check('host update < 15 ms avg with 8 players', probe < 15,
      `${probe.toFixed(2)} ms/update`);

    // ---- 5. bounded heap growth over the soak ----
    const heap1 = await host.evaluate(() => performance.memory?.usedJSHeapSize ?? 0);
    const growthMB = (heap1 - heap0) / 1048576;
    check('host heap growth < 40 MB', heap0 === 0 || growthMB < 40,
      `${growthMB.toFixed(1)} MB over ${soakMs} ms`);

    step(`soak took ${(soakMs / 1000).toFixed(1)} s wall`);
  } finally {
    await browser.close().catch(() => {});
    server.close();
  }

  console.log(failures === 0
    ? '\nALL STRESS CHECKS PASSED'
    : `\n${failures} STRESS CHECK(S) FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
