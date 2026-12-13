import {
  SCREEN_W, SCREEN_H, TEX_SIZE, PI, FOV,
  WALL_STONE, WALL_LAVA,
  ENTITY_DYING
} from './types.js';
import { Player } from './player.js';
import { Enemy, Projectile } from './entities.js';
import { Map } from './map.js';
import { gTextures } from './textures.js';

export class Raycaster {
  computeShade(distance: number, side: number): number {
    let shade = 1 / (1 + distance * 0.15);
    if (side === 1) shade *= 0.7;
    return shade;
  }

  castRay(player: Player, rayAngle: number, map: Map) {
    const rayDirX = Math.cos(rayAngle);
    const rayDirY = Math.sin(rayAngle);

    let mapX = Math.floor(player.x);
    let mapY = Math.floor(player.y);

    const deltaDistX = Math.abs(1 / rayDirX);
    const deltaDistY = Math.abs(1 / rayDirY);

    let stepX: number, stepY: number;
    let sideDistX: number, sideDistY: number;

    if (rayDirX < 0) {
      stepX = -1; sideDistX = (player.x - mapX) * deltaDistX;
    } else {
      stepX = 1; sideDistX = (mapX + 1 - player.x) * deltaDistX;
    }
    if (rayDirY < 0) {
      stepY = -1; sideDistY = (player.y - mapY) * deltaDistY;
    } else {
      stepY = 1; sideDistY = (mapY + 1 - player.y) * deltaDistY;
    }

    let hit = false, side = 0, wallType = WALL_STONE;

    for (let i = 0; i < 64; i++) {
      if (sideDistX < sideDistY) {
        sideDistX += deltaDistX; mapX += stepX; side = 0;
      } else {
        sideDistY += deltaDistY; mapY += stepY; side = 1;
      }
      if (mapX < 0 || mapX >= 32 || mapY < 0 || mapY >= 32) break;
      if (map.wallGrid[mapY][mapX] > 0) {
        hit = true; wallType = map.wallGrid[mapY][mapX]; break;
      }
    }

    let perpDist: number;
    if (side === 0) perpDist = (mapX - player.x + (1 - stepX) / 2) / rayDirX;
    else perpDist = (mapY - player.y + (1 - stepY) / 2) / rayDirY;

    let wallX: number;
    if (side === 0) wallX = player.y + perpDist * rayDirY;
    else wallX = player.x + perpDist * rayDirX;
    wallX -= Math.floor(wallX);

    return { perpDist, wallType, side, wallX };
  }

  render(ctx: CanvasRenderingContext2D, player: Player, map: Map,
         enemies: Enemy[], projectiles: Projectile[]) {
    const halfFov = FOV / 2;
    const radAngle = player.angle * PI / 180;
    const tanHalfFov = Math.tan(halfFov * PI / 180);

    // Draw sky
    const skyGrad = ctx.createLinearGradient(0, 0, 0, SCREEN_H / 2);
    skyGrad.addColorStop(0, '#0a0a1a');
    skyGrad.addColorStop(1, '#1a1a30');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, SCREEN_W, SCREEN_H / 2);

    // Draw floor
    const floorGrad = ctx.createLinearGradient(0, SCREEN_H / 2, 0, SCREEN_H);
    floorGrad.addColorStop(0, '#1a1a1a');
    floorGrad.addColorStop(1, '#333333');
    ctx.fillStyle = floorGrad;
    ctx.fillRect(0, SCREEN_H / 2, SCREEN_W, SCREEN_H / 2);

    const zBuffer = new Float64Array(SCREEN_W);

    // DDA Raycasting
    for (let col = 0; col < SCREEN_W; col++) {
      const rayAngle = radAngle + Math.atan((col - SCREEN_W / 2) / (SCREEN_W / 2 / tanHalfFov));
      const hit = this.castRay(player, rayAngle, map);

      if (hit.perpDist <= 0) continue;

      zBuffer[col] = hit.perpDist * 10;

      const lineHeight = Math.floor(SCREEN_H / hit.perpDist);
      let drawStartY = Math.floor((SCREEN_H - lineHeight) / 2);
      let drawEndY = drawStartY + lineHeight;
      drawStartY = Math.max(0, drawStartY);
      drawEndY = Math.min(SCREEN_H, drawEndY);

      const texId = Math.max(0, Math.min(hit.wallType - 1, gTextures.length - 1));
      const tex = gTextures[texId];
      if (!tex) continue;

      const shade = this.computeShade(hit.perpDist, hit.side);
      const texStep = TEX_SIZE / lineHeight;
      let texStart = (hit.wallX - 0.5) * TEX_SIZE;
      if (texStart < 0) texStart += TEX_SIZE;

      for (let y = drawStartY; y < drawEndY; y++) {
        const texY = ((Math.floor((y - drawStartY) / lineHeight * TEX_SIZE)) & (TEX_SIZE - 1) + TEX_SIZE) % TEX_SIZE;
        const texX = ((Math.floor(texStart + (y - drawStartY) * texStep)) & (TEX_SIZE - 1) + TEX_SIZE) % TEX_SIZE;

        let r = tex[texY][texX].r * shade;
        let g = tex[texY][texX].g * shade;
        let b = tex[texY][texX].b * shade;

        if (hit.wallType === WALL_LAVA) {
          const glow = Math.sin(col * 0.1 + hit.perpDist * 0.5) * 0.3 + 0.7;
          r += 80 * glow; g += 40 * glow;
        }

        ctx.fillStyle = `rgb(${Math.max(0, Math.min(255, Math.floor(r)))},${Math.max(0, Math.min(255, Math.floor(g)))},${Math.max(0, Math.min(255, Math.floor(b)))})`;
        ctx.fillRect(col, y, 1, 1);
      }
    }

    // Collect sprites
    interface SpriteInfo { obj: Enemy | Projectile; distSq: number; isEnemy: boolean; }
    const sprites: SpriteInfo[] = [];

    for (const e of enemies) {
      const dx = e.x - player.x, dy = e.y - player.y;
      sprites.push({ obj: e, distSq: dx * dx + dy * dy, isEnemy: true });
    }
    for (const p of projectiles) {
      if (!p.active) continue;
      const dx = p.x - player.x, dy = p.y - player.y;
      sprites.push({ obj: p, distSq: dx * dx + dy * dy, isEnemy: false });
    }

    // Sort back to front
    sprites.sort((a, b) => b.distSq - a.distSq);

    // Render sprites
    for (const sp of sprites) {
      const dx = (sp.obj as any).x - player.x;
      const dy = (sp.obj as any).y - player.y;

      const planeX = -Math.sin(radAngle) * tanHalfFov;
      const planeY = Math.cos(radAngle) * tanHalfFov;
      const dirX = Math.cos(radAngle);
      const dirY = Math.sin(radAngle);

      const transformX = dirX * dx + dirY * dy;
      const transformY = planeX * dx + planeY * dy;

      if (transformX <= 0.1) continue;

      const spriteScreenX = Math.floor((SCREEN_W / 2) * (1 + transformY / transformX));
      const spriteDist = Math.sqrt(dx * dx + dy * dy);
      const spriteHeight = Math.abs(Math.floor(SCREEN_H / spriteDist));
      const spriteWidth = spriteHeight;

      const drawStartY = Math.floor((SCREEN_H - spriteHeight) / 2);
      const drawEndY = drawStartY + spriteHeight;
      const drawStartX = spriteScreenX - spriteWidth / 2;
      const drawEndX = spriteScreenX + spriteWidth / 2;

      if (sp.isEnemy) {
        this.renderEnemy(ctx, sp.obj as Enemy, drawStartX, drawEndX, drawStartY, drawEndY, spriteDist, zBuffer);
      } else {
        this.renderProjectile(ctx, sp.obj as Projectile, drawStartY, spriteDist, zBuffer);
      }
    }
  }

  private renderEnemy(ctx: CanvasRenderingContext2D, enemy: Enemy,
                       drawStartX: number, drawEndX: number,
                       drawStartY: number, drawEndY: number,
                       rayDist: number, zBuffer: Float64Array) {
    const texId = 11 + enemy.type;
    const tex = gTextures[texId];
    if (!tex) return;

    const spriteWidth = drawEndX - drawStartX;
    if (spriteWidth < 1) return;

    const spriteHeight = drawEndY - drawStartY;
    if (spriteHeight < 1) return;

    const texStepX = TEX_SIZE / spriteWidth;
    const texStepY = TEX_SIZE / spriteHeight;

    // Pre-build row data for faster rendering
    type RowData = { x: number; shade: number; texRow: { r: number; g: number; b: number; a: number }[] }[];
    const rows: RowData = [];

    for (let y = Math.max(0, Math.floor(drawStartY)); y < Math.min(SCREEN_H, Math.ceil(drawEndY)); y++) {
      const globalY = y - Math.floor(drawStartY);
      const texY = ((Math.floor(globalY * texStepY)) & (TEX_SIZE - 1) + TEX_SIZE) % TEX_SIZE;
      const shade = this.computeShade(rayDist, 0);

      // Collect all columns for this row
      const rowCols: { x: number; tx: number }[] = [];
      let texStartX = (Math.floor(drawStartX) - (SCREEN_W / 2 - Math.floor(spriteWidth / 2))) * texStepX;

      for (let x = Math.floor(drawStartX); x < drawEndX; x++) {
        if (x < 0 || x >= SCREEN_W) continue;
        if (zBuffer[x] > rayDist * 10) continue;

        const tx = ((Math.floor(texStartX)) & (TEX_SIZE - 1) + TEX_SIZE) % TEX_SIZE;
        if (tx >= 0 && tx < TEX_SIZE) {
          rowCols.push({ x, tx });
        }
        texStartX += texStepX;
      }

      if (rowCols.length === 0) continue;

      const texRow = rowCols.map(({ tx }) => tex[texY][tx]);
      rows.push({ x: y, shade, texRow });
    }

    // Render all rows
    for (const row of rows) {
      for (let i = 0; i < row.texRow.length; i++) {
        const px = row.texRow[i];
        if (px.a === 0) continue;

        let r = px.r * row.shade;
        let g = px.g * row.shade;
        let b = px.b * row.shade;

        if (enemy.hitFlash > 0) {
          r = Math.min(255, r + 100);
          g = Math.min(255, g + 100);
          b = Math.min(255, b + 100);
        }

        const col = row.x;
        const screenX = Math.floor(drawStartX) + i;
        if (screenX >= 0 && screenX < SCREEN_W) {
          ctx.fillStyle = `rgb(${Math.floor(r)},${Math.floor(g)},${Math.floor(b)})`;
          ctx.fillRect(screenX, col, 1, 1);
        }
      }
    }
  }

  private renderProjectile(ctx: CanvasRenderingContext2D, proj: Projectile,
                             drawStartY: number, rayDist: number, zBuffer: Float64Array) {
    const shade = this.computeShade(rayDist, 0);
    const size = Math.max(2, Math.floor(10 / (rayDist + 0.1)));
    const cx = Math.floor(SCREEN_W / 2);
    const cy = Math.floor(SCREEN_H / 2);

    ctx.fillStyle = `rgb(${Math.floor(50 * shade)},${Math.floor(255 * shade)},${Math.floor(50 * shade)})`;
    ctx.fillRect(cx - size, cy - size, size * 2, size * 2);
  }
}
