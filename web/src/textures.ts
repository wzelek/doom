// Procedural pixel-art textures.
// Textures are TEX_SIZE^2 real pixels designed on a TEX_LOGICAL^2 logical grid
// (each logical pixel is a BxB block of real pixels). The fine 64x64 logical
// grid plus shape primitives (discs, ellipses, rounded rects, gradients) means
// shapes are drawn as real shapes — round heads, curved bricks, bevelled
// plates — while still quantizing to chunky pixels: the retro look at a finer
// grain instead of everything being stacked squares.
// Pixel format: Uint32 ABGR (little-endian) — directly usable as ImageData.

import {
  TEX_SIZE, TEX_LOGICAL, NUM_SPRITE_TYPES,
  TEX_WALL_BASE, TEX_ENEMY_BASE, TEX_PICKUP_BASE, TEX_PROJ_BASE, TEX_FLOOR_BASE,
  TEX_FLOOR_MIP1, TEX_FLOOR_MIP2, TEX_PLAYER_BASE,
} from './types.js';
import { activeTheme, type WorldTheme } from './themes.js';

export type Texture = Uint32Array;

type RGB = [number, number, number];

const B = TEX_SIZE / TEX_LOGICAL; // block size: logical pixel -> BxB real pixels

// ---- helpers -------------------------------------------------------------

function newTex(): Texture {
  return new Uint32Array(TEX_SIZE * TEX_SIZE);
}

function px(t: Texture, x: number, y: number, r: number, g: number, b: number, a = 255) {
  if (x < 0 || y < 0 || x >= TEX_SIZE || y >= TEX_SIZE) return;
  r = r < 0 ? 0 : r > 255 ? 255 : r | 0;
  g = g < 0 ? 0 : g > 255 ? 255 : g | 0;
  b = b < 0 ? 0 : b > 255 ? 255 : b | 0;
  t[y * TEX_SIZE + x] = (a << 24) | (b << 16) | (g << 8) | r;
}

// One logical pixel: fills its BxB real-pixel block (the shape primitives
// quantize to this grid, so shapes keep the chunky pixel grain).
function lp(t: Texture, lx: number, ly: number, c: RGB, a = 255) {
  for (let dy = 0; dy < B; dy++)
    for (let dx = 0; dx < B; dx++)
      px(t, lx * B + dx, ly * B + dy, c[0], c[1], c[2], a);
}

// Deterministic hash noise in [0,1)
function hash(x: number, y: number, seed = 0): number {
  let n = (x | 0) * 374761393 + (y | 0) * 668265263 + (seed | 0) * 1442695041;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  n = n ^ (n >>> 16);
  return (n >>> 0) / 4294967296;
}

function shade(c: RGB, f: number): RGB { return [c[0] * f, c[1] * f, c[2] * f]; }
// Per-pixel noise jitter so flat shape fills keep a hand-painted grain.
function ncol(c: RGB, lx: number, ly: number, seed: number, amp: number): RGB {
  if (!amp) return c;
  const n = (hash(lx, ly, seed) - 0.5) * 2 * amp;
  return [c[0] + n, c[1] + n, c[2] + n];
}

// ---- shape primitives (logical coords, fractional centres allowed) --------

function rect(t: Texture, x0: number, y0: number, x1: number, y1: number,
              c: RGB, seed = 0, amp = 0) {
  for (let ly = y0; ly <= y1; ly++)
    for (let lx = x0; lx <= x1; lx++)
      lp(t, lx, ly, ncol(c, lx, ly, seed, amp));
}

// Rounded rect: x0..x1 / y0..y1 inclusive bounds, corner radius in logical px.
function rrect(t: Texture, x0: number, y0: number, x1: number, y1: number,
               rad: number, c: RGB, seed = 0, amp = 0) {
  const cx = (x0 + x1 + 1) / 2, cy = (y0 + y1 + 1) / 2;
  const hw = (x1 - x0 + 1) / 2, hh = (y1 - y0 + 1) / 2;
  for (let ly = y0; ly <= y1; ly++)
    for (let lx = x0; lx <= x1; lx++) {
      const qx = Math.max(Math.abs(lx + 0.5 - cx) - (hw - rad), 0);
      const qy = Math.max(Math.abs(ly + 0.5 - cy) - (hh - rad), 0);
      if (qx * qx + qy * qy <= rad * rad) lp(t, lx, ly, ncol(c, lx, ly, seed, amp));
    }
}

function ellipse(t: Texture, cx: number, cy: number, rx: number, ry: number,
                 c: RGB, seed = 0, amp = 0) {
  for (let ly = Math.floor(cy - ry); ly <= Math.ceil(cy + ry); ly++)
    for (let lx = Math.floor(cx - rx); lx <= Math.ceil(cx + rx); lx++) {
      const dx = (lx + 0.5 - cx) / rx, dy = (ly + 0.5 - cy) / ry;
      if (dx * dx + dy * dy <= 1) lp(t, lx, ly, ncol(c, lx, ly, seed, amp));
    }
}

function disc(t: Texture, cx: number, cy: number, r: number,
              c: RGB, seed = 0, amp = 0) {
  ellipse(t, cx, cy, r, r, c, seed, amp);
}

// Radial gradient disc: rings of colour from the centre out.
function radial(t: Texture, cx: number, cy: number, rings: [number, RGB][]) {
  for (let ly = 0; ly < TEX_LOGICAL; ly++)
    for (let lx = 0; lx < TEX_LOGICAL; lx++) {
      const d = Math.hypot(lx + 0.5 - cx, ly + 0.5 - cy);
      for (let i = rings.length - 1; i >= 0; i--)
        if (d <= rings[i][0]) { lp(t, lx, ly, rings[i][1]); break; }
    }
}

// Relief pass: emboss the texture from its own luminance gradient (light from
// the top-left). Shape fills still have hard logical-pixel borders, so the
// gradient reads as raised/chiselled edges without touching any generator.
// Applied in place.
function emboss(t: Texture, k: number): void {
  const lum = new Float32Array(TEX_SIZE * TEX_SIZE);
  for (let i = 0; i < lum.length; i++) {
    const c = t[i];
    lum[i] = (c & 255) * 0.3 + ((c >> 8) & 255) * 0.5 + ((c >> 16) & 255) * 0.2;
  }
  const at = (x: number, y: number): number => {
    const cx = x < 0 ? 0 : x >= TEX_SIZE ? TEX_SIZE - 1 : x;
    const cy = y < 0 ? 0 : y >= TEX_SIZE ? TEX_SIZE - 1 : y;
    return lum[cy * TEX_SIZE + cx];
  };
  for (let y = 0; y < TEX_SIZE; y++) {
    for (let x = 0; x < TEX_SIZE; x++) {
      const i = y * TEX_SIZE + x;
      const c = t[i];
      const sh = (at(x - 1, y) - at(x + 1, y) + at(x, y - 1) - at(x, y + 1)) * k;
      const cl = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v) | 0;
      const r = cl((c & 255) + sh);
      const g = cl(((c >> 8) & 255) + sh);
      const b = cl(((c >> 16) & 255) + sh);
      t[i] = (c & 0xff000000) | (b << 16) | (g << 8) | r;
    }
  }
}

// ---- wall textures ---------------------------------------------------------

// 1. Stone (gray speckled noise with broad tonal drift)
// Per-theme weathering post-pass: snow caps, crack veins, sediment strata,
// moss patches, wet sheen and film grain painted straight onto the generated
// pixels. This is what turns "stone" into snowed basalt or sandstone strata
// instead of a hue shift over the same canvas.
function surfaceWeather(t: Uint32Array, p: WorldTheme['tex']): void {
  const S = TEX_SIZE;
  const cl = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v) | 0;
  const get = (i: number) => {
    const c = t[i];
    return [c & 255, (c >> 8) & 255, (c >> 16) & 255, (c >>> 24) & 255];
  };
  const set = (i: number, r: number, g: number, b: number, a: number) => {
    t[i] = ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
  };
  if (p.strata > 0) {
    for (let y = 0; y < S; y++) {
      const f = 1 + (Math.sin(y * 0.45) + Math.sin(y * 0.13 + 2)) * 0.06 * p.strata;
      for (let x = 0; x < S; x++) {
        const i = y * S + x;
        const [r, g, b, a] = get(i);
        set(i, cl(r * f), cl(g * f), cl(b * f), a);
      }
    }
  }
  if (p.wet > 0) {
    for (let y = Math.floor(S * 0.55); y < S; y++) {
      const k = p.wet * 0.35 * ((y / S - 0.55) / 0.45);
      for (let x = 0; x < S; x++) {
        const i = y * S + x;
        const [r, g, b, a] = get(i);
        set(i, cl(r * (1 - k)), cl(g * (1 - k * 0.8)), cl(b * (1 - k * 0.5)), a);
      }
    }
  }
  if (p.snowCap > 0) {
    const capH = Math.max(1, S * 0.4 * p.snowCap);
    for (let y = 0; y < capH; y++) {
      const k = p.snowCap * (1 - y / capH) * 0.85;
      for (let x = 0; x < S; x++) {
        const i = y * S + x;
        const [r, g, b, a] = get(i);
        set(i, cl(r + (255 - r) * k), cl(g + (255 - g) * k), cl(b + (255 - b) * k), a);
      }
    }
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++)
        if (hash(x, y, 91) > 1 - p.snowCap * 0.22) {
          const i = y * S + x;
          const [r, g, b, a] = get(i);
          set(i, cl(r + (250 - r) * 0.6), cl(g + (250 - g) * 0.6),
            cl(b + (255 - b) * 0.6), a);
        }
  }
  if (p.moss > 0) {
    let seed = 0x51ed;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    for (let patch = 0; patch < 7; patch++) {
      const cx = rnd() * S, cy = rnd() * S, r = 2 + rnd() * 4;
      for (let y = Math.max(0, (cy - r) | 0); y < Math.min(S, cy + r); y++)
        for (let x = Math.max(0, (cx - r) | 0); x < Math.min(S, cx + r); x++) {
          const d = Math.hypot(x - cx, y - cy);
          if (d > r) continue;
          const k = p.moss * 0.7 * (1 - d / r);
          const i = y * S + x;
          const [rr, gg, bb, aa] = get(i);
          set(i, cl(rr + (74 - rr) * k), cl(gg + (124 - gg) * k),
            cl(bb + (52 - bb) * k), aa);
        }
    }
  }
  if (p.cracks > 0) {
    let seed = 0x1234;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const n = Math.round(p.cracks * 7);
    for (let c = 0; c < n; c++) {
      let x = rnd() * S, y = rnd() * S;
      let ang = rnd() * Math.PI * 2;
      const steps = 4 + Math.floor(rnd() * 6);
      for (let st = 0; st < steps; st++) {
        const xi = x | 0, yi = y | 0;
        if (xi >= 0 && yi >= 0 && xi < S && yi < S) {
          const i = yi * S + xi;
          const [r, g, b, a] = get(i);
          set(i, cl(r * 0.55), cl(g * 0.55), cl(b * 0.55), a);
        }
        ang += (rnd() - 0.5) * 1.6;
        x += Math.cos(ang); y += Math.sin(ang);
      }
    }
  }
  if (p.grain > 0) {
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const i = y * S + x;
        const [r, g, b, a] = get(i);
        const n = (hash(x, y, 7) - 0.5) * p.grain * 30;
        set(i, cl(r + n), cl(g + n), cl(b + n), a);
      }
  }
}

// Floor hue remap: material tints can only darken a hue, never move it, so a
// green grass canvas tinted sand still reads green. This pass pushes each
// pixel's hue toward the theme ground colour while keeping the luminance
// mottle (contrast stays, identity changes). tex.floor scales the push;
// briar keeps 0 so the shipped look is untouched.
function tintFloor(t: Uint32Array, th: WorldTheme): void {
  const k = th.tex.floor;
  if (k <= 0) return;
  const S = TEX_SIZE;
  const cl = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v) | 0;
  const [gr, gg, gb] = th.ground;
  // unit-luminance target: tinting must not brighten or dim the canvas
  const tl = (gr * 0.3 + gg * 0.5 + gb * 0.2) / 255 || 1;
  const tr = gr / 255 / tl, tg = gg / 255 / tl, tb = gb / 255 / tl;
  for (let i = 0; i < S * S; i++) {
    const c = t[i];
    const r = c & 255, g = (c >> 8) & 255, b = (c >> 16) & 255;
    const a = (c >>> 24) & 255;
    const lum = (r * 0.3 + g * 0.5 + b * 0.2) / 255;
    const nr = (r / 255) + (lum * tr - r / 255) * k;
    const ng = (g / 255) + (lum * tg - g / 255) * k;
    const nb = (b / 255) + (lum * tb - b / 255) * k;
    t[i] = ((a << 24) | (cl(nb * 255) << 16) | (cl(ng * 255) << 8) |
      cl(nr * 255)) >>> 0;
  }
}

function genStone(): Texture {
  const t = newTex();
  for (let ly = 0; ly < TEX_LOGICAL; ly++)
    for (let lx = 0; lx < TEX_LOGICAL; lx++) {
      let v = 118 + (hash(lx, ly, 1) - 0.5) * 34;
      if (hash(lx, ly, 2) > 0.93) v -= 26;          // dark speckles
      else if (hash(lx, ly, 3) > 0.95) v += 18;     // light speckles
      v += (hash(lx >> 3, ly >> 3, 7) - 0.5) * 12;  // broad drift
      lp(t, lx, ly, [v, v, v + 3]);
    }
  return t;
}

// 2. Brick (rounded red bricks with light mortar, running bond)
function genBrick(): Texture {
  const t = newTex();
  const mortar: RGB = [168, 160, 152];
  rect(t, 0, 0, TEX_LOGICAL - 1, TEX_LOGICAL - 1, mortar, 4, 8);
  for (let row = 0; row < 8; row++) {
    const y0 = row * 8, off = (row % 2) * 8;
    for (let bx = -1; bx < 4; bx++) {
      const x0 = bx * 16 + off, x1 = x0 + 14;
      const brick: RGB = [152 + (hash(row, bx, 5) - 0.5) * 26, 84, 62];
      rrect(t, x0, y0, x1, y0 + 6, 1.5, brick, 5, 13);
      // top shine / bottom shade inside the brick
      for (let lx = Math.max(0, x0 + 1); lx <= Math.min(TEX_LOGICAL - 1, x1 - 1); lx++) {
        lp(t, lx, y0 + 1, shade(brick, 1.12));
        lp(t, lx, y0 + 6, shade(brick, 0.86));
      }
    }
  }
  return t;
}

// 3. Metal panel (brushed iron plate with corner rivets)
function genMetal(): Texture {
  const t = newTex();
  rect(t, 0, 0, TEX_LOGICAL - 1, TEX_LOGICAL - 1, [118, 118, 126], 6, 7);
  rrect(t, 3, 3, TEX_LOGICAL - 4, TEX_LOGICAL - 4, 2, [162, 162, 170], 6, 7);
  // brushed streaks
  for (let ly = 4; ly < TEX_LOGICAL - 4; ly++)
    for (let lx = 4; lx < TEX_LOGICAL - 4; lx++)
      if (hash(lx >> 1, ly, 8) > 0.86) lp(t, lx, ly, [148, 148, 156]);
  // top-left shine on the plate edge
  for (let i = 4; i < TEX_LOGICAL - 4; i++) { lp(t, i, 3, [176, 176, 184]); lp(t, 3, i, [176, 176, 184]); }
  // rivets: round heads with a shine pixel
  for (const [rx, ry] of [[7, 7], [TEX_LOGICAL - 8, 7], [7, TEX_LOGICAL - 8], [TEX_LOGICAL - 8, TEX_LOGICAL - 8]]) {
    disc(t, rx, ry, 2.5, [88, 88, 96], 9, 0);
    lp(t, rx - 1, ry - 1, [150, 150, 158]);
  }
  return t;
}

// 4. Wood planks (horizontal boards with grain and seams)
function genPlanks(): Texture {
  const t = newTex();
  for (let row = 0; row < 8; row++) {
    const y0 = row * 8;
    const rowShade = (hash(0, row, 7) - 0.5) * 18;
    for (let ly = y0; ly < y0 + 8; ly++)
      for (let lx = 0; lx < TEX_LOGICAL; lx++) {
        const grain = hash(lx, row * 8 + ly, 8) > 0.84 ? -26 : 0;
        const n = (hash(lx, ly, 9) - 0.5) * 12;
        let r = 162 + rowShade + grain + n;
        let g = 126 + rowShade * 0.8 + grain + n;
        let b = 74 + rowShade * 0.5 + grain * 0.6 + n;
        if (ly === y0) { r *= 0.68; g *= 0.68; b *= 0.68; }        // seam
        else if (ly === y0 + 1) { r *= 1.1; g *= 1.1; b *= 1.1; }   // shine under seam
        lp(t, lx, ly, [r, g, b]);
      }
  }
  return t;
}

// 5. Sandstone (banded warm sand)
function genSandstone(): Texture {
  const t = newTex();
  for (let ly = 0; ly < TEX_LOGICAL; ly++)
    for (let lx = 0; lx < TEX_LOGICAL; lx++) {
      let r = 214, g = 202, b = 150;
      const n = (hash(lx, ly, 10) - 0.5) * 14;
      r += n; g += n; b += n;
      if (ly % 8 === 7) { r -= 26; g -= 24; b -= 18; }   // band lines
      if (ly < 3) { r += 10; g += 10; b += 8; }          // lighter top
      lp(t, lx, ly, [r, g, b]);
    }
  return t;
}

// 6. Iron bars (rounded vertical bars over a dark recess, two rails)
function genBars(): Texture {
  const t = newTex();
  rect(t, 0, 0, TEX_LOGICAL - 1, TEX_LOGICAL - 1, [26, 27, 32], 12, 8);
  for (let bx = 0; bx < TEX_LOGICAL; bx += 8) {
    rrect(t, bx, 0, bx + 3, TEX_LOGICAL - 1, 1.5, [148, 148, 156], 11, 9);
    for (let ly = 0; ly < TEX_LOGICAL; ly++) lp(t, bx, ly, [172, 172, 180]); // bar shine
  }
  for (const ry of [28, 32])
    rrect(t, 0, ry, TEX_LOGICAL - 1, ry + 3, 1.5, [140, 140, 148], 13, 9);
  return t;
}

// 7. Wooden door (planks, frame, round handle)
function genDoor(): Texture {
  const t = newTex();
  rect(t, 0, 0, TEX_LOGICAL - 1, TEX_LOGICAL - 1, [108, 80, 46], 14, 8);
  for (let bx = 4; bx < TEX_LOGICAL - 4; bx += 8) {
    rrect(t, bx, 4, bx + 6, TEX_LOGICAL - 5, 1, [156, 118, 66], 13, 7);
    for (let ly = 4; ly < TEX_LOGICAL - 4; ly++) lp(t, bx + 6, ly, shade([156, 118, 66], 0.72));
  }
  disc(t, 50, 32, 2.5, [66, 66, 72], 15, 0);
  lp(t, 49, 31, [190, 190, 200]);
  return t;
}

// 8. Cobblestone (rounded irregular stones over dark mortar)
function genCobble(): Texture {
  const t = newTex();
  rect(t, 0, 0, TEX_LOGICAL - 1, TEX_LOGICAL - 1, [58, 58, 60], 14, 14);
  for (let cy = 0; cy < 8; cy++)
    for (let cx = 0; cx < 8; cx++) {
      const off = (cy % 2) * 4;
      const x0 = cx * 8 + off - (off >= 8 ? 8 : 0), y0 = cy * 8;
      const base = 92 + hash(cx, cy, 15) * 52;
      rrect(t, x0 + 1, y0 + 1, x0 + 6, y0 + 6, 2, [base, base, base + 3], 16, 8);
      lp(t, x0 + 2, y0 + 2, shade([base, base, base + 3], 1.15)); // stone top shine
    }
  return t;
}

// 9. Mossy cobblestone (cobble + moss blobs growing over it)
function genMossyCobble(): Texture {
  const t = genCobble();
  for (let i = 0; i < 26; i++) {
    const cx = hash(i, 1, 17) * TEX_LOGICAL, cy = hash(i, 2, 18) * TEX_LOGICAL;
    const r = 2 + hash(i, 3, 19) * 3;
    const mr = 88 + (hash(i, 4, 20) - 0.5) * 30;
    const mg = 122 + (hash(i, 5, 21) - 0.5) * 30;
    disc(t, cx, cy, r, [mr, mg, 58], 0, 0);
    // soften: blend the rim toward what was under the moss
    for (let ly = Math.floor(cy - r); ly <= Math.ceil(cy + r); ly++)
      for (let lx = Math.floor(cx - r); lx <= Math.ceil(cx + r); lx++) {
        if (lx < 0 || ly < 0 || lx >= TEX_LOGICAL || ly >= TEX_LOGICAL) continue;
        const d = Math.hypot(lx + 0.5 - cx, ly + 0.5 - cy);
        if (d > r - 1.2 && d <= r) {
          const i2 = ly * TEX_SIZE + lx;
          const p = t[i2];
          t[i2] = (p & 0xff000000) |
            ((((p >> 16) & 255) * 0.5 + 58 * 0.5) << 16) |
            ((((p >> 8) & 255) * 0.5 + mg * 0.5) << 8) |
            (((p & 255) * 0.5 + mr * 0.5) | 0);
        }
      }
  }
  return t;
}

// 10. Log side (vertical bark streaks with knots)
function genLog(): Texture {
  const t = newTex();
  for (let lx = 0; lx < TEX_LOGICAL; lx++) {
    const colShade = (hash(lx, 0, 20) - 0.5) * 30;
    for (let ly = 0; ly < TEX_LOGICAL; ly++) {
      let r = 106 + colShade, g = 82 + colShade * 0.8, b = 50 + colShade * 0.5;
      const n = (hash(lx, ly, 21) - 0.5) * 12;
      r += n; g += n; b += n;
      if (hash(lx, ly >> 1, 22) > 0.82) { r *= 0.72; g *= 0.72; b *= 0.72; }
      lp(t, lx, ly, [r, g, b]);
    }
  }
  for (const [kx, ky] of [[20, 24], [44, 46]]) {
    disc(t, kx, ky, 2.5, [70, 52, 32], 23, 0);
    disc(t, kx, ky, 1.2, [52, 38, 24], 0, 0);
  }
  return t;
}

// 11. Lava — cracked basalt plates with glowing seams and hot spots
function genLava(): Texture {
  const t = newTex();
  for (let ly = 0; ly < TEX_LOGICAL; ly++)
    for (let lx = 0; lx < TEX_LOGICAL; lx++) {
      const inX = lx % 16, inY = ly % 16;            // position inside the plate
      const pid = hash(Math.floor(lx / 16), Math.floor(ly / 16), 33);
      let r: number, g: number, b: number;
      if (inX === 0 || inY === 0) {                  // seam: white-hot melt
        const heat = hash(lx, ly, 34);
        r = 255; g = 158 + heat * 84; b = 34 + heat * 60;
      } else if (inX === 1 || inY === 1) {           // edge cooling towards it
        const heat = hash(lx, ly, 35);
        r = 232 + heat * 22; g = 96 + heat * 58; b = 14;
      } else if (inX === 2 || inY === 2) {
        const heat = hash(lx, ly, 36);
        r = 200 + heat * 30; g = 70 + heat * 40; b = 12;
      } else {                                       // crust plate: dark basalt
        const n = (hash(lx, ly, 37) - 0.5) * 26;
        r = 116 + n + pid * 34; g = 40 + n * 0.5 + pid * 12; b = 12;
        if (pid > 0.8 && hash(lx, ly, 38) > 0.5) { r = 226; g = 112; b = 20; }
      }
      lp(t, lx, ly, [r, g, b]);
    }
  return t;
}

// 12. Crate (rounded wooden shipping crate: frame, X braces, metal corners)
function genCrate(): Texture {
  const t = newTex();
  rrect(t, 0, 0, TEX_LOGICAL - 1, TEX_LOGICAL - 1, 2, [96, 66, 38], 62, 12);
  rrect(t, 3, 3, TEX_LOGICAL - 4, TEX_LOGICAL - 4, 1.5, [150, 108, 60], 64, 9);
  // X braces catch the light
  for (let i = 4; i < TEX_LOGICAL - 4; i++) {
    for (const [bx, by] of [[i, i], [i, TEX_LOGICAL - 1 - i]]) {
      if (bx >= 4 && bx < TEX_LOGICAL - 4 && by >= 4 && by < TEX_LOGICAL - 4) {
        lp(t, bx, by, [182, 132, 72], 255);
        lp(t, bx + 1, by, [166, 120, 66]);
        lp(t, bx, by + 1, [166, 120, 66]);
      }
    }
  }
  for (const [cx0, cy0] of [[0, 0], [TEX_LOGICAL - 8, 0], [0, TEX_LOGICAL - 8], [TEX_LOGICAL - 8, TEX_LOGICAL - 8]])
    rrect(t, cx0, cy0, cx0 + 7, cy0 + 7, 2, [112, 112, 120], 61, 10);
  return t;
}

// 13. Block (chiselled stone block: raised rim, carved groove, speckled fill)
function genBlock(): Texture {
  const t = newTex();
  rect(t, 0, 0, TEX_LOGICAL - 1, TEX_LOGICAL - 1, [92, 92, 96], 66, 8);
  rrect(t, 2, 2, TEX_LOGICAL - 3, TEX_LOGICAL - 3, 1.5, [128, 128, 132], 65, 8);
  rrect(t, 8, 8, TEX_LOGICAL - 9, TEX_LOGICAL - 9, 1.5, [134, 134, 138], 67, 8);
  rrect(t, 10, 10, TEX_LOGICAL - 11, TEX_LOGICAL - 11, 1, [122, 122, 126], 68, 8);
  for (let ly = 0; ly < TEX_LOGICAL; ly++)
    for (let lx = 0; lx < TEX_LOGICAL; lx++)
      if (hash(lx, ly, 69) > 0.92) lp(t, lx, ly, shade([128, 128, 132], 0.86));
  for (let i = 2; i < TEX_LOGICAL - 2; i++) {  // rim shine top/left, shade bottom/right
    lp(t, i, 2, [144, 144, 148]); lp(t, 2, i, [144, 144, 148]);
    lp(t, i, TEX_LOGICAL - 3, [104, 104, 108]); lp(t, TEX_LOGICAL - 3, i, [104, 104, 108]);
  }
  return t;
}

// 14. Barricade (two planks nailed over vertical posts)
function genBarricade(): Texture {
  const t = newTex();
  rect(t, 0, 0, TEX_LOGICAL - 1, TEX_LOGICAL - 1, [50, 42, 36], 69, 12);
  for (const px0 of [8, TEX_LOGICAL - 15])
    rrect(t, px0, 0, px0 + 7, TEX_LOGICAL - 1, 1, [108, 78, 46], 68, 10);
  for (const [py0, py1] of [[12, 27], [36, 51]]) {
    rrect(t, 0, py0, TEX_LOGICAL - 1, py1, 1.5, [170, 124, 68], 67, 8);
    for (let lx = 1; lx < TEX_LOGICAL - 1; lx++) {
      lp(t, lx, py0 + 1, [188, 138, 76]);
      lp(t, lx, py1 - 1, [140, 102, 56]);
    }
    for (const nx of [10, TEX_LOGICAL - 11])
      for (const ny of [py0 + 3, py1 - 3])
        disc(t, nx, ny, 1.5, [156, 156, 164], 0, 0);
  }
  return t;
}

// 15. Hedge (leaf clumps as rounded blobs, sun-lit tips, berries)
function genHedge(): Texture {
  const t = newTex();
  rect(t, 0, 0, TEX_LOGICAL - 1, TEX_LOGICAL - 1, [52, 100, 40], 71, 14);
  for (let i = 0; i < 90; i++) {
    const cx = hash(i, 1, 72) * TEX_LOGICAL, cy = hash(i, 2, 73) * TEX_LOGICAL;
    const r = 1.5 + hash(i, 3, 74) * 2.5;
    const drift = (hash(i >> 2, 4, 75) - 0.5) * 22;
    const lit = hash(i, 5, 76) > 0.7;
    const c: RGB = lit
      ? [58 + drift * 0.4, 112 + drift + 32, 42 + 14]
      : [58 + drift * 0.5, 112 + drift, 42 + drift * 0.4];
    disc(t, cx, cy, r, c, 71, 10);
  }
  for (let i = 0; i < 10; i++) {
    const cx = hash(i, 6, 77) * TEX_LOGICAL, cy = hash(i, 7, 78) * TEX_LOGICAL;
    disc(t, cx, cy, 1.2, [178, 46, 54], 0, 0);   // berries
  }
  return t;
}

// Floor: grass top — fine blade noise plus leafy clumps so close-up ground
// reads as meadow, not flat green.
function genGrass(): Texture {
  const t = newTex();
  for (let ly = 0; ly < TEX_LOGICAL; ly++)
    for (let lx = 0; lx < TEX_LOGICAL; lx++) {
      let r = 104, g = 160, b = 66;
      const n = (hash(lx, ly, 25) - 0.5) * 36;
      r += n * 0.6; g += n; b += n * 0.5;
      const m = (hash(lx >> 2, ly >> 2, 26) - 0.5) * 14;
      r += m * 0.5; g += m * 0.3; b -= m * 0.4;
      if (hash(lx, ly, 27) < 0.08) { r -= 18; g -= 22; b -= 10; } // dark blades
      else if (hash(lx, ly, 28) > 0.90) { r += 26; g += 30; b += 6; } // sun-lit tips
      lp(t, lx, ly, [r, g, b]);
    }
  for (let i = 0; i < 40; i++) {  // broad tonal clumps
    const cx = hash(i, 8, 29) * TEX_LOGICAL, cy = hash(i, 9, 30) * TEX_LOGICAL;
    const drift = (hash(i, 10, 31) - 0.5) * 16;
    disc(t, cx, cy, 2 + hash(i, 11, 32) * 3, [104 + drift * 0.5, 160 + drift, 66 - drift * 0.4], 0, 8);
  }
  return t;
}

// Distance-filtered grass mip: box-average `per x per` logical pixels of the
// source into one flat colour, producing a gridN x gridN texture. Used to
// blend the floor into smooth colour at range, killing point-sampling shimmer.
function makeGrassMip(src: Texture, gridN: number): Texture {
  const t = newTex();
  const cell = TEX_SIZE / gridN;    // real pixels per mip cell
  const per = TEX_LOGICAL / gridN;  // source logical px per mip cell
  for (let gy = 0; gy < gridN; gy++) {
    for (let gx = 0; gx < gridN; gx++) {
      let r = 0, g = 0, b = 0;
      const n = per * per;
      for (let sy = 0; sy < per; sy++) {
        for (let sx = 0; sx < per; sx++) {
          // sample the centre of each source logical block (grass is flat per block)
          const c = src[((gy * per + sy) * B + (B >> 1)) * TEX_SIZE + (gx * per + sx) * B + (B >> 1)];
          r += c & 255; g += (c >> 8) & 255; b += (c >> 16) & 255;
        }
      }
      r = (r / n) | 0; g = (g / n) | 0; b = (b / n) | 0;
      for (let iy = 0; iy < cell; iy++)
        for (let ix = 0; ix < cell; ix++)
          px(t, gx * cell + ix, gy * cell + iy, r, g, b);
    }
  }
  return t;
}

// ---- enemy sprites (shape-drawn pixel-art mobs) ----------------------------

interface MobPalette {
  skin: RGB; shirt: RGB; pants: RGB; eye: RGB; mouth: RGB;
}

// Generic humanoid: rounded head, eyes, mouth, torso, arms, legs.
function genHumanoid(t: Texture, pal: MobPalette, seedBase: number,
                     opts: { horns?: boolean; brows?: boolean; teeth?: boolean; bareChest?: boolean } = {},
                     walk = false) {
  const { skin, shirt, pants, eye, mouth } = pal;
  const s = seedBase;
  // Walk frame: left leg raised, arms swing opposite (diagonal stride)
  const legL = walk ? -4 : 0;
  const armL = walk ? 3 : 0, armR = walk ? -3 : 0;

  // Head (rounded box) + chin shade
  rrect(t, 20, 4, 43, 26, 5, skin, s + 1, 9);
  rrect(t, 22, 24, 41, 26, 3, shade(skin, 0.82), s + 2, 6);
  // Eyes + mouth
  rect(t, 25, 13, 29, 15, eye, s + 3, 0);
  rect(t, 34, 13, 38, 15, eye, s + 4, 0);
  rect(t, 28, 19, 35, 20, mouth, s + 5, 0);
  if (opts.teeth)
    for (const tx of [29, 32]) rect(t, tx, 19, tx, 20, [235, 235, 225], s + 6, 0);
  if (opts.brows) {
    rect(t, 25, 11, 29, 12, shade(eye, 0.55), s + 7, 0);
    rect(t, 34, 11, 38, 12, shade(eye, 0.55), s + 8, 0);
  }
  if (opts.horns) {
    rrect(t, 19, 2, 22, 6, 1, [62, 38, 20], s + 9, 0);
    rrect(t, 41, 2, 44, 6, 1, [62, 38, 20], s + 10, 0);
  }

  // Torso + belt
  const bodyC = opts.bareChest ? shade(skin, 0.9) : shirt;
  rrect(t, 20, 28, 43, 47, 3, bodyC, s + 11, 9);
  rect(t, 20, 45, 43, 47, shade(pants, 0.7), s + 12, 4);

  // Arms (sleeves + hands, swinging with the walk frame)
  rrect(t, 14, 28 + armL, 19, 46 + armL, 2, shade(bodyC, 0.85), s + 13, 8);
  rrect(t, 44, 28 + armR, 49, 46 + armR, 2, shade(bodyC, 0.85), s + 14, 8);
  rrect(t, 14, 42 + armL, 19, 46 + armL, 2, skin, s + 15, 6);
  rrect(t, 44, 42 + armR, 49, 46 + armR, 2, skin, s + 16, 6);

  // Legs + shoes
  rrect(t, 24, 48 + legL, 29, 61 + legL, 2, pants, s + 17, 8);
  rrect(t, 34, 48, 39, 61, 2, pants, s + 18, 8);
  rrect(t, 24, 60 + legL, 29, 61 + legL, 1, shade(pants, 0.6), s + 19, 4);
  rrect(t, 34, 60, 39, 61, 1, shade(pants, 0.6), s + 20, 4);
}

// ---- enemy sprites: thirteen universally-adored critters -------------------
// Shape-drawn pixel-art animals (big round heads, big eyes, stubby legs) on
// the 64x64 logical grid. Two walk frames: the front leg lifts mid-stride.

interface CritterSpec {
  fur: RGB;
  belly?: RGB;
  ear: 'long' | 'point' | 'floppy' | 'round' | 'huge' | 'none';
  earColor?: RGB;      // floppy outer / round outer color (defaults: fur)
  earInner?: RGB;
  legs?: RGB;          // defaults: darker fur
  black?: RGB;         // panda-style limbs/mask
  eyePatch?: RGB;
  beak?: RGB;
  snout?: RGB;
  nose?: RGB;
  tail?: 'stub' | 'fluff';
  tailColor?: RGB;
  stripes?: RGB;
  wing?: RGB;
}

// Exported so the 3D character builder (models3d.ts) can share the exact
// species palettes with the pixel-art sprite atlas.
export const CRITTERS: CritterSpec[] = [
  // 0 bunny
  { fur: [244, 244, 244], belly: [252, 252, 252], ear: 'long', earInner: [246, 182, 196],
    legs: [206, 206, 212], nose: [236, 140, 156], tail: 'fluff', tailColor: [252, 252, 252] },
  // 1 kitty (tabby, lobs yarn balls)
  { fur: [236, 152, 66], belly: [248, 236, 212], ear: 'point', earInner: [240, 150, 160],
    legs: [210, 132, 52], nose: [240, 140, 150], stripes: [196, 118, 42],
    tail: 'stub', tailColor: [210, 132, 52] },
  // 2 puppy
  { fur: [172, 124, 76], belly: [230, 208, 172], ear: 'floppy', earColor: [132, 92, 52],
    legs: [140, 100, 58], nose: [64, 44, 32], tail: 'stub', tailColor: [140, 100, 58] },
  // 3 chick
  { fur: [250, 218, 66], belly: [252, 232, 120], ear: 'none', beak: [242, 142, 42],
    legs: [242, 142, 42], wing: [228, 192, 50] },
  // 4 piglet
  { fur: [246, 170, 184], belly: [250, 196, 206], ear: 'point', earInner: [230, 142, 158],
    legs: [226, 142, 158], snout: [234, 134, 152], tail: 'fluff', tailColor: [234, 134, 152] },
  // 5 hamster
  { fur: [238, 182, 98], belly: [250, 242, 226], ear: 'round', earInner: [216, 152, 92],
    legs: [214, 158, 80], nose: [122, 82, 62] },
  // 6 panda
  { fur: [242, 242, 242], ear: 'round', earColor: [40, 40, 44], black: [40, 40, 44],
    eyePatch: [40, 40, 44], legs: [40, 40, 44], tail: 'fluff', tailColor: [250, 250, 250] },
  // 7 koala
  { fur: [152, 160, 170], belly: [196, 202, 210], ear: 'round', earColor: [112, 118, 128],
    legs: [120, 126, 136], nose: [56, 56, 62] },
  // 8 penguin (ice balls)
  { fur: [46, 50, 58], belly: [242, 246, 250], ear: 'none', beak: [246, 152, 44],
    legs: [246, 152, 44], wing: [36, 40, 48] },
  // 9 fennec fox
  { fur: [240, 198, 130], belly: [250, 242, 226], ear: 'huge', earInner: [244, 180, 192],
    legs: [216, 172, 104], nose: [120, 84, 64], tail: 'stub', tailColor: [240, 198, 130] },
  // 10 owl (lobs seed balls)
  { fur: [166, 134, 92], belly: [232, 218, 192], ear: 'point', earInner: [196, 166, 120],
    legs: [230, 168, 74], beak: [238, 168, 62], wing: [142, 110, 72],
    nose: [238, 168, 62] },
  // 11 frog (springy hops)
  { fur: [122, 200, 100], belly: [226, 246, 204], ear: 'round', earColor: [104, 178, 86],
    legs: [96, 166, 80], nose: [76, 140, 66] },
  // 12 red panda
  { fur: [210, 112, 64], belly: [250, 240, 226], ear: 'point', earInner: [250, 244, 232],
    legs: [58, 48, 46], nose: [44, 38, 36], stripes: [250, 240, 226],
    tail: 'fluff', tailColor: [176, 86, 52] },
];

function genCritter(type: number, walk = false): Texture {
  const t = newTex(); // fully transparent
  const sp = CRITTERS[type] ?? CRITTERS[0];
  const s = 900 + type * 40;
  const legL = walk ? -4 : 0;                  // front leg lifts on walk frame
  const legs = sp.legs ?? shade(sp.fur, 0.8);
  const earC = sp.earColor ?? sp.fur;
  const earIn = sp.earInner ?? sp.fur;

  // ---- ears (above the head line) ----
  switch (sp.ear) {
    case 'long':
      rrect(t, 21, 2, 26, 20, 2.5, sp.fur, s + 1, 6);
      rrect(t, 37, 2, 42, 20, 2.5, sp.fur, s + 2, 6);
      rrect(t, 22, 5, 25, 17, 2, earIn, s + 3, 0);
      rrect(t, 38, 5, 41, 17, 2, earIn, s + 4, 0);
      break;
    case 'huge':
      rrect(t, 14, 2, 23, 20, 3.5, sp.fur, s + 5, 6);
      rrect(t, 40, 2, 49, 20, 3.5, sp.fur, s + 6, 6);
      rrect(t, 17, 6, 21, 17, 2.5, earIn, s + 7, 0);
      rrect(t, 42, 6, 46, 17, 2.5, earIn, s + 8, 0);
      break;
    case 'point':
      ellipse(t, 23, 9, 3, 5, sp.fur, s + 9, 6);
      ellipse(t, 40, 9, 3, 5, sp.fur, s + 10, 6);
      if (sp.earInner) {
        ellipse(t, 23, 10, 1.5, 2.5, earIn, s + 11, 0);
        ellipse(t, 40, 10, 1.5, 2.5, earIn, s + 12, 0);
      }
      break;
    case 'floppy':
      ellipse(t, 19, 24, 4, 8, earC, s + 13, 6);
      ellipse(t, 44, 24, 4, 8, earC, s + 14, 6);
      break;
    case 'round':
      disc(t, 21, 10, 4.5, earC, s + 15, 6);
      disc(t, 42, 10, 4.5, earC, s + 16, 6);
      if (sp.earInner) {
        disc(t, 21, 10, 2, earIn, s + 17, 0);
        disc(t, 42, 10, 2, earIn, s + 18, 0);
      }
      break;
  }

  // ---- head (big round = cute) ----
  ellipse(t, 32, 26, 15, 12, sp.fur, s + 19, 8);
  ellipse(t, 32, 32, 12, 5, shade(sp.fur, 0.86), s + 20, 5); // chin shade
  if (sp.eyePatch) {
    ellipse(t, 26, 24, 5, 5.5, sp.eyePatch, s + 21, 0);
    ellipse(t, 38, 24, 5, 5.5, sp.eyePatch, s + 22, 0);
  }
  // big eyes with a shine pixel
  disc(t, 26, 24, 3, [26, 26, 30], s + 23, 0);
  disc(t, 38, 24, 3, [26, 26, 30], s + 24, 0);
  disc(t, 25, 23, 1, [250, 250, 250], s + 25, 0);
  disc(t, 37, 23, 1, [250, 250, 250], s + 26, 0);

  // ---- nose / beak / snout ----
  if (sp.beak) {
    ellipse(t, 32, 30, 3, 2.5, sp.beak, s + 27, 4);
    ellipse(t, 32, 33, 2, 1.5, shade(sp.beak, 0.8), s + 28, 0);
  } else if (sp.snout) {
    ellipse(t, 32, 31, 5, 3.5, sp.snout, s + 29, 4);
    disc(t, 30, 31, 1, shade(sp.snout, 0.55), s + 30, 0);
    disc(t, 34, 31, 1, shade(sp.snout, 0.55), s + 31, 0);
  } else {
    ellipse(t, 32, 30, 2.5, 2, sp.nose ?? shade(sp.fur, 0.5), s + 32, 0);
  }

  // ---- body + belly + markings ----
  ellipse(t, 32, 45, 12, 11, sp.fur, s + 33, 8);
  if (sp.belly) ellipse(t, 32, 46, 8, 8, sp.belly, s + 34, 5);
  if (sp.stripes) {
    ellipse(t, 32, 40, 10, 2, sp.stripes, s + 35, 4);
    ellipse(t, 32, 49, 9, 2, sp.stripes, s + 36, 4);
  }
  if (sp.wing) {
    ellipse(t, 19, 44, 3.5, 6, sp.wing, s + 37, 5);
    ellipse(t, 45, 44, 3.5, 6, sp.wing, s + 38, 5);
  }
  if (sp.black) {  // panda arms
    rrect(t, 16, 38, 21, 50, 2, sp.black, s + 39, 4);
    rrect(t, 43, 38, 48, 50, 2, sp.black, s + 40, 4);
  }

  // ---- tail ----
  if (sp.tail === 'stub') disc(t, 46, 48, 3, sp.tailColor ?? sp.fur, s + 41, 5);
  else if (sp.tail === 'fluff') disc(t, 46, 45, 4, sp.tailColor ?? sp.fur, s + 42, 5);

  // ---- stubby legs (walk frame lifts the left one) ----
  rrect(t, 24, 52 + legL, 29, 61 + legL, 2, legs, s + 43, 5);
  rrect(t, 35, 52, 40, 61, 2, legs, s + 44, 5);
  rrect(t, 24, 60 + legL, 29, 61 + legL, 1, shade(legs, 0.7), s + 45, 4);
  rrect(t, 35, 60, 40, 61, 1, shade(legs, 0.7), s + 46, 4);
  return t;
}

// Remote-player avatar (multiplayer): a marine in blue armour with a visor,
// clearly distinct from the enemy roster. Two walk frames like the mobs.
function genPlayerMob(walk = false): Texture {
  const t = newTex(); // fully transparent
  genHumanoid(t, {
    skin: [214, 170, 130], shirt: [64, 96, 178], pants: [46, 54, 84],
    eye: [30, 34, 44], mouth: [150, 96, 74],
  }, 900, { brows: true }, walk);
  // visor strip across the eyes for a "helmet" read
  rrect(t, 19, 8, 44, 13, 3, [40, 46, 66], 950, 0);
  rect(t, 22, 10, 41, 11, [120, 200, 255], 951, 0); // glowing visor slit
  return t;
}

// ---- pickups ----------------------------------------------------------------

// Health: red heart (two round lobes tapering to a point)
function genHeart(): Texture {
  const t = newTex();
  const red: RGB = [224, 44, 48];
  const deep: RGB = shade(red, 0.85);
  disc(t, 26, 24, 8, red, 900, 6);
  disc(t, 38, 24, 8, red, 901, 6);
  ellipse(t, 32, 28, 10, 8, red, 902, 6);
  ellipse(t, 32, 36, 7, 6, deep, 903, 5);
  ellipse(t, 32, 42, 4, 4, deep, 904, 4);
  ellipse(t, 32, 46, 2, 2, deep, 905, 4);
  // shine
  disc(t, 25, 21, 2.5, [255, 150, 150], 910, 0);
  disc(t, 24, 26, 1.5, [255, 190, 190], 911, 0);
  return t;
}

// Coin: golden disc with a rim and a shine (collectible score)
function genCoin(): Texture {
  const t = newTex();
  const gold: RGB = [252, 196, 40];
  const edge: RGB = [196, 138, 18];
  disc(t, 32, 32, 12, edge, 940, 5);
  disc(t, 32, 32, 10, gold, 941, 5);
  ellipse(t, 28, 27, 4, 3, [255, 240, 170], 950, 0);   // shine
  ellipse(t, 36, 37, 5, 4, edge, 951, 4);              // inner shadow
  return t;
}

// Pink crystal: faceted shard (invulnerability pickup)
function genCrystal(): Texture {
  const t = newTex();
  const pink: RGB = [255, 108, 196];
  const lite: RGB = [255, 176, 228];
  const dark: RGB = [198, 56, 140];
  rect(t, 30, 4, 33, 10, lite, 960, 4);            // tip
  rect(t, 26, 10, 37, 26, pink, 961, 5);
  rect(t, 22, 26, 41, 40, pink, 962, 5);
  rect(t, 26, 40, 37, 48, dark, 963, 4);           // base
  rect(t, 29, 10, 31, 26, lite, 964, 0);           // inner facet shine
  rect(t, 36, 26, 39, 40, dark, 965, 4);           // right shade
  return t;
}

// Blue diamond: brilliant-cut gem (nova charge currency)
function genDiamond(): Texture {
  const t = newTex();
  const blue: RGB = [88, 176, 255];
  const lite: RGB = [178, 224, 255];
  const dark: RGB = [42, 112, 208];
  rect(t, 18, 18, 45, 26, blue, 970, 5);           // crown
  rect(t, 18, 18, 45, 20, lite, 971, 0);           // table shine
  rect(t, 22, 26, 41, 34, blue, 972, 5);
  rect(t, 26, 34, 37, 42, blue, 973, 5);
  rect(t, 30, 42, 33, 50, dark, 974, 4);           // point
  rect(t, 21, 20, 25, 26, lite, 975, 0);
  rect(t, 36, 26, 39, 34, dark, 976, 4);
  return t;
}

// Armor: cyan chestplate
function genChestplate(): Texture {
  const t = newTex();
  const cyan: RGB = [86, 204, 224];
  const dark: RGB = [56, 150, 172];
  rrect(t, 20, 10, 26, 14, 1, cyan, 920, 4);   // shoulder straps
  rrect(t, 37, 10, 43, 14, 1, cyan, 921, 4);
  rrect(t, 15, 14, 29, 18, 2, cyan, 922, 5);   // chest top (neck gap at 30..33)
  rrect(t, 34, 14, 48, 18, 2, cyan, 923, 5);
  rrect(t, 15, 18, 48, 32, 3, cyan, 924, 6);
  rrect(t, 19, 32, 44, 40, 2, shade(cyan, 0.92), 925, 6);
  rrect(t, 23, 40, 40, 46, 2, shade(cyan, 0.85), 926, 5);
  // shading + shine
  rect(t, 44, 18, 47, 32, dark, 927, 4);
  rect(t, 16, 15, 18, 26, [170, 240, 250], 928, 0);
  rect(t, 19, 18, 20, 26, [140, 225, 240], 929, 0);
  return t;
}

// Ammo: olive crate with a yellow stripe
function genAmmoBox(): Texture {
  const t = newTex();
  const olive: RGB = [98, 116, 62];
  rrect(t, 13, 20, 50, 50, 2, olive, 940, 8);
  rect(t, 13, 20, 50, 26, [76, 92, 46], 941, 6);       // lid
  rect(t, 13, 32, 50, 38, [228, 198, 64], 942, 5);     // yellow stripe
  // outline
  rect(t, 13, 20, 14, 50, [60, 72, 38], 943, 3);
  rect(t, 49, 20, 50, 50, [60, 72, 38], 944, 3);
  rect(t, 13, 49, 50, 50, [60, 72, 38], 945, 3);
  return t;
}

// ---- weapon / ammo pickups ----------------------------------------------------

function genRocketGun(): Texture {
  const t = newTex();
  const tube: RGB = [120, 124, 132], dark: RGB = [70, 72, 80];
  rrect(t, 10, 24, 52, 36, 3, tube, 960, 6);                  // tube
  rect(t, 10, 24, 52, 27, [168, 172, 182], 961, 4);           // top highlight
  rect(t, 10, 34, 52, 36, [52, 54, 60], 962, 3);              // bottom shade
  rrect(t, 10, 24, 14, 36, 2, dark, 963, 4);                   // rear cone
  rect(t, 11, 25, 13, 28, [98, 100, 108], 964, 3);            // cone highlight
  rrect(t, 48, 24, 52, 36, 2, dark, 965, 4);                   // front ring
  rect(t, 49, 25, 50, 35, [98, 100, 108], 966, 3);
  rect(t, 54, 28, 58, 34, [192, 60, 52], 967, 0);              // red tip
  rect(t, 54, 28, 58, 30, [232, 112, 92], 968, 0);             // tip highlight
  rect(t, 18, 30, 44, 31, [96, 100, 108], 969, 2);             // panel line
  rect(t, 22, 26, 23, 34, [88, 92, 100], 970, 2);              // band seam
  rect(t, 40, 26, 41, 34, [88, 92, 100], 971, 2);
  rrect(t, 24, 40, 32, 52, 2, dark, 972, 5);                   // grip
  rect(t, 25, 42, 26, 50, [94, 96, 104], 973, 3);              // grip highlight
  rect(t, 34, 16, 38, 22, [192, 60, 52], 974, 0);              // sight
  rect(t, 34, 16, 38, 18, [232, 112, 92], 975, 0);
  rect(t, 35, 19, 37, 22, [140, 44, 38], 976, 0);
  return t;
}

function genPlasmaGun(): Texture {
  const t = newTex();
  const body: RGB = [96, 104, 140], dark: RGB = [60, 66, 96];
  rrect(t, 18, 20, 50, 40, 3, body, 970, 6);                   // body
  rect(t, 18, 20, 50, 23, [140, 150, 190], 971, 4);            // top highlight
  rect(t, 18, 38, 50, 40, [48, 52, 78], 972, 3);               // bottom shade
  rrect(t, 50, 24, 58, 36, 2, dark, 973, 4);                   // barrel
  rect(t, 51, 25, 57, 27, [88, 96, 132], 974, 3);              // barrel highlight
  rect(t, 52, 28, 54, 34, [40, 44, 66], 975, 2);               // barrel groove
  rect(t, 24, 28, 42, 32, [80, 200, 255], 976, 0);             // energy line
  rect(t, 24, 28, 42, 29, [160, 230, 255], 977, 0);            // energy hot core
  rect(t, 26, 24, 27, 36, dark, 978, 0);                       // coil rings
  rect(t, 33, 24, 34, 36, dark, 979, 0);
  rect(t, 40, 24, 41, 36, dark, 980, 0);
  rrect(t, 20, 42, 28, 54, 2, dark, 981, 5);                   // grip
  rect(t, 21, 44, 22, 52, [88, 96, 132], 982, 3);              // grip highlight
  disc(t, 56, 30, 3, [140, 225, 255], 983, 0);                 // emitter glow
  disc(t, 56, 30, 1, [220, 245, 255], 984, 0);
  return t;
}

function genBFG(): Texture {
  const t = newTex();
  const shell: RGB = [84, 96, 84], dark: RGB = [52, 62, 52];
  rrect(t, 13, 16, 50, 44, 3, shell, 980, 7);                  // housing
  rect(t, 13, 16, 50, 19, [122, 138, 122], 981, 5);            // top highlight
  rect(t, 13, 41, 50, 44, [38, 46, 38], 982, 4);               // bottom shade
  rrect(t, 50, 24, 58, 36, 2, dark, 983, 4);                   // muzzle
  rect(t, 51, 25, 57, 27, [76, 88, 76], 984, 3);               // muzzle highlight
  rect(t, 46, 20, 47, 40, [64, 74, 64], 985, 2);               // panel seam
  for (let i = 0; i < 3; i++)                                  // heat vents
    rect(t, 16 + i * 3, 20, 17 + i * 3, 26, [58, 68, 58], 986 + i, 0);
  disc(t, 31, 30, 8, [40, 160, 56], 990, 0);                   // core ring
  disc(t, 31, 30, 7, [64, 224, 80], 991, 0);                   // green core
  disc(t, 31, 30, 4, [150, 255, 160], 992, 0);
  disc(t, 30, 29, 2, [220, 255, 230], 993, 0);                 // core hot spot
  rrect(t, 18, 46, 26, 56, 2, dark, 994, 5);                   // grips
  rrect(t, 32, 46, 40, 56, 2, dark, 995, 5);
  rect(t, 19, 48, 20, 54, [78, 90, 78], 996, 3);
  rect(t, 33, 48, 34, 54, [78, 90, 78], 997, 3);
  return t;
}

function genRocketAmmo(): Texture {
  const t = newTex();
  const boxC: RGB = [140, 56, 48], dark: RGB = [96, 36, 30];
  rrect(t, 13, 24, 50, 50, 2, boxC, 990, 7);
  rect(t, 13, 24, 50, 30, [176, 80, 68], 991, 5);
  rect(t, 20, 12, 25, 24, [206, 54, 44], 992, 0);            // rocket tips
  rect(t, 33, 12, 38, 24, [206, 54, 44], 993, 0);
  rect(t, 21, 8, 24, 12, [172, 172, 178], 994, 0);
  rect(t, 34, 8, 37, 12, [172, 172, 178], 995, 0);
  rect(t, 13, 49, 50, 50, dark, 996, 3);
  return t;
}

function genPlasmaAmmo(): Texture {
  const t = newTex();
  const cell: RGB = [52, 132, 196], glow: RGB = [120, 225, 255];
  rrect(t, 20, 12, 43, 50, 3, cell, 1000, 6);
  rrect(t, 24, 16, 39, 46, 2, glow, 1001, 0);
  rrect(t, 28, 20, 35, 42, 2, [210, 245, 255], 1002, 0);
  rect(t, 20, 12, 43, 14, [36, 88, 140], 1003, 0);
  rect(t, 20, 48, 43, 50, [36, 88, 140], 1004, 0);
  return t;
}

function genBFGAmmo(): Texture {
  const t = newTex();
  const cell: RGB = [56, 120, 60], glow: RGB = [96, 232, 104];
  rrect(t, 16, 16, 47, 50, 3, cell, 1010, 6);
  rrect(t, 20, 20, 43, 46, 2, glow, 1011, 0);
  rrect(t, 24, 24, 39, 42, 2, [190, 255, 196], 1012, 0);
  rect(t, 24, 8, 39, 14, [140, 150, 140], 1013, 0);          // terminal
  rect(t, 16, 48, 47, 50, [38, 84, 42], 1014, 0);
  return t;
}

// Shotgun shells: red carton with a row of brass shells on the lid
function genShells(): Texture {
  const t = newTex();
  const red: RGB = [156, 54, 46], dark: RGB = [116, 38, 32];
  rrect(t, 13, 20, 50, 50, 2, red, 1020, 8);
  rect(t, 13, 20, 50, 26, dark, 1021, 6);                     // lid
  for (const sx of [17, 25, 33, 41])
    rrect(t, sx, 10, sx + 5, 20, 1.5, [226, 188, 92], 1022, 5); // brass shells
  rect(t, 13, 49, 50, 50, [86, 28, 24], 1026, 3);             // outline
  return t;
}

// Chaingun belts: ammo crate with a linked brass belt across it
function genBelt(): Texture {
  const t = newTex();
  const crate: RGB = [78, 96, 70], dark: RGB = [58, 74, 52];
  rrect(t, 13, 20, 50, 50, 2, crate, 1030, 8);
  rect(t, 13, 20, 50, 26, dark, 1031, 6);                     // lid
  rect(t, 16, 32, 47, 37, [214, 178, 84], 1032, 5);           // brass belt
  rect(t, 16, 39, 47, 44, [196, 160, 70], 1033, 4);           // second link row
  rect(t, 19, 28, 23, 34, [236, 204, 120], 1034, 0);          // bullet tips
  rect(t, 31, 28, 35, 34, [236, 204, 120], 1035, 0);
  rect(t, 13, 49, 50, 50, [44, 56, 40], 1036, 3);             // outline
  return t;
}

// ---- projectiles --------------------------------------------------------------

function genRocket(): Texture {
  const t = newTex();
  rrect(t, 26, 20, 37, 44, 3, [172, 172, 178], 950, 6);    // body
  rect(t, 28, 12, 35, 20, [206, 54, 44], 951, 4);         // nose cone
  rect(t, 30, 8, 33, 12, [206, 54, 44], 952, 4);
  rect(t, 21, 38, 25, 46, [150, 62, 52], 953, 4);         // fins
  rect(t, 38, 38, 42, 46, [150, 62, 52], 954, 4);
  disc(t, 32, 48, 5, [255, 178, 44], 955, 8);             // flame
  disc(t, 32, 47, 3, [255, 236, 130], 956, 4);            // flame core
  return t;
}

function genPlasma(): Texture {
  const t = newTex();
  radial(t, 32, 32, [[5, [228, 250, 255]], [9, [120, 232, 255]], [14, [52, 168, 225]], [17, [30, 110, 170]]]);
  return t;
}

function genFireball(): Texture {
  const t = newTex();
  radial(t, 32, 32, [[5, [255, 246, 190]], [9, [252, 152, 40]], [14, [196, 64, 16]], [17, [140, 40, 10]]]);
  return t;
}

// ---- atlas --------------------------------------------------------------------

export const gTextures: Texture[] = [];

export function generateAllTextures() {
  gTextures.length = 0;

  // Walls (indices TEX_WALL_BASE .. +10 for wall types 1..11)
  gTextures[TEX_WALL_BASE + 0] = genStone();
  gTextures[TEX_WALL_BASE + 1] = genBrick();
  gTextures[TEX_WALL_BASE + 2] = genMetal();
  gTextures[TEX_WALL_BASE + 3] = genPlanks();
  gTextures[TEX_WALL_BASE + 4] = genSandstone();
  gTextures[TEX_WALL_BASE + 5] = genBars();
  gTextures[TEX_WALL_BASE + 6] = genDoor();
  gTextures[TEX_WALL_BASE + 7] = genCobble();
  gTextures[TEX_WALL_BASE + 8] = genMossyCobble();
  gTextures[TEX_WALL_BASE + 9] = genLog();
  gTextures[TEX_WALL_BASE + 10] = genLava();
  gTextures[TEX_WALL_BASE + 11] = genCrate();
  gTextures[TEX_WALL_BASE + 12] = genBlock();
  gTextures[TEX_WALL_BASE + 13] = genBarricade();
  gTextures[TEX_WALL_BASE + 14] = genHedge();
  // HD relief pass: chiselled bevel on every wall block
  for (let i = 0; i < 15; i++) emboss(gTextures[TEX_WALL_BASE + i], 0.3);
  // theme weathering on the stone-ish surfaces (doors/bars/log stay clean)
  const weather = activeTheme().tex;
  for (const i of [0, 1, 3, 4, 7, 8, 11, 12, 13])
    surfaceWeather(gTextures[TEX_WALL_BASE + i], weather);

  // Enemies: 2 walk frames each (idle uses frame 0)
  for (let i = 0; i < NUM_SPRITE_TYPES; i++) {
    gTextures[TEX_ENEMY_BASE + i * 2] = genCritter(i, false);
    gTextures[TEX_ENEMY_BASE + i * 2 + 1] = genCritter(i, true);
  }

  // Remote player avatars (multiplayer)
  gTextures[TEX_PLAYER_BASE] = genPlayerMob(false);
  gTextures[TEX_PLAYER_BASE + 1] = genPlayerMob(true);

  // Pickups
  gTextures[TEX_PICKUP_BASE + 0] = genHeart();
  gTextures[TEX_PICKUP_BASE + 1] = genChestplate();
  gTextures[TEX_PICKUP_BASE + 2] = genAmmoBox();
  gTextures[TEX_PICKUP_BASE + 3] = genRocketGun();
  gTextures[TEX_PICKUP_BASE + 4] = genPlasmaGun();
  gTextures[TEX_PICKUP_BASE + 5] = genBFG();
  gTextures[TEX_PICKUP_BASE + 6] = genRocketAmmo();
  gTextures[TEX_PICKUP_BASE + 7] = genPlasmaAmmo();
  gTextures[TEX_PICKUP_BASE + 8] = genBFGAmmo();
  gTextures[TEX_PICKUP_BASE + 9] = genShells();
  gTextures[TEX_PICKUP_BASE + 10] = genBelt();
  gTextures[TEX_PICKUP_BASE + 11] = genCoin();
  gTextures[TEX_PICKUP_BASE + 12] = genCrystal();
  gTextures[TEX_PICKUP_BASE + 13] = genDiamond();

  // Projectiles
  gTextures[TEX_PROJ_BASE + 0] = genRocket();
  gTextures[TEX_PROJ_BASE + 1] = genPlasma();
  gTextures[TEX_PROJ_BASE + 2] = genFireball();

  // Floor
  const grass = genGrass();
  emboss(grass, 0.15); // lighter touch: survives the floor bake's 2x downscale
  surfaceWeather(grass, weather);
  tintFloor(grass, activeTheme());
  gTextures[TEX_FLOOR_BASE] = grass;
  // Distance-filtered mips: box-averaged grass so far rows stop shimmering
  gTextures[TEX_FLOOR_MIP1] = makeGrassMip(grass, 8);
  gTextures[TEX_FLOOR_MIP2] = makeGrassMip(grass, 4);
}