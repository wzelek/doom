// End-to-end WebRTC multiplayer test for the built web game.
//
// Two headless pages connect through the REAL UI flow (host generates the
// offer code → joiner pastes it and generates a reply → host pastes the
// reply and connects), then the test verifies the host-authoritative sync:
//   1. both sessions start, rosters/names/ids are correct
//   2. the client receives world snapshots
//   3. position sync (client moves → host sees it)
//   4. pickup sync (client takes ammo → host deactivates it)
//   5. damage sync (host shoots an enemy → client sees its HP drop)
//   6. death + respawn sync
//   7. victory + new-round sync
// It also captures screenshots/13_multiplayer.png (host view of the joiner).
//
// Headless quirk: only the foreground page accepts clicks (background pages
// hang on Input dispatch), and RAF is unreliable for hidden pages — so the
// test drives the simulation manually: game.started=false freezes the RAF
// loop, and every check alternates update(1/60) calls on both pages.
//
// Usage:  cd web && npm run build && node scripts/mp-test.mjs
import puppeteer from 'puppeteer';
import { createServer } from 'http';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const SHOTS = join(ROOT, 'screenshots');
const PORT = 8933;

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
  await page.setViewport({ width: 1024, height: 768 });
  page.on('pageerror', (e) => console.log(`[${label} pageerror]`, e.message));
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0', timeout: 60000 });
  await sleep(500);
  const has = await page.evaluate(() => !!window.game);
  if (!has) throw new Error(`${label}: window.game missing`);
  return page;
}

const value = (page, sel) => page.$eval(sel, (el) => el.value);
const setValue = (page, sel, v) => page.$eval(sel, (el, v) => { el.value = v; }, v);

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
    protocolTimeout: 30000,
    args: [
      '--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
      '--autoplay-policy=no-user-gesture-required',
      // software WebGL for headless (three.js needs a GL context)
      '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    ],
  });

  try {
    const host = await newPage(browser, 'host');
    const client = await newPage(browser, 'client');
    console.log('Both pages loaded.\n');

    // Once both sessions are up, the test drives update() manually on both
    // pages (RAF is unreliable for hidden headless pages). Each tick calls
    // update(1/60) on host then client; poll() retries a predicate across
    // ticks until it holds or the deadline passes.
    let manual = false;
    const tick = async () => {
      if (!manual) return;
      for (const p of [host, client]) {
        if (p.isClosed()) continue; // host page may be closed (disconnect test)
        await p.evaluate(() => { window.game.update(1 / 60); });
      }
    };
    // 20 s default: CI runners are slow and manual ticks stretch every
    // wall-clock window (8 s used to expire on loaded runners)
    const poll = async (page, fn, arg, timeoutMs = 20000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        await tick();
        if (await page.evaluate(fn, arg)) return true;
        await sleep(5);
      }
      return false;
    };

    // ---- names ----
    step('setting names');
    await setValue(host, '#mp-name', 'HOSTY');
    await setValue(client, '#mp-name', 'JOINER');

    // ---- host: generate offer code (clicks need the foreground page) ----
    step('host: generating offer code');
    await host.bringToFront();
    await host.click('#btn-mp');
    await host.click('#btn-host');
    await host.waitForFunction(
      () => document.getElementById('host-code').value.length > 50,
      { timeout: 15000, polling: 200 },
    );
    const offer = await value(host, '#host-code');
    check('host offer code generated', offer.length > 50, `${offer.length} chars`);

    // ---- client: paste offer, generate reply ----
    step('client: generating reply code');
    await client.bringToFront();
    await client.click('#btn-mp');
    await client.click('#btn-join');
    await setValue(client, '#join-code', offer);
    await client.click('#btn-join-gen');
    await client.waitForFunction(
      () => document.getElementById('join-answer').value.length > 50,
      { timeout: 15000, polling: 200 },
    );
    const answer = await value(client, '#join-answer');
    check('client reply code generated', answer.length > 50, `${answer.length} chars`);

    // ---- host: paste reply, connect ----
    step('host: connecting');
    await host.bringToFront();
    await setValue(host, '#host-answer', answer);
    await host.click('#btn-host-connect');

    // ---- both sessions must auto-start ----
    step('waiting for both sessions to start');
    await host.waitForFunction(
      () => window.game.mpActive && window.game.mpHost && window.game.started,
      { timeout: 20000, polling: 200 },
    );
    await client.waitForFunction(
      () => window.game.mpActive && !window.game.mpHost && window.game.started,
      { timeout: 20000, polling: 200 },
    );
    check('both sessions started (WebRTC connected)', true);

    // Freeze the RAF loops and take over the simulation. Also defend against
    // auto-pause when pages swap foreground/background during the test.
    for (const p of [host, client]) {
      await p.evaluate(() => {
        const g = window.game;
        g.started = false;      // RAF loop keeps spinning but skips update
        g.paused = false;
        window.addEventListener('blur', () => { g.paused = false; });
        document.addEventListener('visibilitychange', () => { if (document.hidden) g.paused = false; });
      });
    }
    manual = true;

    // ---- rosters ----
    step('checking rosters');
    const hostRosterOk = await poll(host, () => window.game.remotes.length >= 1);
    const clientRosterOk = await poll(client, () => window.game.remotes.some((r) => r.id === 1));
    const hostSees = await host.evaluate(() =>
      window.game.remotes.map((r) => ({ id: r.id, name: r.name })));
    const clientSees = await client.evaluate(() =>
      window.game.remotes.map((r) => ({ id: r.id, name: r.name })));
    check('host roster has JOINER', hostRosterOk, JSON.stringify(hostSees));
    check('client roster has HOSTY (id 1)', clientRosterOk, JSON.stringify(clientSees));
    const clientId = await client.evaluate(() => window.game.myId);
    check('client got id 2 from welcome', clientId === 2, `myId=${clientId}`);

    // ---- snapshots reach the client ----
    step('waiting for snapshots');
    const snapOk = await poll(client, () => window.game.enTgtX && window.game.enTgtX.length > 0);
    check('client receives 20 Hz world snapshots', snapOk);

    // ---- position sync: client moves, host sees it ----
    // (map is 64x64 now — pick open cells at runtime instead of hardcoding)
    step('position sync test');
    const findOpen = (page, x0, y0, rad) => page.evaluate(([x0, y0, rad]) => {
      const g = window.game;
      for (let r = 0; r <= rad; r++)
        for (let dy = -r; dy <= rad; dy++)
          for (let dx = -r; dx <= rad; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
            const x = x0 + dx + 0.5, y = y0 + dy + 0.5;
            if (g.player.canMoveTo(x, y)) return { x, y };
          }
      return null;
    }, [x0, y0, rad]);
    const spot = await findOpen(client, 10, 8, 8);
    check('found an open cell for the position test', !!spot, JSON.stringify(spot));
    // Walk the client to a target in <=1-unit hops: the host rejects
    // implausible position jumps AND wall-clipping positions (anti-cheat),
    // so the walk follows a BFS path over walkable cells — a straight line
    // through walls would be dropped packet by packet and never land.
    const walkClientTo = async (tx, ty) => {
      const path = await client.evaluate(([tx, ty]) => {
        const g = window.game;
        const W = 64, H = 64; // map grid (tests already hardcode map coords)
        const sx = Math.floor(g.player.x), sy = Math.floor(g.player.y);
        const gx = Math.floor(tx), gy = Math.floor(ty);
        const key = (x, y) => y * W + x;
        const prev = new Int32Array(W * H).fill(-2);
        prev[key(sx, sy)] = -1;
        const q = [key(sx, sy)];
        let head = 0;
        while (head < q.length) {
          const k = q[head++];
          const x = k % W, y = (k / W) | 0;
          if (x === gx && y === gy) break;
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
            const nk = key(nx, ny);
            if (prev[nk] !== -2) continue;
            prev[nk] = k;
            if (g.player.canMoveTo(nx + 0.5, ny + 0.5)) q.push(nk);
          }
        }
        if (prev[key(gx, gy)] === -2) return null; // unreachable
        const cells = [];
        for (let k = key(gx, gy); k !== -1; k = prev[k])
          cells.push([k % W + 0.5, ((k / W) | 0) + 0.5]);
        cells.reverse();
        return cells;
      }, [tx, ty]);
      if (!path) { console.log('walk: no walkable path to', tx, ty); return; }
      for (const [x, y] of path) {
        await client.evaluate(([x, y]) => {
          const g = window.game;
          g.player.x = x; g.player.y = y;
          g.mpTimer = 0; g.update(1 / 60); // force the 'pos' send now
        }, [x, y]);
        await host.evaluate(() => {
          window.game.mpTimer = 0; window.game.update(1 / 60); // drain + apply
        });
        // pace below the host's 45 msg/s rate limit — flooding drops 'pos'
        // packets and leaves rp short of the target when the walk ends
        await sleep(18);
      }
    };
    await walkClientTo(spot.x, spot.y);
    const posOk = await poll(host, (s) => {
      const r = window.game.remotes.find((r) => r.name === 'JOINER');
      return r && Math.abs(r.x - s.x) < 0.4 && Math.abs(r.y - s.y) < 0.4;
    }, spot);
    check('position sync: host tracks client movement', posOk);

    // ---- pickup sync: client grabs the first active non-health pickup ----
    // (health pickups are skipped at full HP — that is correct game logic)
    step('pickup sync test');
    const pk = await host.evaluate(() => {
      const g = window.game;
      const i = g.pickups.findIndex((p) => p.active && p.type !== 1);
      return i >= 0 ? { i, x: g.pickups[i].x, y: g.pickups[i].y } : null;
    });
    check('an active pickup exists', !!pk, JSON.stringify(pk));
    await walkClientTo(pk.x, pk.y); // same anti-cheat: walk, don't teleport
    const pkOk = await poll(host, (i) => window.game.pickups[i] && window.game.pickups[i].active === false,
      pk.i);
    const clientAmmo = await client.evaluate(() => window.game.player.bullets);
    check('pickup sync: host deactivated the taken pickup', pkOk, `client ammo=${clientAmmo}`);

    // ---- damage sync: host shoots enemy 0, client sees the HP drop ----
    step('damage sync test');
    const lane = await host.evaluate(() => {
      const g = window.game;
      for (let y = 2; y < 62; y++)
        for (let x = 2; x < 60; x++) {
          if (g.player.canMoveTo(x + 0.5, y + 0.5) && g.player.canMoveTo(x + 2.5, y + 0.5)
            && g.player.canMoveTo(x + 1.5, y + 0.5)) return { x, y };
        }
      return null;
    });
    check('found an open firing lane', !!lane, JSON.stringify(lane));
    await host.evaluate((l) => {
      const g = window.game;
      const p = g.player;
      p.x = l.x + 0.5; p.y = l.y + 0.5; p.angle = 0; p.pitch = 0;
      p.currentWeapon = 1; p.shootTimer = 0; p.bullets = 50;
      const e = g.enemies[0]; // pin a bunny: 40 HP, pistol does 25 -> deterministic
      e.state = 0; e.inPlay = true; e.x = p.x + 2.0; e.y = p.y;
      e.type = 0; e.elite = false; e.maxHealth = 40;
      e.health = e.maxHealth; e.killCounted = false;
      window.__dbg = { type: e.type, max: e.maxHealth };
      g.shoot();
      window.__dbg.after = e.health;
    }, lane);
    const dmgOk = await poll(client, () => window.game.enemies[0].health <= 15);
    const clientHp = await client.evaluate(() => window.game.enemies[0].health);
    const hostDbg = await host.evaluate(() => window.__dbg);
    check('damage sync: client sees host\'s hit (40→15 HP)', dmgOk,
      `hp=${clientHp} host=${JSON.stringify(hostDbg)}`);

    // ---- death + respawn sync ----
    step('death + respawn sync test');
    // step away from any pickup first (a health box would revive us)
    await client.evaluate(() => {
      const g = window.game;
      g.player.x = 31.5; g.player.y = 52.0;
      g.player.health = 0;
    });
    const deadOk = await poll(host, () => {
      const r = window.game.remotes.find((r) => r.name === 'JOINER');
      return r && r.alive === false;
    });
    check('death sync: host marks client dead', deadOk);
    await client.evaluate(() => window.game.screenAction()); // respawn (R / tap)
    const respawnOk = await poll(host, () => {
      const r = window.game.remotes.find((r) => r.name === 'JOINER');
      return r && r.alive === true && r.hp === 100;
    });
    const clientAlive = await client.evaluate(() =>
      window.game.player.health === 100 && !window.game.deathScreen);
    check('respawn sync: client back alive, host agrees', respawnOk && clientAlive);

    // ---- continuous spawning + new round ----
    // (endless modes: no victory screen — killing everything never ends the run)
    step('continuous spawn test');
    const spawnOk = await poll(host, () => window.game.enemies.some((e) => e.inPlay),
      undefined, 12000);
    check('monsters spawn continuously (no fixed roster)', spawnOk);
    await host.evaluate(() => {
      const g = window.game;
      g.enemies.forEach((e, i) => { if (e.inPlay) g.applyEnemyDamage(i, 99999, 1); });
    });
    for (let i = 0; i < 30; i++) await tick();
    const noVictory = await client.evaluate(() => window.game.victoryScreen === false);
    check('no victory screen in endless mode', noVictory);
    const refillOk = await poll(host, () =>
      window.game.enemies.filter((e) => e.inPlay && e.state < 2).length > 0,
      undefined, 15000);
    check('killed monsters are replaced (endless horde)', refillOk);
    const pkFlow = await poll(host, () =>
      window.game.pickups.filter((p) => p.active).length >= 14, undefined, 10000);
    check('pickup director keeps the stash flowing', pkFlow);
    // new round still works
    await host.evaluate(() => window.game.mpNewGame());
    const hostResetOk = await poll(host, () =>
      window.game.enemies.every((e) => !e.inPlay));
    const clientResetOk = await poll(client, () =>
      window.game.player.health === 100 && !window.game.deathScreen);
    const connStill = await host.evaluate(() => window.game.remotes.length === 1);
    check('new round: world reset on both, connection kept', hostResetOk && clientResetOk && connStill);

    // ---- README screenshot: host watching the joiner ----
    step('screenshot phase');
    await host.evaluate(() => {
      const g = window.game;
      g.player.x = 31.5; g.player.y = 52.0; g.player.angle = 270; g.player.pitch = 0;
      g.player.health = 100; g.player.armor = 50;
      g.player.kills = 3;
      // keep monsters out of the shot (behind the host)
      const e = g.enemies[0];
      e.x = 31.5; e.y = 56.0; e.state = 0; e.health = e.maxHealth;
    });
    await client.evaluate(() => {
      const g = window.game;
      g.player.x = 31.5; g.player.y = 47.5; g.player.health = 100;
      g.player.kills = 1;
    });
    for (let i = 0; i < 40; i++) await tick(); // let positions glide + settle
    await host.bringToFront();
    await host.evaluate(() => window.game.render());
    await host.screenshot({ path: join(SHOTS, '13_multiplayer.png') });
    console.log(`Saved ${join(SHOTS, '13_multiplayer.png')}`);

    // ---- host disconnect: the client must get a clear screen, not a freeze
    step('host disconnect test');
    await client.evaluate(() => { window.game.onHostLost = () => {}; }); // no auto-reload mid-test
    await host.close();
    const hostLostOk = await poll(client, () => window.game.hostLost === true,
      undefined, 15000);
    check('client detects the host dropping (host-disconnected screen)', hostLostOk);

    console.log(failures === 0
      ? '\nALL MULTIPLAYER CHECKS PASSED'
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
