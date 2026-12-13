import { SCREEN_W, SCREEN_H, MAP_W, MAP_H, WALL_COLORS,
  ENEMY_COLORS, ENTITY_DYING, ENTITY_DEAD, PI, FOV, WEAPON_NAMES,
  WEAPON_FIST, WEAPON_PISTOL } from './types.js';
import { Player } from './player.js';
import { Enemy } from './entities.js';
import { Map } from './map.js';

export class Renderer {
  private ctx!: CanvasRenderingContext2D;

  init(canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.ctx.imageSmoothingEnabled = false;
  }

  clear() {
    this.ctx.fillStyle = '#000';
    this.ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
  }

  fillRect(x: number, y: number, w: number, h: number, color: string) {
    this.ctx.fillStyle = color;
    this.ctx.fillRect(x, y, w, h);
  }

  drawText(text: string, x: number, y: number, color: string, fontSize = 16) {
    this.ctx.fillStyle = color;
    this.ctx.font = `${fontSize}px monospace`;
    this.ctx.fillText(text, x, y);
  }

  drawTextCentered(text: string, y: number, color: string, fontSize = 16) {
    this.ctx.fillStyle = color;
    this.ctx.font = `${fontSize}px monospace`;
    const m = this.ctx.measureText(text);
    this.ctx.fillText(text, (SCREEN_W - m.width) / 2, y);
  }

  present() {
    // Nothing to present with Canvas 2D
  }

  drawMinimap(player: Player, enemies: Enemy[], scale: number = 4) {
    const ox = 10, oy = 10;

    this.ctx.fillStyle = '#333';
    this.ctx.fillRect(ox, oy, MAP_W * scale, MAP_H * scale);

    // Walls
    for (let my = 0; my < MAP_H; my++) {
      for (let mx = 0; mx < MAP_W; mx++) {
        const wt = player.x >= 0; // always valid
        const wallType = this.mapRef!.wallGrid[my][mx];
        if (wallType > 0) {
          this.ctx.fillStyle = WALL_COLORS[wallType] || '#808080';
          this.ctx.fillRect(ox + mx * scale, oy + my * scale, scale, scale);
        }
      }
    }

    // Enemies
    for (const e of enemies) {
      if (e.state === ENTITY_DYING || e.state === ENTITY_DEAD) continue;
      const ex = ox + Math.floor(e.x) * scale;
      const ey = oy + Math.floor(e.y) * scale;
      this.ctx.fillStyle = '#FF0000';
      this.ctx.fillRect(ex, ey, scale, scale);
    }

    // Player
    const px = ox + Math.floor(player.x) * scale;
    const py = oy + Math.floor(player.y) * scale;
    this.ctx.fillStyle = '#00FF00';
    this.ctx.fillRect(px, py, scale, scale);

    // Player direction
    const rad = player.angle * PI / 180;
    this.ctx.strokeStyle = '#00FF00';
    this.ctx.lineWidth = 1;
    this.ctx.beginPath();
    this.ctx.moveTo(px + scale / 2, py + scale / 2);
    this.ctx.lineTo(px + scale / 2 + Math.cos(rad) * scale * 2,
                     py + scale / 2 + Math.sin(rad) * scale * 2);
    this.ctx.stroke();
  }

  // We need to reference the map for minimap - set it after creation
  setMapRef(map: Map) { this.mapRef = map; }
  private mapRef: Map | null = null;
}
