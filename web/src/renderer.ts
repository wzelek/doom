// Retro HUD renderer: draws onto a 512x384 2D canvas layered over the
// Three.js world canvas (both upscaled with nearest-neighbour by CSS —
// chunky pixel look). The 3D world itself lives in scene3d.ts.
// Includes a bitmap pixel font for HUD text (no TTF dependency).

import {
  RENDER_W, RENDER_H,
  PI, MAP_W, MAP_H, WALL_COLORS,
  WEAPON_FIST, WEAPON_SHOTGUN, WEAPON_CHAINGUN,
  WEAPON_ROCKET_LAUNCHER, WEAPON_PLASMA, WEAPON_BFG,
  MODE_SURVIVAL, MODE_DM, FRAG_LIMIT,
} from './types.js';
import { Player } from './player.js';
import { Map, PROPS } from './map.js';
import { t, foldChar } from './i18n.js';

// i18n keys for HUD vocabulary (weapon / mode names)
const WPN_KEY = ['wpn.fist', 'wpn.pistol', 'wpn.shotgun', 'wpn.chaingun',
  'wpn.rocket', 'wpn.plasma', 'wpn.bfg'];
const MODE_KEY = ['mode.coop', 'mode.survival', 'mode.dm'];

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
  // Polish strings carry ogonki; the font is ASCII-only: uppercase first,
  // then fold diacritics (i18n.foldChar), '?' as last resort.
  const up = GLYPHS[ch] ? ch
    : GLYPHS[ch.toUpperCase()] ? ch.toUpperCase()
    : foldChar(ch);
  const def = GLYPHS[up] ?? GLYPHS['?'];
  g = new Uint8Array(5 * 7);
  const rows = def.split('/');
  for (let y = 0; y < 7; y++)
    for (let x = 0; x < 5; x++)
      g[y * 5 + x] = rows[y][x] === '1' ? 1 : 0;
  glyphCache[ch] = g;
  return g;
}

// ABGR word -> css rgb() string
function css(color: number): string {
  return 'rgb(' + (color & 255) + ',' + ((color >> 8) & 255) + ',' + ((color >> 16) & 255) + ')';
}

// ---- renderer -----------------------------------------------------------------

export class Renderer {
  ctx!: CanvasRenderingContext2D;
  private canvas: HTMLCanvasElement;
  lastAmmoRect = { x: 0, y: 0, w: 0, h: 0 }; // render-space ammo plate rect
  // Bottom edge of the last drawn HUD block (story plates / left column),
  // so the message feed can stack below it instead of on top of it.
  storyBottom = 0;
  hudColBottom = 0;
  private vignette!: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.relayout();
  }

  // (Re)size the HUD backing store to the current internal resolution and
  // rebuild the vignette. Called once at boot and whenever the stage aspect
  // changes (phone rotation / resize).
  relayout() {
    const c = this.canvas;
    c.width = RENDER_W;
    c.height = RENDER_H;
    this.ctx = c.getContext('2d')!;
    this.ctx.imageSmoothingEnabled = false;
    this.vignette = this.genVignette();
  }

  // Soft corner darkening for depth (precomputed, same curve the raycaster used)
  private genVignette(): HTMLCanvasElement {
    const cv = document.createElement('canvas');
    cv.width = RENDER_W; cv.height = RENDER_H;
    const ctx = cv.getContext('2d')!;
    const img = ctx.createImageData(RENDER_W, RENDER_H);
    const d = img.data;
    const cx = RENDER_W / 2, cy = RENDER_H / 2;
    const inv = 1 / Math.hypot(cx, cy);
    for (let y = 0; y < RENDER_H; y++) {
      for (let x = 0; x < RENDER_W; x++) {
        const dx = (x - cx) * inv, dy = (y - cy) * inv;
        const dist = Math.sqrt(dx * dx + dy * dy); // 0 centre -> 1 corner
        const f = 1 - 0.30 * Math.pow(Math.max(0, dist - 0.45) / 0.55, 2.2);
        const i = (y * RENDER_W + x) * 4;
        d[i + 3] = ((1 - f) * 255) | 0;
      }
    }
    ctx.putImageData(img, 0, 0);
    return cv;
  }

  // Clear to transparent + vignette (the 3D world shows through from below)
  beginFrame() {
    this.ctx.clearRect(0, 0, RENDER_W, RENDER_H);
    this.ctx.drawImage(this.vignette, 0, 0);
  }

  // Draw a text string in the pixel font at (x, y)
  drawText(x: number, y: number, text: string, color: number, scale = 1) {
    const ctx = this.ctx;
    ctx.fillStyle = css(color);
    let cx = x | 0;
    for (const ch of text) {
      if (ch === ' ') { cx += 6 * scale; continue; }
      const g = glyph(ch);
      for (let gy = 0; gy < 7; gy++)
        for (let gx = 0; gx < 5; gx++)
          if (g[gy * 5 + gx])
            ctx.fillRect(cx + gx * scale, (y | 0) + gy * scale, scale, scale);
      cx += 6 * scale;
    }
  }

  drawTextShadow(x: number, y: number, text: string, color: number, scale = 1) {
    this.drawText(x + scale, y + scale, text, 0xff202020, scale);
    this.drawText(x, y, text, color, scale);
  }

  textWidth(text: string, scale = 1) { return text.length * 6 * scale - scale; }

  // Semi-transparent dark plate behind HUD text — readability over bright sky
  drawPlate(x: number, y: number, w: number, h: number) {
    this.ctx.fillStyle = 'rgba(3,3,6,0.48)';
    this.ctx.fillRect(x | 0, y | 0, Math.ceil(w), Math.ceil(h));
  }

  drawCrosshair(hitMarker = 0) {
    const cx = RENDER_W / 2, cy = RENDER_H / 2;
    const c = hitMarker > 0 ? 0xff4040ff : 0xffe0e0e0; // red flash on hit
    const dot = (x: number, y: number) => { // 2x2 pixel dot
      this.ctx.fillStyle = css(c);
      this.ctx.fillRect(cx + x, cy + y, 2, 2);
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
  // mp (optional): { mode, wave } — multiplayer mode line + scoreboard text
  drawHUD(player: Player, fps = 0, hitMarker = 0,
          mp?: { mode: number; wave: number }, touch = false,
          stats?: { coins: number; diamonds: number; nova: number; invuln: number },
          layout?: { colY: number }) {
    const hp = Math.max(0, Math.ceil(player.health));
    const hpCol = hp > 60 ? 0xff50e050 : hp > 25 ? 0xff50d0e0 : 0xff4040f0;
    const hpText = 'HP ' + hp;
    const colY = layout?.colY ?? 10;
    this.drawPlate(10, colY, this.textWidth(hpText, 4) + 12, 34);
    this.drawTextShadow(16, colY + 6, hpText, hpCol, 4);
    let ty = colY + 42;
    if (player.armor > 0) {
      const armText = t('hud.arm') + ' ' + Math.ceil(player.armor);
      this.drawPlate(10, ty - 5, this.textWidth(armText, 2) + 12, 19);
      this.drawTextShadow(16, ty, armText, 0xff40c0e0, 2);
      ty += 20;
    }
    if (mp) {
      // mode line: game mode + wave / frag progress
      let modeText = t(MODE_KEY[mp.mode] ?? 'mode.coop');
      if (mp.mode === MODE_SURVIVAL) modeText = mp.wave > 0 ? t('hud.wave') + ' ' + mp.wave : t('hud.getready');
      if (mp.mode === MODE_DM) modeText = t('hud.frags') + ' ' + player.frags + '/' + FRAG_LIMIT;
      this.drawPlate(10, ty - 5, this.textWidth(modeText, 2) + 12, 19);
      this.drawTextShadow(16, ty, modeText,
        mp.mode === MODE_DM ? 0xffff8040 : 0xff60e060, 2);
      ty += 20;
    }
    if (stats) {
      // collectibles: coin counter + diamond/nova progress
      const cText = t('hud.coins') + ' ' + stats.coins;
      this.drawPlate(10, ty - 5, this.textWidth(cText, 2) + 12, 19);
      this.drawTextShadow(16, ty, cText, 0xffffc828, 2);
      ty += 20;
      const dText = stats.nova > 0 ? t('hud.nova') + ' x' + stats.nova
        : t('hud.gems') + ' ' + (stats.diamonds % 5) + '/5';
      this.drawPlate(10, ty - 5, this.textWidth(dText, 2) + 12, 19);
      this.drawTextShadow(16, ty, dText, 0xff58b0ff, 2);
      ty += 20;
    }
    if (fps > 0) {
      const fpsText = 'FPS ' + Math.floor(fps);
      this.drawPlate(10, ty - 5, this.textWidth(fpsText, 2) + 12, 19);
      this.drawTextShadow(16, ty, fpsText, 0xff909090, 2);
      ty += 20;
    }
    this.hudColBottom = ty;
    const wn = t(WPN_KEY[player.currentWeapon] ?? 'wpn.pistol');
    // every weapon has its own stash — show the right one with its own label
    let ammo = player.bullets, ammoLabel = t('ammo.bullets');
    if (player.currentWeapon === WEAPON_SHOTGUN) { ammo = player.shells; ammoLabel = t('ammo.shells'); }
    else if (player.currentWeapon === WEAPON_CHAINGUN) { ammo = player.belts; ammoLabel = t('ammo.belts'); }
    else if (player.currentWeapon === WEAPON_ROCKET_LAUNCHER) { ammo = player.rocketAmmo; ammoLabel = t('ammo.rockets'); }
    else if (player.currentWeapon === WEAPON_PLASMA) { ammo = player.plasmaAmmo; ammoLabel = t('ammo.cells'); }
    else if (player.currentWeapon === WEAPON_BFG) { ammo = player.bfgAmmo; ammoLabel = t('ammo.bfg'); }
    const ammoText = player.currentWeapon !== WEAPON_FIST ? ammoLabel + ' ' + ammo : '';
    const wW = Math.max(this.textWidth(wn, 2), this.textWidth(ammoText, 2)) + 12;
    const wH = ammoText ? 42 : 22;
    // Touch devices: the FIRE button owns the bottom-right corner, so the
    // ammo plate centers at the bottom instead of overlapping it.
    const wx = touch ? (RENDER_W - wW) / 2 : RENDER_W - 16 - wW;
    // remembered for the mobile test's "controls don't cover the HUD" check
    this.lastAmmoRect = { x: wx, y: RENDER_H - 46, w: wW, h: wH };
    this.drawPlate(wx, RENDER_H - 46, wW, wH);
    const wnX = touch ? wx + (wW - this.textWidth(wn, 2)) / 2
      : RENDER_W - 16 - this.textWidth(wn, 2);
    this.drawTextShadow(wnX, RENDER_H - 40, wn, 0xff30a0f0, 2);
    if (ammoText) {
      const amX = touch ? wx + (wW - this.textWidth(ammoText, 2)) / 2
        : RENDER_W - 16 - this.textWidth(ammoText, 2);
      this.drawTextShadow(amX, RENDER_H - 22, ammoText, 0xffe8e8e8, 2);
    }
    const killText =
      mp && mp.mode === MODE_DM
        ? t('hud.frags') + ' ' + player.frags + '  ' + t('hud.deaths') + ' ' + player.deaths
        : mp && mp.mode === MODE_SURVIVAL
          ? t('hud.wave') + ' ' + mp.wave + '  ' + t('hud.kills') + ' ' + player.kills
          : player.totalEnemies > 0
            ? t('hud.kills') + ' ' + player.kills + '/' + player.totalEnemies
            : t('hud.kills') + ' ' + player.kills;
    this.drawPlate(10, RENDER_H - 28, this.textWidth(killText, 2) + 12, 19);
    this.drawTextShadow(16, RENDER_H - 22, killText, 0xffd0d0d0, 2);
    this.drawCrosshair(hitMarker);
    this.drawHitDir(player);
    if (stats && stats.invuln > 0) {
      // pink crystal shield: banner under the pause button + soft border glow
      const txt = t('hud.invuln') + ' ' + Math.ceil(stats.invuln) + 's';
      const w = this.textWidth(txt, 2);
      this.drawPlate((RENDER_W - w - 12) / 2, 60, w + 12, 19);
      this.drawTextShadow((RENDER_W - w) / 2, 66, txt, 0xffff6cd0, 2);
      const ctx = this.ctx;
      ctx.save();
      ctx.globalAlpha = 0.22 + 0.1 * Math.sin(stats.invuln * 6);
      ctx.strokeStyle = '#ff6cd0';
      ctx.lineWidth = 6;
      ctx.strokeRect(3, 3, RENDER_W - 6, RENDER_H - 6);
      ctx.restore();
    }
  }

  // Red arrow circling the crosshair, pointing at whatever just hurt you
  // (relative bearing in player.hitDir, 0 = straight ahead). Fades out with
  // hitDirT — hit from off-screen no longer leaves you guessing.
  private drawHitDir(player: Player) {
    if (player.hitDirT <= 0) return;
    const ctx = this.ctx;
    const a = player.hitDir * PI / 180;
    const R = Math.min(RENDER_W, RENDER_H) * 0.30;
    ctx.save();
    ctx.globalAlpha = Math.min(1, player.hitDirT / 0.35);
    ctx.translate(RENDER_W / 2, RENDER_H / 2);
    ctx.rotate(a);
    ctx.fillStyle = '#ff3838';
    ctx.beginPath();
    ctx.moveTo(0, -R - 8);   // tip points away from the centre
    ctx.lineTo(-7, -R + 2);
    ctx.lineTo(7, -R + 2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Weapon sprite drawn as chunky pixel gun in bottom-center (procedural, 4x scale)
  drawWeapon(player: Player) {
    const rgb = (r: number, g: number, b: number) =>
      'rgb(' + r + ',' + g + ',' + b + ')';
    const ctx = this.ctx;
    const bob = Math.sin(player.bobPhase) * player.bobAmount * 0.5;
    const kick = player.weaponTimer > 0 ? player.weaponTimer * 60 : 0;
    const S = 4; // pixel scale
    const ox = Math.floor(RENDER_W / 2 - 24 * S);
    const oy = Math.floor(RENDER_H - 46 * S + Math.abs(bob) * 4 + kick);
    const w = player.currentWeapon;
    const set = (x: number, y: number, col: string) => {
      ctx.fillStyle = col;
      ctx.fillRect(ox + x * S, oy + y * S, S, S);
    };
    const rect = (x0: number, y0: number, x1: number, y1: number, col: string) => {
      ctx.fillStyle = col;
      ctx.fillRect(ox + x0 * S, oy + y0 * S, (x1 - x0 + 1) * S, (y1 - y0 + 1) * S);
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

  // Brief warm screen flash when firing (f: 0..0.16, from weaponTimer)
  drawMuzzleFlash(f: number) {
    this.ctx.fillStyle = 'rgba(255,236,196,' + (f * 0.5).toFixed(3) + ')';
    this.ctx.fillRect(0, 0, RENDER_W, RENDER_H);
  }

  // Red wash when hurt (f: 0..0.4, from hurtTimer)
  drawDamageFlash(f: number) {
    this.ctx.fillStyle = 'rgba(210,30,20,' + (f * 0.5).toFixed(3) + ')';
    this.ctx.fillRect(0, 0, RENDER_W, RENDER_H);
  }

  // Full-screen tint (death / victory / pause dimming)
  drawTint(fill: string) {
    this.ctx.fillStyle = fill;
    this.ctx.fillRect(0, 0, RENDER_W, RENDER_H);
  }

  // Minimap in the top-right corner (drawn last, so screen tints don't dim it)
  drawMinimap(player: Player, map: Map, enemies: { x: number; y: number; isDead: boolean }[]) {
    const ctx = this.ctx;
    const cell = 3;
    const size = 11 * cell;
    const mx = RENDER_W - size - 12, my = 12;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = 0.75;
    ctx.fillStyle = '#101418';
    ctx.fillRect(mx - 3, my - 3, size + 6, size + 6);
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
    // vegetation: trees/rocks as dots (bushes too small to read on a 3px cell)
    for (const pr of PROPS) {
      if (pr.type !== 0 && pr.type !== 1 && pr.type !== 3) continue;
      const gx = pr.x - player.x, gy = pr.y - player.y;
      if (Math.abs(gx) > 5.5 || Math.abs(gy) > 5.5) continue;
      ctx.fillStyle = pr.type === 3 ? '#8a8a86' : '#2f6122';
      const s = pr.type === 3 ? 2 : 3;
      ctx.fillRect(mx + (gx + 5.5) * cell - s / 2, my + (gy + 5.5) * cell - s / 2, s, s);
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
