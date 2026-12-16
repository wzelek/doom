// Regenerates README screenshots from the built web game.
// Usage:  cd web && npm run build && npx esbuild screenshot.ts --bundle \
//           --platform=node --format=esm --external:puppeteer \
//           --outfile=/tmp/opencode/screenshot.mjs && node /tmp/opencode/screenshot.mjs
import puppeteer from 'puppeteer';
import { mkdirSync, existsSync, statSync, createReadStream } from 'fs';
import { createServer } from 'http';
import { join, extname } from 'path';

const SCREENSHOT_DIR = './screenshots';
mkdirSync(SCREENSHOT_DIR, { recursive: true });

const MIME: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png',
};

function sleep(ms: number) { return new Promise(r => setTimeout(r, ms)); }

/** Screenshot the (full-viewport) game canvas. */
async function ss(page: puppeteer.Page, name: string) {
  // Keep the player alive so screenshots show live gameplay, not the death screen
  await page.evaluate(() => {
    const g = (window as any).game;
    if (g) { g.player.health = 100; g.deathScreen = false; }
  });
  await page.screenshot({ path: `${SCREENSHOT_DIR}/${name}.png`, fullPage: false });
  console.log(`  ${name}.png`);
}

/** Put the player at a fixed spot, optionally facing a direction. */
async function place(page: puppeteer.Page, x: number, y: number, angle: number, pitch = 0) {
  await page.evaluate((x, y, a, p) => {
    const g = (window as any).game;
    g.player.x = x; g.player.y = y; g.player.angle = a; g.player.pitch = p;
    g.player.hurtTimer = 0;
  }, x, y, angle, pitch);
}

/** Give the player a weapon with ammo and equip it. */
async function arm(page: puppeteer.Page, weapon: number) {
  await page.evaluate((w) => {
    const g = (window as any).game;
    const p = g.player;
    p.ownsShotgun = true; p.ownsRocket = true; p.ownsPlasma = true; p.ownsBfg = true;
    p.rocketAmmo = 20; p.plasmaAmmo = 40; p.bfgAmmo = 10;
    p.bullets = 99; p.shells = 50; p.belts = 99;   // per-weapon stashes
    p.currentWeapon = w; p.weaponTimer = 0; p.shootTimer = 0;
  }, weapon);
}

/** Run N game frames (projectiles, particles, AI). */
async function frames(page: puppeteer.Page, n: number, dt = 1 / 60) {
  await page.evaluate((n, dt) => {
    const g = (window as any).game;
    for (let i = 0; i < n; i++) g.update(dt);
    g.render();
  }, n, dt);
}

/** Freeze the RAF loop so screenshots are deterministic. */
async function freeze(page: puppeteer.Page) {
  await page.evaluate(() => { (window as any).game.started = false; });
  await sleep(150);
}

async function main() {
  // Static server for the built game (no dev server needed)
  const root = join(process.cwd(), 'dist');
  if (!existsSync(join(root, 'index.html'))) {
    console.error('dist/index.html missing — run `npm run build` first'); process.exit(1);
  }
  const server = createServer((req, res) => {
    const urlPath = decodeURIComponent(req.url!.split('?')[0]);
    const p = join(root, urlPath === '/' ? 'index.html' : urlPath);
    if (!existsSync(p) || statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': MIME[extname(p)] || 'application/octet-stream' });
    createReadStream(p).pipe(res);
  });
  await new Promise(r => server.listen(8932, r));

  console.log('Launching browser...');
  const browser = await puppeteer.launch({
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage',
      // software WebGL for headless (three.js needs a GL context)
      '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });

  const page = await browser.newPage();
  page.setDefaultNavigationTimeout(60000);
  await page.setViewport({ width: 1024, height: 768 });
  await page.setCacheEnabled(false);
  page.on('console', (m) => console.log('[page]', m.text()));
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  page.on('requestfailed', (r) => console.log('[reqfail]', r.url()));

  console.log('Loading game...');
  await page.goto('http://localhost:8932/?t=' + Date.now(), { waitUntil: 'networkidle0', timeout: 60000 });
  for (let i = 0; i < 120; i++) {
    const ready = await page.evaluate(() => (window as any).PHOTOREAL_BUILD !== true ||
      (window as any).isPhotoreal?.() === true);
    if (ready) break;
    await sleep(100);
  }
  await sleep(300);
  console.log('HTML head:', (await page.content()).slice(0, 300));

  const initCheck = await page.evaluate(() => ({
    hasGame: !!(window as any).game,
    hasOverlay: !!document.getElementById('overlay'),
  }));
  console.log('Game init:', initCheck);
  if (!initCheck.hasGame) { console.error('Game not loaded!'); process.exit(1); }

  // 01: title overlay
  console.log('01: start overlay');
  await page.screenshot({ path: `${SCREENSHOT_DIR}/01_start.png` });

  // Start the game programmatically
  await page.evaluate(() => {
    const overlay = document.getElementById('overlay');
    if (overlay) overlay.style.display = 'none';
    const g = (window as any).game;
    g.setRunning(true);
    g.startGameLoop();
  });
  await sleep(600);

  // 02: neutral gameplay view at spawn (south field facing the plaza)
  console.log('02: gameplay');
  await place(page, 31.5, 58.5, 270, 0);
  await frames(page, 5);
  await ss(page, '02_gameplay');

  // 03/04: mouse pitch (look up / look down)
  console.log('03/04: pitch up + down');
  await place(page, 31.5, 58.5, 270, 55);
  await frames(page, 2);
  await ss(page, '03_look_up');
  await place(page, 31.5, 58.5, 270, -55);
  await frames(page, 2);
  await ss(page, '04_look_down');
  await place(page, 31.5, 58.5, 270, 0);

  // Freeze the RAF loop: everything below is deterministic
  await freeze(page);

  // 05: combat — wounded enemies with health bars, blood, hit marker
  console.log('05: combat');
  await page.evaluate(() => {
    const g = (window as any).game;
    const p = g.player;
    g.particles.length = 0;
    p.x = 31.5; p.y = 58.5; p.angle = 270; p.pitch = 0;
    const e0 = g.enemies[0];
    e0.inPlay = true;
    e0.x = p.x + 0.4; e0.y = p.y - 2.2;
    e0.takeDamage(e0.maxHealth * 0.55); // orange bar
    e0.hitFlash = 0;
    const e1 = g.enemies[1];
    e1.inPlay = true;
    e1.x = p.x - 0.6; e1.y = p.y - 3.0;
    e1.takeDamage(e1.maxHealth * 0.8);  // red bar
    e1.hitFlash = 0;
    g.spawnBlood(e0.x, e0.y, 8);        // fresh blood in the air
    g.hitMarker = 0.3;                  // crosshair flash
    g.render();
  });
  await ss(page, '05_combat');

  // 06: muzzle flash (frame captured while weaponTimer is still high)
  console.log('06: muzzle flash');
  await page.evaluate(() => {
    const g = (window as any).game;
    g.particles.length = 0;
    g.projectiles.length = 0;
    g.player.kills = 0;
    g.player.shootTimer = 0;
    g.shoot();
    g.render();
  });
  await ss(page, '06_muzzle_flash');

  // 07: shotgun blast
  console.log('07: shotgun');
  await page.evaluate(() => {
    const g = (window as any).game;
    g.particles.length = 0;
    g.projectiles.length = 0;
    g.player.kills = 0;
    g.player.currentWeapon = 2; g.player.shootTimer = 0; g.player.weaponTimer = 0;
    g.shoot();
  });
  await frames(page, 3);
  await ss(page, '07_shotgun');

  // 08: rocket launcher — move enemies out of the line of fire, then capture
  // the moment of impact (rocket explodes against the far wall)
  console.log('08: rocket explosion');
  await page.evaluate(() => {
    const g = (window as any).game;
    const p = g.player;
    g.particles.length = 0;
    g.projectiles.length = 0;
    g.player.kills = 0;
    p.x = 43.5; p.y = 55.0; p.angle = 90; p.pitch = 0; // inside a shed, wall 2.5 ahead
    g.enemies.forEach((e: any, i: number) => { e.inPlay = true; e.x = 30.5 + (i % 5) * 0.5; e.y = 30.0; });
    p.ownsRocket = true; p.rocketAmmo = 20;
    p.currentWeapon = 4; p.shootTimer = 0; p.weaponTimer = 0;
    g.shoot();
    // step until the rocket is gone (impact), then a couple of frames of fresh fire
    for (let i = 0; i < 120; i++) {
      g.update(1 / 60);
      if (!g.projectiles.some((q: any) => q.active)) break;
    }
    g.update(1 / 60);
    g.render();
  });
  await ss(page, '08_rocket_explosion');

  // 09: plasma gun — projectile in flight
  console.log('09: plasma');
  await page.evaluate(() => {
    const g = (window as any).game;
    const p = g.player;
    g.particles.length = 0;
    g.projectiles.length = 0;
    g.player.kills = 0;
    p.x = 31.5; p.y = 58.5; p.angle = 270; p.pitch = 0;
    p.ownsPlasma = true; p.plasmaAmmo = 40;
    p.currentWeapon = 5; p.shootTimer = 0; p.weaponTimer = 0;
    g.shoot();
  });
  await frames(page, 8);
  await ss(page, '09_plasma');

  // 10: BFG — hitscan blast into a crowd: blood, screen shake, hit flash
  console.log('10: BFG');
  await page.evaluate(() => {
    const g = (window as any).game;
    const p = g.player;
    g.particles.length = 0;
    g.projectiles.length = 0;
    g.player.kills = 0;
    p.x = 31.5; p.y = 58.5; p.angle = 270; p.pitch = 0;
    const e0 = g.enemies[0];
    e0.inPlay = true;
    e0.state = 0; e0.x = p.x + 0.4; e0.y = p.y - 2.4; e0.health = e0.maxHealth;
    const e1 = g.enemies[1];
    e1.inPlay = true;
    e1.state = 0; e1.x = p.x - 0.5; e1.y = p.y - 3.2; e1.health = e1.maxHealth;
    p.ownsBfg = true; p.bfgAmmo = 10;
    p.currentWeapon = 6; p.shootTimer = 0; p.weaponTimer = 0;
    g.shoot();
    g.update(1 / 60); // shake kicks in
    g.render();
  });
  await ss(page, '10_bfg');

  // 12: lava field close-up — cracked plates with glowing seams, animated scroll
  console.log('12: lava');
  await page.evaluate(() => {
    const g = (window as any).game;
    const p = g.player;
    g.particles.length = 0;
    g.projectiles.length = 0;
    p.x = 46.0; p.y = 13.5; p.angle = 90; p.pitch = 0; // face south: lava pool at 46,19
    g.enemies.forEach((e: any, i: number) => { e.inPlay = true; e.x = 30.5 + (i % 5) * 0.5; e.y = 30.0; });
    g.update(1 / 60);
    g.render();
  });
  await ss(page, '12_lava');

  // 11: victory screen with stats (endless modes end on team wipe / DM limit —
  // captured here as a UI shot)
  console.log('11: victory');
  await page.evaluate(() => {
    const g = (window as any).game;
    g.player.kills = 37;
    g.player.shotsFired = 42; g.player.shotsHit = 33;
    g.victoryScreen = true;
    g.render();
  });
  await ss(page, '11_victory');

  // 14: night — day/night grading mid-cycle (phase 0.5 = midnight)
  console.log('14: night');
  await page.evaluate(() => {
    const g = (window as any).game;
    g.victoryScreen = false;
    g.gameTime = 120; // midnight of the 240 s cycle
    g.player.x = 31.5; g.player.y = 52.0; g.player.angle = 270; g.player.pitch = 0;
    g.render();
  });
  await ss(page, '14_night');

  // 15: night storm — forced rain (instant fade) on the midnight grade
  console.log('15: storm');
  await page.evaluate(() => {
    const g = (window as any).game;
    g.gameTime = 120;
    g.forceWeather(1, true);
    g.player.x = 31.5; g.player.y = 52.0; g.player.angle = 270; g.player.pitch = 0;
    g.render();
  });
  await ss(page, '15_storm');

  // 16: collectibles — coin / crystal / diamond in front of the player,
  // mid-run HUD counters and the crystal invulnerability banner
  console.log('16: collectibles');
  await page.evaluate(() => {
    const g = (window as any).game;
    g.gameTime = 60; // noon, clear sky after the storm pose
    g.forceWeather(0, true);
    const p = g.player;
    // deterministic open spot (the map is seeded): scan for a 3x3 block free
    // of walls AND props, plus open ground two cells ahead, so nothing
    // occludes the pickups (a crate in front of the camera ate one)
    let px = 0, py = 0;
    outer: for (let y = 4; y < 58; y++) {
      for (let x = 4; x < 58; x++) {
        if (p.canMoveTo(x + 0.5, y + 0.5) && p.canMoveTo(x - 0.5, y + 0.5) &&
            p.canMoveTo(x + 1.5, y + 0.5) && p.canMoveTo(x + 0.5, y - 0.5) &&
            p.canMoveTo(x - 0.5, y - 0.5) && p.canMoveTo(x + 1.5, y - 0.5) &&
            p.canMoveTo(x + 0.5, y + 1.5) && p.canMoveTo(x - 0.5, y + 1.5) &&
            p.canMoveTo(x + 1.5, y + 1.5) && p.canMoveTo(x + 0.5, y + 2.5) &&
            p.canMoveTo(x - 0.5, y + 2.5) && p.canMoveTo(x + 1.5, y + 2.5)) {
          px = x + 0.5; py = y + 0.5; break outer;
        }
      }
    }
    p.x = px; p.y = py; p.angle = 90; p.pitch = 0; // face south (+y)
    p.kills = 12;
    g.coins = 7; g.diamonds = 3; g.invulnTimer = 15;
    g.projectiles.length = 0; g.particles.length = 0;
    // three pickups in a loose arc ahead, off the centre line (the weapon
    // view model covers dead ahead); +x renders left, -x right
    const row: [number, number, number][] = [
      [px - 0.6, py + 1.3, 12], [px + 0.8, py + 1.6, 13], [px - 0.9, py + 2.2, 14],
    ];
    let ri = 0;
    for (const pk of g.pickups) {
      if (ri >= row.length) break;
      if (!pk.active) { pk.reset(row[ri][0], row[ri][1], row[ri][2]); ri++; }
    }
  });
  await frames(page, 25); // let the spawn pops finish
  await ss(page, '16_collectibles');

  await browser.close();
  server.close();
  console.log('\nDone! Screenshots saved to ' + SCREENSHOT_DIR + '/');
}

main().catch(err => { console.error('Error:', err); process.exit(1); });