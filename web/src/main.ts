import { SCREEN_W, SCREEN_H } from './types.js';
import { Game, keys } from './game.js';

const canvas = document.getElementById('game') as HTMLCanvasElement;
canvas.width = SCREEN_W;
canvas.height = SCREEN_H;

const overlay = document.getElementById('overlay') as HTMLElement;

keys.init();

export const game = new Game();
game.init(canvas);

overlay.addEventListener('click', () => {
  overlay.style.display = 'none';
  canvas.requestPointerLock();
  game.setRunning(true);
  game.run();
});

// Mouse look
document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== canvas) return;
  game.onMouseMove(e.movementX);
});

// Shoot
document.addEventListener('mousedown', (e) => {
  if (document.pointerLockElement !== canvas) return;
  if (e.button === 0) {
    game.shoot();
  }
});

// Click to restart pointer lock
canvas.addEventListener('click', () => {
  if (game.started && document.pointerLockElement !== canvas) {
    canvas.requestPointerLock();
  }
});

// Prevent context menu
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
