// Minecraft-style procedural pixel-art textures.
// Textures are 128x128 but designed on a 16x16 logical grid (each logical
// pixel is an 8x8 block), giving the chunky blocky Minecraft look.
// Pixel format: Uint32 ABGR (little-endian) — directly usable as ImageData.

import {
  TEX_SIZE, TEX_LOGICAL, NUM_SPRITE_TYPES,
  TEX_WALL_BASE, TEX_ENEMY_BASE, TEX_PICKUP_BASE, TEX_PROJ_BASE, TEX_FLOOR_BASE,
  TEX_FLOOR_MIP1, TEX_FLOOR_MIP2, TEX_PLAYER_BASE,
} from './types.js';

export type Texture = Uint32Array;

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

// Fill a logical-pixel block (lx, ly in 0..15)
function blk(t: Texture, lx: number, ly: number, r: number, g: number, b: number, a = 255) {
  for (let dy = 0; dy < B; dy++)
    for (let dx = 0; dx < B; dx++)
      px(t, lx * B + dx, ly * B + dy, r, g, b, a);
}

// Deterministic hash noise in [0,1)
function hash(x: number, y: number, seed = 0): number {
  let n = (x | 0) * 374761393 + (y | 0) * 668265263 + (seed | 0) * 1442695041;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  n = n ^ (n >>> 16);
  return (n >>> 0) / 4294967296;
}

function eachLogical(fn: (lx: number, ly: number) => void) {
  for (let ly = 0; ly < TEX_LOGICAL; ly++)
    for (let lx = 0; lx < TEX_LOGICAL; lx++) fn(lx, ly);
}

// Relief pass: emboss the texture from its own luminance gradient (light from
// the top-left). Textures are built from constant 8x8 blocks, so the gradient
// lives on block borders — the result reads as raised/chiselled pixels without
// touching any of the generators. Applied in place.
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
      const shade = (at(x - 1, y) - at(x + 1, y) + at(x, y - 1) - at(x, y + 1)) * k;
      const cl = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v) | 0;
      const r = cl((c & 255) + shade);
      const g = cl(((c >> 8) & 255) + shade);
      const b = cl(((c >> 16) & 255) + shade);
      t[i] = (c & 0xff000000) | (b << 16) | (g << 8) | r;
    }
  }
}

// ---- wall textures ---------------------------------------------------------

// 1. Stone (Minecraft stone: gray speckled noise)
function genStone(): Texture {
  const t = newTex();
  eachLogical((lx, ly) => {
    let v = 118 + (hash(lx, ly, 1) - 0.5) * 34;
    if (hash(lx, ly, 2) > 0.9) v -= 26;          // dark speckles
    else if (hash(lx, ly, 3) > 0.92) v += 18;    // light speckles
    for (let dy = 0; dy < B; dy++)
      for (let dx = 0; dx < B; dx++)
        px(t, lx * B + dx, ly * B + dy, v, v, v + 3);
  });
  return t;
}

// 2. Brick (red bricks with light mortar)
function genBrick(): Texture {
  const t = newTex();
  eachLogical((lx, ly) => {
    const row = Math.floor(ly / 4);
    const mortarRow = ly % 4 === 3;
    const off = (row % 2) * 4;
    const mortarCol = (lx + off) % 8 === 7;
    let r: number, g: number, b: number;
    if (mortarRow || mortarCol) {
      const m = 165 + (hash(lx, ly, 4) - 0.5) * 16;
      r = m; g = m - 6; b = m - 10;
    } else {
      const n = (hash(lx, ly, 5) - 0.5) * 26;
      r = 152 + n; g = 84 + n * 0.6; b = 62 + n * 0.5;
    }
    for (let dy = 0; dy < B; dy++)
      for (let dx = 0; dx < B; dx++)
        px(t, lx * B + dx, ly * B + dy, r, g, b);
  });
  return t;
}

// 3. Metal panel (iron block with rivets)
function genMetal(): Texture {
  const t = newTex();
  eachLogical((lx, ly) => {
    const border = lx === 0 || ly === 0 || lx === 15 || ly === 15;
    const rivet = (lx === 2 || lx === 13) && (ly === 2 || ly === 13);
    let r: number, g: number, b: number;
    if (rivet) { r = 88; g = 88; b = 96; }
    else if (border) { r = 118; g = 118; b = 126; }
    else {
      const n = (hash(lx, ly, 6) - 0.5) * 14;
      r = 162 + n; g = 162 + n; b = 170 + n;
      if (lx === 1 || ly === 1) { r += 14; g += 14; b += 14; } // top-left shine
    }
    for (let dy = 0; dy < B; dy++)
      for (let dx = 0; dx < B; dx++)
        px(t, lx * B + dx, ly * B + dy, r, g, b);
  });
  return t;
}

// 4. Wood planks (oak planks with grain)
function genPlanks(): Texture {
  const t = newTex();
  eachLogical((lx, ly) => {
    const seam = ly % 4 === 0;
    const rowShade = (hash(0, Math.floor(ly / 4), 7) - 0.5) * 18;
    const grain = hash(lx, Math.floor(ly / 2), 8) > 0.82 ? -26 : 0;
    const n = (hash(lx, ly, 9) - 0.5) * 12;
    let r = 162 + rowShade + grain + n;
    let g = 126 + rowShade * 0.8 + grain + n;
    let b = 74 + rowShade * 0.5 + grain * 0.6 + n;
    if (seam) { r *= 0.68; g *= 0.68; b *= 0.68; }
    for (let dy = 0; dy < B; dy++)
      for (let dx = 0; dx < B; dx++)
        px(t, lx * B + dx, ly * B + dy, r, g, b);
  });
  return t;
}

// 5. Sandstone (banded warm sand)
function genSandstone(): Texture {
  const t = newTex();
  eachLogical((lx, ly) => {
    let r = 214, g = 202, b = 150;
    const n = (hash(lx, ly, 10) - 0.5) * 14;
    r += n; g += n; b += n;
    if (ly % 5 === 4) { r -= 26; g -= 24; b -= 18; }        // band lines
    if (ly < 2) { r += 10; g += 10; b += 8; }               // lighter top
    for (let dy = 0; dy < B; dy++)
      for (let dx = 0; dx < B; dx++)
        px(t, lx * B + dx, ly * B + dy, r, g, b);
  });
  return t;
}

// 6. Iron bars (vertical bars over dark background)
function genBars(): Texture {
  const t = newTex();
  eachLogical((lx, ly) => {
    const isBar = lx % 4 === 0;
    const isRail = ly === 7 || ly === 8;
    let r: number, g: number, b: number;
    if (isBar || isRail) {
      const n = (hash(lx, ly, 11) - 0.5) * 18;
      r = 148 + n; g = 148 + n; b = 156 + n;
      if (lx % 4 === 0 && !isRail) { r += 24; g += 24; b += 24; } // bar shine
    } else {
      const n = (hash(lx, ly, 12) - 0.5) * 8;
      r = 26 + n; g = 27 + n; b = 32 + n;
    }
    for (let dy = 0; dy < B; dy++)
      for (let dx = 0; dx < B; dx++)
        px(t, lx * B + dx, ly * B + dy, r, g, b);
  });
  return t;
}
// 7. Wooden door (vertical planks, frame, handle)
function genDoor(): Texture {
  const t = newTex();
  eachLogical((lx, ly) => {
    const frame = lx === 0 || ly === 0 || lx === 15 || ly === 15;
    const seam = lx % 4 === 0;
    const handle = (lx === 12 || lx === 13) && (ly === 7 || ly === 8);
    let r: number, g: number, b: number;
    if (frame) { r = 108; g = 80; b = 46; }
    else if (handle) { r = 66; g = 66; b = 72; if (lx === 12 && ly === 7) { r = 190; g = 190; b = 200; } }
    else {
      const n = (hash(lx, ly, 13) - 0.5) * 14;
      r = 156 + n; g = 118 + n; b = 66 + n;
      if (seam) { r *= 0.72; g *= 0.72; b *= 0.72; }
    }
    for (let dy = 0; dy < B; dy++)
      for (let dx = 0; dx < B; dx++)
        px(t, lx * B + dx, ly * B + dy, r, g, b);
  });
  return t;
}

// 8. Cobblestone (irregular stones with dark mortar)
function genCobble(): Texture {
  const t = newTex();
  eachLogical((lx, ly) => {
    const off = (Math.floor(ly / 4) % 2) * 2;
    const cellX = Math.floor((lx + off) / 4);
    const cellY = Math.floor(ly / 4);
    const mortar = ly % 4 === 0 || (lx + off) % 4 === 0;
    let r: number, g: number, b: number;
    if (mortar) {
      const m = 58 + (hash(lx, ly, 14) - 0.5) * 14;
      r = m; g = m; b = m + 2;
    } else {
      const base = 92 + hash(cellX, cellY, 15) * 52;
      const n = (hash(lx, ly, 16) - 0.5) * 16;
      r = base + n; g = base + n; b = base + n + 3;
    }
    for (let dy = 0; dy < B; dy++)
      for (let dx = 0; dx < B; dx++)
        px(t, lx * B + dx, ly * B + dy, r, g, b);
  });
  return t;
}

// 9. Mossy cobblestone
function genMossyCobble(): Texture {
  const t = genCobble();
  eachLogical((lx, ly) => {
    if (hash(lx, ly, 17) > 0.6) {
      // blend toward moss green
      for (let dy = 0; dy < B; dy++)
        for (let dx = 0; dx < B; dx++) {
          const i = ((ly * B + dy) * TEX_SIZE + lx * B + dx);
          const p = t[i];
          const r = p & 0xff, g = (p >> 8) & 0xff, b = (p >> 16) & 0xff;
          const mr = 88 + (hash(lx, ly, 18) - 0.5) * 30;
          const mg = 122 + (hash(lx, ly, 19) - 0.5) * 30;
          const mb = 58;
          px(t, lx * B + dx, ly * B + dy,
             r * 0.45 + mr * 0.55, g * 0.45 + mg * 0.55, b * 0.45 + mb * 0.55);
        }
    }
  });
  return t;
}

// 10. Log side (vertical bark streaks)
function genLog(): Texture {
  const t = newTex();
  eachLogical((lx, ly) => {
    const colShade = (hash(lx, 0, 20) - 0.5) * 30;
    let r = 106 + colShade;
    let g = 82 + colShade * 0.8;
    let b = 50 + colShade * 0.5;
    const n = (hash(lx, ly, 21) - 0.5) * 12;
    r += n; g += n; b += n;
    if (hash(lx, Math.floor(ly / 2), 22) > 0.8) { r *= 0.72; g *= 0.72; b *= 0.72; }
    for (let dy = 0; dy < B; dy++)
      for (let dx = 0; dx < B; dx++)
        px(t, lx * B + dx, ly * B + dy, r, g, b);
  });
  return t;
}

// 11. Lava — cracked basalt plates with glowing seams and hot spots
function genLava(): Texture {
  const t = newTex();
  eachLogical((lx, ly) => {
    const inX = lx % 5, inY = ly % 5;             // position inside the crust plate
    const pid = hash(Math.floor(lx / 5), Math.floor(ly / 5), 33); // plate identity
    let r: number, g: number, b: number;
    if (inX === 0 || inY === 0) {                 // seam: white-hot melt between plates
      const heat = hash(lx, ly, 34);
      r = 255; g = 158 + heat * 84; b = 34 + heat * 60;
    } else if (inX === 1 || inY === 1) {          // plate edge cooling towards the seam
      const heat = hash(lx, ly, 35);
      r = 232 + heat * 22; g = 96 + heat * 58; b = 14;
    } else {                                      // crust plate: dark basalt
      const n = (hash(lx, ly, 36) - 0.5) * 26;
      r = 116 + n + pid * 34; g = 40 + n * 0.5 + pid * 12; b = 12;
      if (pid > 0.8 && hash(lx, ly, 37) > 0.5) { r = 226; g = 112; b = 20; } // hot spot
    }
    for (let dy = 0; dy < B; dy++)
      for (let dx = 0; dx < B; dx++)
        px(t, lx * B + dx, ly * B + dy, r, g, b);
  });
  return t;
}

// 12. Crate (wooden shipping crate: dark frame, cross braces, metal corners)
function genCrate(): Texture {
  const t = newTex();
  eachLogical((lx, ly) => {
    const metalCorner = (lx <= 2 || lx >= 13) && (ly <= 2 || ly >= 13);
    const diag = lx === ly || lx + ly === 15;   // X braces
    let r: number, g: number, b: number;
    if (metalCorner) {
      const n = (hash(lx, ly, 61) - 0.5) * 10;
      r = 112 + n; g = 112 + n; b = 120 + n;
    } else if (lx <= 1 || ly <= 1 || lx >= 14 || ly >= 14) {
      const n = (hash(lx, ly, 62) - 0.5) * 12;  // outer dark frame
      r = 96 + n; g = 66 + n; b = 38 + n;
    } else if (diag) {
      const n = (hash(lx, ly, 63) - 0.5) * 14;  // braces catch the light
      r = 182 + n; g = 132 + n * 0.7; b = 72 + n * 0.5;
    } else {
      const n = (hash(lx, ly, 64) - 0.5) * 18;
      r = 150 + n; g = 108 + n * 0.7; b = 60 + n * 0.5;
    }
    for (let dy = 0; dy < B; dy++)
      for (let dx = 0; dx < B; dx++)
        px(t, lx * B + dx, ly * B + dy, r, g, b);
  });
  return t;
}

// 13. Block (chiselled stone block: raised rim, carved groove, speckled fill)
function genBlock(): Texture {
  const t = newTex();
  eachLogical((lx, ly) => {
    const rim = lx === 1 || ly === 1 || lx === 14 || ly === 14;
    const groove = lx === 4 || ly === 4 || lx === 11 || ly === 11;
    const inner = lx > 4 && lx < 11 && ly > 4 && ly < 11;
    let v = 128 + (hash(lx, ly, 65) - 0.5) * 16;
    if (lx === 0 || ly === 0 || lx === 15 || ly === 15) v -= 36;   // mortar edges
    else if (rim) v += 16;
    else if (groove) v -= 24;
    else if (inner) v += 6;
    if (hash(lx, ly, 66) > 0.92) v -= 14;                          // speckles
    for (let dy = 0; dy < B; dy++)
      for (let dx = 0; dx < B; dx++)
        px(t, lx * B + dx, ly * B + dy, v, v, v + 4);
  });
  return t;
}

// 14. Barricade (two horizontal planks nailed over vertical posts)
function genBarricade(): Texture {
  const t = newTex();
  eachLogical((lx, ly) => {
    const post = lx === 2 || lx === 3 || lx === 12 || lx === 13;
    const plankA = ly >= 3 && ly <= 6;
    const plankB = ly >= 9 && ly <= 12;
    let r: number, g: number, b: number;
    if (plankA || plankB) {
      const n = (hash(lx, ly, 67) - 0.5) * 16;
      r = 170 + n; g = 124 + n * 0.7; b = 68 + n * 0.5;
      if (ly === (plankA ? 3 : 9)) { r += 18; g += 14; b += 8; }   // top shine
      if (ly === (plankA ? 6 : 12)) { r -= 30; g -= 22; b -= 12; } // bottom shade
    } else if (post) {
      const n = (hash(lx, ly, 68) - 0.5) * 10;
      r = 108 + n; g = 78 + n; b = 46 + n;
    } else {
      const n = (hash(lx, ly, 69) - 0.5) * 12;                     // dark backing
      r = 50 + n; g = 42 + n; b = 36 + n;
    }
    // nails where the planks cross the posts
    if (post && (plankA || plankB) && (lx === 2 || lx === 13) && (ly === 4 || ly === 5 || ly === 10 || ly === 11)) {
      r = 156; g = 156; b = 164;
    }
    for (let dy = 0; dy < B; dy++)
      for (let dx = 0; dx < B; dx++)
        px(t, lx * B + dx, ly * B + dy, r, g, b);
  });
  return t;
}

// 15. Hedge (dense leafy wall: layered greens, sun-lit tips, deep shade, berries)
function genHedge(): Texture {
  const t = newTex();
  eachLogical((lx, ly) => {
    let r = 58, g = 112, b = 42;
    const n = (hash(lx, ly, 71) - 0.5) * 30;
    r += n * 0.5; g += n; b += n * 0.4;
    // broad tonal drift so leaves read in clumps, not noise
    const m = (hash(lx >> 2, ly >> 2, 75) - 0.5) * 22;
    r += m * 0.4; g += m * 0.8; b -= m * 0.3;
    if (hash(lx, ly, 72) > 0.86) { r += 36; g += 32; b += 14; }        // sun-lit tips
    else if (hash(lx, ly, 73) < 0.10) { r -= 16; g -= 22; b -= 8; }    // deep shade
    if (hash(lx, ly, 74) > 0.965) { r = 178; g = 46; b = 54; }         // berry
    for (let dy = 0; dy < B; dy++)
      for (let dx = 0; dx < B; dx++)
        px(t, lx * B + dx, ly * B + dy, r, g, b);
  });
  return t;
}

// Floor: grass (Minecraft grass top) — layered noise, dark blades and
// sun-lit tips so close-up ground reads as meadow, not flat green.
function genGrass(): Texture {
  const t = newTex();
  eachLogical((lx, ly) => {
    let r = 104, g = 160, b = 66;
    const n = (hash(lx, ly, 25) - 0.5) * 36;
    r += n * 0.6; g += n; b += n * 0.5;
    // broad tonal drift so neighbouring blades differ in hue, not just value
    const m = (hash(lx >> 2, ly >> 2, 26) - 0.5) * 14;
    r += m * 0.5; g += m * 0.3; b -= m * 0.4;
    if (hash(lx, ly, 27) < 0.08) { r -= 18; g -= 22; b -= 10; } // dark blades
    else if (hash(lx, ly, 28) > 0.90) { r += 26; g += 30; b += 6; } // sun-lit tips
    for (let dy = 0; dy < B; dy++)
      for (let dx = 0; dx < B; dx++)
        px(t, lx * B + dx, ly * B + dy, r, g, b);
  });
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

// ---- enemy sprites (blocky Minecraft-style mobs) ---------------------------

type RGB = [number, number, number];

interface MobPalette {
  skin: RGB; shirt: RGB; pants: RGB; eye: RGB; mouth: RGB;
}

// Fill a logical box with noisy color
function box(t: Texture, x0: number, y0: number, x1: number, y1: number,
             c: RGB, seed: number, noise = 10) {
  for (let ly = y0; ly <= y1; ly++)
    for (let lx = x0; lx <= x1; lx++) {
      const n = (hash(lx, ly, seed) - 0.5) * 2 * noise;
      blk(t, lx, ly, c[0] + n, c[1] + n, c[2] + n);
    }
}

function scaled(c: RGB, f: number): RGB { return [c[0] * f, c[1] * f, c[2] * f]; }

// Generic humanoid: head, eyes, mouth, body, arms, legs
function genHumanoid(t: Texture, pal: MobPalette, seedBase: number,
                     opts: { horns?: boolean; brows?: boolean; teeth?: boolean; bareChest?: boolean } = {},
                     walk = false) {
  const { skin, shirt, pants, eye, mouth } = pal;
  const s = seedBase;
  // Walk frame: left leg raised 1 block, arms swing opposite (diagonal stride)
  const legL = walk ? -1 : 0;
  const armL = walk ? 1 : 0, armR = walk ? -1 : 0;

  // Head (x4..11, y1..6)
  box(t, 4, 1, 11, 6, skin, s + 1, 9);
  // Head bottom shade
  box(t, 4, 6, 11, 6, scaled(skin, 0.82), s + 2, 6);
  // Eyes (2x1 each)
  box(t, 5, 3, 6, 3, eye, s + 3, 0);
  box(t, 9, 3, 10, 3, eye, s + 4, 0);
  // Mouth
  box(t, 6, 5, 9, 5, mouth, s + 5, 0);

  if (opts.teeth) {
    // alternating white teeth over the mouth line
    for (const tx of [6, 8]) box(t, tx, 5, tx, 5, [235, 235, 225], s + 6, 0);
  }
  if (opts.brows) {
    box(t, 5, 2, 6, 2, scaled(eye, 0.55), s + 7, 0);
    box(t, 9, 2, 10, 2, scaled(eye, 0.55), s + 8, 0);
  }
  if (opts.horns) {
    box(t, 4, 0, 4, 0, [62, 38, 20], s + 9, 0);
    box(t, 11, 0, 11, 0, [62, 38, 20], s + 10, 0);
  }

  // Body (x5..10, y7..11)
  const bodyC = opts.bareChest ? scaled(skin, 0.9) : shirt;
  box(t, 5, 7, 10, 11, bodyC, s + 11, 9);
  // Belt
  box(t, 5, 11, 10, 11, scaled(pants, 0.7), s + 12, 4);

  // Arms (x3..4 and x11..12) — sleeves + hands (swing with walk frame)
  box(t, 3, 7 + armL, 4, 11 + armL, scaled(bodyC, 0.85), s + 13, 8);
  box(t, 11, 7 + armR, 12, 11 + armR, scaled(bodyC, 0.85), s + 14, 8);
  box(t, 3, 10 + armL, 4, 11 + armL, skin, s + 15, 6);
  box(t, 11, 10 + armR, 12, 11 + armR, skin, s + 16, 6);

  // Legs (x5..6 and x9..10, y12..15)
  box(t, 5, 12 + legL, 6, 15 + legL, pants, s + 17, 8);
  box(t, 9, 12, 10, 15, pants, s + 18, 8);
  // Shoes
  box(t, 5, 15 + legL, 6, 15 + legL, scaled(pants, 0.6), s + 19, 4);
  box(t, 9, 15, 10, 15, scaled(pants, 0.6), s + 20, 4);
}

function genMob(type: number, walk = false): Texture {
  const t = newTex(); // fully transparent
  const legL = walk ? -1 : 0; // left leg raised on walk frame

  switch (type) {
    case 0: // Zombie — green skin, blue shirt
      genHumanoid(t, {
        skin: [98, 150, 78], shirt: [72, 110, 158], pants: [58, 58, 110],
        eye: [30, 30, 34], mouth: [42, 62, 36],
      }, 100, {}, walk);
      break;

    case 1: { // Creeper — no arms, four legs, iconic face
      const green: RGB = [88, 168, 64];
      box(t, 4, 1, 11, 6, green, 200, 16);            // head with patches
      box(t, 5, 7, 10, 11, scaled(green, 0.92), 201, 14); // body
      box(t, 4, 12 + legL, 6, 15 + legL, scaled(green, 0.8), 202, 12); // front legs
      box(t, 9, 12, 11, 15, scaled(green, 0.8), 203, 12);
      const black: RGB = [22, 28, 22];
      box(t, 5, 3, 6, 4, black, 204, 0);              // eyes 2x2
      box(t, 9, 3, 10, 4, black, 205, 0);
      // mouth: center bar + fangs
      box(t, 7, 5, 8, 6, black, 206, 0);
      box(t, 6, 6, 6, 6, black, 207, 0);
      box(t, 9, 6, 9, 6, black, 208, 0);
      box(t, 6, 7, 6, 8, black, 209, 0);
      box(t, 9, 7, 9, 8, black, 210, 0);
      break;
    }

    case 2: // Imp — brownish red, horns, glowing yellow eyes
      genHumanoid(t, {
        skin: [172, 92, 52], shirt: [112, 60, 34], pants: [82, 46, 28],
        eye: [255, 214, 64], mouth: [70, 34, 18],
      }, 300, { horns: true }, walk);
      break;

    case 3: // Demon — red, white eyes, teeth, horns
      genHumanoid(t, {
        skin: [152, 52, 52], shirt: [152, 52, 52], pants: [92, 36, 36],
        eye: [242, 242, 242], mouth: [58, 18, 18],
      }, 400, { horns: true, teeth: true, bareChest: true }, walk);
      break;

    case 4: { // Baron — bigger, green with red eyes
      const skin: RGB = [96, 142, 72];
      const shirt: RGB = [74, 104, 58];
      const pants: RGB = [58, 84, 46];
      box(t, 3, 0, 12, 6, skin, 500, 10);             // big head
      box(t, 5, 3, 6, 3, [255, 66, 44], 501, 0);      // red eyes
      box(t, 9, 3, 10, 3, [255, 66, 44], 502, 0);
      box(t, 5, 5, 10, 5, [40, 56, 30], 503, 0);      // mouth
      for (const tx of [5, 7, 9]) box(t, tx, 5, tx, 5, [225, 225, 210], 504, 0); // teeth
      box(t, 4, 7, 11, 11, shirt, 505, 9);            // body
      box(t, 2, 7, 3, 11, scaled(shirt, 0.85), 506, 8);
      box(t, 12, 7, 13, 11, scaled(shirt, 0.85), 507, 8);
      box(t, 2, 10, 3, 11, skin, 508, 6);
      box(t, 12, 10, 13, 11, skin, 509, 6);
      box(t, 4, 12 + legL, 6, 15 + legL, pants, 510, 8);
      box(t, 9, 12, 11, 15, pants, 511, 8);
      break;
    }

    case 5: { // Skeleton — bones, black eye sockets, ribs
      const bone: RGB = [206, 206, 198];
      box(t, 4, 1, 11, 6, bone, 600, 8);
      box(t, 5, 3, 6, 4, [40, 40, 38], 601, 0);       // eye sockets 2x2
      box(t, 9, 3, 10, 4, [40, 40, 38], 602, 0);
      box(t, 6, 5, 9, 5, [120, 120, 114], 603, 0);    // mouth line
      box(t, 5, 7, 10, 11, bone, 604, 7);
      box(t, 5, 8, 10, 8, [148, 148, 140], 605, 0);   // ribs
      box(t, 5, 10, 10, 10, [148, 148, 140], 606, 0);
      box(t, 3, 7, 4, 11, scaled(bone, 0.9), 607, 6);
      box(t, 11, 7, 12, 11, scaled(bone, 0.9), 608, 6);
      box(t, 5, 12 + legL, 6, 15 + legL, scaled(bone, 0.95), 609, 6);
      box(t, 9, 12, 10, 15, scaled(bone, 0.95), 610, 6);
      break;
    }

    case 6: // Berserk — small bright green, angry red eyes, bare chest
      genHumanoid(t, {
        skin: [136, 194, 94], shirt: [110, 160, 76], pants: [64, 94, 54],
        eye: [222, 52, 40], mouth: [56, 78, 40],
      }, 700, { brows: true, bareChest: true }, walk);
      break;

    case 7: { // Cyborg — bulky iron-golem-like
      const gray: RGB = [158, 158, 164];
      const dark: RGB = [122, 122, 130];
      box(t, 5, 1, 10, 5, gray, 800, 8);              // head
      box(t, 6, 3, 6, 3, [255, 74, 54], 801, 0);      // red eyes
      box(t, 9, 3, 9, 3, [255, 74, 54], 802, 0);
      box(t, 7, 4, 8, 5, dark, 803, 4);               // long nose
      box(t, 4, 6, 11, 12, gray, 804, 9);             // big body
      box(t, 2, 6, 3, 12, scaled(gray, 0.9), 805, 8); // big arms
      box(t, 12, 6, 13, 12, scaled(gray, 0.9), 806, 8);
      box(t, 2, 11, 3, 12, dark, 807, 4);
      box(t, 12, 11, 13, 12, dark, 808, 4);
      box(t, 5, 13 + legL, 7, 15 + legL, dark, 809, 6); // legs
      box(t, 8, 13, 10, 15, dark, 810, 6);
      break;
    }
  }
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
  box(t, 4, 2, 11, 3, [40, 46, 66], 950, 0);
  box(t, 5, 2, 10, 2, [120, 200, 255], 951, 0); // glowing visor slit
  return t;
}

// ---- pickups ----------------------------------------------------------------

// Health: red heart
function genHeart(): Texture {
  const t = newTex();
  const red: RGB = [224, 44, 48];
  const rows: [number, number, number][] = [
    [4, 5, 6], [4, 9, 10],           // top bumps (two humps)
    [5, 4, 11], [6, 4, 11], [7, 4, 11], // wide middle
    [8, 5, 10],                      // taper
    [9, 6, 9],                       // narrower
    [10, 7, 8], [11, 7, 8],          // bottom point
  ];
  rows.forEach(([y, x0, x1], i) => {
    const c = i >= 5 ? scaled(red, 0.85) : red;
    box(t, x0, y, x1, y, c, 900 + i, 6);
  });
  // shine
  box(t, 4, 5, 5, 5, [255, 150, 150], 910, 0);
  box(t, 4, 6, 4, 6, [255, 190, 190], 911, 0);
  return t;
}

// Armor: cyan chestplate
function genChestplate(): Texture {
  const t = newTex();
  const cyan: RGB = [86, 204, 224];
  const dark: RGB = [56, 150, 172];
  box(t, 4, 3, 5, 3, cyan, 920, 4);   // shoulder straps
  box(t, 10, 3, 11, 3, cyan, 921, 4);
  box(t, 3, 4, 6, 4, cyan, 922, 5);   // chest top (neck gap at 7..8)
  box(t, 9, 4, 12, 4, cyan, 923, 5);
  box(t, 3, 5, 12, 6, cyan, 924, 6);
  box(t, 4, 7, 11, 8, cyan, 925, 6);
  box(t, 5, 9, 10, 10, scaled(cyan, 0.92), 926, 5);
  box(t, 6, 11, 9, 11, scaled(cyan, 0.85), 927, 4);
  // shading + shine
  box(t, 11, 5, 12, 8, dark, 928, 4);
  box(t, 3, 4, 3, 6, [170, 240, 250], 929, 0);
  box(t, 4, 5, 4, 6, [140, 225, 240], 930, 0);
  return t;
}

// Ammo: olive crate with yellow stripe
function genAmmoBox(): Texture {
  const t = newTex();
  const olive: RGB = [98, 116, 62];
  box(t, 3, 5, 12, 12, olive, 940, 8);
  box(t, 3, 5, 12, 6, [76, 92, 46], 941, 6);       // lid
  box(t, 3, 8, 12, 9, [228, 198, 64], 942, 5);     // yellow stripe
  // outline
  box(t, 3, 5, 3, 12, [60, 72, 38], 943, 3);
  box(t, 12, 5, 12, 12, [60, 72, 38], 944, 3);
  box(t, 3, 12, 12, 12, [60, 72, 38], 945, 3);
  return t;
}

// ---- weapon / ammo pickups ----------------------------------------------------

function genRocketGun(): Texture {
  const t = newTex();
  const tube: RGB = [120, 124, 132], dark: RGB = [70, 72, 80];
  box(t, 2, 6, 13, 9, tube, 960, 6);                    // tube
  box(t, 2, 6, 13, 7, [156, 160, 168], 961, 4);
  box(t, 2, 6, 3, 9, dark, 962, 4);                     // rear cone
  box(t, 12, 6, 13, 9, dark, 963, 4);                   // front ring
  box(t, 14, 7, 14, 8, [192, 60, 52], 964, 0);          // red tip
  box(t, 6, 10, 8, 13, dark, 965, 5);                   // grip
  box(t, 9, 4, 10, 5, [192, 60, 52], 966, 0);           // sight
  return t;
}

function genPlasmaGun(): Texture {
  const t = newTex();
  const body: RGB = [96, 104, 140], dark: RGB = [60, 66, 96];
  box(t, 4, 5, 12, 10, body, 970, 6);                   // body
  box(t, 4, 5, 12, 6, [130, 140, 180], 971, 4);
  box(t, 12, 6, 14, 9, dark, 972, 4);                   // barrel
  box(t, 6, 7, 10, 8, [80, 200, 255], 973, 0);          // energy line
  box(t, 5, 11, 7, 13, dark, 974, 5);                   // grip
  box(t, 13, 7, 14, 8, [140, 225, 255], 975, 0);        // emitter glow
  return t;
}

function genBFG(): Texture {
  const t = newTex();
  const shell: RGB = [84, 96, 84], dark: RGB = [52, 62, 52];
  box(t, 3, 4, 12, 11, shell, 980, 7);                  // housing
  box(t, 3, 4, 12, 5, [116, 132, 116], 981, 5);
  box(t, 12, 6, 14, 9, dark, 982, 4);                   // muzzle
  box(t, 5, 6, 10, 9, [64, 224, 80], 983, 0);           // green core
  box(t, 6, 7, 9, 8, [150, 255, 160], 984, 0);
  box(t, 4, 12, 6, 13, dark, 985, 5);                   // grip
  box(t, 8, 12, 10, 13, dark, 986, 5);
  return t;
}

function genRocketAmmo(): Texture {
  const t = newTex();
  const boxC: RGB = [140, 56, 48], dark: RGB = [96, 36, 30];
  box(t, 3, 6, 12, 12, boxC, 990, 7);
  box(t, 3, 6, 12, 7, [176, 80, 68], 991, 5);
  box(t, 5, 3, 6, 5, [206, 54, 44], 992, 0);            // rocket tips
  box(t, 8, 3, 9, 5, [206, 54, 44], 993, 0);
  box(t, 5, 2, 6, 2, [172, 172, 178], 994, 0);
  box(t, 8, 2, 9, 2, [172, 172, 178], 995, 0);
  box(t, 3, 12, 12, 12, dark, 996, 3);
  return t;
}

function genPlasmaAmmo(): Texture {
  const t = newTex();
  const cell: RGB = [52, 132, 196], glow: RGB = [120, 225, 255];
  box(t, 5, 3, 10, 12, cell, 1000, 6);
  box(t, 6, 4, 9, 11, glow, 1001, 0);
  box(t, 7, 5, 8, 10, [210, 245, 255], 1002, 0);
  box(t, 5, 3, 10, 3, [36, 88, 140], 1003, 0);
  box(t, 5, 12, 10, 12, [36, 88, 140], 1004, 0);
  return t;
}

function genBFGAmmo(): Texture {
  const t = newTex();
  const cell: RGB = [56, 120, 60], glow: RGB = [96, 232, 104];
  box(t, 4, 4, 11, 12, cell, 1010, 6);
  box(t, 5, 5, 10, 11, glow, 1011, 0);
  box(t, 6, 6, 9, 10, [190, 255, 196], 1012, 0);
  box(t, 6, 2, 9, 3, [140, 150, 140], 1013, 0);         // terminal
  box(t, 4, 12, 11, 12, [38, 84, 42], 1014, 0);
  return t;
}

// ---- projectiles --------------------------------------------------------------

function genRocket(): Texture {
  const t = newTex();
  box(t, 6, 5, 9, 11, [172, 172, 178], 950, 6);    // body
  box(t, 7, 3, 8, 4, [206, 54, 44], 951, 4);       // nose cone
  box(t, 5, 10, 5, 11, [150, 62, 52], 952, 4);     // fins
  box(t, 10, 10, 10, 11, [150, 62, 52], 953, 4);
  box(t, 6, 12, 9, 13, [255, 178, 44], 954, 8);    // flame
  box(t, 7, 12, 8, 12, [255, 236, 130], 955, 4);   // flame core
  return t;
}

function genPlasma(): Texture {
  const t = newTex();
  for (let ly = 0; ly < 16; ly++)
    for (let lx = 0; lx < 16; lx++) {
      const d = Math.hypot(lx - 7.5, ly - 7.5);
      if (d <= 1.8) blk(t, lx, ly, 228, 250, 255);
      else if (d <= 2.8) blk(t, lx, ly, 120, 232, 255);
      else if (d <= 3.8) blk(t, lx, ly, 52, 168, 225);
    }
  return t;
}

function genFireball(): Texture {
  const t = newTex();
  for (let ly = 0; ly < 16; ly++)
    for (let lx = 0; lx < 16; lx++) {
      const d = Math.hypot(lx - 7.5, ly - 7.5);
      if (d <= 1.8) blk(t, lx, ly, 255, 236, 140);
      else if (d <= 2.8) blk(t, lx, ly, 252, 152, 40);
      else if (d <= 3.8) blk(t, lx, ly, 196, 64, 16);
    }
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
  for (let i = 0; i < 15; i++) emboss(gTextures[TEX_WALL_BASE + i], 0.35);

  // Enemies: 2 walk frames each (idle uses frame 0)
  for (let i = 0; i < NUM_SPRITE_TYPES; i++) {
    gTextures[TEX_ENEMY_BASE + i * 2] = genMob(i, false);
    gTextures[TEX_ENEMY_BASE + i * 2 + 1] = genMob(i, true);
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

  // Projectiles
  gTextures[TEX_PROJ_BASE + 0] = genRocket();
  gTextures[TEX_PROJ_BASE + 1] = genPlasma();
  gTextures[TEX_PROJ_BASE + 2] = genFireball();

  // Floor
  const grass = genGrass();
  emboss(grass, 0.22); // lighter touch: survives the floor bake's 2x downscale
  gTextures[TEX_FLOOR_BASE] = grass;
  // Distance-filtered mips: box-averaged grass so far rows stop shimmering
  gTextures[TEX_FLOOR_MIP1] = makeGrassMip(grass, 8);
  gTextures[TEX_FLOOR_MIP2] = makeGrassMip(grass, 4);
}
