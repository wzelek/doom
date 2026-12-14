import puppeteer from 'puppeteer';
import { mkdirSync, readdirSync } from 'fs';

const SCREENSHOT_DIR = './screenshots';
mkdirSync(SCREENSHOT_DIR, { recursive: true });

function sleep(ms: number) {
  return new Promise(r => setTimeout(r, ms));
}

async function ss(page: puppeteer.Page, name: string) {
  // Keep the player alive so screenshots show live gameplay, not the death screen
  await page.evaluate(() => {
    const g = (window as any).game;
    if (g) { g.player.health = 100; g.deathScreen = false; }
  });
  await page.screenshot({ path: `${SCREENSHOT_DIR}/${name}.png`, fullPage: false });
  console.log(`  ${name}.png`);
}

async function holdKeys(page: puppeteer.Page, keys: string[], ms: number) {
  for (const k of keys) await page.keyboard.down(k);
  await sleep(ms);
  for (const k of keys) await page.keyboard.up(k);
  await sleep(100);
}

async function shoot(page: puppeteer.Page) {
  await page.evaluate(() => {
    const g = (window as any).game;
    if (g) g.shoot();
  });
}

async function main() {
  console.log('Launching browser...');
  const browser = await puppeteer.launch({
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
    executablePath: '/root/.cache/puppeteer/chrome/linux-159.0.8154.59/chrome-linux64/chrome'
  });

  const page = await browser.newPage();
  await page.setViewport({ width: 1024, height: 768 });
  await page.setCacheEnabled(false);

  // Load the game
  console.log('Loading game...');
  await page.goto('http://localhost:5173/?t=' + Date.now(), { waitUntil: 'networkidle0', timeout: 10000 });
  await sleep(2000);

  // Verify game loaded
  const initCheck = await page.evaluate(() => {
    const g = (window as any).game;
    return {
      hasGame: !!g,
      hasCanvas: !!document.getElementById('game-canvas'),
      hasOverlay: !!document.getElementById('overlay'),
    };
  });
  console.log('Game init:', initCheck);
  if (!initCheck.hasGame) { console.error('Game not loaded!'); process.exit(1); }

  // Start the game programmatically
  console.log('Starting game...');
  await page.evaluate(() => {
    const overlay = document.getElementById('overlay');
    if (overlay) overlay.remove();
    const g = (window as any).game;
    if (g) {
      g.started = true;
      g.gameActive = true;
      g.deathScreen = false;
      g.startGameLoop();
    }
  });
  await sleep(500);

  // Screenshot 1: Starting position in the map
  console.log('Screenshot 1: Start position');
  await ss(page, '01_start');
  await sleep(50);

  // Move forward and slightly right
  console.log('Moving forward-right...');
  await holdKeys(page, ['KeyW', 'KeyD'], 3000);

  // Screenshot 2: Moving through map
  console.log('Screenshot 2: Moving through map');
  await ss(page, '02_moving');
  await sleep(50);

  // Move forward more
  console.log('Moving forward...');
  await holdKeys(page, ['KeyW'], 2000);
  await sleep(50);

  // Screenshot 3: Further into the map
  console.log('Screenshot 3: Exploring the map');
  await ss(page, '03_exploring');
  await sleep(50);

  // Shoot (pistol)
  console.log('Shooting pistol...');
  await shoot(page);
  await sleep(400);

  // Screenshot 4: Combat
  console.log('Screenshot 4: Combat');
  await ss(page, '04_combat');
  await sleep(50);

  // Switch to rocket launcher and fire
  console.log('Switching to rocket launcher...');
  await page.keyboard.press('Digit5');
  await sleep(150);
  await shoot(page);
  await sleep(400);

  // Screenshot 5: Rocket launcher
  console.log('Screenshot 5: Rocket launcher');
  await ss(page, '05_rocket_launcher');
  await sleep(50);

  // Switch to shotgun
  console.log('Switching to shotgun...');
  await page.keyboard.press('Digit3');
  await sleep(150);
  await shoot(page);
  await sleep(400);

  // Screenshot 6: Shotgun
  console.log('Screenshot 6: Shotgun');
  await ss(page, '06_shotgun');
  await sleep(50);

  // Turn left and move
  console.log('Turning left...');
  await holdKeys(page, ['KeyA', 'KeyW'], 2000);
  await sleep(50);

  // Screenshot 7: Different angle
  console.log('Screenshot 7: Different angle');
  await ss(page, '07_different_angle');
  await sleep(50);

  // Move forward-right
  await holdKeys(page, ['KeyW', 'KeyD'], 2000);
  await sleep(50);

  // Switch to chaingun
  console.log('Switching to chaingun...');
  await page.keyboard.press('Digit4');
  await sleep(150);

  // Screenshot 8: Chaingun
  console.log('Screenshot 8: Chaingun');
  await ss(page, '08_chaingun');
  await sleep(50);

  // Move more
  console.log('Moving forward...');
  await holdKeys(page, ['KeyW'], 1500);
  await sleep(50);

  // Screenshot 9: Deep in map
  console.log('Screenshot 9: Deep in map');
  await ss(page, '09_deep_map');
  await sleep(50);

  // Switch to BFG
  console.log('Switching to BFG...');
  await page.keyboard.press('Digit7');
  await sleep(150);

  // Screenshot 10: BFG
  console.log('Screenshot 10: BFG');
  await ss(page, '10_bfg');

  // Final debug
  const debug2 = await page.evaluate(() => {
    const g = (window as any).game;
    const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
    const ctx = canvas?.getContext('2d');
    const img = ctx?.getImageData(0, 0, 4, 4);
    return {
      angle: g?.player?.angle,
      x: g?.player?.x,
      y: g?.player?.y,
      weapon: g?.player?.currentWeapon,
      health: g?.player?.health,
      ammo: g?.player?.ammo,
      kills: g?.player?.kills,
      pixelCenter: img ? {
        r: img.data[(384 * 4 + 512) * 4],
        g: img.data[(384 * 4 + 512) * 4 + 1],
        b: img.data[(384 * 4 + 512) * 4 + 2],
      } : null,
    };
  });
  console.log('Final state:', debug2);

  await browser.close();

  const files = readdirSync(SCREENSHOT_DIR).sort();
  console.log(`\nDone! ${files.length} screenshots saved to ${SCREENSHOT_DIR}/`);
  for (const f of files) console.log(`  ${f}`);
}

main().catch(err => {
  console.error('Error:', err);
  process.exit(1);
});
