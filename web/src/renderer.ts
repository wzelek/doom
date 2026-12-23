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
import { MASTERY_ROMAN } from './progress.js';

// i18n keys for HUD vocabulary (weapon / mode names)
export const WPN_KEY = ['wpn.fist', 'wpn.pistol', 'wpn.shotgun', 'wpn.chaingun',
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
  // Polish diacritics (uppercase; glyph() uppercases lowercase input, so one
  // entry per letter covers both). Marks that need headroom sit on row 0 with
  // the base letter compressed to six rows — ogonki (Ą Ę) hang on row 6.
  'Ą': '01110/10001/10001/11111/10001/10001/00110',
  'Ć': '00010/01110/10001/10000/10000/10001/01110',
  'Ę': '11111/10000/11110/10000/10000/11111/00110',
  'Ł': '10000/10010/10100/11000/10000/10000/11111',
  'Ń': '00010/10001/11001/10101/10011/10001/10001',
  'Ó': '00010/01110/10001/10001/10001/10001/01110',
  'Ś': '00010/01111/10000/01110/00001/00001/11110',
  'Ź': '00010/11111/00010/00100/01000/10000/11111',
  'Ż': '00100/11111/00010/00100/01000/10000/11111',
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
// Test hook: which GLYPHS key a character resolves to (lowercase folds to
// uppercase; unknown chars fall back to '?'). Unit tests pin the Polish
// diacritic coverage with this.
export function glyphKey(ch: string): string {
  return GLYPHS[ch] ? ch
    : GLYPHS[ch.toUpperCase()] ? ch.toUpperCase()
      : foldChar(ch);
}
function glyph(ch: string): Uint8Array {
  let g = glyphCache[ch];
  if (g) return g;
  // Uppercase first, then the i18n folder for anything the font lacks; the
  // Polish diacritics have real glyphs now (Ą…Ż), the folder is the safety net.
  const up = glyphKey(ch);
  const def = GLYPHS[up] ?? GLYPHS['?'];
  g = new Uint8Array(5 * 7);
  const rows = def.split('/');
  for (let y = 0; y < 7; y++)
    for (let x = 0; x < 5; x++)
      g[y * 5 + x] = rows[y][x] === '1' ? 1 : 0;
  glyphCache[ch] = g;
  return g;
}

// 7x7 HUD collectible icons (drawn at the current UI pixel scale).
const ICON_COIN = [
  '..kkk..',
  '.kghgk.',
  'kghggdk',
  'kgghgdk',
  'kgggddk',
  '.kdddk.',
  '..kkk..',
];
const PAL_COIN: Record<string, string> = {
  k: '#4a2a08', g: '#f5c63c', h: '#fff5b0', d: '#b87818',
};
const ICON_DIAMOND = [
  '...k...',
  '..khk..',
  '.khggk.',
  'khgggdk',
  '.kggdk.',
  '..kdk..',
  '...k...',
];
const PAL_DIAMOND: Record<string, string> = {
  k: '#0d2f5c', h: '#e6ffff', g: '#5fd6ff', d: '#2b8fe0',
};
const ICON_NOVA = [
  '...k...',
  '..khk..',
  '.khbhk.',
  'khbwbhk',
  '.khbhk.',
  '..khk..',
  '...k...',
];
const PAL_NOVA: Record<string, string> = {
  k: '#5a2a00', b: '#ffae2e', h: '#ffd75e', w: '#ffffff',
};

// ABGR word -> css rgb() string
function css(color: number): string {
  return 'rgb(' + (color & 255) + ',' + ((color >> 8) & 255) + ',' + ((color >> 16) & 255) + ')';
}

// Standalone pixel-font painting on any 2D context. The HUD's drawText is a
// thin wrapper over this; scene3d.ts reuses it to bake player nametags into
// sprite textures, so the font lives in exactly one place.
export function drawGlyphText(ctx: CanvasRenderingContext2D, x: number, y: number,
                              text: string, color: number, scale = 1) {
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

// ---- renderer -----------------------------------------------------------------

export class Renderer {
  ctx!: CanvasRenderingContext2D;
  private canvas: HTMLCanvasElement;
  lastAmmoRect = { x: 0, y: 0, w: 0, h: 0 }; // render-space ammo plate rect
  // Bottom edge of the last drawn HUD block (story plates / left column),
  // so the message feed can stack below it instead of on top of it.
  storyBottom = 0;
  hudColBottom = 0;
  hudColTop = 0;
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
    drawGlyphText(this.ctx, x, y, text, color, scale);
  }

  drawTextShadow(x: number, y: number, text: string, color: number, scale = 1) {
    this.drawText(x + scale, y + scale, text, 0xff202020, scale);
    this.drawText(x, y, text, color, scale);
  }

  textWidth(text: string, scale = 1) { return text.length * 6 * scale - scale; }

  // Compact pixel-font scale for the HUD: desktop canvases are upscaled ~2x
  // by CSS so scale 1 stays crisp and readable (~14 CSS px); phones render
  // near 1:1 and keep scale 2. Falls back to scale 2 if layout is unavailable.
  hudScale(): number {
    const rect = this.canvas.getBoundingClientRect?.();
    const cw = (rect && rect.width) || this.canvas.clientWidth || RENDER_W * 2;
    return cw / RENDER_W >= 1.5 ? 1 : 2;
  }

  // Word-wrap text to maxW in pixel-font units (hard-splits long tokens).
  wrapText(text: string, scale: number, maxW: number): string[] {
    if (this.textWidth(text, scale) <= maxW) return [text];
    const lines: string[] = [];
    let cur = '';
    for (const word of text.split(' ')) {
      const next = cur ? cur + ' ' + word : word;
      if (cur && this.textWidth(next, scale) > maxW) {
        lines.push(cur);
        cur = word;
      } else cur = next;
    }
    if (cur) lines.push(cur);
    const out: string[] = [];
    for (const ln of lines) {
      if (this.textWidth(ln, scale) <= maxW) { out.push(ln); continue; }
      let part = '';
      for (const ch of ln) {
        if (part && this.textWidth(part + ch, scale) > maxW) {
          out.push(part);
          part = ch;
        } else part += ch;
      }
      if (part) out.push(part);
    }
    return out;
  }

  // Tiny 7x7 pixel icon grid -> crisp fillRects (used for coin/diamond HUD
  // counters so no translated words are needed).
  private drawIcon(grid: string[], colors: Record<string, string>,
                   x: number, y: number, s: number) {
    const ctx = this.ctx;
    for (let r = 0; r < grid.length; r++) {
      const row = grid[r];
      for (let c = 0; c < row.length; c++) {
        const col = colors[row[c]];
        if (!col) continue;
        ctx.fillStyle = col;
        ctx.fillRect(x + c * s, y + r * s, s, s);
      }
    }
  }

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
  drawHUD(player: Player, hitMarker = 0,
          mp?: { mode: number; wave: number }, touch = false,
          stats?: { coins: number; diamonds: number; nova: number; invuln: number;
                    xp?: { level: number; into: number; need: number };
                    mastery?: number },
          layout?: { colY: number }) {
    const hp = Math.max(0, Math.ceil(player.health));
    const hpCol = hp > 60 ? 0xff50e050 : hp > 25 ? 0xff50d0e0 : 0xff4040f0;
    const hpText = 'HP ' + hp;
    // Compact responsive type: one shared small scale (u) for everything —
    // HP used to sit one step larger, but the user asked for smaller text, so
    // the whole column reads at u now (colour + plate still carry the HP
    // emphasis). The column sits a bit lower than the old top-edge layout so
    // it clears the minimap/top corner cleanly.
    const u = this.hudScale();
    const hpS = u;
    const colX = 10;
    const colY = layout?.colY ?? 18;
    this.hudColTop = colY;
    const rowH = 7 * u + 5;
    const pad = Math.floor((rowH - 7 * u) / 2);
    const hpW = this.textWidth(hpText, hpS) + 12;
    const hpH = 7 * hpS + 6;
    this.drawPlate(colX, colY, hpW, hpH);
    this.drawTextShadow(colX + 6, colY + 3, hpText, hpCol, hpS);
    let ty = colY + hpH + 3;
    const textRow = (txt: string, color: number) => {
      this.drawPlate(colX, ty, this.textWidth(txt, u) + 12, rowH);
      this.drawTextShadow(colX + 6, ty + pad, txt, color, u);
      ty += rowH + 2;
    };
    const iconRow = (icon: string[], pal: Record<string, string>, txt: string, color: number) => {
      const iconW = 7 * u;
      const tw = this.textWidth(txt, u);
      const w = 6 + iconW + 4 + tw + 6;
      this.drawPlate(colX, ty, w, rowH);
      this.drawIcon(icon, pal, colX + 6, ty + pad, u);
      this.drawTextShadow(colX + 6 + iconW + 4, ty + pad, txt, color, u);
      ty += rowH + 2;
    };
    if (player.armor > 0) textRow(t('hud.arm') + ' ' + Math.ceil(player.armor), 0xff40c0e0);
    if (mp) {
      // mode line: game mode + wave / frag progress
      let modeText = t(MODE_KEY[mp.mode] ?? 'mode.coop');
      if (mp.mode === MODE_SURVIVAL) modeText = mp.wave > 0 ? t('hud.wave') + ' ' + mp.wave : t('hud.getready');
      if (mp.mode === MODE_DM) modeText = t('hud.frags') + ' ' + player.frags + '/' + FRAG_LIMIT;
      textRow(modeText, mp.mode === MODE_DM ? 0xffff8040 : 0xff60e060);
    }
    if (stats) {
      // collectibles: icon counters instead of word labels (language-neutral)
      iconRow(ICON_COIN, PAL_COIN, String(stats.coins), 0xffffd050);
      iconRow(ICON_DIAMOND, PAL_DIAMOND, (stats.diamonds % 5) + '/5', 0xff7cd4ff);
      if (stats.nova > 0) iconRow(ICON_NOVA, PAL_NOVA, 'x' + stats.nova, 0xffffe070);
      if (stats.xp) {
        // gamification: LV badge + gold XP progress bar under the stat rows
        const xp = stats.xp;
        const lvText = 'LV ' + xp.level;
        const tw = this.textWidth(lvText, u);
        const barW = 56;
        const barH = 5;
        this.drawPlate(colX, ty, 12 + tw + 6 + barW, rowH);
        this.drawTextShadow(colX + 6, ty + pad, lvText, 0xffffd050, u);
        const bx = colX + 6 + tw + 6;
        const by = ty + Math.floor((rowH - barH) / 2);
        const ctx = this.ctx;
        ctx.fillStyle = 'rgba(24,18,4,0.92)';
        ctx.fillRect(bx, by, barW, barH);
        const frac = Math.max(0, Math.min(1, xp.into / Math.max(1, xp.need)));
        ctx.fillStyle = '#ffd050';
        ctx.fillRect(bx, by, Math.round(barW * frac), barH);
        ctx.strokeStyle = 'rgba(255,224,140,0.5)';
        ctx.lineWidth = 1;
        ctx.strokeRect(bx + 0.5, by + 0.5, barW - 1, barH - 1);
        ty += rowH + 2;
      }
    }
    this.hudColBottom = ty;
    const wn = t(WPN_KEY[player.currentWeapon] ?? 'wpn.pistol') +
      // mastery tier badge: "PISTOL II" once the weapon has leveled up
      ((stats?.mastery ?? 0) > 0
        ? ' ' + MASTERY_ROMAN[Math.min(3, stats!.mastery!)] : '');
    // every weapon has its own stash — show the right one with its own label
    let ammo = player.bullets, ammoLabel = t('ammo.bullets');
    if (player.currentWeapon === WEAPON_SHOTGUN) { ammo = player.shells; ammoLabel = t('ammo.shells'); }
    else if (player.currentWeapon === WEAPON_CHAINGUN) { ammo = player.belts; ammoLabel = t('ammo.belts'); }
    else if (player.currentWeapon === WEAPON_ROCKET_LAUNCHER) { ammo = player.rocketAmmo; ammoLabel = t('ammo.rockets'); }
    else if (player.currentWeapon === WEAPON_PLASMA) { ammo = player.plasmaAmmo; ammoLabel = t('ammo.cells'); }
    else if (player.currentWeapon === WEAPON_BFG) { ammo = player.bfgAmmo; ammoLabel = t('ammo.bfg'); }
    const ammoText = player.currentWeapon !== WEAPON_FIST ? ammoLabel + ' ' + ammo : '';
    const wW = Math.max(this.textWidth(wn, u), this.textWidth(ammoText, u)) + 12;
    const wH = ammoText ? 14 * u + 9 : 7 * u + 6;
    // Touch devices: the FIRE button owns the bottom-right corner, so the
    // ammo plate centers at the bottom instead of overlapping it.
    const wx = touch ? (RENDER_W - wW) / 2 : RENDER_W - 12 - wW;
    const wy = RENDER_H - 8 - wH;
    // remembered for the mobile test's "controls don't cover the HUD" check
    this.lastAmmoRect = { x: wx, y: wy, w: wW, h: wH };
    this.drawPlate(wx, wy, wW, wH);
    const wnX = touch ? wx + (wW - this.textWidth(wn, u)) / 2
      : RENDER_W - 12 - this.textWidth(wn, u);
    this.drawTextShadow(wnX, wy + 3, wn, 0xff30a0f0, u);
    if (ammoText) {
      const amX = touch ? wx + (wW - this.textWidth(ammoText, u)) / 2
        : RENDER_W - 12 - this.textWidth(ammoText, u);
      this.drawTextShadow(amX, wy + 7 * u + 6, ammoText, 0xffe8e8e8, u);
    }
    const killText =
      mp && mp.mode === MODE_DM
        ? t('hud.frags') + ' ' + player.frags + '  ' + t('hud.deaths') + ' ' + player.deaths
        : mp && mp.mode === MODE_SURVIVAL
          ? t('hud.wave') + ' ' + mp.wave + '  ' + t('hud.kills') + ' ' + player.kills
          : player.totalEnemies > 0
            ? t('hud.kills') + ' ' + player.kills + '/' + player.totalEnemies
            : t('hud.kills') + ' ' + player.kills;
    const killH = 7 * u + 6;
    this.drawPlate(colX, RENDER_H - killH - 8, this.textWidth(killText, u) + 12, killH);
    this.drawTextShadow(colX + 6, RENDER_H - killH - 8 + 3, killText, 0xffd0d0d0, u);
    this.drawCrosshair(hitMarker);
    this.drawHitDir(player);
    if (stats && stats.invuln > 0) {
      // pink crystal shield: banner under the pause button + soft border glow
      const txt = t('hud.invuln') + ' ' + Math.ceil(stats.invuln) + 's';
      const w = this.textWidth(txt, u);
      const bh = 7 * u + 6;
      this.drawPlate((RENDER_W - w - 12) / 2, 60, w + 12, bh);
      this.drawTextShadow((RENDER_W - w) / 2, 63, txt, 0xffff6cd0, u);
      const ctx = this.ctx;
      ctx.save();
      ctx.globalAlpha = 0.22 + 0.1 * Math.sin(stats.invuln * 6);
      ctx.strokeStyle = '#ff6cd0';
      ctx.lineWidth = 6;
      ctx.strokeRect(3, 3, RENDER_W - 6, RENDER_H - 6);
      ctx.restore();
    }
  }

  // Direction indicator circling the crosshair, pointing at whatever just
  // hurt you (relative bearing in player.hitDir, 0 = straight ahead). Fades
  // out with hitDirT — hit from off-screen no longer leaves you guessing.
  // Red triangle = critter; orange diamond = another player (PvP tell).
  private drawHitDir(player: Player) {
    if (player.hitDirT <= 0) return;
    const ctx = this.ctx;
    const a = player.hitDir * PI / 180;
    const R = Math.min(RENDER_W, RENDER_H) * 0.30;
    ctx.save();
    ctx.globalAlpha = Math.min(1, player.hitDirT / 0.35);
    ctx.translate(RENDER_W / 2, RENDER_H / 2);
    ctx.rotate(a);
    ctx.beginPath();
    if (player.hitPvp) {
      // diamond: tip away from the centre, wide waist — reads differently
      // from the critter triangle at a glance, even in peripheral vision
      ctx.fillStyle = '#ffa028';
      ctx.moveTo(0, -R - 10);
      ctx.lineTo(8, -R);
      ctx.lineTo(0, -R + 10);
      ctx.lineTo(-8, -R);
    } else {
      ctx.fillStyle = '#ff3838';
      ctx.moveTo(0, -R - 8);   // tip points away from the centre
      ctx.lineTo(-7, -R + 2);
      ctx.lineTo(7, -R + 2);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Brief colored screen flash when firing (f: 0..0.16, from weaponTimer)
  drawMuzzleFlash(f: number, weapon = 1) {
    const col = weapon === 5 ? '120,200,255'
      : weapon === 6 ? '120,255,150'
      : weapon === 4 ? '255,190,110'
      : '255,236,196';
    this.ctx.fillStyle = 'rgba(' + col + ',' + (f * 0.5).toFixed(3) + ')';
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
  drawMinimap(player: Player, map: Map, enemies: { x: number; y: number; isDead: boolean }[],
              target?: { x: number; y: number } | null) {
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
    // campaign objective beacon: gold diamond, clamped to the minimap rim
    // with a direction hint when the target is outside the local 11x11 view
    if (target) {
      const gx = target.x - player.x, gy = target.y - player.y;
      let px = gx * cell, py = gy * cell;
      const lim = 5.5 * cell - 3;
      if (Math.abs(gx) > 5.5 || Math.abs(gy) > 5.5) {
        const a = Math.atan2(gy, gx);
        px = Math.cos(a) * lim; py = Math.sin(a) * lim;
      }
      const cx = mx + 5.5 * cell + px, cy = my + 5.5 * cell + py;
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#ffe060';
      ctx.beginPath();
      ctx.moveTo(cx, cy - 4); ctx.lineTo(cx + 4, cy);
      ctx.lineTo(cx, cy + 4); ctx.lineTo(cx - 4, cy);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#6a3c00';
      ctx.fillRect(cx - 1, cy - 1, 2, 2);
      ctx.globalAlpha = 0.75;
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
