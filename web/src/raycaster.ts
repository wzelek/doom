// Software raycasting renderer writing directly into a Uint32 frame buffer
// (RENDER_W x RENDER_H, ABGR pixels). Upscaled by the Renderer with
// nearest-neighbour filtering for the chunky Minecraft look.

import {
  RENDER_W, RENDER_H, TEX_SIZE, PI, FOV,
  WALL_LAVA, TEX_WALL_BASE, TEX_ENEMY_BASE, TEX_PICKUP_BASE,
  TEX_PROJ_BASE, TEX_FLOOR_BASE, TEX_FLOOR_MIP1, TEX_FLOOR_MIP2, TEX_PLAYER_BASE,
  ENEMY_SCALE, ENTITY_DYING, ENTITY_DEAD,
} from './types.js';
import { Player } from './player.js';
import { Enemy, Projectile, Pickup, Particle } from './entities.js';
import { Map } from './map.js';
import { gTextures } from './textures.js';

// Sky / fog colours
const SKY_TOP: [number, number, number] = [88, 148, 238];
const SKY_HORIZON: [number, number, number] = [172, 212, 248];
const CLOUD: [number, number, number] = [242, 246, 252];

function hash(x: number, y: number, seed = 0): number {
  let n = (x | 0) * 374761393 + (y | 0) * 668265263 + (seed | 0) * 1442695041;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  n = n ^ (n >>> 16);
  return (n >>> 0) / 4294967296;
}

interface SpriteItem {
  x: number; y: number;
  texIndex: number;   // -1 = flat-colour particle
  scale: number;
  distSq: number;
  hitFlash: number;
  dying: boolean;
  bobPhase: number;
  windup: boolean;    // enemy telegraphing an attack: tint red
  z: number;          // height above floor (world units); 0 = standing on floor
  pr: number; pg: number; pb: number; // particle colour
  hpFrac: number;     // enemy health 0..1, -1 = no bar (non-enemy / full health)
}

// A remote player in multiplayer (position already interpolated by Game)
export interface RemoteSprite {
  x: number; y: number;
  hp: number;         // 0..100, for the health bar
  frame: number;      // walk frame 0..1
}

export class Raycaster {
  render(buf: Uint32Array, zbuf: Float64Array, player: Player, map: Map,
         enemies: Enemy[], projectiles: Projectile[], pickups: Pickup[],
         particles: Particle[],
         time: number, pitch: number, remotes: RemoteSprite[] = []) {
    const W = RENDER_W, H = RENDER_H;
    const rad = player.angle * PI / 180;
    const dirX = Math.cos(rad), dirY = Math.sin(rad);
    const tanHalf = Math.tan((FOV / 2) * PI / 180);
    const planeX = -dirY * tanHalf, planeY = dirX * tanHalf;
    const horizon = H / 2 + pitch;

    this.drawSkyAndFloor(buf, player, horizon, rad, dirX, dirY, planeX, planeY, time);
    this.drawWalls(buf, zbuf, player, map, horizon, dirX, dirY, planeX, planeY, time);
    this.drawSprites(buf, zbuf, player, map, enemies, projectiles, pickups, particles,
                     horizon, dirX, dirY, planeX, planeY, time, remotes);
  }

  // ---- sky, clouds and textured floor --------------------------------------

  private drawSkyAndFloor(buf: Uint32Array, player: Player, horizon: number,
                          rad: number, dirX: number, dirY: number,
                          planeX: number, planeY: number, time: number) {
    const W = RENDER_W, H = RENDER_H;
    const grass = gTextures[TEX_FLOOR_BASE];
    const grassMip1 = gTextures[TEX_FLOOR_MIP1];
    const grassMip2 = gTextures[TEX_FLOOR_MIP2];
    const degPerPx = FOV / W;
    const hStart = Math.max(0, Math.ceil(horizon - H));
    const hEnd = Math.min(H, Math.floor(horizon + H));

    // Sky
    for (let y = Math.max(0, Math.floor(hStart)); y < Math.min(H, Math.ceil(horizon)); y++) {
      const t = Math.max(0, Math.min(1, y / Math.max(1, horizon)));
      const br = SKY_TOP[0] + (SKY_HORIZON[0] - SKY_TOP[0]) * t;
      const bg = SKY_TOP[1] + (SKY_HORIZON[1] - SKY_TOP[1]) * t;
      const bb = SKY_TOP[2] + (SKY_HORIZON[2] - SKY_TOP[2]) * t;
      const rowOff = y * W;
      for (let x = 0; x < W; x++) {
        let r = br, g = bg, b = bb;
        // Blocky drifting clouds (world-anchored azimuth)
        if (y < horizon * 0.8) {
          const az = rad * 180 / PI + (x - W / 2) * degPerPx;
          const cu = Math.floor(az / 5);
          const cv = Math.floor(y / 12);
          const h = hash(cu, cv, 31);
          if (h > 0.74) {
            const fade = Math.min(1, (horizon * 0.8 - y) / (horizon * 0.35));
            const a = 0.75 * fade;
            r += (CLOUD[0] - r) * a;
            g += (CLOUD[1] - g) * a;
            b += (CLOUD[2] - b) * a;
          }
        }
        buf[rowOff + x] = 0xff000000 | ((b | 0) << 16) | ((g | 0) << 8) | (r | 0);
      }
    }

    // Textured floor (grass) with distance fog. The raw grass noise shimmers
    // badly when moving, so rows blend into box-filtered mips with distance.
    // rowDist is constant per row, so the LOD mix changes smoothly row to row
    // (no visible banding seams).
    const rayX0 = dirX - planeX, rayY0 = dirY - planeY;
    const stepX = (2 * planeX) / W, stepY = (2 * planeY) / W;
    for (let y = Math.max(0, Math.floor(horizon) + 1); y < Math.min(H, hEnd + H); y++) {
      const dy = y - horizon;
      if (dy <= 0) continue;
      const rowDist = (0.5 * H) / dy;
      if (rowDist > 60) continue;
      const shade = 1 / (1 + rowDist * 0.075);
      const fog = Math.min(0.85, Math.max(0, (rowDist - 7) / 26));
      // per-row mip selection: near = sharp, far = flat
      let texA = grass, texB = grass, mix = 0;
      if (rowDist > 10) { texA = grassMip1; texB = grassMip2; mix = Math.min(1, (rowDist - 10) / 10); }
      else if (rowDist > 4) { texA = grass; texB = grassMip1; mix = (rowDist - 4) / 6; }
      let fx = player.x + rowDist * rayX0;
      let fy = player.y + rowDist * rayY0;
      const rowOff = y * W;
      for (let x = 0; x < W; x++) {
        const cx = Math.floor(fx), cy = Math.floor(fy);
        const tx = ((fx - cx) * TEX_SIZE) & (TEX_SIZE - 1);
        const ty = ((fy - cy) * TEX_SIZE) & (TEX_SIZE - 1);
        const ti = ty * TEX_SIZE + tx;
        const c = texA[ti];
        let r = (c & 255) * shade;
        let g = ((c >> 8) & 255) * shade;
        let b = ((c >> 16) & 255) * shade;
        if (mix > 0) {
          const cB = texB[ti];
          r += ((cB & 255) * shade - r) * mix;
          g += (((cB >> 8) & 255) * shade - g) * mix;
          b += (((cB >> 16) & 255) * shade - b) * mix;
        }
        r += (SKY_HORIZON[0] - r) * fog;
        g += (SKY_HORIZON[1] - g) * fog;
        b += (SKY_HORIZON[2] - b) * fog;
        buf[rowOff + x] = 0xff000000 | ((b | 0) << 16) | ((g | 0) << 8) | (r | 0);
        fx += stepX; fy += stepY;
      }
    }
  }

  // ---- walls (DDA with dir/plane camera) ------------------------------------

  private drawWalls(buf: Uint32Array, zbuf: Float64Array, player: Player, map: Map,
                    horizon: number, dirX: number, dirY: number,
                    planeX: number, planeY: number, time: number) {
    const W = RENDER_W, H = RENDER_H;
    const lavaScroll = Math.floor(time * 8) & (TEX_SIZE - 1);

    for (let x = 0; x < W; x++) {
      const cameraX = (2 * x) / W - 1;
      const rayDirX = dirX + planeX * cameraX;
      const rayDirY = dirY + planeY * cameraX;

      let mapX = Math.floor(player.x);
      let mapY = Math.floor(player.y);

      const deltaDistX = rayDirX === 0 ? 1e30 : Math.abs(1 / rayDirX);
      const deltaDistY = rayDirY === 0 ? 1e30 : Math.abs(1 / rayDirY);

      let stepX: number, stepY: number;
      let sideDistX: number, sideDistY: number;

      if (rayDirX < 0) { stepX = -1; sideDistX = (player.x - mapX) * deltaDistX; }
      else { stepX = 1; sideDistX = (mapX + 1 - player.x) * deltaDistX; }
      if (rayDirY < 0) { stepY = -1; sideDistY = (player.y - mapY) * deltaDistY; }
      else { stepY = 1; sideDistY = (mapY + 1 - player.y) * deltaDistY; }

      let hit = false, side = 0, wallType = 1;

      for (let i = 0; i < 96; i++) {
        if (sideDistX < sideDistY) {
          sideDistX += deltaDistX; mapX += stepX; side = 0;
        } else {
          sideDistY += deltaDistY; mapY += stepY; side = 1;
        }
        if (mapX < 0 || mapX >= 32 || mapY < 0 || mapY >= 32) break;
        const w = map.wallGrid[mapY][mapX];
        if (w > 0) { hit = true; wallType = w; break; }
      }
      if (!hit) { zbuf[x] = 1e30; continue; }

      const perpDist = side === 0
        ? (mapX - player.x + (1 - stepX) / 2) / rayDirX
        : (mapY - player.y + (1 - stepY) / 2) / rayDirY;

      zbuf[x] = perpDist;
      if (perpDist <= 0.01) continue;

      // Wall texture X coordinate (with correct orientation flipping)
      let wallX: number;
      if (side === 0) wallX = player.y + perpDist * rayDirY;
      else wallX = player.x + perpDist * rayDirX;
      wallX -= Math.floor(wallX);
      let texX = Math.floor(wallX * TEX_SIZE);
      if ((side === 0 && rayDirX > 0) || (side === 1 && rayDirY < 0))
        texX = TEX_SIZE - texX - 1;
      texX = Math.max(0, Math.min(TEX_SIZE - 1, texX));

      const lineHeight = H / perpDist;
      const drawStartF = horizon - lineHeight / 2;
      const drawStart = Math.max(0, Math.ceil(drawStartF));
      const drawEnd = Math.min(H, Math.ceil(drawStartF + lineHeight));

      const texIndex = TEX_WALL_BASE + Math.max(0, Math.min(10, wallType - 1));
      const tex = gTextures[texIndex];
      if (!tex) continue;

      const shade = (side === 1 ? 0.76 : 1) / (1 + perpDist * 0.085);
      const fog = Math.min(0.75, Math.max(0, (perpDist - 10) / 30));
      const texStep = TEX_SIZE / lineHeight;
      let texPos = (drawStart - drawStartF) * texStep;
      const isLava = wallType === WALL_LAVA;

      for (let y = drawStart; y < drawEnd; y++) {
        let texY = (texPos | 0) & (TEX_SIZE - 1);
        if (isLava) texY = (texY + lavaScroll) & (TEX_SIZE - 1);
        texPos += texStep;

        const c = tex[texY * TEX_SIZE + texX];
        let r = (c & 255) * shade;
        let g = ((c >> 8) & 255) * shade;
        let b = ((c >> 16) & 255) * shade;
        if (isLava) { // pulsing glow
          const glow = 1 + 0.18 * Math.sin(time * 3 + x * 0.15);
          r *= glow; g *= glow;
        }
        r += (SKY_HORIZON[0] - r) * fog;
        g += (SKY_HORIZON[1] - g) * fog;
        b += (SKY_HORIZON[2] - b) * fog;
        buf[y * W + x] = 0xff000000 | ((b | 0) << 16) | ((g | 0) << 8) | (r | 0);
      }
    }
  }
  // ---- sprites (enemies, projectiles, pickups) ------------------------------

  private collectSprites(player: Player, enemies: Enemy[], projectiles: Projectile[],
                         pickups: Pickup[], particles: Particle[],
                         remotes: RemoteSprite[]): SpriteItem[] {
    const items: SpriteItem[] = [];
    const px = player.x, py = player.y;

    for (const r of remotes) {
      const dx = r.x - px, dy = r.y - py;
      items.push({
        x: r.x, y: r.y,
        texIndex: TEX_PLAYER_BASE + Math.min(1, r.frame),
        scale: 0.78,
        distSq: dx * dx + dy * dy,
        hitFlash: 0, dying: false, bobPhase: 0,
        windup: false, z: 0, pr: 0, pg: 0, pb: 0,
        hpFrac: r.hp < 100 ? Math.max(0, r.hp / 100) : -1,
      });
    }
    for (const e of enemies) {
      if (e.state === ENTITY_DEAD) continue;
      const dx = e.x - px, dy = e.y - py;
      const frame = (e.state === 1 /* WALKING */ && (Math.floor(e.animPhase) & 1)) ? 1 : 0;
      items.push({
        x: e.x, y: e.y,
        texIndex: TEX_ENEMY_BASE + e.type * 2 + frame,
        scale: ENEMY_SCALE[e.type] ?? 0.75,
        distSq: dx * dx + dy * dy,
        hitFlash: e.hitFlash,
        dying: e.state === ENTITY_DYING,
        bobPhase: 0,
        windup: e.windupTimer > 0,
        z: 0, pr: 0, pg: 0, pb: 0,
        hpFrac: e.health < e.maxHealth ? Math.max(0, e.health / e.maxHealth) : -1,
      });
    }
    for (const p of projectiles) {
      if (!p.active) continue;
      const dx = p.x - px, dy = p.y - py;
      items.push({
        x: p.x, y: p.y,
        texIndex: TEX_PROJ_BASE + Math.min(2, p.type),
        scale: 0.16,
        distSq: dx * dx + dy * dy,
        hitFlash: 0, dying: false, bobPhase: 0,
        windup: false, z: 0.42, pr: 0, pg: 0, pb: 0, hpFrac: -1,
      });
    }
    for (const pk of pickups) {
      if (!pk.active) continue;
      const dx = pk.x - px, dy = pk.y - py;
      items.push({
        x: pk.x, y: pk.y,
        texIndex: TEX_PICKUP_BASE + Math.max(0, Math.min(8, pk.type - 1)),
        scale: 0.32,
        distSq: dx * dx + dy * dy,
        hitFlash: 0, dying: false, bobPhase: pk.bobPhase,
        windup: false, z: 0, pr: 0, pg: 0, pb: 0, hpFrac: -1,
      });
    }
    for (const pa of particles) {
      const dx = pa.x - px, dy = pa.y - py;
      const sz = pa.size * Math.min(1, pa.life / 0.35); // fade out at end of life
      items.push({
        x: pa.x, y: pa.y, texIndex: -1, scale: sz,
        distSq: dx * dx + dy * dy,
        hitFlash: 0, dying: false, bobPhase: 0,
        windup: false, z: pa.z, pr: pa.r, pg: pa.g, pb: pa.b, hpFrac: -1,
      });
    }
    items.sort((a, b) => b.distSq - a.distSq); // far to near
    return items;
  }

  private drawSprites(buf: Uint32Array, zbuf: Float64Array, player: Player, map: Map,
                      enemies: Enemy[], projectiles: Projectile[], pickups: Pickup[],
                      particles: Particle[],
                      horizon: number, dirX: number, dirY: number,
                      planeX: number, planeY: number, time: number,
                      remotes: RemoteSprite[]) {
    const W = RENDER_W, H = RENDER_H;
    const items = this.collectSprites(player, enemies, projectiles, pickups, particles, remotes);
    const invDet = 1.0 / (planeX * dirY - dirX * planeY);

    for (const it of items) {
      const relX = it.x - player.x;
      const relY = it.y - player.y;
      const transformX = invDet * (dirY * relX - dirX * relY);
      const transformY = invDet * (-planeY * relX + planeX * relY);
      if (transformY <= 0.12) continue; // behind camera / too close

      const screenX = (W / 2) * (1 + transformX / transformY);
      const spriteH = Math.abs((H / transformY) * it.scale);
      const spriteW = spriteH; // square textures
      const vMove = (it.bobPhase ? Math.sin(it.bobPhase) * 0.05 : 0) * (H / transformY);
      const zOff = it.z * (H / transformY); // particles hover above the floor
      // Floor-anchored: bottom of sprite sits on the floor line (horizon + halfWallHeight)
      const drawStartY = Math.floor(horizon + (H / transformY) / 2 - spriteH - zOff + vMove);
      const drawStartX = Math.floor(screenX - spriteW / 2);

      const tex = it.texIndex >= 0 ? gTextures[it.texIndex] : null;
      if (it.texIndex >= 0 && !tex) continue;

      const shade = 1 / (1 + transformY * 0.085);
      const fog = Math.min(0.75, Math.max(0, (transformY - 10) / 30));
      const dyingSquash = it.dying ? 0.45 : 1;

      const x0 = Math.max(0, drawStartX);
      const x1 = Math.min(W, Math.ceil(drawStartX + spriteW));
      for (let sx = x0; sx < x1; sx++) {
        if (transformY >= zbuf[sx]) continue; // occluded by wall
        const texX = Math.floor(((sx - drawStartX) / spriteW) * TEX_SIZE);
        if (texX < 0 || texX >= TEX_SIZE) continue;
        const yTop = Math.max(0, Math.floor(drawStartY + (1 - dyingSquash) * spriteH));
        const yBot = Math.min(H, Math.ceil(drawStartY + spriteH));
        for (let sy = yTop; sy < yBot; sy++) {
          const texY = Math.floor(((sy - drawStartY) / (spriteH * dyingSquash)) * TEX_SIZE);
          if (texY < 0 || texY >= TEX_SIZE) continue;
          let r: number, g: number, b: number;
          if (tex) {
            const c = tex[texY * TEX_SIZE + texX];
            if ((c >>> 24) === 0) continue; // transparent
            r = (c & 255) * shade;
            g = ((c >> 8) & 255) * shade;
            b = ((c >> 16) & 255) * shade;
          } else {
            r = it.pr * shade; g = it.pg * shade; b = it.pb * shade;
          }
          if (it.hitFlash > 0) { // damage flash: blend white
            const f = Math.min(1, it.hitFlash * 5);
            r += (255 - r) * f; g += (255 - g) * f; b += (255 - b) * f;
          }
          if (it.windup) { // attack telegraph: pulse towards hot orange
            const f = 0.25 + 0.2 * Math.sin(time * 22);
            r += (255 - r) * f; g *= (1 - f * 0.5); b *= (1 - f * 0.7);
          }
          if (it.dying) { // fade out while dying
            const f = 0.6;
            r = r * (1 - f) + 200 * f; g = g * (1 - f) + 40 * f; b = b * (1 - f) + 40 * f;
          }
          if (tex) {
            r += (SKY_HORIZON[0] - r) * fog;
            g += (SKY_HORIZON[1] - g) * fog;
            b += (SKY_HORIZON[2] - b) * fog;
          }
          buf[sy * W + sx] = 0xff000000 | ((b | 0) << 16) | ((g | 0) << 8) | (r | 0);
        }
      }

      // Health bar above damaged enemies (hidden when occluded)
      if (it.hpFrac >= 0 && !it.dying) {
        const barY = Math.max(2, drawStartY - 6);
        const cx = Math.floor(screenX);
        if (cx >= 0 && cx < W && transformY < zbuf[cx]) {
          const bw = Math.max(12, Math.min(48, Math.floor(spriteW * 0.7)));
          const bx = cx - Math.floor(bw / 2);
          const fill = Math.max(1, Math.round(bw * it.hpFrac));
          const col = it.hpFrac > 0.5 ? 0xff50e050 : it.hpFrac > 0.25 ? 0xff40d0e0 : 0xff3030f0;
          for (let sx = bx; sx < bx + bw; sx++) {
            if (sx < 0 || sx >= W) continue;
            buf[barY * W + sx] = 0xff101010; // dark backdrop
            buf[(barY + 1) * W + sx] = 0xff101010;
          }
          for (let sx = bx; sx < bx + fill; sx++) {
            if (sx < 0 || sx >= W) continue;
            buf[barY * W + sx] = col;
            buf[(barY + 1) * W + sx] = col;
          }
        }
      }
    }
  }
}
