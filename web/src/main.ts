import { SCREEN_W, SCREEN_H } from './types.js';
import { Game, keys } from './game.js';
import { isTouchDevice, initTouchControls } from './touch.js';
import { StatusBar, Style } from '@capacitor/status-bar';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
canvas.width = SCREEN_W;
canvas.height = SCREEN_H;

const overlay = document.getElementById('overlay') as HTMLElement;

keys.init();

export const game = new Game();
game.init(canvas);

// Expose on window for Puppeteer / external access
(window as any).game = game;

// Smartphones: virtual joystick + drag look + buttons instead of mouse/keys
const isTouch = isTouchDevice();
if (isTouch) {
  document.body.classList.add('touch');
  game.touchDevice = true;
  initTouchControls(game);
}

// Native Android shell (Capacitor): immersive fullscreen game
if ((window as any).Capacitor?.isNativePlatform?.()) {
  StatusBar.hide().catch(() => {});
  StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
}

let startedFromOverlay = false;
const startGame = () => {
  if (startedFromOverlay) return;
  startedFromOverlay = true;
  overlay.style.display = 'none';
  document.body.classList.add('playing');
  game.unlockAudio(); // mobile: AudioContext needs a user gesture
  if (!isTouch) canvas.requestPointerLock();
  game.setRunning(true);
  game.startGameLoop();
};
overlay.addEventListener('click', startGame);
// Touch: tap directly (touch-action on the page suppresses the compat click)
overlay.addEventListener('touchstart', (e) => {
  e.preventDefault(); // don't also fire the click below
  startGame();
}, { passive: false });

// Mouse look
document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== canvas) return;
  game.onMouseMove(e.movementX, e.movementY);
});

// Shoot: left mouse button or Space
document.addEventListener('mousedown', (e) => {
  if (document.pointerLockElement !== canvas) return;
  if (e.button === 0) game.shoot();
});

window.addEventListener('keydown', (e) => {
  if (e.code === 'Space') {
    e.preventDefault();
    if (document.pointerLockElement === canvas) game.shoot();
    return;
  }
  game.handleKey(e.key, true);
});

// Click to (re)acquire pointer lock (desktop only)
canvas.addEventListener('click', () => {
  if (!isTouch && game.started && document.pointerLockElement !== canvas) {
    canvas.requestPointerLock();
  }
});

canvas.addEventListener('contextmenu', (e) => e.preventDefault());

// Esc releases the pointer lock (browser behaviour): treat losing the lock
// as a pause so the game never runs "headless", and re-locking resumes it.
document.addEventListener('pointerlockchange', () => {
  if (isTouch || !game.started || game.deathScreen || game.victoryScreen) return;
  if (document.pointerLockElement === canvas) {
    if (game.isPaused) game.togglePause();
  } else if (!game.isPaused) {
    game.togglePause();
  }
});

// Auto-pause and drop stuck keys when the tab/window loses focus
const autoPause = () => {
  keys.clear();
  if (game.started && !game.isPaused && !game.deathScreen && !game.victoryScreen) {
    game.togglePause();
  }
};
window.addEventListener('blur', autoPause);
document.addEventListener('visibilitychange', () => { if (document.hidden) autoPause(); });
