import { TEX_SIZE, PI, WALL_STONE, WALL_BRICK, WALL_METAL, WALL_WOOD,
  WALL_CONCRETE, WALL_GRATE, WALL_DOOR, WALL_CORNER_OUT, WALL_CORNER_IN,
  WALL_TALL, WALL_LAVA, NUM_WALL_TYPES, NUM_SPRITE_TYPES,
  ENEMY_PINKY, ENEMY_CACO, ENEMY_IMP, ENEMY_DEMON, ENEMY_BARON,
  ENEMY_KNIGHT, ENEMY_BERSERK, ENEMY_CYBORG } from './types.js';

// Simple 2D hash noise
function noise2d(x: number, y: number): number {
  let n = x * 12.9898 + y * 78.233;
  n = ((n * 43758.5453) % 43758);
  return (n / 43758.0) * 2.0 - 1.0;
}

function smoothNoise(ix: number, iy: number): number {
  const fx = ix - Math.floor(ix);
  const fy = iy - Math.floor(iy);
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = noise2d(Math.floor(ix), Math.floor(iy));
  const b = noise2d(Math.floor(ix + 1), Math.floor(iy));
  const c = noise2d(Math.floor(ix), Math.floor(iy + 1));
  const d = noise2d(Math.floor(ix + 1), Math.floor(iy + 1));
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

interface Pixel { r: number; g: number; b: number; a: number; }
export type TextureData = Pixel[][];

function setPx(px: Pixel[][], x: number, y: number, r: number, g: number, b: number, a = 255) {
  px[y][x] = { r: Math.max(0, Math.min(255, r)), g: Math.max(0, Math.min(255, g)), b: Math.max(0, Math.min(255, b)), a };
}

function makeTex(fill: (x: number, y: number) => void): TextureData {
  const px: Pixel[][] = [];
  for (let y = 0; y < TEX_SIZE; y++) {
    px[y] = [];
    for (let x = 0; x < TEX_SIZE; x++) {
      px[y][x] = { r: 0, g: 0, b: 0, a: 0 };
    }
    for (let x = 0; x < TEX_SIZE; x++) fill(x, y);
  }
  return px;
}

// Wall textures
function genWallStone(): TextureData {
  return makeTex((x, y) => {
    const n = smoothNoise(x * 0.15, y * 0.15) * 0.5 + smoothNoise(x * 0.3, y * 0.3) * 0.25;
    const v = Math.floor(100 + n * 60);
    setPx(null as any, x, y, v, v, v + 5);
  }) as TextureData;
}

function genWallBrick(): TextureData {
  return makeTex((x, y) => {
    const brickH = 8, brickW = 16;
    const row = Math.floor(y / brickH);
    const offset = (row % 2) * Math.floor(brickW / 2);
    const bx = (x + offset) % brickW;
    const by = y % brickH;
    if (by === 0 || bx === 0) { setPx(null as any, x, y, 80, 70, 65); return; }
    const r = Math.floor(140 + smoothNoise(x * 0.3, y * 0.3) * 30);
    setPx(null as any, x, y, r, Math.floor(50 + r * 0.3), Math.floor(30 + r * 0.2));
  }) as TextureData;
}

function genWallMetal(): TextureData {
  return makeTex((x, y) => {
    const grid = x % 16 < 1 || y % 16 < 1;
    if (grid) { setPx(null as any, x, y, 60, 65, 70); return; }
    const n = smoothNoise(x * 0.2, y * 0.2) * 20;
    const shine = Math.sin(x * 0.5 + y * 0.3) * 15;
    const v = Math.floor(140 + n + shine);
    setPx(null as any, x, y, v, v + 5, v + 10);
  }) as TextureData;
}

function genWallWood(): TextureData {
  return makeTex((x, y) => {
    const grain = Math.sin(y * 0.5 + noise2d(x, y) * 3) * 0.5 + 0.5;
    const plank = x % 16 < 1 ? 0.4 : 1.0;
    const base = Math.floor(120 + grain * 40);
    setPx(null as any, x, y, Math.floor(base * plank), Math.floor(base * 0.7 * plank), Math.floor(base * 0.4 * plank));
  }) as TextureData;
}

function genWallConcrete(): TextureData {
  return makeTex((x, y) => {
    const n = smoothNoise(x * 0.2, y * 0.2) * 30 + smoothNoise(x * 0.5, y * 0.5) * 15;
    const v = Math.floor(160 + n);
    setPx(null as any, x, y, v, v, v - 5);
  }) as TextureData;
}

function genWallGrate(): TextureData {
  return makeTex((x, y) => {
    const bar = x % 8 < 1 || y % 8 < 1;
    const cross = x % 16 === 8 && y % 16 === 8;
    if (bar || cross) setPx(null as any, x, y, 70, 75, 80);
    else setPx(null as any, x, y, 20, 22, 25);
  }) as TextureData;
}

function genWallDoor(): TextureData {
  return makeTex((x, y) => {
    const frame = x < 2 || x >= 62 || y < 2;
    const handle = x === 58 && y > 25 && y < 38;
    if (frame) { setPx(null as any, x, y, 60, 60, 65); return; }
    if (handle) { setPx(null as any, x, y, 180, 160, 50); return; }
    const v = 100 + Math.floor(smoothNoise(x * 0.1, y * 0.1) * 20);
    setPx(null as any, x, y, v, v - 10, v - 20);
  }) as TextureData;
}

function genWallCornerOut(): TextureData {
  return makeTex((x, y) => {
    const nx = x / TEX_SIZE, ny = y / TEX_SIZE;
    const dist = Math.sqrt((nx - 0.5) ** 2 + (ny - 0.5) ** 2);
    const v = Math.floor(130 + (1 - dist) * 60);
    setPx(null as any, x, y, v, v + 3, v);
  }) as TextureData;
}

function genWallCornerIn(): TextureData {
  return makeTex((x, y) => {
    const nx = x / TEX_SIZE, ny = y / TEX_SIZE;
    const dist = Math.sqrt((nx - 0.5) ** 2 + (ny - 0.5) ** 2);
    const v = Math.floor(80 + dist * 80);
    setPx(null as any, x, y, v, v, v + 5);
  }) as TextureData;
}

function genWallTall(): TextureData {
  return makeTex((x, y) => {
    const stripe = Math.sin(y * 0.8 + smoothNoise(x * 0.05, y * 0.1) * 2) * 0.5 + 0.5;
    const v = Math.floor(90 + stripe * 50);
    setPx(null as any, x, y, v, v, v + 8);
  }) as TextureData;
}

function genWallLava(): TextureData {
  return makeTex((x, y) => {
    const n = smoothNoise(x * 0.1 + 100, y * 0.1) * 0.5;
    const n2 = smoothNoise(x * 0.2 + 200, y * 0.2) * 0.3;
    const r = Math.floor(200 + 55 * (n + 0.5));
    const g = Math.floor(60 + 80 * n2);
    const b = Math.floor(10 + 20 * n2);
    setPx(null as any, x, y, r, g, b);
  }) as TextureData;
}

function genEnemy(type: number): TextureData {
  const tex = makeTex(() => {}) as TextureData;
  const cx = TEX_SIZE / 2, cy = TEX_SIZE / 2;
  const colors: Record<number, [number, number, number]> = {
    [ENEMY_PINKY]: [180, 80, 120], [ENEMY_CACO]: [100, 160, 80],
    [ENEMY_IMP]: [160, 100, 60], [ENEMY_DEMON]: [140, 60, 60],
    [ENEMY_BARON]: [100, 50, 100], [ENEMY_KNIGHT]: [80, 120, 140],
    [ENEMY_BERSERK]: [180, 140, 40], [ENEMY_CYBORG]: [160, 60, 60],
  };
  const c = colors[type] || [128, 128, 128];
  for (let y = 8; y < TEX_SIZE - 4; y++) {
    for (let x = 12; x < TEX_SIZE - 12; x++) {
      const dx2 = (x - cx) / 18;
      const dy2 = (y - cy) / 22;
      const d = dx2 * dx2 + dy2 * dy2;
      const edge = 0.8 + 0.15 * Math.sin(x * 0.5) * Math.cos(y * 0.7);
      if (d < edge) {
        const shade = Math.floor(120 + (1 - d / edge) * 135);
        tex[y][x] = { r: Math.floor(c[0] * shade / 255), g: Math.floor(c[1] * shade / 255), b: Math.floor(c[2] * shade / 255), a: 255 };
      }
    }
  }
  // Eyes
  const ey = cy - 6;
  for (const ex of [cx - 5, cx + 5]) {
    for (let ddy = -2; ddy <= 2; ddy++) {
      for (let ddx = -2; ddx <= 2; ddx++) {
        if (ddx * ddx + ddy * ddy <= 4) {
          const px = ex + ddx, py = ey + ddy;
          if (py >= 0 && py < TEX_SIZE && px >= 0 && px < TEX_SIZE) {
            tex[py][px] = { r: 255, g: 50, b: 50, a: 255 };
          }
        }
      }
    }
  }
  return tex;
}

function genWeapon(): TextureData {
  const tex = makeTex(() => {}) as TextureData;
  const cx = TEX_SIZE / 2;
  for (let y = 20; y < TEX_SIZE; y++)
    for (let x = cx - 8; x < cx + 8; x++)
      tex[y][x] = { r: 100, g: 100, b: 110, a: 255 };
  for (let y = 10; y < 20; y++)
    for (let x = cx - 4; x < cx + 4; x++)
      tex[y][x] = { r: 80, g: 80, b: 90, a: 255 };
  return tex;
}

function genPickup(type: number): TextureData {
  const tex = makeTex(() => {}) as TextureData;
  const cx = TEX_SIZE / 2, cy = TEX_SIZE / 2;
  const colors: Record<number, [number, number, number]> = {
    0: [255, 50, 50], 1: [50, 50, 255], 2: [255, 255, 50],
    3: [255, 100, 0], 4: [0, 255, 255],
  };
  const c = colors[type] || [200, 200, 255];
  for (let y = 10; y < TEX_SIZE - 10; y++) {
    for (let x = 10; x < TEX_SIZE - 10; x++) {
      const dx2 = (x - cx) / 14;
      const dy2 = (y - cy) / 14;
      const d = Math.sqrt(dx2 * dx2 + dy2 * dy2);
      if (d < 0.8) {
        const shade = Math.floor(150 + (1 - d / 0.8) * 105);
        tex[y][x] = { r: Math.floor(c[0] * shade / 255), g: Math.floor(c[1] * shade / 255), b: Math.floor(c[2] * shade / 255), a: 255 };
      }
    }
  }
  return tex;
}

function genFlat(r: number, g: number, b: number): TextureData {
  return makeTex((x, y) => setPx(null as any, x, y, r, g, b)) as TextureData;
}

// Global textures
export const gTextures: TextureData[] = [];
export let gTexCount = 0;

export function generateAllTextures() {
  gTextures.length = 0;
  gTexCount = 0;

  const wallGens: Record<number, () => TextureData> = {
    [WALL_STONE]: genWallStone, [WALL_BRICK]: genWallBrick,
    [WALL_METAL]: genWallMetal, [WALL_WOOD]: genWallWood,
    [WALL_CONCRETE]: genWallConcrete, [WALL_GRATE]: genWallGrate,
    [WALL_DOOR]: genWallDoor, [WALL_CORNER_OUT]: genWallCornerOut,
    [WALL_CORNER_IN]: genWallCornerIn, [WALL_TALL]: genWallTall,
    [WALL_LAVA]: genWallLava,
  };

  for (let i = 1; i <= NUM_WALL_TYPES; i++) {
    const gen = wallGens[i];
    if (gen) gTextures.push(gen());
    gTexCount++;
  }

  for (let i = 0; i < NUM_SPRITE_TYPES; i++) {
    gTextures.push(genEnemy(i));
    gTexCount++;
  }

  for (let i = 0; i < 7; i++) {
    gTextures.push(genWeapon());
    gTexCount++;
  }

  for (let i = 0; i < 5; i++) {
    gTextures.push(genPickup(i));
    gTexCount++;
  }

  gTextures.push(genFlat(16, 16, 32)); // sky top
  gTextures.push(genFlat(20, 20, 25)); // sky bottom
  gTextures.push(genFlat(50, 50, 53)); // floor
  gTextures.push(genFlat(35, 35, 40)); // ceiling
  gTexCount += 4;
}
