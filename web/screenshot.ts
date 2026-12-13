import puppeteer from 'puppeteer';
import { execSync } from 'child_process';
import { existsSync, mkdirSync } from 'fs';

const SCREENSHOT_DIR = './screenshots';
mkdirSync(SCREENSHOT_DIR, { recursive: true });

async function sleep(ms: number) {
  return new Promise(r => setTimeout(r, ms));
}

async function main() {
  console.log('Starting Vite dev server...');
  const viteProcess = execSync('npx vite --host 0.0.0.0 --port 5173 --no-open', {
    cwd: process.cwd(),
    stdio: 'pipe'
  });

  await sleep(3000); // Wait for server to start

  console.log('Launching browser...');
  const browser = await puppeteer.launch({
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-gpu']
  });

  const page = await browser.newPage();
  await page.setViewport({ width: 1024, height: 768 });

  // Navigate to the game
  console.log('Loading game...');
  await page.goto('http://localhost:5173/', { waitUntil: 'networkidle0', timeout: 10000 });
  await sleep(1000);

  // Click to start
  console.log('Clicking start...');
  const overlay = await page.$('#overlay');
  if (overlay) await overlay.click();
  await sleep(2000);

  // Screenshot 1: Starting position
  console.log('Screenshot 1: Start position');
  await page.screenshot({ path: `${SCREENSHOT_DIR}/01_start.png`, fullPage: false });
  await sleep(500);

  // Move forward and turn
  console.log('Moving around...');
  await page.keyboard.press('KeyW');
  await sleep(2000);

  // Screenshot 2: Moving through map
  console.log('Screenshot 2: Moving');
  await page.screenshot({ path: `${SCREENSHOT_DIR}/02_moving.png`, fullPage: false });
  await page.keyboard.release('KeyW');
  await sleep(500);

  // Shoot pistol
  console.log('Shooting...');
  await page.keyboard.press('Digit2'); // Select pistol
  await page.mouse.click(512, 384); // Click to shoot
  await sleep(1000);

  // Screenshot 3: Combat
  console.log('Screenshot 3: Combat');
  await page.screenshot({ path: `${SCREENSHOT_DIR}/03_combat.png`, fullPage: false });
  await sleep(500);

  // Turn around more
  await page.keyboard.down('ShiftLeft'); // Hold shift for faster turn
  await page.mouse.wheel({ deltaY: 0, deltaX: 500 });
  await sleep(1500);
  await page.keyboard.up('ShiftLeft');

  // Screenshot 4: Looking at enemies
  console.log('Screenshot 4: Enemies');
  await page.screenshot({ path: `${SCREENSHOT_DIR}/04_enemies.png`, fullPage: false });
  await sleep(500);

  // Switch to rocket launcher
  await page.keyboard.press('Digit5');
  await page.mouse.click(512, 384);
  await sleep(500);

  // Screenshot 5: Weapon variety
  console.log('Screenshot 5: Weapons');
  await page.screenshot({ path: `${SCREENSHOT_DIR}/05_weapons.png`, fullPage: false });
  await sleep(500);

  // Move more and look around
  await page.keyboard.press('KeyW');
  await page.keyboard.press('KeyD');
  await sleep(2000);
  await page.keyboard.release('KeyW');
  await page.keyboard.release('KeyD');

  // Screenshot 6: Exploring
  console.log('Screenshot 6: Exploring');
  await page.screenshot({ path: `${SCREENSHOT_DIR}/06_exploring.png`, fullPage: false });
  await sleep(500);

  await browser.close();
  console.log('All screenshots saved to', SCREENSHOT_DIR);
  console.log('Files:', require('fs').readdirSync(SCREENSHOT_DIR).join(', '));
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
