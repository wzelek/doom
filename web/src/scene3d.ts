// Three.js world renderer — the "realistic" layer of Doomcraft.
//
// Real-time PBR scene: MeshStandardMaterial walls with per-type roughness /
// metalness, image-based ambient lighting generated from the sky itself (PMREM
// equirect -> scene.environment), warm sun with baked soft PCF shadows, linear
// distance fog into the horizon haze, ACES filmic tone mapping and anisotropic
// filtering. Vegetation (trees, pines, bushes, rocks, flowers) is real
// low-poly geometry — flat-shaded icosahedron canopies, cone pines, cylinder
// trunks — instanced in batches, NOT flat cubes. Enemies / players /
// pickups stay chunky billboard pixel-art on top of the realistic world.
// Renders at 2x the HUD resolution (1024x768) with MSAA.

import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import {
  RENDER_W, RENDER_H, TEX_SIZE, PI,
  WALL_STONE, WALL_BRICK, WALL_METAL, WALL_WOOD, WALL_CONCRETE, WALL_GRATE,
  WALL_DOOR, WALL_CORNER_OUT, WALL_CORNER_IN, WALL_TALL, WALL_LAVA,
  WALL_CRATE, WALL_BLOCK, WALL_BARRICADE, WALL_HEDGE,
  TEX_WALL_BASE, TEX_ENEMY_BASE, TEX_PICKUP_BASE,
  TEX_PROJ_BASE, TEX_FLOOR_BASE, TEX_PLAYER_BASE,
  ENEMY_SCALE, ENTITY_DYING, ENTITY_DEAD, ENTITY_WALKING, MAP_W, MAP_H,
  NUM_SPRITE_TYPES, DAY_LENGTH,
} from './types.js';
import type { Player } from './player.js';
import { Enemy, Projectile, Pickup, Particle } from './entities.js';
import { WALL_MAP, PROPS } from './map.js';
import { gTextures } from './textures.js';
import { settings, QUALITY_LOW, QUALITY_MED } from './settings.js';
import { loadPhotorealAssets } from './assets.js';
import type { PhotoAssets, PhotoTexSet } from './assets.js';

// Sky / fog palette
const SKY_TOP = [64, 122, 224], SKY_MID = [126, 178, 240];
const SKY_HORIZON = [186, 218, 248], HAZE = [216, 232, 250], CLOUD = [248, 250, 254];
// storm fog tint (0-1 space, lerped in by the weather block)
const STORM_GRAY = new THREE.Color(0.36, 0.40, 0.46);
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
    if (y < H / 2) {           // zenith -> horizon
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
  // Sun: warm glow + bright disc (u runs backwards on the sphere seam, so
  // canvas u = 0.5 - az/360 keeps the sun at its world azimuth)
  const sx = (0.5 - SUN_AZ / 360) * W, sy = SUN_T * (H / 2);
  ctx.save();
  ctx.translate(sx, sy);
  ctx.scale(1, 2.2);            // stretch the glow vertically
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

// Wall material character: [roughness, metalness] per wall type (defaults 0.92/0.02)
const WALL_PBR: Record<number, [number, number]> = {
  [WALL_METAL]: [0.42, 0.62],
  [WALL_GRATE]: [0.5, 0.68],
  [WALL_CRATE]: [0.88, 0.0],
};

// Photoreal material assignment per wall type: [texture set, uv repeat, tint]
// (lava keeps its animated procedural shader; every solid type gets a CC0
// PBR set with normal + roughness maps once assets finish loading).
const WALL_PHOTO: Record<number, [string, number, number]> = {
  [WALL_STONE]: ['PavingStones070', 2, 0xd8d4cc],
  [WALL_BRICK]: ['Bricks105', 2, 0xffffff],
  [WALL_METAL]: ['Metal046B', 2, 0xb9c2ce],
  [WALL_WOOD]: ['WoodFloor051', 2, 0xffffff],
  [WALL_CONCRETE]: ['PavingStones070', 2, 0xe8dfc8],
  [WALL_GRATE]: ['Metal046B', 3, 0x8f96a2],
  [WALL_DOOR]: ['WoodFloor051', 1, 0xd4b384],
  [WALL_CORNER_OUT]: ['PavingStones070', 2, 0xbcb8b0],
  [WALL_CORNER_IN]: ['PavingStones070', 2, 0x9fb083],
  [WALL_TALL]: ['WoodFloor051', 2, 0x9c744c],
  [WALL_CRATE]: ['WoodFloor051', 2, 0xdcc49a],
  [WALL_BLOCK]: ['PavingStones070', 2, 0xcfd4dc],
  [WALL_BARRICADE]: ['WoodFloor051', 2, 0xc4a678],
  [WALL_HEDGE]: ['Grass005', 2, 0x8fb87a],
};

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
  private maxAniso: number;
  private lavaTex: THREE.CanvasTexture | null = null;
  private lavaMat: THREE.MeshBasicMaterial | null = null;
  private lavaLights: THREE.PointLight[] = [];
  private cloudTex1: THREE.CanvasTexture;
  private cloudTex2: THREE.CanvasTexture;
  private cloudMeshes: THREE.Mesh[] = [];
  // Photoreal upgrade: materials built before assets load are patched in place
  private wallMats: { mat: THREE.MeshStandardMaterial; type: number }[] = [];
  private vegMats: { mat: THREE.MeshStandardMaterial; set: string; repeat: number;
                     normalScale: number }[] = [];
  private floorMat: THREE.MeshStandardMaterial | null = null;
  private photoTexCache = new Map<string, THREE.Texture>();
  private photoreal = false;
  // day/night grading handles (setDayNight tints these per frame)
  private skyMat: THREE.MeshBasicMaterial;
  private cloudMats: THREE.MeshBasicMaterial[] = [];
  private composer!: EffectComposer;
  private bloom!: UnrealBloomPass;
  private quality = 2;
  private sun: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;
  private muzzle: THREE.PointLight;
  // Weather (P2 #12): rain streaks around the camera + storm grading +
  // lightning. `wet` fades 0..1 toward the target so rain never pops in.
  private weather = 0;
  private wet = 0;
  private rainPts: THREE.Points | null = null;
  private rainPos!: Float32Array;
  private rainSpd!: Float32Array;
  private readonly RAIN_N = 2600;
  private readonly RAIN_BOX = 36;   // horizontal wrap box around the camera
  private readonly RAIN_H = 18;     // vertical wrap height
  private flashT = 0;
  private nextFlashT = 10;
  private lastRenderT = -1;
  onThunder: (() => void) | null = null; // game wires the delayed boom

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
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());

    // linear fog towards the horizon haze (depth cue across the 64x64 world)
    this.scene.fog = new THREE.Fog(
      new THREE.Color(SKY_HORIZON[0] / 255, SKY_HORIZON[1] / 255, SKY_HORIZON[2] / 255),
      12, 52);

    // vertical FOV matching the horizontal setting at 4:3
    const vFov = 2 * Math.atan(Math.tan((settings.fov / 2) * PI / 180) * (RENDER_H / RENDER_W)) * 180 / PI;
    this.camera = new THREE.PerspectiveCamera(vFov, RENDER_W / RENDER_H, 0.05, 700);
    this.camera.rotation.order = 'YXZ';

    // sky dome (equirect canvas on a back-side sphere)
    const skyCv = genSkyCanvas();
    const skyTex = new THREE.CanvasTexture(skyCv);
    skyTex.colorSpace = THREE.SRGBColorSpace;
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(500, 48, 32),
      new THREE.MeshBasicMaterial({
        map: skyTex, side: THREE.BackSide, fog: false, depthWrite: false,
      }));
    sky.frustumCulled = false;
    sky.renderOrder = -3;
    this.scene.add(sky);
    this.skyMat = sky.material as THREE.MeshBasicMaterial;

    // Image-based ambient light: bake the sky itself into a PMREM environment
    // map, so every PBR surface picks up sky-blue from above and haze from the
    // horizon — the cheap trick that makes the world read "real" instead of
    // flat-lit. The sun disc in the sky also feeds a soft directional kick.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    pmrem.compileEquirectangularShader();
    const envSrc = new THREE.CanvasTexture(skyCv);
    envSrc.mapping = THREE.EquirectangularReflectionMapping;
    envSrc.colorSpace = THREE.SRGBColorSpace;
    this.scene.environment = pmrem.fromEquirectangular(envSrc).texture;
    this.scene.environmentIntensity = 0.55;
    envSrc.dispose();
    pmrem.dispose();

    // lights: soft sky/ground fill + warm sun (az 42 deg, elev ~63 deg,
    // matching the sun painted into the sky dome)
    this.hemi = new THREE.HemisphereLight(0xcfe4fa, 0x697a58, 0.38);
    this.scene.add(this.hemi);
    const sun = new THREE.DirectionalLight(0xffeAC9, 2.7);
    this.sun = sun;
    sun.position.set(32 + 33.7, 89.1, 32 + 30.4);
    sun.target.position.set(32, 0, 32);
    sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096);
    const sc = sun.shadow.camera; // ortho box covering the whole 64x64 level
    sc.left = -48; sc.right = 48; sc.top = 48; sc.bottom = -48;
    sc.near = 30; sc.far = 220;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.05;
    this.scene.add(sun, sun.target);

    // two drifting cloud bands (open cylinders around the scene, inside the dome)
    const cloudCv = genCloudCanvas();
    this.cloudTex1 = this.mkTex(cloudCv, false, true);
    this.cloudTex2 = this.mkTex(cloudCv, false, true);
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
      this.cloudMeshes.push(m);
      this.cloudMats.push(m.material as THREE.MeshBasicMaterial);
    };
    band(this.cloudTex1, 250, 35, 360, 0.85, -2);
    band(this.cloudTex2, 235, 50, 330, 0.5, -1);

    this.buildWorld();
    this.buildVegetation();
    this.buildWeather();

    // muzzle flash light (parked at the camera each frame)
    this.muzzle = new THREE.PointLight(0xffd890, 0, 9, 1.6);
    this.scene.add(this.muzzle);

    // Post-processing (P2 #11): subtle bloom on the brightest pixels — sun
    // disc, lava, plasma, muzzle flash — for the pmndrs-journey glow. Half
    // the internal resolution keeps the multi-pass cost sane; MSAA survives
    // through a multisampled composer target. OutputPass applies the filmic
    // tone mapping + sRGB conversion the direct path used to do.
    const rt = new THREE.WebGLRenderTarget(RENDER_W * 2, RENDER_H * 2, { samples: 4 });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(
      new THREE.Vector2(RENDER_W, RENDER_H), 0.35, 0.5, 0.95);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.applyQuality(settings.quality);
    this.buildPools(enemyCount, pickupCount, remoteCount);
    // Swap the procedural sky/terrain/walls to the embedded CC0 HDRI + PBR
    // sets asynchronously; until (or unless) it resolves the procedural
    // scene renders unchanged (also the lite build's fallback path).
    void this.loadPhotoreal();
  }

  // ---- photoreal asset upgrade ------------------------------------------------

  private async loadPhotoreal() {
    let assets: PhotoAssets;
    try {
      assets = await loadPhotorealAssets(this.maxAniso);
    } catch {
      return; // lite build / decode failure: keep procedural look
    }
    if (!this.renderer) return;
    const { hdr, materials } = assets;

    // Sky dome: replace the canvas sky with the HDRI equirect map, tinted by
    // the same day/night cycle; procedural cloud bands are hidden (HDRI has
    // real clouds). Environment lighting is baked from the same HDRI.
    const skyHdr = hdr.clone();
    skyHdr.flipY = true; // DataTexture row 0 (zenith) -> sphere UV top
    skyHdr.needsUpdate = true;
    this.skyMat.map = skyHdr;
    this.skyMat.color.setRGB(1, 1, 1);
    this.skyMat.needsUpdate = true;
    for (const m of this.cloudMeshes) m.visible = false;
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const env = pmrem.fromEquirectangular(hdr).texture;
      this.scene.environment = env;
      pmrem.dispose();
    } catch { /* keep procedural environment */ }

    // Sun direction derived from the HDRI brightest elevation/azimuth
    // (x≈+0.365, y≈+0.93, z≈+0.034) so cast shadows agree with the sky.
    this.sun.position.set(MAP_W / 2 + 36.5, 93, MAP_H / 2 + 3.4);
    this.renderer.shadowMap.needsUpdate = true;

    // Walls: swap per-type materials onto their matching CC0 PBR set
    for (const { mat, type } of this.wallMats) {
      const def = WALL_PHOTO[type];
      if (!def) continue;
      const set = materials[def[0]];
      if (!set) continue;
      [mat.map, mat.normalMap, mat.roughnessMap] = this.photoSet(set, def[0], def[1]);
      mat.normalScale.set(0.85, 0.85);
      mat.color.setHex(def[2]);
      mat.roughness = 1; // roughnessMap carries the values
      mat.metalness = type === WALL_METAL || type === WALL_GRATE
        ? 0.62 : (WALL_PBR[type]?.[1] ?? 0.02);
      mat.needsUpdate = true;
    }

    // Vegetation: bark / leaf / rock PBR sets on the instanced trees & rocks
    for (const { mat, set, repeat, normalScale } of this.vegMats) {
      const ts = materials[set];
      if (!ts) continue;
      const [map, nrm, rgh] = this.photoSet(ts, set, repeat);
      mat.map = map;
      mat.normalMap = nrm;
      mat.roughnessMap = rgh;
      mat.normalScale.set(normalScale, normalScale);
      mat.roughness = 1;
      mat.needsUpdate = true;
    }

    // Ground: repaint the baked terrain canvas with real grass tiling under
    // the existing patches / wall-contact AO, plus normal + roughness maps.
    const grass = materials.Grass005;
    if (grass && this.floorMat) {
      const cv = this.paintFloorCanvas(assets.grassImage);
      const ftex = this.photoCanvasTex(cv, 8);
      ftex.repeat.set(1, 1);
      const [nrm, rgh] = this.photoPair(grass, 'Grass005', 16, false);
      this.floorMat.map = ftex;
      this.floorMat.normalMap = nrm;
      this.floorMat.roughnessMap = rgh;
      this.floorMat.normalScale.set(0.7, 0.7);
      this.floorMat.roughness = 1;
      this.floorMat.needsUpdate = true;
    }

    this.photoreal = true;
  }

  private photoTex(base: THREE.Texture, key: string, repeat: number,
                    srgb: boolean): THREE.Texture {
    const cacheKey = key + ':' + repeat + ':' + (srgb ? 'c' : 'x');
    let t = this.photoTexCache.get(cacheKey);
    if (!t) {
      t = base.clone();
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(repeat, repeat);
      t.anisotropy = Math.min(8, this.maxAniso);
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.needsUpdate = true;
      this.photoTexCache.set(cacheKey, t);
    }
    return t;
  }

  private photoSet(set: PhotoTexSet, key: string, repeat: number):
      [THREE.Texture, THREE.Texture, THREE.Texture] {
    return [
      this.photoTex(set.color, key + ':color', repeat, true),
      this.photoTex(set.normal, key + ':normal', repeat, false),
      this.photoTex(set.rough, key + ':rough', repeat, false),
    ];
  }

  private photoPair(set: PhotoTexSet, key: string, repeat: number, srgb: boolean):
      [THREE.Texture, THREE.Texture] {
    return [
      this.photoTex(set.normal, key + ':normal', repeat, srgb),
      this.photoTex(set.rough, key + ':rough', repeat, false),
    ];
  }

  private photoCanvasTex(cv: HTMLCanvasElement, aniso: number): THREE.CanvasTexture {
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = Math.min(aniso, this.maxAniso);
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true;
    return t;
  }

  // Horizontal FOV (degrees) -> vertical camera FOV for the current aspect.
  setFov(hFovDeg: number) {
    const vFov = 2 * Math.atan(
      Math.tan((hFovDeg / 2) * PI / 180) * (RENDER_H / RENDER_W)) * 180 / PI;
    if (this.camera) {
      this.camera.fov = vFov;
      this.camera.updateProjectionMatrix();
    }
  }

  // Quality presets: LOW drops the post chain and halves shadow resolution for
  // low-end phones; MED keeps bloom with a 2048 shadow map; HIGH is the full
  // bloom + 4096 baked soft shadows (the shipped look).
  applyQuality(q: number) {
    this.quality = q;
    const shadowSize = q === QUALITY_LOW ? 1024 : q === QUALITY_MED ? 2048 : 4096;
    if (this.sun && this.sun.shadow.mapSize.x !== shadowSize) {
      this.sun.shadow.mapSize.set(shadowSize, shadowSize);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
      this.sun.shadow.needsUpdate = true;
      this.renderer.shadowMap.needsUpdate = true;
    }
    if (this.bloom) {
      this.bloom.enabled = q !== QUALITY_LOW;
      this.bloom.strength = q === QUALITY_MED ? 0.22 : 0.35;
    }
  }

  // Chunky sampling: nearest mag; optional trilinear min + mipmaps (floor only)
  private mkTex(cv: HTMLCanvasElement, mips = false, repeat = false, aniso = 0): THREE.CanvasTexture {
    const t = new THREE.CanvasTexture(cv);
    t.magFilter = THREE.NearestFilter;
    t.colorSpace = THREE.SRGBColorSpace;
    if (mips) { t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; }
    else { t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; }
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if (aniso > 0) t.anisotropy = Math.min(aniso, this.maxAniso);
    return t;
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
      // wall types 1..15 map to atlas slots 0..14 (14 = hedge)
      const tex = this.mkTex(texCanvas(gTextures[TEX_WALL_BASE + Math.max(0, Math.min(14, type - 1))]),
        false, type === WALL_LAVA, 4);
      const isLava = type === WALL_LAVA;
      // PBR: every solid surface is a standard material; metal/grate get a
      // metallic sheen, stone/brick/wood stay rough. Lava glows unlit.
      const pbr = WALL_PBR[type] ?? [0.92, 0.02];
      const mat = isLava
        ? new THREE.MeshBasicMaterial({ map: tex })
        : new THREE.MeshStandardMaterial({
            map: tex, roughness: pbr[0], metalness: pbr[1],
          });
      if (isLava) { this.lavaTex = tex; this.lavaMat = mat as THREE.MeshBasicMaterial; }
      else this.wallMats.push({ mat: mat as THREE.MeshStandardMaterial, type });
      const im = new THREE.InstancedMesh(box, mat, count);
      let i = 0;
      for (let y = 0; y < MAP_H; y++)
        for (let x = 0; x < MAP_W; x++) {
          if (WALL_MAP[y][x] !== type) continue;
          mat4.makeTranslation(x + 0.5, 0.5, y + 0.5);
          im.setMatrixAt(i, mat4);
          // per-cell brightness variation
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
    this.buildLavaLights();
  }

  // Warm flickering glow over the two biggest lava pools
  // Rain: one Points cloud of streaks wrapping around the camera; opacity and
  // the storm grading fade with `wet` (see the weather block in render()).
  private buildWeather() {
    const g = new THREE.BufferGeometry();
    this.rainPos = new Float32Array(this.RAIN_N * 3);
    this.rainSpd = new Float32Array(this.RAIN_N);
    for (let i = 0; i < this.RAIN_N; i++) {
      this.rainPos[i * 3] = (Math.random() - 0.5) * this.RAIN_BOX;
      this.rainPos[i * 3 + 1] = Math.random() * this.RAIN_H - this.RAIN_H / 2;
      this.rainPos[i * 3 + 2] = (Math.random() - 0.5) * this.RAIN_BOX;
      this.rainSpd[i] = 12 + Math.random() * 6;   // fast = reads as rain
    }
    g.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3));
    // screen-aligned vertical streak texture: plain round points read as
    // stars/snow even while falling, a 2px-wide gradient line reads as rain
    // square canvas (point quads are square) with a thin vertical line
    const cv = document.createElement('canvas');
    cv.width = 24; cv.height = 24;
    const c2 = cv.getContext('2d')!;
    const gr = c2.createLinearGradient(0, 0, 0, 24);
    gr.addColorStop(0, 'rgba(180,205,230,0)');
    gr.addColorStop(0.45, 'rgba(205,225,245,0.95)');
    gr.addColorStop(1, 'rgba(180,205,230,0)');
    c2.fillStyle = gr;
    c2.fillRect(11, 0, 2, 24);
    const m = new THREE.PointsMaterial({
      map: new THREE.CanvasTexture(cv), size: 0.16, transparent: true,
      opacity: 0, depthWrite: false, sizeAttenuation: true,
    });
    this.rainPts = new THREE.Points(g, m);
    this.rainPts.frustumCulled = false;
    this.rainPts.visible = false;
    this.scene.add(this.rainPts);
  }

  // 0 = clear, 1 = rain; `instant` snaps the fade (screenshots/tests)
  setWeather(w: number, instant = false) {
    this.weather = w > 0.5 ? 1 : 0;
    if (instant) this.wet = this.weather;
  }

  private buildLavaLights() {
    const spots: [number, number][] = [[46, 19], [43, 8]];
    for (const [x, y] of spots) {
      const l = new THREE.PointLight(0xff5a1e, 9, 13, 2);
      l.position.set(x, 0.7, y);
      this.scene.add(l);
      this.lavaLights.push(l);
    }
  }

  // Bake the whole floor into one texture: per-cell grass tint + dirt/gravel/
  // moss patches + wall-contact shadow edges. 32 px per cell -> 2048x2048.
  private buildFloor() {
    const cv = this.paintFloorCanvas();
    // flipY = true (default): canvas row 0 (map north) lands at v=1, which the
    // -90 deg X rotation points at -z -> the z=0 (north) edge of the plane
    const ftex = this.mkTex(cv, true, false, 8);
    this.floorMat = new THREE.MeshStandardMaterial({
      map: ftex, roughness: 0.96, metalness: 0,
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(MAP_W, MAP_H), this.floorMat);
    floor.rotation.x = -PI / 2;
    floor.position.set(MAP_W / 2, 0, MAP_H / 2);
    floor.receiveShadow = true;
    this.scene.add(floor);
  }

  // Bake the whole floor into one 2048x2048 texture: base grass (procedural
  // pixel tile or, when `baseImg` is supplied, tiled CC0 grass photo) plus
  // per-cell terrain patches, brightness variation and wall-contact shadows.
  private paintFloorCanvas(baseImg?: HTMLImageElement): HTMLCanvasElement {
    const CELL = 32;
    const cv = document.createElement('canvas');
    cv.width = MAP_W * CELL; cv.height = MAP_H * CELL;
    const ctx = cv.getContext('2d')!;
    ctx.imageSmoothingEnabled = !!baseImg;
    if (baseImg) {
      ctx.imageSmoothingQuality = 'high';
      const tile = CELL * 4; // 128px = 4m of terrain per tile
      const imgTile = document.createElement('canvas');
      imgTile.width = imgTile.height = tile;
      const ictx = imgTile.getContext('2d')!;
      ictx.imageSmoothingQuality = 'high';
      ictx.drawImage(baseImg, 0, 0, tile, tile);
      for (let y = 0; y < MAP_H * CELL; y += tile)
        for (let x = 0; x < MAP_W * CELL; x += tile) ctx.drawImage(imgTile, x, y);
    }
    const grass = baseImg ? null : texCanvas(gTextures[TEX_FLOOR_BASE]);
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
        if (grass) ctx.drawImage(grass, 0, 0, TEX_SIZE, TEX_SIZE, px, py, CELL, CELL);
        // terrain patch: dirt / gravel / moss island, otherwise plain grass
        const h = hash(cx, cy, 77);
        if (h < 0.08) { ctx.fillStyle = 'rgba(122,92,55,0.50)'; ctx.fillRect(px, py, CELL, CELL); }
        else if (h < 0.13) { ctx.fillStyle = 'rgba(140,140,133,0.42)'; ctx.fillRect(px, py, CELL, CELL); }
        else if (h < 0.21) { ctx.fillStyle = 'rgba(74,116,48,0.34)'; ctx.fillRect(px, py, CELL, CELL); }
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
    // Multi-octave grain (procedural path only; photo grass already has detail)
    if (!baseImg) {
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
    }
    return cv;
  }

  // ---- vegetation: instanced low-poly trees / pines / bushes / rocks / flowers
  // Real geometry (flat-shaded), NOT grid cubes. Trunks come from map.ts props.
  private buildVegetation() {
    const trees = PROPS.filter(p => p.type === 0 || p.type === 1);
    const broad = trees.filter(p => p.type === 0);
    const pines = trees.filter(p => p.type === 1);
    const bushes = PROPS.filter(p => p.type === 2);
    const rocks = PROPS.filter(p => p.type === 3);
    const flowers = PROPS.filter(p => p.type === 4);

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();

    const instanced = (geo: THREE.BufferGeometry, mat: THREE.Material,
                       count: number, castShadow = true): THREE.InstancedMesh => {
      if (count <= 0) return null as unknown as THREE.InstancedMesh;
      const im = new THREE.InstancedMesh(geo, mat, count);
      im.castShadow = castShadow;
      im.receiveShadow = false;
      im.frustumCulled = false;
      this.scene.add(im);
      return im;
    };

    // PBR vegetation materials: their CC0 maps are attached when the photoreal
    // assets finish loading (the lite build keeps plain tinted surfaces).
    const vegMat = (set: string, repeat: number, normalScale: number,
                    color = 0xffffff, flatShading = false) => {
      const mat = new THREE.MeshStandardMaterial({
        color, roughness: 0.94, metalness: 0, flatShading,
      });
      this.vegMats.push({ mat, set, repeat, normalScale });
      return mat;
    };

    // trunks (shared by broadleaf + pine)
    const trunkMat = vegMat('Bark016', 2, 0.85);
    const trunks = instanced(new THREE.CylinderGeometry(0.09, 0.15, 1.15, 6), trunkMat, trees.length);
    if (trunks) {
      trees.forEach((p, i) => {
        dummy.position.set(p.x, 0.575 * p.s, p.y);
        dummy.rotation.set(0, p.r, 0);
        dummy.scale.set(p.s, p.s, p.s);
        dummy.updateMatrix();
        trunks.setMatrixAt(i, dummy.matrix);
        const v = 0.82 + p.v * 0.34;
        col.setRGB(v, v, v * 0.96);
        trunks.setColorAt(i, col);
      });
      trunks.instanceMatrix.needsUpdate = true;
      if (trunks.instanceColor) trunks.instanceColor.needsUpdate = true;
    }

    // broadleaf canopies: two icosahedron blobs per tree
    const leafMat = vegMat('Moss002', 4, 1.0);
    const canopies = instanced(new THREE.IcosahedronGeometry(0.52, 1), leafMat, broad.length * 2);
    if (canopies) {
      let i = 0;
      for (const p of broad) {
        const side = p.v > 0.5 ? 1 : -1;
        // main crown
        dummy.position.set(p.x, 1.52 * p.s, p.y);
        dummy.rotation.set(p.r * 0.3, p.r, p.r * 0.2);
        dummy.scale.set(p.s, p.s * 0.92, p.s);
        dummy.updateMatrix();
        canopies.setMatrixAt(i, dummy.matrix);
        this.leafColor(col, p.v, 1);
        canopies.setColorAt(i, col);
        i++;
        // side blob
        dummy.position.set(p.x + 0.3 * side * p.s, 1.14 * p.s, p.y - 0.22 * side * p.s);
        dummy.rotation.set(p.r, p.r * 0.7, 0);
        dummy.scale.set(p.s * 0.62, p.s * 0.58, p.s * 0.62);
        dummy.updateMatrix();
        canopies.setMatrixAt(i, dummy.matrix);
        this.leafColor(col, p.v, 0.82);
        canopies.setColorAt(i, col);
        i++;
      }
      canopies.instanceMatrix.needsUpdate = true;
      if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true;
    }

    // pines: two stacked cones
    const pineMat = vegMat('Moss002', 4, 0.9, 0xb0ccbc);
    const cones = instanced(new THREE.ConeGeometry(0.5, 1.25, 7), pineMat, pines.length * 2);
    if (cones) {
      let i = 0;
      for (const p of pines) {
        const shade = 0.78 + p.v * 0.32;
        // lower skirt
        dummy.position.set(p.x, 0.98 * p.s, p.y);
        dummy.rotation.set(0, p.r, 0);
        dummy.scale.set(p.s * 1.12, p.s, p.s * 1.12);
        dummy.updateMatrix();
        cones.setMatrixAt(i, dummy.matrix);
        col.setRGB(0.78 * shade, 0.92 * shade, 0.84 * shade);
        cones.setColorAt(i, col);
        i++;
        // upper spike
        dummy.position.set(p.x, 1.72 * p.s, p.y);
        dummy.rotation.set(0, p.r + 0.4, 0);
        dummy.scale.set(p.s * 0.7, p.s * 0.82, p.s * 0.7);
        dummy.updateMatrix();
        cones.setMatrixAt(i, dummy.matrix);
        col.setRGB(0.82 * shade, 0.96 * shade, 0.88 * shade);
        cones.setColorAt(i, col);
        i++;
      }
      cones.instanceMatrix.needsUpdate = true;
      if (cones.instanceColor) cones.instanceColor.needsUpdate = true;
    }

    // bushes: squashed icosahedron, varied greens
    const bushMat = vegMat('Moss002', 4, 0.9);
    const bushMesh = instanced(new THREE.IcosahedronGeometry(0.34, 1), bushMat, bushes.length);
    if (bushMesh) {
      bushes.forEach((p, i) => {
        dummy.position.set(p.x, 0.2 * p.s, p.y);
        dummy.rotation.set(0, p.r, 0);
        dummy.scale.set(p.s, p.s * 0.72, p.s);
        dummy.updateMatrix();
        bushMesh.setMatrixAt(i, dummy.matrix);
        this.leafColor(col, p.v, 1.08);
        bushMesh.setColorAt(i, col);
      });
      bushMesh.instanceMatrix.needsUpdate = true;
      if (bushMesh.instanceColor) bushMesh.instanceColor.needsUpdate = true;
    }

    // rocks: dodecahedron slabs, grey variation, random yaw
    const rockMat = vegMat('Rock058', 2, 1.0);
    const rockMesh = instanced(new THREE.DodecahedronGeometry(0.3, 1), rockMat, rocks.length);
    if (rockMesh) {
      rocks.forEach((p, i) => {
        dummy.position.set(p.x, 0.14 * p.s, p.y);
        dummy.rotation.set(p.r * 0.25, p.r, p.r * 0.15);
        dummy.scale.set(p.s, p.s * 0.8, p.s);
        dummy.updateMatrix();
        rockMesh.setMatrixAt(i, dummy.matrix);
        const v = 0.82 + p.v * 0.36;
        col.setRGB(v, v * 0.98, v * 0.92);
        rockMesh.setColorAt(i, col);
      });
      rockMesh.instanceMatrix.needsUpdate = true;
      if (rockMesh.instanceColor) rockMesh.instanceColor.needsUpdate = true;
    }

    // flowers: tiny stem cone + colored bloom icosahedron
    const stemMat = new THREE.MeshStandardMaterial({ color: 0x4a7a34, roughness: 0.9, flatShading: true });
    const stems = instanced(new THREE.ConeGeometry(0.055, 0.16, 5), stemMat, flowers.length, false);
    const bloomMat = new THREE.MeshStandardMaterial({ roughness: 0.7, flatShading: true });
    const blooms = instanced(new THREE.IcosahedronGeometry(0.05, 0), bloomMat, flowers.length, false);
    if (stems && blooms) {
      const BLOOM: [number, number, number][] = [
        [0.92, 0.35, 0.30],  // red
        [0.95, 0.82, 0.30],  // yellow
        [0.92, 0.92, 0.95],  // white
        [0.70, 0.45, 0.90],  // violet
      ];
      flowers.forEach((p, i) => {
        dummy.position.set(p.x, 0.08 * p.s, p.y);
        dummy.rotation.set(0, p.r, 0);
        dummy.scale.set(p.s, p.s, p.s);
        dummy.updateMatrix();
        stems.setMatrixAt(i, dummy.matrix);
        dummy.position.set(p.x, 0.17 * p.s, p.y);
        dummy.updateMatrix();
        blooms.setMatrixAt(i, dummy.matrix);
        const c = BLOOM[Math.floor(p.v * BLOOM.length) % BLOOM.length];
        blooms.setColorAt(i, col.setRGB(c[0], c[1], c[2]));
      });
      stems.instanceMatrix.needsUpdate = true;
      blooms.instanceMatrix.needsUpdate = true;
      if (blooms.instanceColor) blooms.instanceColor.needsUpdate = true;
    }
  }

  // Leafy green with per-prop hue jitter (some yellow-green, some deep);
  // near-white tints multiply the CC0 leaf texture instead of replacing it.
  private leafColor(col: THREE.Color, v: number, mul: number) {
    const t = v * 2 - 1; // -1..1
    const s = 0.92 + t * 0.14;
    col.setRGB(
      (s * 0.94 + t * 0.08) * mul,
      (s * 1.04 + t * 0.04) * mul,
      (s * 0.78) * mul,
    );
  }

  // ---- dynamic sprite pools -------------------------------------------------
  private buildPools(enemyCount: number, pickupCount: number, remoteCount: number) {
    // enemy walk textures per type (10 critters x 2 frames)
    for (let t = 0; t < NUM_SPRITE_TYPES; t++) {
      this.enemyTex[t] = [this.mkTex(texCanvas(gTextures[TEX_ENEMY_BASE + t * 2])),
                          this.mkTex(texCanvas(gTextures[TEX_ENEMY_BASE + t * 2 + 1]))];
    }
    for (let i = 0; i < 3; i++) this.projTex.push(this.mkTex(texCanvas(gTextures[TEX_PROJ_BASE + i])));
    for (let i = 0; i < 14; i++) this.pickupTex.push(this.mkTex(texCanvas(gTextures[TEX_PICKUP_BASE + i])));
    for (let i = 0; i < 2; i++) this.playerTex.push(this.mkTex(texCanvas(gTextures[TEX_PLAYER_BASE + i])));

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
      const tex = this.mkTex(cv);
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
    const shTex = this.mkTex(shCv);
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
  // so screen-right maps to the camera's +X with a NEGATED yaw.
  // (Re)match the render buffers + camera aspect to the current internal
  // resolution (phone rotation / resize).
  relayout() {
    this.camera.aspect = RENDER_W / RENDER_H;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(RENDER_W * 2, RENDER_H * 2, false);
    this.composer.setSize(RENDER_W * 2, RENDER_H * 2);
  }

  usingPhotoreal(): boolean {
    return this.photoreal;
  }

  // Day/night grading (P2 #12): cheap per-frame tint of sky dome, clouds, fog,
  // sun and ambient — no sky re-bake, no shadow re-render (the shadow map is
  // baked once, so the light direction stays fixed and shadows stay coherent).
  // phase 0 = noon, 0.5 = midnight; the painted sun disc dims into a moon.
  setDayNight(phase: number) {
    const day = 0.5 + 0.5 * Math.cos(phase * PI * 2);   // 1 noon .. 0 midnight
    // sky dome + cloud bands: white day -> deep blue night
    const r = 0.07 + 0.93 * day, g = 0.09 + 0.91 * day, b = 0.24 + 0.76 * day;
    this.skyMat.color.setRGB(r, g, b);
    for (const m of this.cloudMats) m.color.setRGB(r, g, b);
    // fog: day horizon haze (SKY_HORIZON) -> night blue-black
    const f = this.scene.fog as THREE.Fog;
    f.color.setRGB(
      (SKY_HORIZON[0] / 255) * day + 0.01 * (1 - day),
      (SKY_HORIZON[1] / 255) * day + 0.02 * (1 - day),
      (SKY_HORIZON[2] / 255) * day + 0.06 * (1 - day));
    // sun: warm daylight -> dim cool moonlight (direction fixed: baked shadows)
    this.sun.intensity = 0.04 + 2.66 * day;
    this.sun.color.setRGB(0.55 + 0.45 * day, 0.65 + 0.27 * day, 1.0 - 0.21 * day);
    this.hemi.intensity = 0.05 + 0.33 * day;
    this.scene.environmentIntensity = 0.08 + 0.47 * day;
  }

  render(p: Player, enemies: Enemy[], projectiles: Projectile[], pickups: Pickup[],
         particles: Particle[], time: number, remotes: RemoteSprite[]) {
    this.setDayNight((time / DAY_LENGTH) % 1);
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
      s.visible = false;
      if (!e.inPlay) continue;               // pool slot not spawned (waves)
      const dead = e.state === ENTITY_DEAD;
      s.visible = !dead;
      if (dead) continue;
      const scale = (ENEMY_SCALE[e.type] ?? 0.75) *
        (e.boss ? 2.4 : e.elite ? 1.7 : 1);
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
      mat.map = this.pickupTex[Math.max(0, Math.min(13, pk.type - 1))];
      const bob = Math.sin(pk.bobPhase) * 0.05;
      s.position.set(pk.x, 0.16 + bob, pk.y);
      // spawn pop: pickups grow in over a quarter second when they appear
      const k = pk.popT > 0 ? 0.3 + 0.7 * (1 - pk.popT / 0.25) : 1;
      s.scale.set(0.32 * k, 0.32 * k, 1);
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

    // animated atmosphere: scrolling lava + pulsing glow + flickering lava
    // lights, drifting clouds
    if (this.lavaTex) {
      this.lavaTex.offset.y = (time * 0.0625) % 1;   // 8 px/s over a 128 px tile
      if (this.lavaMat) {
        const glow = 1 + 0.10 * Math.sin(time * 3);
        this.lavaMat.color.setRGB(glow, glow * 0.98, glow * 0.95);
      }
    }
    this.lavaLights.forEach((l, i) => {
      l.intensity = 9 * (0.82 + 0.18 * Math.sin(time * 6.3 + i * 2.1)
                        + 0.08 * Math.sin(time * 17 + i));
    });
    this.cloudTex1.offset.x = (-time * 0.0035) % 1;
    this.cloudTex2.offset.x = (time * 0.006) % 1;

    // muzzle flash light rides with the camera
    const wt = p.weaponTimer;
    this.muzzle.intensity = wt > 0.08 ? Math.min(1, (wt - 0.08) / 0.07) * 14 : 0;
    this.muzzle.position.copy(this.camera.position);

    // lava flow: scroll the baked crust texture + a slow heat pulse
    if (this.lavaTex && this.lavaMat) {
      this.lavaTex.offset.x = (time * 0.02) % 1;
      const pulse = 0.92 + 0.08 * Math.sin(time * 1.7);
      this.lavaMat.color.setRGB(pulse, pulse * 0.96, pulse * 0.92);
    }

    // Weather (P2 #12): rain streaks wrapping around the camera, storm
    // grading (gray fog/sky, dim sun, denser fog) and random lightning.
    // setDayNight() above resets the tinted values each frame, so this block
    // modulates on top of the fresh baseline every tick.
    const rdt = this.lastRenderT < 0 ? 0.016 : Math.min(0.1, time - this.lastRenderT);
    this.lastRenderT = time;
    this.wet += (this.weather - this.wet) * Math.min(1, rdt * 0.7);
    if (this.weather === 0 && this.wet < 0.005) this.wet = 0;
    const rain = this.rainPts!;
    rain.visible = this.wet > 0.01;
    if (rain.visible) {
      const pos = this.rainPos;
      const cx = this.camera.position.x, cy = this.camera.position.y;
      const cz = this.camera.position.z;
      const hb = this.RAIN_BOX / 2;
      for (let i = 0; i < this.RAIN_N; i++) {
        const j = i * 3;
        pos[j + 1] -= this.rainSpd[i] * rdt;
        pos[j] += 1.2 * rdt; // slight wind drift
        if (pos[j + 1] < cy - this.RAIN_H / 2) {
          pos[j + 1] += this.RAIN_H;
          pos[j] = cx + (Math.random() - 0.5) * this.RAIN_BOX;
          pos[j + 2] = cz + (Math.random() - 0.5) * this.RAIN_BOX;
        }
        if (pos[j] - cx > hb) pos[j] -= this.RAIN_BOX;
        else if (cx - pos[j] > hb) pos[j] += this.RAIN_BOX;
        if (pos[j + 2] - cz > hb) pos[j + 2] -= this.RAIN_BOX;
        else if (cz - pos[j + 2] > hb) pos[j + 2] += this.RAIN_BOX;
      }
      (rain.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (rain.material as THREE.PointsMaterial).opacity = 0.7 * this.wet;
      // storm grading on top of the day/night baseline
      const f = this.scene.fog as THREE.Fog;
      f.color.lerp(STORM_GRAY, 0.5 * this.wet);
      f.far = 52 - 18 * this.wet;
      this.sun.intensity *= 1 - 0.5 * this.wet;
      // lightning: random strikes while it pours
      this.nextFlashT -= rdt * this.wet;
      if (this.nextFlashT <= 0) {
        this.flashT = 0.16;
        this.nextFlashT = 7 + Math.random() * 16;
        this.onThunder?.();
      }
      if (this.flashT > 0) {
        this.flashT -= rdt;
        const fl = Math.max(0, this.flashT / 0.16) * (0.6 + 0.4 * Math.random());
        this.hemi.intensity += 5 * fl;
        this.skyMat.color.r = Math.min(1, this.skyMat.color.r + 0.45 * fl);
        this.skyMat.color.g = Math.min(1, this.skyMat.color.g + 0.48 * fl);
        this.skyMat.color.b = Math.min(1, this.skyMat.color.b + 0.55 * fl);
      }
    }

    if (this.quality === QUALITY_LOW)
      this.renderer.render(this.scene, this.camera);
    else
      this.composer.render();
  }
}