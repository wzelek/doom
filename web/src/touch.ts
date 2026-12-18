// Touch controls for smartphones: floating virtual joystick (left side),
// drag-to-look (right side), FIRE / WPN / PAUSE buttons.
// The Game type import is type-only, so there is no runtime cycle.
import type { Game } from './game.js';

export const touch = {
  enabled: false,
  fwd: 0,        // -1..1 (down/up on the joystick)
  strafe: 0,     // -1..1 (left/right)
  lookDX: 0,     // accumulated px, consumed by Game.update
  lookDY: 0,
  firing: false,
};

const JOY_R = 56;          // joystick radius in px
const LOOK_SENS_Y = 0.7;   // vertical look damping

export function isTouchDevice(): boolean {
  // Coarse pointer = phone/tablet. Touchscreen laptops keep mouse+keyboard.
  return typeof window !== 'undefined' &&
    window.matchMedia('(pointer: coarse)').matches;
}

export function initTouchControls(game: Game) {
  touch.enabled = true;

  const base = document.getElementById('joy-base')!;
  const knob = document.getElementById('joy-knob')!;
  const fireBtn = document.getElementById('btn-fire')!;
  const wpnBtn = document.getElementById('btn-weapon')!;
  const menuBtn = document.getElementById('btn-menu')!;
  const novaBtn = document.getElementById('btn-nova')!;
  const jumpBtn = document.getElementById('btn-jump')!;

  let joyId = -1, joyOX = 0, joyOY = 0;   // floating joystick anchor
  let lookId = -1, lastLX = 0, lastLY = 0; // look-drag finger

  const onButton = (t: Touch) =>
    !!(t.target as HTMLElement | null)?.closest('#btn-fire, #btn-weapon, #btn-menu, #btn-nova');

  window.addEventListener('touchstart', (e) => {
    for (const t of Array.from(e.changedTouches)) {
      if (onButton(t)) continue;
      // Ignore touches landing on menu overlays (main menu, in-game menu,
      // settings pop) so their DOM buttons keep their clicks instead of
      // being hijacked by the joystick / end-screen tap logic.
      if ((t.target as HTMLElement | null)?.closest(
        '#overlay, #pause-menu, #settings-pop')) continue;
      // Tap anywhere on death/victory/game-over screens respawns (MP) or
      // restarts; the DM victory screen also hosts the next-round vote
      // tap targets.
      const endScreen = game.deathScreen || game.victoryScreen ||
        game.gameOverScreen;
      if (endScreen) {
        game.screenTap(t.clientX, t.clientY);
        break;
      }
      if (t.clientX < window.innerWidth * 0.45 && joyId === -1) {
        // left side: floating joystick anchored at the touch point
        joyId = t.identifier; joyOX = t.clientX; joyOY = t.clientY;
        base.style.display = 'block';
        base.style.left = (joyOX - JOY_R) + 'px';
        base.style.top = (joyOY - JOY_R) + 'px';
        knob.style.transform = 'translate(-50%, -50%)';
      } else if (lookId === -1) {
        // right side: look drag (end-screen taps already restarted above)
        lookId = t.identifier; lastLX = t.clientX; lastLY = t.clientY;
      }
    }
  });

  window.addEventListener('touchmove', (e) => {
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier === joyId) {
        let dx = t.clientX - joyOX, dy = t.clientY - joyOY;
        const len = Math.hypot(dx, dy);
        if (len > JOY_R) { dx = dx / len * JOY_R; dy = dy / len * JOY_R; }
        knob.style.transform =
          `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
        touch.strafe = dx / JOY_R;
        touch.fwd = -dy / JOY_R;
      } else if (t.identifier === lookId) {
        touch.lookDX += t.clientX - lastLX;
        touch.lookDY += (t.clientY - lastLY) * LOOK_SENS_Y;
        lastLX = t.clientX; lastLY = t.clientY;
      }
    }
  });

  const endTouch = (e: TouchEvent) => {
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier === joyId) {
        joyId = -1;
        touch.fwd = 0; touch.strafe = 0;
        base.style.display = 'none';
        knob.style.transform = 'translate(-50%, -50%)';
      } else if (t.identifier === lookId) {
        lookId = -1;
      }
    }
  };
  window.addEventListener('touchend', endTouch);
  window.addEventListener('touchcancel', endTouch);

  // Buttons
  const hold = (el: HTMLElement, down: () => void, up?: () => void) => {
    el.addEventListener('touchstart', (e) => { e.preventDefault(); down(); }, { passive: false });
    el.addEventListener('touchend', (e) => { e.preventDefault(); up?.(); }, { passive: false });
    el.addEventListener('touchcancel', () => up?.());
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  };
  hold(fireBtn, () => { touch.firing = true; }, () => { touch.firing = false; });
  hold(wpnBtn, () => game.cycleWeapon());
  hold(menuBtn, () => game.togglePause());
  hold(novaBtn, () => game.useNova());
  hold(jumpBtn, () => game.player.tryJump());
}