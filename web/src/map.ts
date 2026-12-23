// World map: a 64x64 open world made of four districts around a central plaza.
//
//   NW  brick fortress compound (rooms, keep, gates)
//   NE  lava fields (molten blobs, ruins, a metal bunker)
//   SW  forest glades (hedge mazes, wooden shacks, dense 3D vegetation)
//   SE  industrial yard (concrete/metal buildings, crates, grates)
//   +   central plaza, ring corridor along the border, open battle fields
//
// The grid is built in code (deterministic), then validated: a flood fill from
// the player start proves every spawn / respawn point is reachable, and solid
// props (tree trunks) are connectivity-checked exactly like scattered crates.

import {
  MAP_W, MAP_H,
  WALL_STONE, WALL_BRICK, WALL_METAL, WALL_WOOD, WALL_CONCRETE, WALL_GRATE,
  WALL_DOOR, WALL_CORNER_OUT, WALL_TALL, WALL_LAVA,
  WALL_CRATE, WALL_BLOCK, WALL_BARRICADE, WALL_HEDGE,
} from './types.js';
import { activeTheme, setThemeId, type ThemeId, type WorldTheme } from './themes.js';

type Layout = WorldTheme['layout'];

export const PLAYER_START = { x: 31.5, y: 58.5, angle: 270 };

type Grid = number[][];

// ---- small build helpers ----------------------------------------------------

function blank(): Grid {
  return Array.from({ length: MAP_H }, () => new Array(MAP_W).fill(0));
}

function fill(g: Grid, x0: number, y0: number, x1: number, y1: number, v: number) {
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++)
      if (x >= 0 && x < MAP_W && y >= 0 && y < MAP_H) g[y][x] = v;
}

function hollowRect(g: Grid, x0: number, y0: number, x1: number, y1: number, v: number) {
  fill(g, x0, y0, x1, y0, v);
  fill(g, x0, y1, x1, y1, v);
  fill(g, x0, y0, x0, y1, v);
  fill(g, x1, y0, x1, y1, v);
}

function carve(g: Grid, x: number, y: number) {
  if (x >= 0 && x < MAP_W && y >= 0 && y < MAP_H) g[y][x] = 0;
}

// Deterministic LCG (same family as the old scatter seed)
function makeRng(seed: number) {
  let s = seed >>> 0;
  const next = () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0);
  return {
    f: () => (next() >>> 8) / 16777216,          // float in [0,1)
    i: (n: number) => (next() >>> 8) % n,        // int in [0,n)
  };
}

// Ground lava: pools are ellipse hazards you can walk into (and regret).
// Declared before the district builders because buildWorld pushes into it.
export interface LavaPool { x: number; y: number; rx: number; ry: number; }
export const LAVA_POOLS: LavaPool[] = [];

export function lavaAt(x: number, y: number): boolean {
  for (const p of LAVA_POOLS) {
    const dx = (x - p.x) / p.rx, dy = (y - p.y) / p.ry;
    if (dx * dx + dy * dy <= 1) return true;
  }
  return false;
}

// Cells that must always stay walkable (gates, doors): no scatter, no props.
const PROTECTED: [number, number][] = [
  // fortress gates
  [13, 24], [14, 24], [15, 24], [26, 12], [26, 13], [26, 14],
  // fortress room doors
  [8, 10], [21, 10], [8, 17], [21, 17],
  // forest glade gaps
  [7, 46], [8, 46], [15, 42], [10, 53], [17, 49], [18, 49], [19, 57], [23, 48],
  // industrial doors
  [43, 47], [44, 47], [52, 43], [43, 52], [51, 52], [56, 48],
  // bunker door
  [55, 6],
];

// ---- base layout --------------------------------------------------------------

function buildBase(L: Layout): Grid {
  const g = blank();

  // border wall
  fill(g, 0, 0, MAP_W - 1, 0, WALL_STONE);
  fill(g, 0, MAP_H - 1, MAP_W - 1, MAP_H - 1, WALL_STONE);
  fill(g, 0, 0, 0, MAP_H - 1, WALL_STONE);
  fill(g, MAP_W - 1, 0, MAP_W - 1, MAP_H - 1, WALL_STONE);

  // ---- NW fortress (brick compound, x3..26 y3..24) ----
  hollowRect(g, 3, 3, 26, 24, WALL_BRICK);
  // stone corner towers
  fill(g, 3, 3, 4, 4, WALL_STONE);
  fill(g, 25, 3, 26, 4, WALL_STONE);
  fill(g, 3, 23, 4, 24, WALL_STONE);
  fill(g, 25, 23, 26, 24, WALL_STONE);
  // gates: south + east, framed with door texture
  fill(g, 13, 24, 15, 24, 0);
  fill(g, 26, 12, 26, 14, 0);
  g[24][12] = WALL_DOOR; g[24][16] = WALL_DOOR;
  g[11][26] = WALL_DOOR; g[15][26] = WALL_DOOR;
  // four interior rooms
  hollowRect(g, 6, 6, 11, 10, WALL_BRICK);
  carve(g, 8, 10); g[10][7] = WALL_DOOR; g[10][9] = WALL_DOOR;
  hollowRect(g, 19, 6, 24, 10, WALL_METAL);
  carve(g, 21, 10); g[10][20] = WALL_DOOR; g[10][22] = WALL_DOOR;
  hollowRect(g, 6, 17, 11, 22, WALL_METAL);
  carve(g, 8, 17); g[17][7] = WALL_DOOR; g[17][9] = WALL_DOOR;
  hollowRect(g, 19, 17, 24, 22, WALL_BRICK);
  carve(g, 21, 17); g[17][20] = WALL_DOOR; g[17][22] = WALL_DOOR;
  // central keep: log pillars around a block altar
  g[11][13] = WALL_TALL; g[11][18] = WALL_TALL;
  g[16][13] = WALL_TALL; g[16][18] = WALL_TALL;
  fill(g, 15, 13, 16, 14, WALL_BLOCK);
  // cobble courtyard accents
  g[12][12] = WALL_CORNER_OUT; g[15][17] = WALL_CORNER_OUT;

  // ---- NE lava fields (x37..60 y3..24) ----
  // Melt lives on the ground now: pools are walkable hazard decals, not wall
  // cubes (stacked lava cubes read as weird orange blocks). Occasional
  // puddles dot the open country too.
  // stone ruins
  fill(g, 39, 13, 43, 13, WALL_STONE); carve(g, 41, 13);
  fill(g, 50, 15, 50, 19, WALL_STONE); carve(g, 50, 17);
  fill(g, 58, 5, 60, 5, WALL_STONE);
  // metal bunker (plasma gun stashed inside)
  hollowRect(g, 55, 4, 59, 8, WALL_METAL);
  carve(g, 55, 6); g[5][55] = WALL_DOOR; g[7][55] = WALL_DOOR;
  // scattered log pillars (deterministic, never on lava)
  const rngP = makeRng(L.pillarSeed);
  let pillars = 0;
  for (let attempt = 0; attempt < 400 && pillars < 9; attempt++) {
    const x = 37 + rngP.i(24), y = 3 + rngP.i(22);
    if (g[y][x] !== 0) continue;
    let nearLava = false;
    for (let dy = -1; dy <= 1 && !nearLava; dy++)
      for (let dx = -1; dx <= 1; dx++)
        if (lavaAt(x + 0.5 + dx, y + 0.5 + dy)) { nearLava = true; break; }
    if (nearLava) continue;
    g[y][x] = WALL_TALL; pillars++;
  }

  // ---- SW forest (x3..26 y39..60): hedge glades + shacks ----
  hollowRect(g, 5, 41, 11, 46, WALL_HEDGE);
  carve(g, 7, 46); carve(g, 8, 46);
  hollowRect(g, 15, 40, 22, 45, WALL_HEDGE);
  carve(g, 15, 42);
  hollowRect(g, 4, 50, 10, 56, WALL_HEDGE);
  carve(g, 10, 53);
  hollowRect(g, 14, 49, 21, 55, WALL_HEDGE);
  carve(g, 17, 49); carve(g, 18, 49);
  // loose hedge fragments
  fill(g, 3, 47, 6, 47, WALL_HEDGE);
  fill(g, 24, 47, 26, 47, WALL_HEDGE);
  fill(g, 12, 58, 15, 58, WALL_HEDGE);
  // wooden shacks
  hollowRect(g, 17, 57, 21, 60, WALL_WOOD);
  carve(g, 19, 57); g[57][18] = WALL_DOOR; g[57][20] = WALL_DOOR;
  hollowRect(g, 23, 47, 26, 50, WALL_WOOD);
  carve(g, 23, 48); g[47][23] = WALL_DOOR; g[49][23] = WALL_DOOR;

  // ---- SE industrial (x37..60 y39..60) ----
  hollowRect(g, 40, 42, 47, 47, WALL_CONCRETE);
  carve(g, 43, 47); carve(g, 44, 47); g[47][42] = WALL_DOOR; g[47][45] = WALL_DOOR;
  hollowRect(g, 52, 41, 58, 46, WALL_CONCRETE);
  carve(g, 52, 43); g[42][52] = WALL_GRATE; g[44][52] = WALL_GRATE;
  hollowRect(g, 41, 52, 46, 58, WALL_CONCRETE);
  carve(g, 43, 52); g[52][42] = WALL_DOOR; g[52][44] = WALL_DOOR;
  hollowRect(g, 51, 50, 58, 56, WALL_METAL);
  carve(g, 51, 52); g[51][51] = WALL_GRATE; g[53][51] = WALL_GRATE;
  // container stacks + dock + grate fence
  fill(g, 38, 48, 39, 49, WALL_CRATE);
  fill(g, 59, 58, 60, 59, WALL_CRATE);
  fill(g, 47, 48, 48, 48, WALL_BLOCK);
  fill(g, 54, 48, 58, 48, WALL_GRATE); carve(g, 56, 48);

  // ---- central plaza (x27..36 y27..36): pillars + altar ----
  g[28][28] = WALL_TALL; g[28][35] = WALL_TALL;
  g[35][28] = WALL_TALL; g[35][35] = WALL_TALL;
  fill(g, 31, 31, 32, 32, WALL_BLOCK);

  return g;
}

// ---- scattered cover (crates / blocks / barricades) ---------------------------
// Deterministic sprinkle over open cells with a flood-fill connectivity guard,
// so no placement can ever wall off a region of the level.

function scatterObstacles(g: Grid, L: Layout) {
  const rng = makeRng(L.seed);
  const sx = PLAYER_START.x | 0, sy = PLAYER_START.y | 0;

  const countReachable = (): number => {
    const seen = new Uint8Array(MAP_W * MAP_H);
    const stack: number[] = [sy * MAP_W + sx];
    seen[sy * MAP_W + sx] = 1;
    let count = 1;
    while (stack.length > 0) {
      const idx = stack.pop() as number;
      const cx = idx % MAP_W, cy = (idx / MAP_W) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || nx >= MAP_W || ny < 0 || ny >= MAP_H) continue;
        const ni = ny * MAP_W + nx;
        if (seen[ni] || g[ny][nx] > 0) continue;
        seen[ni] = 1; count++;
        stack.push(ni);
      }
    }
    return count;
  };

  const TARGET = L.scatterTarget;
  let placed = 0;
  for (let attempt = 0; attempt < 3000 && placed < TARGET; attempt++) {
    const cx = rng.i(MAP_W), cy = rng.i(MAP_H);
    if (g[cy][cx] !== 0) continue;
    // keep the player start area clear
    if (Math.abs(cx - sx) <= 2 && Math.abs(cy - sy) <= 2) continue;
    // never clog a gate/door
    if (PROTECTED.some(([px, py]) => px === cx && py === cy)) continue;
    // obstacles stay sparse: none within Chebyshev distance 1 of another
    let near = false;
    for (let dy = -1; dy <= 1 && !near; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = cx + dx, ny = cy + dy;
        if (nx >= 0 && nx < MAP_W && ny >= 0 && ny < MAP_H && g[ny][nx] >= WALL_CRATE) {
          near = true; break;
        }
      }
    }
    if (near) continue;
    const before = countReachable();
    const type = [WALL_CRATE, WALL_BLOCK, WALL_BARRICADE][rng.i(3)];
    g[cy][cx] = type;
    // revert only if the placement sealed off *other* cells (a true cut vertex)
    if (countReachable() < before - 1) g[cy][cx] = 0;
    else placed++;
  }
}

// ---- vegetation props (3D trees / bushes / rocks / flowers) -------------------
// Rendered as real geometry in scene3d.ts (not grid cubes). Tree trunks are
// solid (registered in PROP_SOLID, connectivity-checked); everything else is
// decorative and walk-through.

export interface Prop {
  x: number; y: number;   // world position (cell centre)
  // 0 broadleaf tree, 1 pine, 2 bush, 3 rock, 4 flower,
  // 5 boulder, 6 mound, 7 fallen log, 8 bramble (5-8 are solid shape blobs)
  type: number;
  v: number;              // per-prop random 0..1 (colour/scale jitter)
  s: number;              // scale multiplier
  r: number;              // rotation (radians)
}

export const PROPS: Prop[] = [];
export const PROP_SOLID = new Uint8Array(MAP_W * MAP_H); // 1 = trunk blocks movement

export function solidAt(gx: number, gy: number): boolean {
  if (gx < 0 || gx >= MAP_W || gy < 0 || gy >= MAP_H) return true;
  return WALL_MAP[gy][gx] > 0 || PROP_SOLID[gy * MAP_W + gx] === 1;
}

// Line-of-sight / bullet-ray test against the VISIBLE geometry: walls block
// as full cell squares, trunks only inside their bark circle (TRUNK_R). The
// old full-cell trunk test cut shots and sight through gaps the eye can
// plainly see through ("invisible walls" beside a tree). Organic blobs stay
// below the eye line and are ignored here, same as before. Steps are 0.08 —
// finer than any chord worth blocking, so grazing rays can't tunnel.
export function sightFree(x0: number, y0: number, x1: number, y1: number): boolean {
  const dist = Math.hypot(x1 - x0, y1 - y0);
  if (dist < 0.01) return true;
  const n = Math.ceil(dist / 0.08);
  const sx = (x1 - x0) / n, sy = (y1 - y0) / n;
  let cx = x0, cy = y0;
  for (let i = 0; i <= n; i++) {
    const gx = Math.floor(cx), gy = Math.floor(cy);
    if (gx < 0 || gy < 0 || gx >= MAP_W || gy >= MAP_H) return false;
    if (WALL_MAP[gy][gx] > 0) return false;
    if (PROP_SOLID[gy * MAP_W + gx] === 1) {
      const tx = cx - (gx + 0.5), ty = cy - (gy + 0.5);
      if (tx * tx + ty * ty < TRUNK_R * TRUNK_R) return false;
    }
    cx += sx; cy += sy;
  }
  return true;
}

// Trunk collision radius in world units — matches the rendered cylinder
// (base radius 0.15 * prop scale <= 1.3 ≈ 0.2). The old full-cell test left
// an invisible wall ~0.3 wider than the bark on every side, so players stuck
// on "air" around thin trunks.
export const TRUNK_R = 0.2;

// Body of radius r at (x, y): walls block as circle-vs-square — the closest
// point of the cell rect decides, so the body rounds convex corners smoothly
// instead of the old box test snagging on the "air" beside a corner. Tree
// trunks block as tight circles around the cell centre (collision hugs the
// visible bark). Out of bounds counts as solid, same recipe as solidAt().
// z = foot height above the local ground (jump). Obstacles only block bodies
// below their top: walls (1) and trunks (1.1) are never jumpable, organic
// masses are, so a hop clears mounds / brambles / logs but not rocks or walls.
export function bodyFree(x: number, y: number, r: number, z = 0): boolean {
  const x0 = Math.floor(x - r), x1 = Math.floor(x + r);
  const y0 = Math.floor(y - r), y1 = Math.floor(y + r);
  const rr = (TRUNK_R + r) * (TRUNK_R + r);
  const r2 = r * r;
  for (let gy = y0; gy <= y1; gy++) {
    if (gy < 0 || gy >= MAP_H) return false;
    for (let gx = x0; gx <= x1; gx++) {
      if (gx < 0 || gx >= MAP_W) return false;
      if (WALL_MAP[gy][gx] > 0) {
        if (z >= 1) continue;
        // circle vs. cell square: closest point of the rect to the centre
        const cx = x < gx ? gx : x > gx + 1 ? gx + 1 : x;
        const cy = y < gy ? gy : y > gy + 1 ? gy + 1 : y;
        const dx = x - cx, dy = y - cy;
        if (dx * dx + dy * dy < r2) return false;
      } else if (PROP_SOLID[gy * MAP_W + gx] === 1) {
        if (z >= 1.1) continue;
        const tx = x - (gx + 0.5), ty = y - (gy + 0.5);
        if (tx * tx + ty * ty < rr) return false;
      }
    }
  }
  // Organic shape solids (boulders / mounds / logs / brambles): per-cell
  // broadphase over the shape registry, circle-vs-circle / circle-vs-capsule.
  blobStampTick++;
  for (let gy = y0; gy <= y1; gy++) {
    if (gy < 0 || gy >= MAP_H) continue;
    for (let gx = x0; gx <= x1; gx++) {
      if (gx < 0 || gx >= MAP_W) continue;
      const list = blobCells[gy * MAP_W + gx];
      for (const bi of list) {
        if (blobStamp[bi] === blobStampTick) continue;
        blobStamp[bi] = blobStampTick;
        const b = BLOBS[bi];
        if (z >= b.h) continue;
        const d = distToBlob(x, y, b);
        const rs = r + b.r;
        if (d * d < rs * rs) return false;
      }
    }
  }
  return true;
}

// ---- terrain heightfield -----------------------------------------------------
// Gentle hills in the open country so the ground stops being one flat plane.
// A precomputed mask keeps terrain flat next to walls / trunks (wall bases stay
// grounded) and around the player start, so readability and the baked floor
// shadows are untouched where they matter.
const H_MASK = new Float32Array(MAP_W * MAP_H);
export const H_AMP = 0.55;

// Deterministic hash noise in [0,1) (same recipe as textures.ts).
function hash(x: number, y: number, seed = 0): number {
  let n = (x | 0) * 374761393 + (y | 0) * 668265263 + (seed | 0) * 1442695041;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  n = n ^ (n >>> 16);
  return (n >>> 0) / 4294967296;
}

function vnoise(x: number, y: number, lattice: number, seed: number): number {
  const gx = Math.floor(x / lattice), gy = Math.floor(y / lattice);
  const tx = x / lattice - gx, ty = y / lattice - gy;
  const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
  const a = hash(gx, gy, seed), b = hash(gx + 1, gy, seed);
  const c = hash(gx, gy + 1, seed), d = hash(gx + 1, gy + 1, seed);
  const top = a + (b - a) * sx, bot = c + (d - c) * sx;
  return top + (bot - top) * sy;
}

export function terrainH(x: number, y: number): number {
  const n = (vnoise(x, y, 10, 0x7E91) - 0.5)
          + (vnoise(x + 3.7, y + 9.1, 4.5, 0x3C41) - 0.5) * 0.45;
  // Bilinear mask lookup keeps the height field continuous across cell
  // borders (nearest-cell sampling made the ground pop at every grid line).
  const fx = Math.floor(x), fy = Math.floor(y);
  const x0 = Math.max(0, Math.min(MAP_W - 1, fx));
  const y0 = Math.max(0, Math.min(MAP_H - 1, fy));
  const x1 = Math.min(MAP_W - 1, x0 + 1);
  const y1 = Math.min(MAP_H - 1, y0 + 1);
  const tx = Math.max(0, Math.min(1, x - fx));
  const ty = Math.max(0, Math.min(1, y - fy));
  const m0 = H_MASK[y0 * MAP_W + x0] * (1 - tx) + H_MASK[y0 * MAP_W + x1] * tx;
  const m1 = H_MASK[y1 * MAP_W + x0] * (1 - tx) + H_MASK[y1 * MAP_W + x1] * tx;
  const m = m0 * (1 - ty) + m1 * ty;
  return n * H_AMP * m;
}

function buildHeightMask(g: Grid, L: Layout) {
  // Multi-source BFS over solid cells: mask ramps 0 -> 1 over 4 cells. Takes
  // the grid directly — WALL_MAP is only assigned once buildWorld() returns.
  const dist = new Int32Array(MAP_W * MAP_H).fill(-1);
  const q: number[] = [];
  for (let y = 0; y < MAP_H; y++)
    for (let x = 0; x < MAP_W; x++)
      if (g[y][x] > 0 || PROP_SOLID[y * MAP_W + x] === 1) {
        dist[y * MAP_W + x] = 0; q.push(y * MAP_W + x);
      }
  let head = 0;
  while (head < q.length) {
    const i = q[head++];
    const cx = i % MAP_W, cy = (i / MAP_W) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= MAP_W || ny >= MAP_H) continue;
      const ni = ny * MAP_W + nx;
      if (dist[ni] < 0) { dist[ni] = dist[i] + 1; q.push(ni); }
    }
  }
  const sx = PLAYER_START.x | 0, sy = PLAYER_START.y | 0;
  for (let y = 0; y < MAP_H; y++)
    for (let x = 0; x < MAP_W; x++) {
      let m = Math.max(0, Math.min(1, (dist[y * MAP_W + x] - 1) / 3));
      const ds = Math.hypot(x - sx, y - sy);
      m = Math.min(m, Math.max(0, Math.min(1, (ds - 2.5) / 2.5)));
      m = Math.min(1, m * L.heightAmp);   // dunes roll, ice shelves sit flat
      H_MASK[y * MAP_W + x] = m;
    }
}

// ---- organic solids: shape colliders off the grid ----------------------------
// Boulders, mounds, fallen logs and brambles are real shapes (circles, logs
// are one capsule) registered in BLOBS; bodyFree queries them through the
// per-cell broadphase above instead of grid cells. The grid stays authoritative
// for walls, line of sight and the connectivity baseline: blobs never block
// sight (they stay low) and never replace a cell test.
export interface Blob {
  kind: 0 | 1;            // 0 = circle, 1 = capsule
  x: number; y: number;   // circle centre / capsule start
  x2: number; y2: number; // capsule end (circles repeat the centre)
  r: number;
  h: number;              // top height: bodies jumping above it hop over
  mat?: number;           // source prop type (5 boulder / 6 mound / 7 log / 8 bramble)
}
export const BLOBS: Blob[] = [];

// Distance from a point to a blob surface metric (0 on the shape).
export function distToBlob(px: number, py: number, b: Blob): number {
  if (b.kind === 0) return Math.hypot(px - b.x, py - b.y);
  const dx = b.x2 - b.x, dy = b.y2 - b.y;
  const len2 = dx * dx + dy * dy || 1e-9;
  const t = Math.max(0, Math.min(1, ((px - b.x) * dx + (py - b.y) * dy) / len2));
  return Math.hypot(px - (b.x + dx * t), py - (b.y + dy * t));
}

// Cells whose centre falls within `m` of a blob (footprint: placement
// validation and the broadphase index both derive from it).
function blobFootprint(b: Blob, m = 0.02): number[] {
  const cells: number[] = [];
  const x0 = Math.floor(Math.min(b.x, b.x2) - b.r - m - 1), x1 = Math.floor(Math.max(b.x, b.x2) + b.r + m + 1);
  const y0 = Math.floor(Math.min(b.y, b.y2) - b.r - m - 1), y1 = Math.floor(Math.max(b.y, b.y2) + b.r + m + 1);
  for (let gy = y0; gy <= y1; gy++)
    for (let gx = x0; gx <= x1; gx++) {
      if (gx < 0 || gy < 0 || gx >= MAP_W || gy >= MAP_H) continue;
      if (distToBlob(gx + 0.5, gy + 0.5, b) <= b.r + m) cells.push(gy * MAP_W + gx);
    }
  return cells;
}

// Validation scratch: cells covered while testing whether a blob cuts the map.
const SHAPE_SOLID = new Uint8Array(MAP_W * MAP_H);
// Broadphase: per-cell list of overlapping blob indices (built once after
// placement). blobStamp de-duplicates a blob across the cells of one query.
let blobCells: number[][] = [];
let blobStamp = new Int32Array(0);
let blobStampTick = 0;

function buildBlobIndex() {
  blobCells = Array.from({ length: MAP_W * MAP_H }, () => [] as number[]);
  blobStamp = new Int32Array(Math.max(1, BLOBS.length));
  BLOBS.forEach((b, i) => {
    // Wide margin: a query of radius r <= 0.35 from any point of a cell can
    // only block that cell if the blob reaches within r + 0.71 (corner) + r,
    // so indexing cells within b.r + 1.2 of the shape covers every query.
    for (const c of blobFootprint(b, 1.2)) blobCells[c].push(i);
  });
}

// ---- bullet-ray queries (impact FX) -----------------------------------------
// Material codes shared with Game.spawnImpactFx:
// 0 stone, 1 brick, 2 metal, 3 wood, 4 lava, 5 foliage, 6 dirt.
const WALL_MAT: Record<number, number> = {
  1: 0, 5: 0, 8: 0, 9: 0, 10: 0, 13: 0,  // stone / concrete / corners / tall / block
  2: 1,                                    // brick
  3: 2, 6: 2,                              // metal / grate
  4: 3, 7: 3, 12: 3, 14: 3,                // wood / door / crate / barricade
  11: 4,                                   // lava
  15: 5,                                   // hedge
};
const BLOB_MAT: Record<number, number> = { 5: 0, 6: 6, 7: 3, 8: 5 };

// First solid thing along a 2D ray: walls by cell, trunks by their bark
// circle, organic blobs by shape — the same geometry the bullets die on, so
// impact sparks always land exactly where the shot stops. Steps are 0.12
// world units (a fast plasma bolt cannot skip a thin trunk between samples).
// Out of bounds = the ray flew over the map edge: no impact. dirX/dirY must
// be normalized.
export function rayHit(ox: number, oy: number, dirX: number, dirY: number,
                       maxDist: number): { x: number; y: number; mat: number } | null {
  const step = 0.12;
  const n = Math.min(500, Math.ceil(maxDist / step));
  for (let i = 1; i <= n; i++) {
    const d = i * step;
    const x = ox + dirX * d, y = oy + dirY * d;
    const gx = Math.floor(x), gy = Math.floor(y);
    if (gx < 0 || gy < 0 || gx >= MAP_W || gy >= MAP_H) return null;
    const w = WALL_MAP[gy][gx];
    if (w > 0) return { x, y, mat: WALL_MAT[w] ?? 0 };
    if (PROP_SOLID[gy * MAP_W + gx] === 1) {
      const tx = x - (gx + 0.5), ty = y - (gy + 0.5);
      if (tx * tx + ty * ty < TRUNK_R * TRUNK_R) return { x, y, mat: 3 };
    }
    const list = blobCells[gy * MAP_W + gx];
    blobStampTick++;
    for (const bi of list) {
      if (blobStamp[bi] === blobStampTick) continue;
      blobStamp[bi] = blobStampTick;
      const b = BLOBS[bi];
      if (distToBlob(x, y, b) <= b.r) return { x, y, mat: BLOB_MAT[b.mat ?? 5] ?? 0 };
    }
  }
  return null;
}

// ---- districts (ambient audio + minimap hints) --------------------------------
// The 64x64 world is four districts around a central plaza: NW brick fortress,
// NE lava fields, SW forest glades, SE industrial yard. Coarse quadrant test —
// ambient crossfades are gradual, so exact borders do not matter.
export const ZONE_FORTRESS = 0;
export const ZONE_LAVA = 1;
export const ZONE_FOREST = 2;
export const ZONE_INDUSTRIAL = 3;
export const ZONE_PLAZA = 4;

export function zoneAt(x: number, y: number): number {
  if (Math.abs(x - MAP_W / 2) < 10 && Math.abs(y - MAP_H / 2) < 10) return ZONE_PLAZA;
  if (y < MAP_H / 2) return x < MAP_W / 2 ? ZONE_FORTRESS : ZONE_LAVA;
  return x < MAP_W / 2 ? ZONE_FOREST : ZONE_INDUSTRIAL;
}

function placeProps(g: Grid, L: Layout) {
  const rng = makeRng(L.propSeed);
  const occupied = new Uint8Array(MAP_W * MAP_H);   // any prop on this cell
  const taken = new Uint8Array(MAP_W * MAP_H);      // spawn / protected cell

  const markTaken = (x: number, y: number) => {
    if (x >= 0 && x < MAP_W && y >= 0 && y < MAP_H) taken[y * MAP_W + x] = 1;
  };
  for (const [x, y] of ENEMY_SPAWNS) markTaken(x, y);
  for (const [x, y] of PICKUP_SPAWNS) markTaken(x, y);
  for (const [x, y] of RESPAWN_POINTS) markTaken(x, y);
  for (const [x, y] of PROTECTED) markTaken(x, y);
  // keep the player start + immediate surroundings clear
  const sx = PLAYER_START.x | 0, sy = PLAYER_START.y | 0;
  for (let dy = -2; dy <= 2; dy++)
    for (let dx = -2; dx <= 2; dx++) markTaken(sx + dx, sy + dy);

  const canPlace = (x: number, y: number, solid: boolean, spacing: number): boolean => {
    if (x < 1 || x >= MAP_W - 1 || y < 1 || y >= MAP_H - 1) return false;
    if (g[y][x] !== 0 || occupied[y * MAP_W + x] || taken[y * MAP_W + x]) return false;
    for (let dy = -spacing; dy <= spacing; dy++)
      for (let dx = -spacing; dx <= spacing; dx++)
        if (occupied[(y + dy) * MAP_W + (x + dx)]) return false;
    // Solid trunks keep a wall-free Chebyshev-1 ring: a trunk touching a wall
    // cell (even diagonally) pinches the corridor to ~0.3 — the eye sees
    // through the gap (sightFree grazes the bark circle) but the 0.3-radius
    // body needs 0.5 from the trunk centre AND 0.3 from the wall face, which
    // cannot both hold. Two cells of clearance keep every visible gap walkable.
    if (solid)
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++)
          if (g[y + dy][x + dx] !== 0) return false;
    return true;
  };

  const tryPlace = (zone: [number, number, number, number], type: number,
                    solid: boolean, spacing: number, count: number,
                    sMin: number, sMax: number) => {
    const [x0, y0, x1, y1] = zone;
    let placed = 0;
    for (let attempt = 0; attempt < count * 60 && placed < count; attempt++) {
      const x = x0 + rng.i(x1 - x0 + 1), y = y0 + rng.i(y1 - y0 + 1);
      if (!canPlace(x, y, solid, spacing)) continue;
      if (solid && !trunkKeepsMapConnected(g, x, y)) continue;
      PROPS.push({
        x: x + 0.5, y: y + 0.5, type,
        v: rng.f(), s: sMin + rng.f() * (sMax - sMin), r: rng.f() * Math.PI * 2,
      });
      occupied[y * MAP_W + x] = 1;
      if (solid) PROP_SOLID[y * MAP_W + x] = 1;
      placed++;
    }
  };

  // forest: dense vegetation
  const forest: [number, number, number, number] = [3, 39, 26, 60];
  tryPlace(forest, 0, true, 2, 16, 0.85, 1.3);   // broadleaf trees
  tryPlace(forest, 1, true, 2, 10, 0.8, 1.25);   // pines
  tryPlace(forest, 2, false, 1, 20, 0.7, 1.3);   // bushes
  tryPlace(forest, 3, false, 1, 5, 0.7, 1.4);    // rocks
  tryPlace(forest, 4, false, 1, 12, 0.8, 1.2);   // flowers
  // lava fields: rocky, a few hardy trees
  const lava: [number, number, number, number] = [37, 3, 60, 24];
  tryPlace(lava, 3, false, 1, 12, 0.7, 1.5);
  tryPlace(lava, 2, false, 1, 6, 0.7, 1.1);
  tryPlace(lava, 4, false, 1, 3, 0.8, 1.0);
  tryPlace(lava, 0, true, 2, 2, 0.8, 1.1);
  // industrial: rocks + sparse greenery
  const ind: [number, number, number, number] = [37, 39, 60, 60];
  tryPlace(ind, 3, false, 1, 9, 0.7, 1.4);
  tryPlace(ind, 2, false, 1, 5, 0.7, 1.1);
  tryPlace(ind, 1, true, 2, 2, 0.8, 1.15);
  // open fields / corridors / ring: light scatter
  const fields: [number, number, number, number][] = [
    [27, 3, 36, 24],    // north-central field
    [1, 25, 26, 38],    // west corridor
    [37, 25, 62, 38],   // east field
    [27, 37, 36, 62],   // south-central field (around the start)
    [1, 1, 62, 2],      // ring north
    [1, 61, 62, 62],    // ring south
    [1, 3, 2, 60],      // ring west
    [61, 3, 62, 60],    // ring east
    [3, 3, 26, 24],     // fortress grounds (inside the walls too)
  ];
  for (const z of fields) {
    tryPlace(z, 0, true, 2, 2, 0.85, 1.2);
    tryPlace(z, 2, false, 1, 4, 0.7, 1.2);
    tryPlace(z, 3, false, 1, 2, 0.7, 1.2);
    tryPlace(z, 4, false, 1, 3, 0.8, 1.1);
  }
}

// Organic solid scatter: boulders / mounds / logs / brambles as shape blobs.
// Same protection recipe as the trunk scatter — no overlap with walls, other
// props, spawns or the start area, and never a cut vertex for the walkable map.
function placeOrganicSolids(g: Grid, L: Layout) {
  const rng = makeRng(L.organicSeed);
  const occupied = new Uint8Array(MAP_W * MAP_H);
  for (const p of PROPS) occupied[(p.y | 0) * MAP_W + (p.x | 0)] = 1;
  const taken = new Uint8Array(MAP_W * MAP_H);
  const markTaken = (x: number, y: number) => {
    if (x >= 0 && x < MAP_W && y >= 0 && y < MAP_H) taken[y * MAP_W + x] = 1;
  };
  for (const [x, y] of ENEMY_SPAWNS) markTaken(x, y);
  for (const [x, y] of PICKUP_SPAWNS) markTaken(x, y);
  for (const [x, y] of RESPAWN_POINTS) markTaken(x, y);
  for (const [x, y] of PROTECTED) markTaken(x, y);
  const sx = PLAYER_START.x | 0, sy = PLAYER_START.y | 0;
  for (let dy = -2; dy <= 2; dy++)
    for (let dx = -2; dx <= 2; dx++) markTaken(sx + dx, sy + dy);

  // The strict footprint stays off solids and other props; the wide footprint
  // (player radius margin) stays off protected cells so no blob ever looms
  // over a spawn, gate or the start area.
  const footprintFree = (b: Blob): boolean => {
    for (const c of blobFootprint(b)) {
      const gx = c % MAP_W, gy = (c / MAP_W) | 0;
      if (g[gy][gx] !== 0 || occupied[c] || PROP_SOLID[c]) return false;
    }
    for (const c of blobFootprint(b, 0.45))
      if (taken[c]) return false;
    return true;
  };
  // A blob may never cut the world: its own cells leave the reachable set,
  // anything more is rejected (same recipe as the trunk scatter).
  const keepsConnected = (cells: number[]): boolean => {
    const before = countReachableFromStart(g);
    for (const c of cells) SHAPE_SOLID[c] = 1;
    const ok = countReachableFromStart(g) >= before - cells.length;
    for (const c of cells) SHAPE_SOLID[c] = 0;
    return ok;
  };

  const tryBlob = (zone: [number, number, number, number], type: number,
                   count: number, sMin: number, sMax: number) => {
    const [zx0, zy0, zx1, zy1] = zone;
    let placed = 0;
    for (let attempt = 0; attempt < count * 60 && placed < count; attempt++) {
      const x = zx0 + rng.f() * (zx1 - zx0), y = zy0 + rng.f() * (zy1 - zy0);
      const v = rng.f(), s = sMin + rng.f() * (sMax - sMin), rot = rng.f() * Math.PI * 2;
      let blobs: Blob[];
      if (type === 7) {
        // fallen log: one capsule along the rotation
        const half = 0.75 * s;
        blobs = [{
          kind: 1,
          x: x - Math.cos(rot) * half, y: y - Math.sin(rot) * half,
          x2: x + Math.cos(rot) * half, y2: y + Math.sin(rot) * half,
          r: 0.21 * s, h: 0.38 * s,
        }];
      } else if (type === 8) {
        // bramble: a tight trio of circles (thorny bush cluster)
        blobs = [0, 1, 2].map(i => {
          const a = rot + i * 2.094;
          return {
            kind: 0 as const, r: 0.26 * s, h: 0.35 * s,
            x: x + Math.cos(a) * 0.22 * s, y: y + Math.sin(a) * 0.22 * s,
            x2: x, y2: y,
          };
        });
      } else {
        const r = (type === 5 ? 0.34 : 0.45) * s;   // boulder / mound
        blobs = [{ kind: 0, x, y, x2: x, y2: y, r, h: (type === 5 ? 0.45 : 0.25) * s }];
      }
      if (!blobs.every(footprintFree)) continue;
      const cells: number[] = [];
      for (const b of blobs) cells.push(...blobFootprint(b));
      if (!keepsConnected(cells)) continue;
      PROPS.push({ x, y, type, v, s, r: rot });
      for (const b of blobs) { b.mat = type; BLOBS.push(b); }
      for (const c of cells) occupied[c] = 1;
      placed++;
    }
  };

  const forest: [number, number, number, number] = [3, 39, 26, 60];
  tryBlob(forest, 6, 8, 0.8, 1.3);    // grass mounds
  tryBlob(forest, 7, 6, 0.8, 1.2);    // fallen logs
  tryBlob(forest, 8, 7, 0.8, 1.2);    // brambles
  const lava: [number, number, number, number] = [37, 3, 60, 24];
  tryBlob(lava, 5, 8, 0.8, 1.4);      // boulders
  tryBlob(lava, 7, 3, 0.8, 1.1);
  const ind: [number, number, number, number] = [37, 39, 60, 60];
  tryBlob(ind, 5, 4, 0.8, 1.3);
  const fields: [number, number, number, number][] = [
    [27, 3, 36, 24],    // north-central field
    [1, 25, 26, 38],    // west corridor
    [37, 25, 62, 38],   // east field
    [27, 37, 36, 62],   // south-central field
  ];
  for (const z of fields) {
    tryBlob(z, 5, 2, 0.8, 1.2);
    tryBlob(z, 6, 2, 0.8, 1.2);
    tryBlob(z, 7, 1, 0.8, 1.1);
    tryBlob(z, 8, 1, 0.8, 1.1);
  }
}

// Would marking (x,y) as a solid trunk keep every start-reachable cell reachable?
// Compares against the reachable count BEFORE this trunk (like the crate
// scatter): the trunk's own cell leaves the set, anything more is a cut.
function trunkKeepsMapConnected(g: Grid, x: number, y: number): boolean {
  const before = countReachableFromStart(g);
  PROP_SOLID[y * MAP_W + x] = 1;
  const ok = countReachableFromStart(g) >= before - 1;
  if (!ok) PROP_SOLID[y * MAP_W + x] = 0;
  return ok;
}

function countReachableFromStart(g: Grid): number {
  const sx = PLAYER_START.x | 0, sy = PLAYER_START.y | 0;
  const seen = new Uint8Array(MAP_W * MAP_H);
  const stack: number[] = [sy * MAP_W + sx];
  seen[sy * MAP_W + sx] = 1;
  let count = 1;
  while (stack.length > 0) {
    const idx = stack.pop() as number;
    const cx = idx % MAP_W, cy = (idx / MAP_W) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || nx >= MAP_W || ny < 0 || ny >= MAP_H) continue;
      const ni = ny * MAP_W + nx;
      if (seen[ni] || g[ny][nx] > 0 || PROP_SOLID[ni] || SHAPE_SOLID[ni]) continue;
      seen[ni] = 1; count++;
      stack.push(ni);
    }
  }
  return count;
}

let REACH_BASELINE = 0;
void REACH_BASELINE; // (kept for debug tooling; connectivity compares live counts)

// ---- spawn tables --------------------------------------------------------------

// Enemy spawn points spread over every district ([x, y, enemyType]).
export const ENEMY_SPAWNS: [number, number, number][] = [
  // fortress + approaches
  [8, 8, 0], [21, 8, 2], [8, 20, 5], [21, 20, 3], [14, 14, 0],
  [14, 26, 8], [28, 13, 2],
  // lava fields
  [39, 5, 0], [49, 7, 2], [52, 3, 1], [40, 16, 6], [50, 14, 3],
  [59, 14, 2], [44, 23, 0], [53, 23, 5], [56, 7, 7], [52, 18, 4],
  // forest
  [8, 44, 0], [19, 43, 2], [7, 53, 3], [17, 52, 6], [19, 59, 9],
  [10, 60, 0], [25, 48, 2], [16, 44, 4],
  // plaza + fields + ring
  [30, 30, 0], [34, 32, 2], [31, 20, 0], [32, 45, 0], [20, 31, 9],
  [45, 30, 3], [61, 32, 0], [20, 2, 5],
  // industrial
  [43, 44, 2], [55, 43, 3], [43, 55, 8], [54, 53, 7], [48, 49, 0],
  [39, 60, 0], [60, 40, 5],
];
export const NUM_ENEMY_SPAWNS = ENEMY_SPAWNS.length;

// Pickup spawn points ([x, y, pickupType]).
export const PICKUP_SPAWNS: [number, number, number][] = [
  // fortress
  [5, 4, 1], [24, 4, 3], [5, 22, 2], [24, 22, 3], [15, 15, 4],
  [16, 12, 6], [12, 8, 7], [20, 20, 8],
  // lava fields + bunker
  [38, 4, 3], [50, 8, 1], [58, 16, 2], [44, 21, 3], [57, 6, 5], [39, 10, 8],
  // forest
  [6, 44, 1], [20, 42, 3], [8, 55, 2], [16, 53, 3], [19, 58, 1],
  [25, 49, 4], [11, 58, 7], [4, 40, 3],
  // industrial
  [41, 43, 3], [46, 46, 1], [53, 42, 2], [57, 45, 3], [42, 53, 4],
  [45, 57, 7], [52, 51, 5], [57, 55, 9], [55, 52, 3], [38, 50, 3],
  // plaza
  [31, 28, 1], [32, 35, 2], [29, 32, 3], [34, 31, 3],
  // fields + ring
  [10, 32, 1], [45, 28, 1], [55, 33, 2], [31, 50, 3], [28, 57, 1],
  [61, 20, 3], [20, 1, 3], [45, 1, 1], [62, 50, 2], [10, 62, 3], [2, 30, 2],
  [61, 8, 1],
];
export const NUM_PICKUP_SPAWNS = PICKUP_SPAWNS.length;

// Respawn points (deathmatch / survival): spread across the whole world.
export const RESPAWN_POINTS: [number, number][] = [
  // fortress
  [7, 7], [23, 7], [7, 21], [23, 21], [14, 12], [17, 15], [14, 26], [27, 13], [4, 26],
  // lava fields
  [38, 3], [60, 3], [38, 24], [60, 24], [45, 12], [52, 20], [47, 5],
  // forest
  [4, 39], [26, 39], [4, 60], [26, 60], [13, 47], [22, 57],
  // industrial
  [38, 40], [60, 40], [38, 60], [60, 60], [48, 45], [49, 55], [40, 50],
  // plaza + fields + ring
  [29, 29], [34, 34], [31, 34], [29, 31], [10, 30], [20, 35], [45, 32],
  [55, 30], [31, 48], [33, 55], [28, 55], [35, 50], [15, 28], [50, 27],
  [61, 45], [2, 45], [32, 10], [58, 30],
];

// ---- world assembly -------------------------------------------------------------

function buildWorld(th: WorldTheme): Grid {
  const L = th.layout;
  const g = buildBase(L);
  scatterObstacles(g, L);
  // never bury a spawn inside fresh cover
  for (const list of [ENEMY_SPAWNS, PICKUP_SPAWNS, RESPAWN_POINTS]) {
    for (const [sx, sy] of list) {
      if (sx >= 0 && sx < MAP_W && sy >= 0 && sy < MAP_H && g[sy][sx] >= WALL_CRATE)
        g[sy][sx] = 0;
    }
  }
  // baseline reachability from the start (with trunks = none placed yet)
  REACH_BASELINE = countReachableFromStart(g);
  placeProps(g, L);
  placeOrganicSolids(g, L);
  placeLandmarks(g, th);
  placeHazards(L);
  buildBlobIndex();
  buildHeightMask(g, L);
  repairWorld(g);
  repairReachability(g);
  return g;
}

// Final safety net #2: the per-writer connectivity guards all count solid
// cells slightly differently (g walls vs PROP_SOLID vs blob footprints), so
// a seal can still slip through between them. Whatever the cause, walk a
// straight line from each unreachable spawn/respawn toward the player start
// and clear what blocks it (trunks first, then scatter-grade walls — doors
// and compound grammar stay). Rare by construction; when it fires, the map
// loses one boulder or crate instead of trapping a mob spawn.
function repairReachability(g: Grid) {
  const sx = PLAYER_START.x | 0, sy = PLAYER_START.y | 0;
  const solidV = (x: number, y: number): boolean =>
    (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) ? true
      : (g[y][x] > 0 || PROP_SOLID[y * MAP_W + x] === 1);
  const bfs = (fromX: number, fromY: number): Uint8Array => {
    const seen = new Uint8Array(MAP_W * MAP_H);
    if (solidV(fromX, fromY)) return seen;
    const stack: number[] = [fromY * MAP_W + fromX];
    seen[fromY * MAP_W + fromX] = 1;
    while (stack.length > 0) {
      const idx = stack.pop() as number;
      const cx = idx % MAP_W, cy = (idx / MAP_W) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = cx + dx, ny = cy + dy;
        const ni = ny * MAP_W + nx;
        if (nx < 0 || ny < 0 || nx >= MAP_W || ny >= MAP_H) continue;
        if (seen[ni] || solidV(nx, ny)) continue;
        seen[ni] = 1;
        stack.push(ni);
      }
    }
    return seen;
  };
  let seen = bfs(sx, sy);
  const lists: readonly (readonly number[])[][] =
    [ENEMY_SPAWNS, PICKUP_SPAWNS, RESPAWN_POINTS];
  for (const list of lists) {
    for (const [x, y] of list) {
      if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) continue;
      if (seen[y * MAP_W + x]) continue;
      let cx = x, cy = y;
      for (let step = 0; step < MAP_W + MAP_H; step++) {
        if (cx === sx && cy === sy) break;
        if (cx !== sx && Math.abs(cx - sx) >= Math.abs(cy - sy))
          cx += Math.sign(sx - cx);
        else cy += Math.sign(sy - cy);
        const i = cy * MAP_W + cx;
        if (PROP_SOLID[i] === 1) {
          PROP_SOLID[i] = 0;
          const pi = PROPS.findIndex(p => (p.x | 0) === cx && (p.y | 0) === cy);
          if (pi >= 0) PROPS.splice(pi, 1);
        } else if (g[cy][cx] > 0 && g[cy][cx] !== WALL_DOOR) {
          g[cy][cx] = 0;
        }
      }
      seen = bfs(sx, sy); // the carve may have connected other spawns too
    }
  }
}

// Hazard pools: briar ships the hand-placed melt set; every other identity
// gets its own seeded pool geography (same walkable-decal mechanic).
function placeHazards(L: Layout) {
  if (L.poolSeed === 0) {
    LAVA_POOLS.push({ x: 43, y: 8, rx: 3.4, ry: 2.6 });
    LAVA_POOLS.push({ x: 54, y: 10, rx: 2.6, ry: 3.2 });
    LAVA_POOLS.push({ x: 46, y: 19, rx: 3.6, ry: 2.2 });
    LAVA_POOLS.push({ x: 57, y: 20, rx: 2.2, ry: 2.8 });
    LAVA_POOLS.push({ x: 30, y: 21, rx: 1.2, ry: 0.9 });
    LAVA_POOLS.push({ x: 50, y: 30, rx: 1.1, ry: 0.8 });
    return;
  }
  const rng = makeRng(L.poolSeed);
  const keepOut: [number, number][] = [];
  for (const list of [ENEMY_SPAWNS, PICKUP_SPAWNS, RESPAWN_POINTS])
    for (const [x, y] of list) keepOut.push([x + 0.5, y + 0.5]);
  for (let i = 0; i < L.pools; i++) {
    // pools may never sit on a spawn/respawn cell: retry a few positions,
    // then skip the pool rather than trap a mob (validateWorld pins this)
    for (let attempt = 0; attempt < 24; attempt++) {
      const cx = 38 + rng.i(22) + rng.f();
      const cy = 4 + rng.i(20) + rng.f();
      const rx = 1 + rng.f() * 2.6, ry = 1 + rng.f() * 2.4;
      let clean = true;
      for (const [sx, sy] of keepOut) {
        const dx = (sx - cx) / (rx + 1), dy = (sy - cy) / (ry + 1);
        if (dx * dx + dy * dy <= 1) { clean = false; break; }
      }
      if (!clean) continue;
      LAVA_POOLS.push({ x: cx, y: cy, rx, ry });
      break;
    }
  }
}

// Themed landmark clusters: small seeded structures (block / line / ring)
// stamped on empty ground away from spawns, protected cells and the start,
// so identities read differently even on the shared district grammar.
const LANDMARK_WALL: Record<string, number> = {
  winter: WALL_BLOCK, ice: WALL_STONE, volcanic: WALL_TALL, desert: WALL_BLOCK,
  cosmic: WALL_TALL, tropical: WALL_BRICK, industrial: WALL_METAL,
};
function placeLandmarks(g: Grid, th: WorldTheme) {
  const L = th.layout;
  if (!L.landmarks) return;
  const wt = LANDMARK_WALL[th.id] ?? WALL_STONE;
  const rng = makeRng((L.seed ^ 0x1234abcd) >>> 0);
  const taken = new Uint8Array(MAP_W * MAP_H);
  const mark = (x: number, y: number) => {
    if (x >= 0 && x < MAP_W && y >= 0 && y < MAP_H) taken[y * MAP_W + x] = 1;
  };
  for (const list of [ENEMY_SPAWNS, PICKUP_SPAWNS, RESPAWN_POINTS, PROTECTED])
    for (const [x, y] of list) mark(x, y);
  const sx = PLAYER_START.x | 0, sy = PLAYER_START.y | 0;
  for (let dy = -4; dy <= 4; dy++)
    for (let dx = -4; dx <= 4; dx++) mark(sx + dx, sy + dy);
  for (let i = 0; i < L.landmarks; i++) {
    for (let attempt = 0; attempt < 300; attempt++) {
      const cx = 4 + rng.i(MAP_W - 9), cy = 4 + rng.i(MAP_H - 9);
      let clear = true;
      // window covers the widest stamp (line reaches cx+3), not just 5x5.
      // PROP_SOLID (trunks) is in the rejection set too: a landmark wall
      // diagonally beside a trunk is the exact pinch validateWorld rejects.
      for (let dy = -2; dy <= 2 && clear; dy++)
        for (let dx = -2; dx <= 3; dx++) {
          const x = cx + dx, y = cy + dy;
          if (taken[y * MAP_W + x] || g[y][x] !== 0 ||
              PROP_SOLID[y * MAP_W + x] === 1) { clear = false; break; }
        }
      if (!clear) continue;
      // snapshot the neighbourhood so a stamp that would seal a room or a
      // spawn corridor (tropical's bunker gate got ringed once) is undone
      const snap: number[] = [];
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) snap.push(g[cy + dy][cx + dx]);
      const kind = i % 3;
      if (kind === 0) fill(g, cx - 1, cy - 1, cx + 1, cy + 1, wt);        // block
      else if (kind === 1) fill(g, cx, cy, cx + 3, cy, wt);               // line
      else hollowRect(g, cx - 1, cy - 1, cx + 1, cy + 1, wt);             // ring
      if (countReachableFromStart(g) < REACH_BASELINE) {
        let k = 0;
        for (let dy = -2; dy <= 2; dy++)
          for (let dx = -2; dx <= 2; dx++) g[cy + dy][cx + dx] = snap[k++];
        continue;
      }
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) mark(cx + dx, cy + dy);
      break;
    }
  }
}

// Final safety net: any spawn / respawn / start cell that ended up solid is
// cleared (and its trunk removed) so no mode can ever trap a player or a mob.
function repairWorld(g: Grid) {
  const sx = PLAYER_START.x | 0, sy = PLAYER_START.y | 0;
  const cells: [number, number][] = [[sx, sy]];
  for (const list of [ENEMY_SPAWNS, PICKUP_SPAWNS, RESPAWN_POINTS])
    for (const [x, y] of list) cells.push([x, y]);
  for (const [x, y] of cells) {
    if (x < 0 || x >= MAP_W || y < 0 || y >= MAP_H) continue;
    if (g[y][x] > 0) g[y][x] = 0;
    if (PROP_SOLID[y * MAP_W + x]) {
      PROP_SOLID[y * MAP_W + x] = 0;
      const pi = PROPS.findIndex(p => (p.x | 0) === x && (p.y | 0) === y);
      if (pi >= 0) PROPS.splice(pi, 1);
    }
  }
}

export const WALL_MAP: Grid = buildWorld(activeTheme());

// In-place world swap for a theme change: every importer holds the same
// WALL_MAP / PROPS / LAVA_POOLS / BLOBS references, so mutating them in
// place re-skins the topology without rebinding a single import. Callers
// (game.setTheme) then reload their map facade and rebuild the 3D world.
export function regenerateWorld(id: ThemeId) {
  setThemeId(id);
  // Clear BEFORE building: buildBlobIndex indexes into BLOBS while it runs,
  // so emptying it after buildWorld would leave blobCells pointing at an
  // emptied array and every per-frame blob query would throw.
  PROPS.length = 0;
  PROP_SOLID.fill(0);
  LAVA_POOLS.length = 0;
  BLOBS.length = 0;
  const g = buildWorld(activeTheme());
  WALL_MAP.length = 0;
  for (const row of g) WALL_MAP.push(row);
}

// BFS reachability check used by scripts/map-check.mjs and the dev console.
export function validateWorld(): string[] {
  const issues: string[] = [];
  const seen = new Uint8Array(MAP_W * MAP_H);
  const sx = PLAYER_START.x | 0, sy = PLAYER_START.y | 0;
  if (solidAt(sx, sy)) issues.push(`start cell (${sx},${sy}) is solid`);
  const stack: number[] = [sy * MAP_W + sx];
  seen[sy * MAP_W + sx] = 1;
  while (stack.length > 0) {
    const idx = stack.pop() as number;
    const cx = idx % MAP_W, cy = (idx / MAP_W) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || nx >= MAP_W || ny < 0 || ny >= MAP_H) continue;
      const ni = ny * MAP_W + nx;
      if (seen[ni] || solidAt(nx, ny)) continue;
      seen[ni] = 1;
      stack.push(ni);
    }
  }
  const check = (name: string, list: readonly (readonly number[])[]) => {
    for (const [x, y] of list) {
      if (x < 0 || x >= MAP_W || y < 0 || y >= MAP_H) { issues.push(`${name} (${x},${y}) out of bounds`); continue; }
      if (solidAt(x, y)) issues.push(`${name} (${x},${y}) is solid`);
      else if (lavaAt(x + 0.5, y + 0.5)) issues.push(`${name} (${x},${y}) sits in lava`);
      else if (!seen[y * MAP_W + x]) issues.push(`${name} (${x},${y}) unreachable`);
    }
  };
  check('enemy spawn', ENEMY_SPAWNS);
  check('pickup spawn', PICKUP_SPAWNS);
  check('respawn point', RESPAWN_POINTS);
  // Trunk-ring invariant (the "tree vs fence" pinch): a solid trunk touching
  // a wall cell — even diagonally — leaves a ~0.3 corridor that the eye sees
  // through but the 0.3-radius body cannot fit. Placement keeps a wall-free
  // Chebyshev-1 ring; this assert guards the guarantee.
  for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
    if (PROP_SOLID[y * MAP_W + x] !== 1) continue;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= MAP_W || ny >= MAP_H) continue;
      if (WALL_MAP[ny][nx] > 0)
        issues.push(`trunk (${x},${y}) touches wall (${nx},${ny}) — body pinch`);
    }
  }
  return issues;
}

// ---- grid facade (minimap / collision users) ------------------------------------

export class Map {
  wallGrid: number[][] = [];

  load(src: number[][]) {
    this.wallGrid = [];
    for (let y = 0; y < MAP_H; y++) {
      this.wallGrid[y] = [...src[y]];
    }
  }

  isWall(x: number, y: number): boolean {
    if (x < 0 || x >= MAP_W || y < 0 || y >= MAP_H) return true;
    return this.wallGrid[y][x] > 0;
  }

  isWallFloat(x: number, y: number): boolean {
    return this.isWall(Math.floor(x), Math.floor(y));
  }

  getWallType(x: number, y: number): number {
    if (x < 0 || x >= MAP_W || y < 0 || y >= MAP_H) return WALL_STONE;
    return this.wallGrid[y][x];
  }
}

// Dev aid: warn loudly if the generated world ever fails validation.
const worldIssues = validateWorld();
if (worldIssues.length > 0) {
  console.warn('[map] world validation issues:', worldIssues);
}