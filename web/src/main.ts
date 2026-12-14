import { SCREEN_W, SCREEN_H } from './types.js';
import { Game, keys } from './game.js';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
canvas.width = SCREEN_W;
canvas.height = SCREEN_H;

const overlay = document.getElementById('overlay') as HTMLElement;

keys.init();

export const game = new Game();
game.init(canvas);

// Expose on window for Puppeteer / external access
(window as any).game = game;

overlay.addEventListener('click', () => {
  overlay.style.display = 'none';
  canvas.requestPointerLock();
  game.setRunning(true);
  game.startGameLoop();
});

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

// Click to (re)acquire pointer lock
canvas.addEventListener('click', () => {
  if (game.started && document.pointerLockElement !== canvas) {
    canvas.requestPointerLock();
  }
});

canvas.addEventListener('contextmenu', (e) => e.preventDefault());
