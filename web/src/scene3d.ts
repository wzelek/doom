// Three.js world renderer — replaces the software raycaster with a real 3D
// scene: perspective wall cubes, baked terrain floor, sky dome + sun + two
// drifting cloud bands, billboard sprites with true depth occlusion and ground
// shadows. Renders at the internal 512x384 resolution; the 2D HUD canvas is
// layered on top by the page. Textures come from the same procedural pixel-art
// generators the raycaster used.

import * as THREE from 'three';
import {
  RENDER_W, RENDER_H, TEX_SIZE, PI, FOV,
  WALL_LAVA, TEX_WALL_BASE, TEX_ENEMY_BASE, TEX_PICKUP_BASE,
  TEX_PROJ_BASE, TEX_FLOOR_BASE, TEX_PLAYER_BASE,
  ENEMY_SCALE, ENTITY_DYING, ENTITY_DEAD, ENTITY_WALKING, MAP_W, MAP_H,
} from './types.js';
import type { Player } from './player.js';
import { Enemy, Projectile, Pickup, Particle } from './entities.js';
import { WALL_MAP } from './map.js';
import { gTextures } from './textures.js';

// Sky / fog palette (identical to the old raycaster's)
const SKY_TOP = [64, 122, 224], SKY_MID = [126, 178, 240];
const SKY_HORIZON = [186, 218, 248], HAZE = [216, 232, 250], CLOUD = [248, 250, 254];
const SUN_AZ = 42;    // sun azimuth, degrees (world-anchored)
const SUN_T = 0.30;   // sun elevation: 0 = horizon, 1 = zenith (sky fraction)
const EYE = 0.5;      // camera height (wall cubes are 1x1x1)

// A remote player in multiplayer (position already interpolated by Game)
export interface RemoteSprite {
  x: number; y: number;
  hp: number;         // 0..100, for the health bar
  frame: number;      // walk frame 0..1
}

function hash(x: number, y: number, seed = 0): number {
  let n = (x | 0) * 374761393 + (y | 0) * 668265263 + (seed | 0) * 1442695041;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  n = n ^ (n >>> 16);
  return (n >>> 0) / 4294967296;
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

// Uint32 ABGR pixel texture -> canvas (RGBA, y-down like the generators)
function texCanvas(t: Uint32Array): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = cv.height = TEX_SIZE;
  const ctx = cv.getContext('2d')!;
  const img = ctx.createImageData(TEX_SIZE, TEX_SIZE);
  const d = img.data;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    d[i * 4] = c & 255; d[i * 4 + 1] = (c >> 8) & 255;
    d[i * 4 + 2] = (c >> 16) & 255; d[i * 4 + 3] = c >>> 24;
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}

// Chunky sampling: nearest mag; optional trilinear min + mipmaps (floor only)
function mkTex(cv: HTMLCanvasElement, mips = false, repeat = false): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(cv);
  t.magFilter = THREE.NearestFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  if (mips) { t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; }
  else { t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; }
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
// ---- sky dome texture (equirect on a sphere: row 0 = zenith, middle = horizon)
function genSkyCanvas(): HTMLCanvasElement {
  const W = 2048, H = 1024;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d')!;
  const img = ctx.createImageData(W, H);
  const d = img.data;
  for (let y = 0; y < H; y++) {
    let r: number, g: number, b: number;
    if (y < H / 2) {           // zenith -> horizon, same stops as the raycaster
      const t = y / (H / 2);
      if (t < 0.6) {
        const k = t / 0.6;
        r = lerp(SKY_TOP[0], SKY_MID[0], k); g = lerp(SKY_TOP[1], SKY_MID[1], k);
        b = lerp(SKY_TOP[2], SKY_MID[2], k);
      } else {
        const k = (t - 0.6) / 0.4;
        r = lerp(SKY_MID[0], SKY_HORIZON[0], k); g = lerp(SKY_MID[1], SKY_HORIZON[1], k);
        b = lerp(SKY_MID[2], SKY_HORIZON[2], k);
      }
      if (t > 0.84) { // whitish haze melting into the horizon
        const k = (t - 0.84) / 0.16 * 0.75;
        r = lerp(r, HAZE[0], k); g = lerp(g, HAZE[1], k); b = lerp(b, HAZE[2], k);
      }
    } else {                    // below horizon: haze melting down (mostly hidden)
      const t = (y - H / 2) / (H / 2);
      r = lerp(HAZE[0], 150, t); g = lerp(HAZE[1], 172, t); b = lerp(HAZE[2], 192, t);
    }
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  // Sun: warm glow + bright disc. With map y -> +z the panorama runs backwards
  // in u, so canvas u = 0.5 - az/360 keeps the sun at its world azimuth
  // (sphere seam sits at -x; u=0.5 is +x = east = az 0).
  const sx = (0.5 - SUN_AZ / 360) * W, sy = SUN_T * (H / 2);
  ctx.save();
  ctx.translate(sx, sy);
  ctx.scale(1, 2.2);            // stretch the glow vertically, like the raycaster did
  const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 170);
  glow.addColorStop(0, 'rgba(255,246,214,0.55)');
  glow.addColorStop(0.35, 'rgba(255,240,190,0.22)');
  glow.addColorStop(1, 'rgba(255,240,190,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(-200, -200, 400, 400);
  ctx.restore();
  const disc = ctx.createRadialGradient(sx, sy, 0, sx, sy, 40);
  disc.addColorStop(0, 'rgba(255,255,244,1)');
  disc.addColorStop(0.55, 'rgba(255,250,224,0.95)');
  disc.addColorStop(1, 'rgba(255,244,200,0)');
  ctx.fillStyle = disc;
  ctx.fillRect(sx - 48, sy - 48, 96, 96);
  return cv;
}

// ---- cloud band (tileable in x; two cylinder bands scroll it at different speeds)
function genCloudCanvas(): HTMLCanvasElement {
  const W = 1024, H = 256;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d')!;
  const img = ctx.createImageData(W, H);
  const d = img.data;
  const smooth = (t: number) => t * t * (3 - 2 * t);
  // Value noise on an N-wide lattice that wraps in x, so the strip tiles.
  const noiseTile = (u: number, v: number, N: number, seed: number) => {
    const gx0 = Math.floor(u), gy0 = Math.floor(v);
    const fx = smooth(u - gx0), fy = smooth(v - gy0);
    const gx = ((gx0 % N) + N) % N, gx1 = (gx + 1) % N;
    const g = (ax: number, ay: number) => hash(ax, ay, seed);
    return lerp(lerp(g(gx, gy0), g(gx1, gy0), fx),
                lerp(g(gx, gy0 + 1), g(gx1, gy0 + 1), fx), fy);
  };
  for (let y = 0; y < H; y++) {
    // alpha envelope: fade at both ends of the band (top = zenith side)
    const ty = y / H;
    const band = ty < 0.25 ? ty / 0.25 : ty > 0.7 ? Math.max(0, (1 - ty) / 0.3) : 1;
    for (let x = 0; x < W; x++) {
      // 8px quantisation keeps the clouds chunky like the rest of the art
      // (same on-screen chunk size as the old 4px step at half resolution)
      const qx = (Math.floor(x / 8) * 8) / W, qy = (Math.floor(y / 8) * 8) / H;
      const v = noiseTile(qx * 16, qy * 6, 16, 51) * 0.62
              + noiseTile(qx * 40 + 7.3, qy * 14, 40, 52) * 0.38;
      let a = 0;
      if (v > 0.52) a = Math.min(1, (v - 0.52) / 0.2) * band * 0.9;
      const i = (y * W + x) * 4;
      d[i] = CLOUD[0]; d[i + 1] = CLOUD[1]; d[i + 2] = CLOUD[2];
      d[i + 3] = (a * 255) | 0;
    }
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}

interface HpBar {
  sprite: THREE.Sprite;
  cv: HTMLCanvasElement;
  tex: THREE.CanvasTexture;
  last: number;   // last drawn fill width, to skip pointless canvas redraws
}

export class World3D {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private lavaTex: THREE.CanvasTexture | null = null;
  private lavaMat: THREE.MeshBasicMaterial | null = null;
  private cloudTex1: THREE.CanvasTexture;
  private cloudTex2: THREE.CanvasTexture;
  private muzzle: THREE.PointLight;

  private enemySprites: THREE.Sprite[] = [];
  private enemyMats: THREE.SpriteMaterial[] = [];
  private enemyTex: THREE.Texture[][] = [];   // [type][frame]
  private projTex: THREE.Texture[] = [];
  private pickupTex: THREE.Texture[] = [];
  private playerTex: THREE.Texture[] = [];
  private hpBars: HpBar[] = [];
  private projSprites: THREE.Sprite[] = [];
  private pickupSprites: THREE.Sprite[] = [];
  private remoteSprites: THREE.Sprite[] = [];
  private shadowMat!: THREE.MeshBasicMaterial; // assigned in buildPools()
  private shadows: THREE.Mesh[] = [];
  private points!: THREE.Points;
  private pointPos!: Float32Array;
  private pointCol!: Float32Array;
  private readonly MAX_PARTICLES = 320;

  constructor(canvas: HTMLCanvasElement, enemyCount: number,
              pickupCount: number, remoteCount: number) {
    // HD: the 3D layer renders at 2x the HUD resolution (1024x768) into the
    // same stage box — crisp world, still chunky 512x384 HUD canvas on top.
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(RENDER_W * 2, RENDER_H * 2, false);
    // Filmic response + soft sun shadows; the level is static, so the shadow
    // map is baked once instead of re-rendered every frame.
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;

    // linear fog towards the horizon haze (like the raycaster's distance fog)
    this.scene.fog = new THREE.Fog(
      new THREE.Color(SKY_HORIZON[0] / 255, SKY_HORIZON[1] / 255, SKY_HORIZON[2] / 255),
      10, 44);

    // vertical FOV matching the raycaster's 66 deg horizontal at 4:3
    const vFov = 2 * Math.atan(Math.tan((FOV / 2) * PI / 180) * (RENDER_H / RENDER_W)) * 180 / PI;
    this.camera = new THREE.PerspectiveCamera(vFov, RENDER_W / RENDER_H, 0.05, 700);
    this.camera.rotation.order = 'YXZ';

    // lights: sky/ground hemisphere + warm sun (az 42 deg, elev ~63 deg,
    // matching the sun painted into the sky dome)
    this.scene.add(new THREE.HemisphereLight(0xcfe4fa, 0x697a58, 1.15));
    const sun = new THREE.DirectionalLight(0xffeecc, 2.1);
    sun.position.set(16 + 33.7, 89.1, 16 + 30.4);
    sun.target.position.set(16, 0, 16);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera; // ortho box covering the whole 32x32 level
    sc.left = -26; sc.right = 26; sc.top = 26; sc.bottom = -26;
    sc.near = 40; sc.far = 180;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.05;
    this.scene.add(sun, sun.target);

    // sky dome (equirect canvas on a back-side sphere)
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(500, 48, 32),
      new THREE.MeshBasicMaterial({
        map: mkTex(genSkyCanvas()), side: THREE.BackSide, fog: false, depthWrite: false,
      }));
    sky.frustumCulled = false;
    sky.renderOrder = -3;
    this.scene.add(sky);

    // two drifting cloud bands (open cylinders around the scene, inside the dome)
    const cloudCv = genCloudCanvas();
    this.cloudTex1 = mkTex(cloudCv, false, true);
    this.cloudTex2 = mkTex(cloudCv, false, true);
    const band = (tex: THREE.CanvasTexture, radius: number,
                  y0: number, y1: number, opacity: number, order: number) => {
      const m = new THREE.Mesh(
        new THREE.CylinderGeometry(radius, radius, y1 - y0, 40, 1, true),
        new THREE.MeshBasicMaterial({
          map: tex, transparent: true, opacity, side: THREE.BackSide,
          fog: false, depthWrite: false,
        }));
      m.position.y = (y0 + y1) / 2;
      m.frustumCulled = false;
      m.renderOrder = order;
      this.scene.add(m);
    };
    band(this.cloudTex1, 250, 35, 360, 0.85, -2);
    band(this.cloudTex2, 235, 50, 330, 0.5, -1);

    this.buildWorld();

    // muzzle flash light (parked at the camera each frame)
    this.muzzle = new THREE.PointLight(0xffd890, 0, 9, 1.6);
    this.scene.add(this.muzzle);

    this.buildPools(enemyCount, pickupCount, remoteCount);
  }

  // ---- static level geometry: wall cubes + baked terrain floor ----
  private buildWorld() {
    const box = new THREE.BoxGeometry(1, 1, 1);
    const counts = new Map<number, number>();
    for (let y = 0; y < MAP_H; y++)
      for (let x = 0; x < MAP_W; x++) {
        const w = WALL_MAP[y][x];
        if (w > 0) counts.set(w, (counts.get(w) ?? 0) + 1);
      }
    const mat4 = new THREE.Matrix4();
    const col = new THREE.Color();
    for (const [type, count] of counts) {
      // index clamp is 13: wall types 1..14 map to atlas slots 0..13
      const tex = mkTex(texCanvas(gTextures[TEX_WALL_BASE + Math.max(0, Math.min(13, type - 1))]));
      const isLava = type === WALL_LAVA;
      const mat = isLava
        ? new THREE.MeshBasicMaterial({ map: tex })   // glowing, unlit
        : new THREE.MeshLambertMaterial({ map: tex });
      if (isLava) { this.lavaTex = tex; this.lavaMat = mat as THREE.MeshBasicMaterial; }
      const im = new THREE.InstancedMesh(box, mat, count);
      let i = 0;
      for (let y = 0; y < MAP_H; y++)
        for (let x = 0; x < MAP_W; x++) {
          if (WALL_MAP[y][x] !== type) continue;
          mat4.makeTranslation(x + 0.5, 0.5, y + 0.5);
          im.setMatrixAt(i, mat4);
          // per-cell brightness variation (same hash as the raycaster)
          const v = 1 + (hash(x, y, 41) - 0.5) * 0.12;
          col.setRGB(v, v, v);
          im.setColorAt(i, col);
          i++;
        }
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.castShadow = true;
      im.receiveShadow = true;
      im.frustumCulled = false;
      this.scene.add(im);
    }
    this.buildFloor();
  }

  // Bake the whole floor into one texture: per-cell grass tint + dirt/gravel
  // patches + wall-contact shadow edges (same recipe as the raycaster floor).
  private buildFloor() {
    const CELL = 64; // px per map cell -> 2048x2048 (power of two, mipmaps OK)
    const cv = document.createElement('canvas');
    cv.width = MAP_W * CELL; cv.height = MAP_H * CELL;
    const ctx = cv.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    const grass = texCanvas(gTextures[TEX_FLOOR_BASE]);
    const wallAt = (x: number, y: number) =>
      x < 0 || x >= MAP_W || y < 0 || y >= MAP_H ? true : WALL_MAP[y][x] > 0;
    const aoDepth = CELL / 2.6; // shadow reaches this far into the cell
    const edge = (x0: number, y0: number, x1: number, y1: number,
                  rx: number, ry: number, rw: number, rh: number) => {
      const g = ctx.createLinearGradient(x0, y0, x1, y1);
      g.addColorStop(0, 'rgba(0,0,0,0.34)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(rx, ry, rw, rh);
    };
    for (let cy = 0; cy < MAP_H; cy++) {
      for (let cx = 0; cx < MAP_W; cx++) {
        const px = cx * CELL, py = cy * CELL;
        ctx.drawImage(grass, 0, 0, TEX_SIZE, TEX_SIZE, px, py, CELL, CELL);
        // terrain patch: dirt or gravel island, otherwise plain grass
        const h = hash(cx, cy, 77);
        if (h < 0.10) { ctx.fillStyle = 'rgba(122,92,55,0.50)'; ctx.fillRect(px, py, CELL, CELL); }
        else if (h < 0.16) { ctx.fillStyle = 'rgba(140,140,133,0.42)'; ctx.fillRect(px, py, CELL, CELL); }
        // per-cell brightness variation so large lawns don't read as one slab
        const tv = 0.90 + hash(cx, cy, 78) * 0.20;
        if (tv < 1) {
          ctx.fillStyle = 'rgba(10,14,8,' + ((1 - tv) * 0.9).toFixed(3) + ')';
          ctx.fillRect(px, py, CELL, CELL);
        } else {
          ctx.fillStyle = 'rgba(255,252,238,' + ((tv - 1) * 0.8).toFixed(3) + ')';
          ctx.fillRect(px, py, CELL, CELL);
        }
        // wall-contact shadow edges (linear ramps, 34% dark at the wall)
        if (wallAt(cx - 1, cy)) edge(px, py, px + aoDepth, py, px, py, aoDepth, CELL);
        if (wallAt(cx + 1, cy)) edge(px + CELL, py, px + CELL - aoDepth, py, px + CELL - aoDepth, py, aoDepth, CELL);
        if (wallAt(cx, cy - 1)) edge(px, py, px, py + aoDepth, px, py, CELL, aoDepth);
        if (wallAt(cx, cy + 1)) edge(px, py + CELL, px, py + CELL - aoDepth, px, py + CELL - aoDepth, CELL, aoDepth);
      }
    }
    // Multi-octave grain: two tiled noise passes (fine + coarse) keep large
    // lawns from reading as flat slabs once the floor is viewed up close.
    const grainCv = (size: number, seed: number): HTMLCanvasElement => {
      const n = document.createElement('canvas');
      n.width = n.height = size;
      const nctx = n.getContext('2d')!;
      const nimg = nctx.createImageData(size, size);
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const v = 128 + (hash(x, y, seed) - 0.5) * 90;
          const i = (y * size + x) * 4;
          nimg.data[i] = nimg.data[i + 1] = nimg.data[i + 2] = v;
          nimg.data[i + 3] = 255;
        }
      nctx.putImageData(nimg, 0, 0);
      return n;
    };
    const fine = grainCv(256, 91), coarse = grainCv(128, 92);
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = 0.16;
    for (let y = 0; y < MAP_H * CELL; y += 256)
      for (let x = 0; x < MAP_W * CELL; x += 256) ctx.drawImage(fine, x, y);
    ctx.globalAlpha = 0.12;
    for (let y = 0; y < MAP_H * CELL; y += 512)
      for (let x = 0; x < MAP_W * CELL; x += 512) ctx.drawImage(coarse, x, y, 512, 512);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    // flipY = true (default): canvas row 0 (map north) lands at v=1, which the
    // -90 deg X rotation points at -z -> the z=0 (north) edge of the plane
    const ftex = mkTex(cv, true);
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(MAP_W, MAP_H),
      new THREE.MeshLambertMaterial({ map: ftex }));
    floor.rotation.x = -PI / 2;
    floor.position.set(MAP_W / 2, 0, MAP_H / 2);
    floor.receiveShadow = true;
    this.scene.add(floor);
  }

  // ---- dynamic sprite pools -------------------------------------------------
  private buildPools(enemyCount: number, pickupCount: number, remoteCount: number) {
    // enemy walk textures per type (8 types x 2 frames)
    for (let t = 0; t < 8; t++) {
      this.enemyTex[t] = [mkTex(texCanvas(gTextures[TEX_ENEMY_BASE + t * 2])),
                          mkTex(texCanvas(gTextures[TEX_ENEMY_BASE + t * 2 + 1]))];
    }
    for (let i = 0; i < 3; i++) this.projTex.push(mkTex(texCanvas(gTextures[TEX_PROJ_BASE + i])));
    for (let i = 0; i < 9; i++) this.pickupTex.push(mkTex(texCanvas(gTextures[TEX_PICKUP_BASE + i])));
    for (let i = 0; i < 2; i++) this.playerTex.push(mkTex(texCanvas(gTextures[TEX_PLAYER_BASE + i])));

    const mk = (): THREE.Sprite => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({
        transparent: true, alphaTest: 0.35,
      }));
      s.visible = false;
      this.scene.add(s);
      return s;
    };
    for (let i = 0; i < enemyCount; i++) {
      const s = mk();
      this.enemySprites.push(s);
      this.enemyMats.push(s.material as THREE.SpriteMaterial);
    }
    for (let i = 0; i < 50; i++) this.projSprites.push(mk());
    for (let i = 0; i < pickupCount; i++) this.pickupSprites.push(mk());
    for (let i = 0; i < remoteCount; i++) this.remoteSprites.push(mk());

    // health bars: tiny canvases above damaged enemies / remote players
    const mkBar = (): HpBar => {
      const cv = document.createElement('canvas');
      cv.width = 64; cv.height = 8;
      const tex = mkTex(cv);
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
      sprite.visible = false;
      this.scene.add(sprite);
      return { sprite, cv, tex, last: -1 };
    };
    for (let i = 0; i < enemyCount + remoteCount; i++) this.hpBars.push(mkBar());

    // ground shadows: soft dark discs under everything standing on the floor
    const shCv = document.createElement('canvas');
    shCv.width = shCv.height = 64;
    const shCtx = shCv.getContext('2d')!;
    const grad = shCtx.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(0,0,0,0.42)');
    grad.addColorStop(0.7, 'rgba(0,0,0,0.22)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    shCtx.fillStyle = grad;
    shCtx.fillRect(0, 0, 64, 64);
    const shTex = mkTex(shCv);
    shTex.magFilter = THREE.LinearFilter; // soft shadow, not chunky
    this.shadowMat = new THREE.MeshBasicMaterial({
      map: shTex, transparent: true, depthWrite: false,
    });
    const shGeo = new THREE.PlaneGeometry(1, 1);
    for (let i = 0; i < enemyCount + pickupCount + remoteCount; i++) {
      const m = new THREE.Mesh(shGeo, this.shadowMat);
      m.rotation.x = -PI / 2;
      m.position.y = 0.02;
      m.visible = false;
      this.scene.add(m);
      this.shadows.push(m);
    }

    // particles: one THREE.Points cloud (blood, sparks, smoke)
    this.pointPos = new Float32Array(this.MAX_PARTICLES * 3);
    this.pointCol = new Float32Array(this.MAX_PARTICLES * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pointPos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.pointCol, 3));
    this.points = new THREE.Points(geo, new THREE.PointsMaterial({
      size: 0.09, vertexColors: true, sizeAttenuation: true,
      transparent: true, opacity: 0.95, depthWrite: false,
    }));
    this.points.frustumCulled = false;
    this.scene.add(this.points);
  }

  // Health bar canvas redraw (only when the fill width actually changes)
  private drawBar(bar: HpBar, frac: number) {
    const q = Math.max(2, Math.round(frac * 64));
    if (q === bar.last) return;
    bar.last = q;
    const ctx = bar.cv.getContext('2d')!;
    ctx.clearRect(0, 0, 64, 8);
    ctx.fillStyle = '#101010';
    ctx.fillRect(0, 0, 64, 8);
    ctx.fillStyle = frac > 0.5 ? '#50e050' : frac > 0.25 ? '#40d0e0' : '#f03030';
    ctx.fillRect(0, 0, q, 8);
    bar.tex.needsUpdate = true;
  }

  // ---- per-frame update ------------------------------------------------------
  // Map (x, y) -> three (x, up, y): the y-down map lands directly on the XZ
  // plane (no mirror). Game angle 0 = +x (east), 90 deg = map +y (south) = +z,
  // so screen-right (the old raycaster's plane vector (-sin a, cos a)) maps to
  // the camera's +X only with a NEGATED yaw: rotation.y = -angle - 90 deg.
  render(p: Player, enemies: Enemy[], projectiles: Projectile[], pickups: Pickup[],
         particles: Particle[], time: number, remotes: RemoteSprite[]) {
    this.camera.position.set(p.x, EYE, p.y);
    this.camera.rotation.y = -p.angle * PI / 180 - PI / 2;
    // pitch is a screen-pixel horizon shift; convert to a look angle
    this.camera.rotation.x = Math.atan(p.pitch * 0.0025367);

    let shI = 0; // ground-shadow pool cursor (enemies, then pickups, then remotes)

    // enemies: floor-anchored billboards, walk frames, flashes, death squash
    for (let i = 0; i < enemies.length && i < this.enemySprites.length; i++) {
      const e = enemies[i];
      const s = this.enemySprites[i];
      const mat = this.enemyMats[i];
      const bar = this.hpBars[i];
      bar.sprite.visible = false;
      const dead = e.state === ENTITY_DEAD;
      s.visible = !dead;
      if (dead) continue;
      const scale = ENEMY_SCALE[e.type] ?? 0.75;
      const frame = (e.state === ENTITY_WALKING && (Math.floor(e.animPhase) & 1)) ? 1 : 0;
      mat.map = this.enemyTex[e.type][frame];
      const dying = e.state === ENTITY_DYING;
      const h = dying ? scale * 0.45 : scale;   // death squash, floor-anchored
      s.position.set(e.x, h / 2, e.y);
      s.scale.set(scale, h, 1);
      // tint: white hit-flash / orange attack telegraph / red death fade
      let cr = 1, cg = 1, cb = 1;
      if (e.hitFlash > 0) {
        const f = Math.min(1, e.hitFlash * 5);
        cr = cg = cb = 1 + f;
      }
      if (e.windupTimer > 0) {
        const f = 0.25 + 0.2 * Math.sin(time * 22);
        cr *= 1 + f; cg *= 1 - f * 0.5; cb *= 1 - f * 0.7;
      }
      if (dying) { cr = 1.4; cg = 0.5; cb = 0.5; mat.opacity = 0.75; }
      else mat.opacity = 1;
      mat.color.setRGB(cr, cg, cb);
      // health bar above wounded enemies
      const frac = e.health < e.maxHealth ? Math.max(0, e.health / e.maxHealth) : -1;
      if (frac >= 0 && !dying) {
        this.drawBar(bar, frac);
        bar.sprite.visible = true;
        bar.sprite.position.set(e.x, scale + 0.10, e.y);
        const bw = Math.max(0.30, scale * 0.7);
        bar.sprite.scale.set(bw, 0.075, 1);
      }
      // ground shadow
      if (!dying) {
        const sh = this.shadows[shI++];
        sh.visible = true;
        const r = scale * 0.62;
        sh.position.set(e.x, 0.02, e.y);
        sh.scale.set(r, r, 1);
      }
    }

    // projectiles: small glowing billboards hovering just above the floor
    for (let i = 0; i < projectiles.length && i < this.projSprites.length; i++) {
      const pj = projectiles[i];
      const s = this.projSprites[i];
      if (!pj.active) { s.visible = false; continue; }
      s.visible = true;
      const mat = s.material as THREE.SpriteMaterial;
      mat.map = this.projTex[Math.min(2, pj.type)];
      s.position.set(pj.x, 0.50, pj.y);
      s.scale.set(0.16, 0.16, 1);
    }

    // pickups: bobbing billboards + ground shadows
    for (let i = 0; i < pickups.length && i < this.pickupSprites.length; i++) {
      const pk = pickups[i];
      const s = this.pickupSprites[i];
      if (!pk.active) { s.visible = false; continue; }
      s.visible = true;
      const mat = s.material as THREE.SpriteMaterial;
      mat.map = this.pickupTex[Math.max(0, Math.min(8, pk.type - 1))];
      const bob = Math.sin(pk.bobPhase) * 0.05;
      s.position.set(pk.x, 0.16 + bob, pk.y);
      s.scale.set(0.32, 0.32, 1);
      const sh = this.shadows[shI++];
      sh.visible = true;
      sh.position.set(pk.x, 0.02, pk.y);
      sh.scale.set(0.24, 0.24, 1);
    }

    // remote players: interpolated billboards + health bars + shadows
    for (let i = 0; i < remotes.length && i < this.remoteSprites.length; i++) {
      const r = remotes[i];
      const s = this.remoteSprites[i];
      const mat = s.material as THREE.SpriteMaterial;
      s.visible = true;
      mat.map = this.playerTex[Math.min(1, r.frame)];
      s.position.set(r.x, 0.39, r.y);
      s.scale.set(0.78, 0.78, 1);
      const bar = this.hpBars[this.enemySprites.length + i];
      const frac = r.hp < 100 ? Math.max(0, r.hp / 100) : -1;
      if (frac >= 0) {
        this.drawBar(bar, frac);
        bar.sprite.visible = true;
        bar.sprite.position.set(r.x, 0.88, r.y);
        bar.sprite.scale.set(0.55, 0.075, 1);
      } else bar.sprite.visible = false;
      const sh = this.shadows[shI++];
      sh.visible = true;
      sh.position.set(r.x, 0.02, r.y);
      sh.scale.set(0.48, 0.48, 1);
    }
    // hide whatever shadow pool slots this frame did not use
    for (; shI < this.shadows.length; shI++) this.shadows[shI].visible = false;

    // particles: one Points cloud, colours fade with lifetime
    const n = Math.min(particles.length, this.MAX_PARTICLES);
    for (let i = 0; i < n; i++) {
      const pa = particles[i];
      const fade = Math.min(1, pa.life / 0.35);
      this.pointPos[i * 3] = pa.x;
      this.pointPos[i * 3 + 1] = pa.z;
      this.pointPos[i * 3 + 2] = pa.y;
      this.pointCol[i * 3] = (pa.r / 255) * fade;
      this.pointCol[i * 3 + 1] = (pa.g / 255) * fade;
      this.pointCol[i * 3 + 2] = (pa.b / 255) * fade;
    }
    const geo = this.points.geometry;
    geo.setDrawRange(0, n);
    (geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (geo.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;

    // animated atmosphere: scrolling lava + pulsing glow, drifting clouds
    if (this.lavaTex) {
      this.lavaTex.offset.y = (time * 0.0625) % 1;   // 8 px/s over a 128 px tile
      if (this.lavaMat) {
        const glow = 1 + 0.10 * Math.sin(time * 3);
        this.lavaMat.color.setRGB(glow, glow * 0.98, glow * 0.95);
      }
    }
    this.cloudTex1.offset.x = (-time * 0.0035) % 1;
    this.cloudTex2.offset.x = (time * 0.006) % 1;

    // muzzle flash light rides with the camera
    const wt = p.weaponTimer;
    this.muzzle.intensity = wt > 0.08 ? Math.min(1, (wt - 0.08) / 0.07) * 14 : 0;
    this.muzzle.position.copy(this.camera.position);

    this.renderer.render(this.scene, this.camera);
  }
}
