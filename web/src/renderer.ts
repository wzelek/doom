// Retro renderer: draws into a 512x384 Uint32 back-buffer, then upscales
// 2x to a 1024x768 canvas with nearest-neighbour (chunky Minecraft look).
// Includes a bitmap pixel font for HUD text (no TTF dependency).

import {
  SCREEN_W, SCREEN_H, RENDER_W, RENDER_H, RENDER_SCALE,
  PI, MAP_W, MAP_H, WALL_COLORS, WEAPON_NAMES,
  WEAPON_FIST, WEAPON_ROCKET_LAUNCHER, WEAPON_PLASMA, WEAPON_BFG,
} from './types.js';
import { Player } from './player.js';
import { Map } from './map.js';

// ---- bitmap pixel font (5x7 glyphs, ASCII 32..126 subset) ------------------

const GLYPHS: Record<string, string> = {
  ' ': '00000/00000/00000/00000/00000/00000/00000',
  'A': '01110/10001/10001/11111/10001/10001/10001',
  'B': '11110/10001/10001/11110/10001/10001/11110',
  'C': '01110/10001/10000/10000/10000/10001/01110',
  'D': '11110/10001/10001/10001/10001/10001/11110',
  'E': '11111/10000/10000/11110/10000/10000/11111',
  'F': '11111/10000/10000/11110/10000/10000/10000',
  'G': '01110/10001/10000/10111/10001/10001/01110',
  'H': '10001/10001/10001/11111/10001/10001/10001',
  'I': '11111/00100/00100/00100/00100/00100/11111',
  'J': '00111/00010/00010/00010/00010/10010/01100',
  'K': '10001/10010/10100/11000/10100/10010/10001',
  'L': '10000/10000/10000/10000/10000/10000/11111',
  'M': '10001/11011/10101/10101/10001/10001/10001',
  'N': '10001/11001/10101/10011/10001/10001/10001',
  'O': '01110/10001/10001/10001/10001/10001/01110',
  'P': '11110/10001/10001/11110/10000/10000/10000',
  'Q': '01110/10001/10001/10001/10101/10010/01101',
  'R': '11110/10001/10001/11110/10100/10010/10001',
  'S': '01111/10000/10000/01110/00001/00001/11110',
  'T': '11111/00100/00100/00100/00100/00100/00100',
  'U': '10001/10001/10001/10001/10001/10001/01110',
  'V': '10001/10001/10001/10001/10001/01010/00100',
  'W': '10001/10001/10001/10101/10101/11011/10001',
  'X': '10001/10001/01010/00100/01010/10001/10001',
  'Y': '10001/10001/01010/00100/00100/00100/00100',
  'Z': '11111/00001/00010/00100/01000/10000/11111',
  '0': '01110/10001/10011/10101/11001/10001/01110',
  '1': '00100/01100/00100/00100/00100/00100/01110',
  '2': '01110/10001/00001/00010/00100/01000/11111',
  '3': '11110/00001/00001/01110/00001/00001/11110',
  '4': '00010/00110/01010/10010/11111/00010/00010',
  '5': '11111/10000/11110/00001/00001/10001/01110',
  '6': '01110/10000/10000/11110/10001/10001/01110',
  '7': '11111/00001/00010/00100/01000/01000/01000',
  '8': '01110/10001/10001/01110/10001/10001/01110',
  '9': '01110/10001/10001/01111/00001/00001/01110',
  ':': '00000/01100/01100/00000/01100/01100/00000',
  '%': '10001/10010/00100/00100/00100/01001/10001',
  '-': '00000/00000/00000/11111/00000/00000/00000',
  '+': '00000/00100/00100/11111/00100/00100/00000',
  '/': '00001/00010/00010/00100/01000/01000/10000',
  '.': '00000/00000/00000/00000/00000/01100/01100',
  '!': '00100/00100/00100/00100/00100/00000/00100',
  '?': '01110/10001/00001/00110/00100/00000/00100',
  '*': '00000/10101/01110/11111/01110/10101/00000',
};

const glyphCache: Record<string, Uint8Array> = {};
function glyph(ch: string): Uint8Array {
  let g = glyphCache[ch];
  if (g) return g;
  const def = GLYPHS[ch] ?? GLYPHS[ch.toUpperCase()] ?? GLYPHS['?'];
  g = new Uint8Array(5 * 7);
  const rows = def.split('/');
  for (let y = 0; y < 7; y++)
    for (let x = 0; x < 5; x++)
      g[y * 5 + x] = rows[y][x] === '1' ? 1 : 0;
  glyphCache[ch] = g;
  return g;
}

// ---- renderer -----------------------------------------------------------------

export class Renderer {
  ctx: CanvasRenderingContext2D;
  back: ImageData;
  px: Uint8ClampedArray;

  constructor(canvas: HTMLCanvasElement) {
    canvas.width = SCREEN_W;
    canvas.height = SCREEN_H;
    this.ctx = canvas.getContext('2d')!;
    this.ctx.imageSmoothingEnabled = false;
    this.back = this.ctx.createImageData(RENDER_W, RENDER_H);
    this.px = this.back.data;
  }

  // Present back-buffer upscaled to the screen (nearest neighbour via drawImage)
  present() {
    // Write RGBA bytes (ImageData is RGBA order; our buffer is ABGR words)
    const buf = new Uint32Array(this.px.buffer);
    buf.set(this.frame);
    this.ctx.putImageData(this.back, 0, 0);
    this.ctx.imageSmoothingEnabled = false;
    this.ctx.drawImage(this.ctx.canvas, 0, 0, RENDER_W, RENDER_H,
      0, 0, RENDER_W * RENDER_SCALE, RENDER_H * RENDER_SCALE);
  }

  frame = new Uint32Array(RENDER_W * RENDER_H);

  clearFrame() {
    this.frame.fill(0xff000000);
  }

  // Draw a text string in the pixel font at (x, y) in back-buffer coords
  drawText(x: number, y: number, text: string, color: number, scale = 1) {
    const buf = this.frame;
    let cx = x | 0;
    for (const ch of text) {
      if (ch === ' ') { cx += 6 * scale; continue; }
      const g = glyph(ch);
      for (let gy = 0; gy < 7; gy++) {
        for (let gx = 0; gx < 5; gx++) {
          if (!g[gy * 5 + gx]) continue;
          for (let sy = 0; sy < scale; sy++)
            for (let sx = 0; sx < scale; sx++) {
              const px = cx + gx * scale + sx;
              const py = (y | 0) + gy * scale + sy;
              if (px < 0 || py < 0 || px >= RENDER_W || py >= RENDER_H) continue;
              buf[py * RENDER_W + px] = color;
            }
        }
      }
      cx += 6 * scale;
    }
  }

  drawTextShadow(x: number, y: number, text: string, color: number, scale = 1) {
    this.drawText(x + scale, y + scale, text, 0xff202020, scale);
    this.drawText(x, y, text, color, scale);
  }

  textWidth(text: string, scale = 1) { return text.length * 6 * scale - scale; }

  drawCrosshair(hitMarker = 0) {
    const cx = RENDER_W / 2, cy = RENDER_H / 2;
    const c = hitMarker > 0 ? 0xff4040ff : 0xffe0e0e0; // red flash on hit
    const dot = (x: number, y: number) => { // 2x2 pixel dot
      const px = cx + x, py = cy + y;
      this.frame[py * RENDER_W + px] = c;
      this.frame[py * RENDER_W + px + 1] = c;
      this.frame[(py + 1) * RENDER_W + px] = c;
      this.frame[(py + 1) * RENDER_W + px + 1] = c;
    };
    const g1 = 2, g2 = hitMarker > 0 ? 6 : 4;
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      dot(dx * g1, dy * g1);
      dot(dx * g2, dy * g2);
    }
    if (hitMarker > 0) { // X-shaped marker (4 arms of 2x2 dots)
      dot(-4, -4);
      dot(3, 3);
      dot(3, -4);
      dot(-4, 3);
    }
  }

  // HUD: health, armor (top-left), ammo/weapon (bottom-right), kills (bottom-left)
  drawHUD(player: Player, fps = 0, hitMarker = 0) {
    const hp = Math.max(0, Math.ceil(player.health));
    const hpCol = hp > 60 ? 0xff50e050 : hp > 25 ? 0xff50d0e0 : 0xff4040f0;
    this.drawTextShadow(16, 16, 'HP ' + hp, hpCol, 4);
    let ty = 52;
    if (player.armor > 0) {
      this.drawTextShadow(16, ty, 'ARM ' + Math.ceil(player.armor), 0xff40c0e0, 2);
      ty += 20;
    }
    if (fps > 0) this.drawTextShadow(16, ty, 'FPS ' + Math.floor(fps), 0xff909090, 2);
    const wn = WEAPON_NAMES[player.currentWeapon] ?? '?';
    this.drawTextShadow(RENDER_W - 16 - this.textWidth(wn, 2), RENDER_H - 40, wn, 0xff30a0f0, 2);
    let ammo = player.ammo;
    if (player.currentWeapon === WEAPON_ROCKET_LAUNCHER) ammo = player.rocketAmmo;
    else if (player.currentWeapon === WEAPON_PLASMA) ammo = player.plasmaAmmo;
    else if (player.currentWeapon === WEAPON_BFG) ammo = player.bfgAmmo;
    if (player.currentWeapon !== WEAPON_FIST) {
      this.drawTextShadow(RENDER_W - 16 - this.textWidth('AMMO ' + ammo, 2), RENDER_H - 22,
        'AMMO ' + ammo, 0xffe8e8e8, 2);
    }
    this.drawTextShadow(16, RENDER_H - 22, 'KILLS ' + player.kills + '/' + player.totalEnemies,
      0xffd0d0d0, 2);
    this.drawCrosshair(hitMarker);
  }

  // Weapon sprite drawn as chunky pixel gun in bottom-center (procedural, 2x scale)
  drawWeapon(player: Player) {
    const rgb = (r: number, g: number, b: number) =>
      0xff000000 | (b << 16) | (g << 8) | r;
    const bob = Math.sin(player.bobPhase) * player.bobAmount * 0.5;
    const kick = player.weaponTimer > 0 ? player.weaponTimer * 60 : 0;
    const S = 4; // pixel scale
    const ox = Math.floor(RENDER_W / 2 - 24 * S);
    const oy = Math.floor(RENDER_H - 46 * S + Math.abs(bob) * 4 + kick);
    const w = player.currentWeapon;
    const buf = this.frame;
    const set = (x: number, y: number, col: number) => {
      const px = ox + x * S, py = oy + y * S;
      for (let dy = 0; dy < S; dy++)
        for (let dx = 0; dx < S; dx++) {
          const qx = px + dx, qy = py + dy;
          if (qx >= 0 && qy >= 0 && qx < RENDER_W && qy < RENDER_H)
            buf[qy * RENDER_W + qx] = col;
        }
    };
    const rect = (x0: number, y0: number, x1: number, y1: number, col: number) => {
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) set(x, y, col);
    };
    const dark = rgb(58, 58, 66), mid = rgb(108, 108, 118), light = rgb(156, 156, 166);
    const wood = rgb(138, 106, 60), skin = rgb(200, 152, 120);

    // hand / arm
    rect(20, 20, 30, 34, skin);
    rect(20, 20, 30, 22, rgb(216, 168, 136));
    if (w === 0) { // fist
      rect(18, 12, 32, 24, skin);
      rect(18, 12, 32, 14, rgb(216, 168, 136));
      rect(20, 16, 30, 16, rgb(176, 128, 96));
    } else if (w === 1 || w === 3) { // pistol / chaingun
      rect(17, 6, 32, 17, mid);          // wide slide body
      rect(17, 6, 32, 8, light);         // top shine
      rect(23, 0, 26, 6, dark);          // barrel
      rect(24, 0, 25, 1, rgb(32, 32, 40)); // muzzle
      rect(27, 10, 30, 13, rgb(70, 70, 80)); // ejection port
      rect(21, 17, 27, 25, wood);        // grip
      rect(19, 17, 20, 23, rgb(106, 80, 48)); // grip shade
      if (w === 3) {                     // chaingun: side drums + barrels
        rect(12, 6, 17, 14, dark);
        rect(32, 6, 37, 14, dark);
        rect(13, 7, 16, 8, light);
        rect(33, 7, 36, 8, light);
      }
    } else if (w === 2) { // shotgun
      rect(17, 2, 31, 10, dark);         // twin barrels
      rect(17, 2, 31, 4, mid);
      rect(22, 2, 23, 10, rgb(32, 32, 40));
      rect(19, 10, 29, 22, wood);        // stock
      rect(19, 10, 29, 12, rgb(160, 120, 72));
    } else if (w === 4) { // rocket launcher
      rect(10, 4, 38, 12, mid);          // tube
      rect(10, 4, 38, 6, light);
      rect(10, 4, 12, 12, dark);
      rect(36, 4, 38, 12, dark);
      rect(20, 12, 28, 26, dark);        // grip
      rect(22, 0, 26, 4, rgb(192, 48, 48)); // sight
    } else if (w === 5) { // plasma
      rect(17, 4, 31, 14, mid);
      rect(17, 4, 31, 6, light);
      rect(20, 0, 28, 4, rgb(48, 112, 224)); // emitter
      rect(22, 0, 26, 2, rgb(144, 208, 255));
      rect(21, 14, 27, 26, wood);
    } else if (w === 6) { // BFG
      rect(8, 2, 40, 12, mid);
      rect(8, 2, 40, 4, light);
      rect(12, 0, 36, 2, rgb(48, 192, 64));  // green coil
      rect(16, 0, 32, 1, rgb(128, 255, 144));
      rect(20, 12, 28, 26, dark);
      rect(22, 6, 26, 10, rgb(64, 224, 80)); // energy cell
    }

    // muzzle flash
    if (player.weaponTimer > 0.08 && w !== 0) {
      const fy = w === 2 ? 0 : w === 4 ? 2 : w === 6 ? 0 : -2;
      rect(22, fy - 2, 26, fy + 2, rgb(255, 224, 96));
      rect(23, fy - 1, 25, fy + 1, rgb(255, 255, 240));
    }
  }

  // Minimap in the top-right corner
  drawMinimap(player: Player, map: Map, enemies: { x: number; y: number; isDead: boolean }[]) {
    const ctx = this.ctx;
    const cell = 4;
    const size = 11 * cell;
    const mx = SCREEN_W - size - 16, my = 16;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = 0.75;
    ctx.fillStyle = '#101418';
    ctx.fillRect(mx - 4, my - 4, size + 8, size + 8);
    const rad = player.angle * PI / 180;
    for (let gy = -5; gy <= 5; gy++) {
      for (let gx = -5; gx <= 5; gx++) {
        const wx = Math.floor(player.x) + gx, wy = Math.floor(player.y) + gy;
        if (wx < 0 || wx >= MAP_W || wy < 0 || wy >= MAP_H) continue;
        const w = map.wallGrid[wy][wx];
        if (w <= 0) continue;
        ctx.fillStyle = WALL_COLORS[w] ?? '#888888';
        ctx.fillRect(mx + (gx + 5) * cell, my + (gy + 5) * cell, cell, cell);
      }
    }
    // enemies as red dots
    for (const e of enemies) {
      if (e.isDead) continue;
      const gx = e.x - player.x, gy = e.y - player.y;
      if (Math.abs(gx) > 5.5 || Math.abs(gy) > 5.5) continue;
      ctx.fillStyle = '#e04040';
      ctx.fillRect(mx + (gx + 5.5) * cell, my + (gy + 5.5) * cell, cell, cell);
    }
    // player arrow
    ctx.fillStyle = '#40e070';
    const pcx = mx + 5.5 * cell, pcy = my + 5.5 * cell;
    ctx.beginPath();
    ctx.moveTo(pcx + Math.cos(rad) * cell * 1.4, pcy + Math.sin(rad) * cell * 1.4);
    ctx.lineTo(pcx + Math.cos(rad + 2.5) * cell, pcy + Math.sin(rad + 2.5) * cell);
    ctx.lineTo(pcx + Math.cos(rad - 2.5) * cell, pcy + Math.sin(rad - 2.5) * cell);
    ctx.fill();
    ctx.restore();
  }
}
