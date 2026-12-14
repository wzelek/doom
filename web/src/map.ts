import { MAP_W, MAP_H, WALL_STONE, WALL_CRATE, WALL_BLOCK, WALL_BARRICADE } from './types.js';

export const WALL_MAP: number[][] = [
  [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1],
  [1,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,3,0,0,3,0,0,1],
  [1,0,0,4,0,0,0,0,0,0,1,0,0,0,2,2,2,0,0,0,0,0,0,10,0,3,0,0,0,0,0,1],
  [1,0,0,4,0,0,0,0,0,0,0,0,0,0,2,2,2,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1],
  [1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,9,0,0,0,0,0,0,0,0,0,0,0,0,0,1],
  [1,0,0,0,0,0,0,0,0,0,1,0,9,0,0,0,0,0,0,0,0,0,0,0,0,3,0,0,0,0,0,1],
  [1,0,0,0,0,0,0,4,0,0,1,0,0,0,0,0,0,0,0,2,2,2,0,0,0,3,0,0,0,0,0,1],
  [1,0,0,0,0,0,0,0,0,0,1,0,0,10,0,0,0,0,0,2,2,2,0,0,0,3,3,0,0,0,0,1],
  [1,1,1,1,0,0,1,1,1,1,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,3,3,0,0,3,3,3],
  [1,0,0,0,0,0,0,0,0,0,0,1,1,0,0,1,1,1,1,1,1,0,0,1,1,1,0,0,0,0,0,1],
  [1,0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,1],
  [1,0,0,0,0,0,0,0,0,0,0,1,0,10,0,0,0,0,0,0,0,0,10,0,0,1,0,0,0,0,0,1],
  [1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,3,0,0,0,0,1],
  [1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,1],
  [1,0,0,0,0,0,0,0,0,0,0,1,0,0,0,11,11,11,11,11,11,0,0,0,0,0,0,0,0,0,0,1],
  [1,0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1],
  [1,0,0,0,0,0,0,0,0,0,0,1,0,9,0,0,0,0,0,0,0,0,9,0,0,1,0,0,5,0,0,1],
  [1,0,0,0,0,0,0,0,0,0,0,1,0,0,0,11,11,11,11,11,11,0,0,0,0,1,0,0,0,0,0,1],
  [1,1,1,0,0,1,1,1,1,1,1,1,0,0,0,0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,1],
  [1,0,0,0,0,0,0,0,3,0,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,3,1],
  [1,0,0,0,0,0,0,0,3,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,1],
  [1,0,0,0,0,0,0,0,3,0,0,0,0,10,0,0,0,0,0,0,0,0,10,0,0,1,0,0,0,0,0,1],
  [1,0,3,0,0,0,3,0,3,0,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,1],
  [1,0,0,0,0,0,0,0,3,0,0,1,1,1,1,1,1,0,0,1,1,1,1,1,1,1,0,0,0,0,0,1],
  [1,0,0,0,0,0,0,0,3,9,9,9,9,9,9,9,9,0,0,9,9,9,9,0,0,6,6,6,0,6,6,6],
  [1,0,0,0,0,0,0,0,3,9,0,0,0,10,0,0,0,0,0,0,10,0,9,0,0,6,0,0,0,0,0,1],
  [1,0,0,0,0,0,0,0,3,9,0,0,9,0,0,0,8,0,0,0,0,0,9,0,0,6,0,0,0,0,0,1],
  [1,0,3,0,0,0,0,0,3,9,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1],
  [1,0,0,0,0,0,0,0,3,9,0,9,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1],
  [1,0,0,0,0,0,0,0,3,9,0,0,0,0,0,0,0,0,0,9,0,0,9,0,0,6,0,0,0,0,0,1],
  [1,0,0,0,0,0,0,0,3,9,0,0,0,0,0,0,0,0,0,0,0,0,9,0,0,6,0,0,0,0,0,1],
  [1,1,1,1,1,1,1,1,1,9,1,1,1,1,1,1,1,1,1,1,1,1,9,1,1,6,1,1,1,1,1,1],
];

export const ENEMY_SPAWNS: [number, number, number][] = [
  [12, 3, 0],
  [20, 4, 0],
  [17, 6, 2],
  [28, 5, 5],
  [28, 12, 6],
  [14, 12, 0],
  [20, 20, 2],
  [17, 19, 3],
  [5, 12, 6],
  [4, 25, 5],
  [13, 27, 3],
  [19, 26, 4],
  [16, 29, 7],
  [28, 27, 4],
  [23, 26, 2],
  [10, 21, 0],
];
export const NUM_ENEMY_SPAWNS = ENEMY_SPAWNS.length;

export const PICKUP_SPAWNS: [number, number, number][] = [
  [7, 2, 1],
  [2, 6, 3],
  [15, 5, 3],
  [23, 4, 1],
  [28, 2, 5],
  [27, 5, 8],
  [29, 5, 8],
  [30, 22, 1],
  [12, 11, 2],
  [21, 11, 3],
  [12, 21, 1],
  [21, 21, 2],
  [9, 21, 2],
  [10, 22, 3],
  [4, 21, 4],
  [2, 24, 7],
  [6, 28, 7],
  [1, 30, 1],
  [16, 28, 6],
  [14, 27, 9],
  [18, 29, 9],
  [11, 30, 1],
  [20, 30, 3],
  [27, 27, 1],
  [29, 27, 2],
  [28, 29, 3],
  [23, 25, 1],
  [24, 29, 2],
];
export const NUM_PICKUP_SPAWNS = PICKUP_SPAWNS.length;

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

// ---- procedural obstacle scatter -------------------------------------------
// Deterministically sprinkle crate / block / barricade cells over the open
// map. The seed and algorithm are mirrored 1:1 in the C++ port (map.cpp), so
// both editions play on the exact same map. A flood-fill connectivity check
// guarantees no placement can ever wall off a region of the level.

function scatterObstacles(map: number[][]): void {
  let seed = 0x5eedc0de;
  const rand = (): number => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0);
  const rnd = (n: number): number => (rand() >>> 8) % n;

  // Count cells reachable from the player start cell (5,5), 4-connected
  const countReachable = (): number => {
    const seen = new Uint8Array(MAP_W * MAP_H);
    const stack: number[] = [5 * MAP_W + 5];
    seen[5 * MAP_W + 5] = 1;
    let count = 1;
    while (stack.length > 0) {
      const idx = stack.pop() as number;
      const cx = idx % MAP_W, cy = (idx / MAP_W) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || nx >= MAP_W || ny < 0 || ny >= MAP_H) continue;
        const ni = ny * MAP_W + nx;
        if (seen[ni] || map[ny][nx] > 0) continue;
        seen[ni] = 1; count++;
        stack.push(ni);
      }
    }
    return count;
  };

  const TARGET = 42;
  let placed = 0;
  for (let attempt = 0; attempt < 600 && placed < TARGET; attempt++) {
    const cx = rnd(MAP_W), cy = rnd(MAP_H);
    if (map[cy][cx] !== 0) continue;
    // Keep the player start area clear
    if (Math.abs(cx - 5) <= 2 && Math.abs(cy - 5) <= 2) continue;
    // Obstacles stay sparse: none within Chebyshev distance 1 of another
    let near = false;
    for (let dy = -1; dy <= 1 && !near; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = cx + dx, ny = cy + dy;
        if (nx >= 0 && nx < MAP_W && ny >= 0 && ny < MAP_H && map[ny][nx] >= WALL_CRATE) {
          near = true; break;
        }
      }
    }
    if (near) continue;
    const before = countReachable();
    const type = [WALL_CRATE, WALL_BLOCK, WALL_BARRICADE][rnd(3)];
    map[cy][cx] = type;
    // The placed cell itself leaves the reachable set; only revert if the
    // placement also sealed off *other* cells (a true cut vertex).
    // Compare against the count BEFORE this placement, not the original one.
    if (countReachable() < before - 1) map[cy][cx] = 0;
    else placed++;
  }

  // Never bury an enemy or pickup spawn inside a new obstacle
  for (const [sx, sy] of ENEMY_SPAWNS.concat(PICKUP_SPAWNS)) {
    const gx = sx | 0, gy = sy | 0;
    if (gy >= 0 && gy < MAP_H && gx >= 0 && gx < MAP_W && map[gy][gx] >= WALL_CRATE) {
      map[gy][gx] = 0;
    }
  }
}

scatterObstacles(WALL_MAP);
