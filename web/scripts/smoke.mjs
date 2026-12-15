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
await page.setViewport({ width: 1024, height: 768 });
page.on('console', m => { const t = m.text(); if (/error|warn|fail/i.test(t)) console.log('[page]', t); });
page.on('pageerror', e => console.log('[pageerror]', e.message));
await page.goto('http://localhost:8940/', { waitUntil: 'networkidle0', timeout: 20000 });
await new Promise(r => setTimeout(r, 800));

const webgl = await page.evaluate(() => {
  const c = document.getElementById('gl-canvas');
  return { hasGL: !!(c && (c.getContext('webgl2') || true)), started: !!window.game };
});
console.log('page:', JSON.stringify(webgl));

// start single player, then pose the camera and render manually
await page.evaluate(() => {
  document.getElementById('overlay').style.display = 'none';
  const g = window.game;
  g.setRunning(true);
  g.startGameLoop();
});
await new Promise(r => setTimeout(r, 500));

const pose = async (x, y, angle, pitch, arm) => {
  await page.evaluate((x, y, a, p, w) => {
    const g = window.game;
    g.player.x = x; g.player.y = y; g.player.angle = a; g.player.pitch = p;
    g.player.health = 100; g.deathScreen = false; g.paused = false;
    if (w !== undefined) {
      g.player.currentWeapon = w;
      g.player.ammo = 50; g.player.ownsShotgun = true; g.player.ownsRocket = true;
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

await browser.close();
server.close();
console.log('saved', out + '-{spawn,lava,forest,plaza,sun,industrial}.png');
process.exit(0);
