// Three.js world renderer — the "realistic" layer of Doomcraft.
//
// Real-time PBR scene: MeshStandardMaterial walls with per-type roughness /
// metalness, image-based ambient lighting generated from the sky itself (PMREM
// equirect -> scene.environment), warm sun with baked soft PCF shadows, linear
// distance fog into the horizon haze, ACES filmic tone mapping and anisotropic
// filtering. Vegetation (trees, pines, bushes, rocks, flowers) is real
// low-poly geometry — flat-shaded icosahedron canopies, cone pines, cylinder
// trunks — instanced in batches, NOT flat cubes. Enemies / players / pickups
// / projectiles are real low-poly rigs too (models3d.ts), and the
// first-person weapon is a 3D viewmodel rendered in its own overlay scene.
// Renders at 2x the HUD resolution (1024x768) with MSAA.

import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import {
  RENDER_W, RENDER_H, TEX_SIZE, PI,
  WALL_LAVA, WALL_METAL, WALL_GRATE, WALL_CRATE,
  TEX_WALL_BASE, TEX_FLOOR_BASE,
  ENEMY_SCALE, ENTITY_DYING, ENTITY_DEAD, ENTITY_WALKING, MAP_W, MAP_H,
  DAY_LENGTH, ENEMY_FROG,
} from './types.js';
import type { Player } from './player.js';
import { Enemy, Projectile, Pickup, Particle } from './entities.js';
import { WALL_MAP, PROPS, terrainH, LAVA_POOLS } from './map.js';
import { gTextures } from './textures.js';
import { settings, QUALITY_LOW, QUALITY_MED } from './settings.js';
import {
  CharRig, buildCritter, buildMarine, getCritterGeo, avatarHue,
  makePickup, makeProjectile, buildWeapon, WeaponModel, pulsePickupGlow,
} from './models3d.js';
// Pixel-font painter shared with the HUD canvas — nametags bake the same
// glyphs into 3D sprite textures (renderer.ts has no scene3d dependency,
// so this import direction is cycle-free).
import { drawGlyphText } from './renderer.js';
import { activeTheme, type WorldTheme } from './themes.js';

// Sky / fog palette — mutable: applyTheme() re-points these at the active
// theme so the sky painter, fog and env rebake all follow one switch.
// Initialised from the theme the page booted with (?theme= / default briar).
const T0 = activeTheme();
let SKY_TOP = T0.sky[0], SKY_MID = T0.sky[1];
let SKY_HORIZON = T0.sky[2], HAZE = T0.sky[3], CLOUD = T0.sky[4];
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
  jz?: number;        // hop height above the local ground
  angle: number;      // facing in game degrees (drives the 3D rig yaw)
  name?: string;      // nickname floating above the head (small pixel font)
  nc?: number;        // nametag colour (0x??BBGGRR like the HUD palette)
}

// Nametag texture cache: "NAME|colour" -> texture. Names are short and
// stable per session, so the cache stays tiny (a handful of entries max).
const tagTexCache = new Map<string, THREE.CanvasTexture>();
function nameTagTex(name: string, color: number): THREE.CanvasTexture {
  const key = name + '|' + color;
  const hit = tagTexCache.get(key);
  if (hit) return hit;
  // Pixel-font text with a 1px dark shadow underneath: readable against any
  // sky, wall or lava without dimming the scene like a plate would.
  const cv = document.createElement('canvas');
  cv.width = name.length * 6 + 2; cv.height = 9;
  const ctx = cv.getContext('2d')!;
  drawGlyphText(ctx, 1, 1, name, 0xff202020, 1);
  drawGlyphText(ctx, 0, 0, name, color, 1);
  const tex = new THREE.CanvasTexture(cv);
  tex.magFilter = THREE.NearestFilter;   // keep the pixel font crisp
  tex.minFilter = THREE.NearestFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  tagTexCache.set(key, tex);
  return tex;
}

function hash(x: number, y: number, seed = 0): number {
  let n = (x | 0) * 374761393 + (y | 0) * 668265263 + (seed | 0) * 1442695041;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  n = n ^ (n >>> 16);
  return (n >>> 0) / 4294967296;
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

// Soft round dot sprite for star/firefly points (square points read as
// pixels/blocks, a radial falloff reads as light)
function dotTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 32;
  const c = cv.getContext('2d')!;
  const gr = c.createRadialGradient(16, 16, 0, 16, 16, 16);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.45, 'rgba(255,255,255,0.7)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = gr;
  c.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(cv);
}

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
// Paints into `cv` when given one (theme switches repaint in place) or
// allocates a fresh canvas. Reads the module-level sky palette, which
// applyTheme() re-points at the active theme.
function genSkyCanvas(cv?: HTMLCanvasElement): HTMLCanvasElement {
  const W = 2048, H = 1024;
  cv = cv ?? document.createElement('canvas');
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
  const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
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
    // alpha envelope: soft fade at both ends of the band (top = zenith side)
    const ty = y / H;
    const band = ty < 0.3 ? smooth(ty / 0.3)
             : ty > 0.65 ? smooth(Math.max(0, (1 - ty) / 0.35))
             : 1;
    // clouds sit lighter on top, grayer underneath — a cheap volume read
    const shade = 0.90 + 0.10 * (1 - ty);
    for (let x = 0; x < W; x++) {
      // 4px quantisation keeps the clouds chunky like the rest of the art
      // without the old 8px blocks reading as giant white rectangles
      const qx = (Math.floor(x / 4) * 4) / W, qy = (Math.floor(y / 4) * 4) / H;
      // three octaves: big billows, medium puffs, fine grain
      const v = noiseTile(qx * 9, qy * 3.5, 9, 51) * 0.5
              + noiseTile(qx * 22 + 5.1, qy * 8 + 3.7, 22, 52) * 0.32
              + noiseTile(qx * 48 + 11.9, qy * 17 + 9.2, 48, 53) * 0.18;
      // soft puff threshold: smoothstep gives feathery edges instead of hard
      // quantised blobs
      let a = clamp01((v - 0.54) / 0.18);
      a = a * a * (3 - 2 * a) * band * 0.85;
      const i = (y * W + x) * 4;
      d[i] = CLOUD[0] * shade; d[i + 1] = CLOUD[1] * shade; d[i + 2] = CLOUD[2] * shade;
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
  // day/night grading handles (setDayNight tints these per frame)
  private skyMat: THREE.MeshBasicMaterial;
  private cloudMats: THREE.MeshBasicMaterial[] = [];
  private composer!: EffectComposer;
  private bloom!: UnrealBloomPass;
  private gradePass!: ShaderPass;
  private quality = 2;
  private sun: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;
  private muzzle: THREE.PointLight;
  // Campaign goal beacon (reach objectives): additive light shaft + ring + gem
  private beaconGroup: THREE.Group = new THREE.Group();
  private beaconBeam!: THREE.Mesh;
  private beaconRing!: THREE.Mesh;
  private beaconGem!: THREE.Mesh;
  private beaconBeamMat!: THREE.MeshBasicMaterial;
  private beaconRingMat!: THREE.MeshBasicMaterial;
  // Weather (P2 #12): rain streaks around the camera + storm grading +
  // lightning. `wet` fades 0..1 toward the target so rain never pops in.
  private weather = 0;
  private wet = 0;
  private rainMode = '';
  private rainStreakTex!: THREE.CanvasTexture;
  // Speed FOV: base vertical fov from settings + an eased sprint kick so raw
  // speed shows up in the peripherals without ever snapping.
  private baseVFov = 0;
  private fovKick = 0;
  private rainPts: THREE.Points | null = null;
  private rainPos!: Float32Array;
  private rainSpd!: Float32Array;
  private readonly RAIN_N = 2600;
  private readonly RAIN_BOX = 36;   // horizontal wrap box around the camera
  private readonly RAIN_H = 18;     // vertical wrap height
  private flashT = 0;
  // ---- bullet-tracer + shockwave-ring pools (cosmetic combat FX) ----------
  private tracers: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; t: number; life: number }[] = [];
  private rings: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; t: number; life: number; r0: number; r1: number }[] = [];
  private nextFlashT = 10;
  private lastRenderT = -1;
  // Wind sway: one shared time uniform drives the instanced vegetation shader
  private windU = { value: 0 };
  // Night atmosphere: star dome + fireflies, faded by setDayNight's day amount
  private dayAmt = 1;
  private starPts: THREE.Points | null = null;
  private flyPts: THREE.Points | null = null;
  private flyPos!: Float32Array;
  private flyBase!: Float32Array;
  private flyPh!: Float32Array;
  private readonly FLY_N = 26;
  // Viewmodel feel: switch dip, sprint tilt, chaingun spin angle
  private lastWpn = -1;
  private switchT = 0;
  private wpnTilt = 0;
  private spinA = 0;
  // Smoothed ground-follow height for the camera (keeps walking over hills
  // from jolting the view while jumps still track jumpZ exactly).
  private camGroundY = 0;
  private camInit = false;
  private camLastX = 0;
  private camLastY = 0;
  onThunder: (() => void) | null = null; // game wires the delayed boom

  // 3D character rigs replace the old billboard sprites: merged body + two
  // leg meshes per entity. Geometry is shared per species (pools recycle
  // slots); each rig owns its material so hit flashes tint the whole body.
  private enemyRigs: CharRig[] = [];
  private enemyGeoType: Int16Array = new Int16Array(0);
  private enemyYaw: Float32Array = new Float32Array(0);
  private enemyPrevX: Float32Array = new Float32Array(0);
  private enemyPrevY: Float32Array = new Float32Array(0);
  private enemyHadPrev: Uint8Array = new Uint8Array(0);
  private enemyDieT: Float32Array = new Float32Array(0); // death anim start (-1 = alive)
  private remoteRigs: CharRig[] = [];
  // nickname each remote slot's rig was last rebuilt for (avatar hue)
  private remoteKeys: string[] = [];
  private pickupModels: THREE.Mesh[] = [];
  private pickupType: Int16Array = new Int16Array(0);
  private projModels: THREE.Mesh[] = [];
  private projType: Int16Array = new Int16Array(0);
  private hpBars: HpBar[] = [];
  private nameTags: { sprite: THREE.Sprite; key: string }[] = [];
  // theme recolour pass: sky canvas kept for in-place repaint + env rebake;
  // tintReg maps every biome-carrying material to its theme palette slot
  private skyCv!: HTMLCanvasElement;
  private tintReg: { m: THREE.MeshStandardMaterial; slot: string }[] = [];
  // first-person weapon overlay: own scene + camera rendered after the world
  private wpnScene!: THREE.Scene;
  private wpnCam!: THREE.PerspectiveCamera;
  private wpnRoot!: THREE.Group;
  private wpnModels: WeaponModel[] = [];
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
    this.baseVFov = vFov;
    this.camera = new THREE.PerspectiveCamera(vFov, RENDER_W / RENDER_H, 0.05, 700);
    this.camera.rotation.order = 'YXZ';

    // sky dome (equirect canvas on a back-side sphere)
    const skyCv = genSkyCanvas();
    this.skyCv = skyCv;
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
    this.scene.environmentIntensity = 0.5;
    envSrc.dispose();
    pmrem.dispose();

    // lights: soft sky/ground fill + warm sun (az 42 deg, elev ~63 deg,
    // matching the sun painted into the sky dome)
    this.hemi = new THREE.HemisphereLight(0xcfe4fa, 0x697a58, 0.32);
    this.scene.add(this.hemi);
    const sun = new THREE.DirectionalLight(0xffeAC9, 2.9);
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
      this.cloudMats.push(m.material as THREE.MeshBasicMaterial);
    };
    band(this.cloudTex1, 250, 35, 360, 0.85, -1);
    band(this.cloudTex2, 235, 50, 330, 0.5, 0);

    this.buildWorld();
    this.buildVegetation();
    this.buildFxPools();
    this.buildWeather();
    this.buildStars();
    this.buildFireflies();
    this.buildBeacon();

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
    // theme colour grade: desaturate / multiply / lift the whole frame —
    // the one place a theme can turn green grass snowy or ash without
    // regenerating a single texture. Runs pre-tonemap so lifts stay gentle.
    this.gradePass = new ShaderPass(new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        desat: { value: 0 },
        mul: { value: new THREE.Vector3(1, 1, 1) },
        lift: { value: new THREE.Vector3(0, 0, 0) },
      },
      vertexShader: 'varying vec2 vUv; void main() {' +
        ' vUv = uv; gl_Position = projectionMatrix * modelViewMatrix *' +
        ' vec4(position, 1.0); }',
      fragmentShader: 'uniform sampler2D tDiffuse; uniform float desat;' +
        ' uniform vec3 mul; uniform vec3 lift; varying vec2 vUv;' +
        ' void main() {' +
        '   vec3 c = texture2D(tDiffuse, vUv).rgb;' +
        '   float l = dot(c, vec3(0.299, 0.587, 0.114));' +
        '   c = mix(c, vec3(l), desat);' +
        '   c = c * mul + lift;' +
        '   gl_FragColor = vec4(c, 1.0);' +
        '   }',
    }));
    this.composer.addPass(this.gradePass);
    this.composer.addPass(new OutputPass());

    this.applyQuality(settings.quality);
    this.buildPools(enemyCount, pickupCount, remoteCount);
    // lights/fog/materials/grade start life briar-tinted; sync them to the
    // theme the world was generated with (also the one pass that rebakes env)
    this.applyTheme(activeTheme());
  }

  // Tear the world down so a theme switch can rebuild it: dispose every GPU
  // resource and the renderer. The canvas itself is replaced by the caller
  // (game.setTheme) — re-acquiring a context on a force-lost canvas proved
  // unreliable (headless swiftshader refuses it outright), so a fresh canvas
  // element takes over and the old one is dropped from the DOM.
  dispose() {
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else if (mat) mat.dispose();
    });
    this.renderer.dispose();
  }

  // Horizontal FOV (degrees) -> vertical camera FOV for the current aspect.
  setFov(hFovDeg: number) {
    const vFov = 2 * Math.atan(
      Math.tan((hFovDeg / 2) * PI / 180) * (RENDER_H / RENDER_W)) * 180 / PI;
    this.baseVFov = vFov;
    if (this.camera) {
      this.camera.fov = vFov + this.fovKick;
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

  // Chunky sampling: nearest mag; optional mips. `crisp` keeps the min filter
  // nearest as well (NearestMipmapNearest) so distant pixel art stops
  // shimmering without blurring — the retro look survives at any distance.
  private mkTex(cv: HTMLCanvasElement, mips = false, repeat = false, aniso = 0,
                crisp = false): THREE.CanvasTexture {
    const t = new THREE.CanvasTexture(cv);
    t.magFilter = THREE.NearestFilter;
    t.colorSpace = THREE.SRGBColorSpace;
    if (mips) {
      t.minFilter = crisp ? THREE.NearestMipmapNearestFilter
                          : THREE.LinearMipmapLinearFilter;
      t.generateMipmaps = true;
    } else {
      t.minFilter = THREE.NearestFilter;
      t.generateMipmaps = false;
    }
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if (aniso > 0) t.anisotropy = Math.min(aniso, this.maxAniso);
    return t;
  }

  // ---- static level geometry: merged shaped wall meshes + baked floor ----
  // Walls are no longer stacked 1x1 cubes. Each wall type becomes one merged
  // mesh with only its exposed faces, world-space UVs (patterns flow
  // continuously along a run instead of resetting on every cube) and a
  // chamfered top rim with mitered convex corners, so runs read as continuous
  // masonry with bevelled edges and lone props keep a solid silhouette.
  // Collision stays on the grid — this is purely visual.
  private buildWorld() {
    const CH = 0.1;                    // chamfer inset of the top rim
    const types = new Set<number>();
    for (let y = 0; y < MAP_H; y++)
      for (let x = 0; x < MAP_W; x++)
        if (WALL_MAP[y][x] > 0) types.add(WALL_MAP[y][x]);
    for (const type of types) {
      // wall types 1..15 map to atlas slots 0..14 (14 = hedge)
      const tex = this.mkTex(texCanvas(gTextures[TEX_WALL_BASE + Math.max(0, Math.min(14, type - 1))]),
        true, true, 8, true);
      const isLava = type === WALL_LAVA;
      // PBR: every solid surface is a standard material; metal/grate get a
      // metallic sheen, stone/brick/wood stay rough. Lava glows unlit.
      const pbr = WALL_PBR[type] ?? [0.92, 0.02];
      const mat = isLava
        ? new THREE.MeshBasicMaterial({ map: tex, vertexColors: true })
        : new THREE.MeshStandardMaterial({
            map: tex, roughness: pbr[0], metalness: pbr[1], vertexColors: true,
          });
      if (isLava) { this.lavaTex = tex; this.lavaMat = mat as THREE.MeshBasicMaterial; }
      else this.tintReg.push({ m: mat as THREE.MeshStandardMaterial, slot: 'wall' });
      const pos: number[] = [], nor: number[] = [], uvs: number[] = [], cols: number[] = [];
      // Emit a planar face (3 or 4 points). Winding is auto-oriented against a
      // hint normal so hand-derived vertex orders can never face backwards.
      const emit = (pts: number[][], uv: number[][], hint: number[], v: number) => {
        let p = pts, u = uv;
        const cr = (a: number[], b: number[]) =>
          [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
        const n0 = cr([p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]],
          [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]]);
        if (n0[0] * hint[0] + n0[1] * hint[1] + n0[2] * hint[2] < 0) {
          p = p.slice().reverse(); u = u.slice().reverse();
        }
        const n = cr([p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]],
          [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]]);
        const len = Math.hypot(n[0], n[1], n[2]) || 1;
        const seq = p.length === 3 ? p : [p[0], p[1], p[2], p[0], p[2], p[3]];
        const uvSeq = p.length === 3 ? u : [u[0], u[1], u[2], u[0], u[2], u[3]];
        for (let i = 0; i < seq.length; i++) {
          pos.push(seq[i][0], seq[i][1], seq[i][2]);
          nor.push(n[0] / len, n[1] / len, n[2] / len);
          uvs.push(uvSeq[i][0], uvSeq[i][1]);
          cols.push(v, v, v);
        }
      };
      for (let y = 0; y < MAP_H; y++)
        for (let x = 0; x < MAP_W; x++) {
          if (WALL_MAP[y][x] !== type) continue;
          // per-cell brightness variation (as the old instanced colors)
          const v = 1 + (hash(x, y, 41) - 0.5) * 0.16;
          const at = (xx: number, yy: number) =>
            xx >= 0 && yy >= 0 && xx < MAP_W && yy < MAP_H && WALL_MAP[yy][xx] === type;
          const exm = !at(x - 1, y), exp = !at(x + 1, y);
          const eym = !at(x, y - 1), eyp = !at(x, y + 1);
          const x0 = x + (exm ? CH : 0), x1 = x + 1 - (exp ? CH : 0);
          const y0 = y + (eym ? CH : 0), y1 = y + 1 - (eyp ? CH : 0);
          const h = 1 - CH;
          // top face, inset by the chamfer on every exposed side
          emit([[x0, 1, y0], [x1, 1, y0], [x1, 1, y1], [x0, 1, y1]],
            [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], [0, 1, 0], v);
          // chamfer rims: outer edge at h, inner edge on the top inset line
          if (exm) emit([[x, h, y0], [x, h, y1], [x + CH, 1, y1], [x + CH, 1, y0]],
            [[y0, h], [y1, h], [y1, 1], [y0, 1]], [-1, 1, 0], v);
          if (exp) emit([[x + 1, h, y1], [x + 1, h, y0], [x + 1 - CH, 1, y0], [x + 1 - CH, 1, y1]],
            [[y1, h], [y0, h], [y0, 1], [y1, 1]], [1, 1, 0], v);
          if (eym) emit([[x1, h, y], [x0, h, y], [x0, 1, y + CH], [x1, 1, y + CH]],
            [[x1, h], [x0, h], [x0, 1], [x1, 1]], [0, 1, -1], v);
          if (eyp) emit([[x0, h, y + 1], [x1, h, y + 1], [x1, 1, y + 1 - CH], [x0, 1, y + 1 - CH]],
            [[x0, h], [x1, h], [x1, 1], [x0, 1]], [0, 1, 1], v);
          // miter triangles closing convex corners between two exposed rims
          if (exm && eym) emit([[x + CH, 1, y + CH], [x + CH, h, y], [x, h, y + CH]],
            [[x + CH, 1], [x + CH, h], [x, h]], [-1, 1, -1], v);
          if (exm && eyp) emit([[x + CH, 1, y1], [x + CH, h, y + 1], [x, h, y1]],
            [[x + CH, 1], [x + CH, h], [x, h]], [-1, 1, 1], v);
          if (exp && eym) emit([[x1, 1, y0], [x1, h, y], [x + 1, h, y0]],
            [[x1, 1], [x1, h], [x + 1, h]], [1, 1, -1], v);
          if (exp && eyp) emit([[x1, 1, y1], [x1, h, y + 1], [x + 1, h, y1]],
            [[x1, 1], [x1, h], [x + 1, h]], [1, 1, 1], v);
          // vertical sides below the chamfer
          if (exm) emit([[x, 0, y], [x, 0, y + 1], [x, h, y + 1], [x, h, y]],
            [[y, 0], [y + 1, 0], [y + 1, 1], [y, 1]], [-1, 0, 0], v);
          if (exp) emit([[x + 1, 0, y + 1], [x + 1, 0, y], [x + 1, h, y], [x + 1, h, y + 1]],
            [[y + 1, 0], [y, 0], [y, 1], [y + 1, 1]], [1, 0, 0], v);
          if (eym) emit([[x + 1, 0, y], [x, 0, y], [x, h, y], [x + 1, h, y]],
            [[x + 1, 0], [x, 0], [x, 1], [x + 1, 1]], [0, 0, -1], v);
          if (eyp) emit([[x, 0, y + 1], [x + 1, 0, y + 1], [x + 1, h, y + 1], [x, h, y + 1]],
            [[x, 0], [x + 1, 0], [x + 1, 1], [x, 1]], [0, 0, 1], v);
        }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      this.scene.add(mesh);
    }
    this.buildFloor();
    this.buildLavaPools();
    this.buildLavaLights();
  }

  // Pool surface per hazard kind: lava keeps the shipped molten canvas;
  // water / ice / tar / acid / rift get their own painted surfaces, so the
  // same walkable-decal mechanic reads as a different environment.
  private poolCanvas(): HTMLCanvasElement {
    const kind = activeTheme().hazard.kind;
    if (kind === 'lava') return texCanvas(gTextures[TEX_WALL_BASE + 10]);
    const cv = document.createElement('canvas');
    cv.width = cv.height = 128;
    const c = cv.getContext('2d')!;
    const base: Record<string, [number, number, number]> = {
      water: [46, 116, 178], ice: [168, 214, 236], tar: [26, 22, 20],
      acid: [86, 158, 62], rift: [64, 28, 110],
    };
    const [r, g, b] = base[kind] ?? base.water;
    c.fillStyle = `rgb(${r},${g},${b})`;
    c.fillRect(0, 0, 128, 128);
    let seed = 0xbeef;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    if (kind === 'water') {
      for (let y = 0; y < 128; y += 4) {          // ripple bands
        c.fillStyle = 'rgba(96,168,208,0.5)';
        c.fillRect(0, y, 128, 2);
        c.fillStyle = 'rgba(30,88,140,0.4)';
        c.fillRect(0, y + 2, 128, 2);
      }
      for (let i = 0; i < 90; i++) {              // sparkles
        c.fillStyle = 'rgba(255,255,255,0.5)';
        c.fillRect((rnd() * 128) | 0, (rnd() * 128) | 0, 2, 1);
      }
    } else if (kind === 'ice') {
      for (let i = 0; i < 26; i++) {              // crack veins
        c.strokeStyle = 'rgba(90,140,170,0.55)';
        c.beginPath();
        let x = rnd() * 128, y = rnd() * 128;
        c.moveTo(x, y);
        for (let s = 0; s < 4; s++) {
          x += (rnd() - 0.5) * 30; y += (rnd() - 0.5) * 30;
          c.lineTo(x, y);
        }
        c.stroke();
      }
      for (let i = 0; i < 60; i++) {
        c.fillStyle = 'rgba(255,255,255,0.35)';
        c.fillRect((rnd() * 128) | 0, (rnd() * 128) | 0, 2, 2);
      }
    } else if (kind === 'tar') {
      for (let i = 0; i < 10; i++) {              // glossy sheen streaks
        c.strokeStyle = 'rgba(120,110,100,0.25)';
        c.lineWidth = 2 + rnd() * 3;
        c.beginPath();
        const x = rnd() * 128;
        c.moveTo(x, 0);
        c.bezierCurveTo(x + 20, 40, x - 20, 90, x + 10, 128);
        c.stroke();
      }
    } else if (kind === 'acid') {
      for (let i = 0; i < 40; i++) {              // bubbles
        c.strokeStyle = 'rgba(190,255,150,0.5)';
        c.beginPath();
        c.arc(rnd() * 128, rnd() * 128, 2 + rnd() * 6, 0, Math.PI * 2);
        c.stroke();
      }
    } else {                                       // rift: swirls + star specks
      for (let i = 0; i < 8; i++) {
        c.strokeStyle = 'rgba(190,120,255,0.4)';
        c.lineWidth = 1 + rnd() * 2;
        c.beginPath();
        c.arc(rnd() * 128, rnd() * 128, 6 + rnd() * 22, rnd() * 6, rnd() * 6 + 2);
        c.stroke();
      }
      for (let i = 0; i < 70; i++) {
        c.fillStyle = 'rgba(255,220,255,0.5)';
        c.fillRect((rnd() * 128) | 0, (rnd() * 128) | 0, 1, 1);
      }
    }
    return cv;
  }

  // Ground lava: flat melt decals displaced onto the terrain, sharing one
  // animated emissive texture (render() scrolls lavaTex and pulses lavaMat).
  private buildLavaPools() {
    if (!LAVA_POOLS.length) return;
    const tex = this.mkTex(this.poolCanvas(), true, true, 8);
    const mat = new THREE.MeshBasicMaterial({ map: tex });
    this.lavaTex = tex;
    this.lavaMat = mat;
    for (const p of LAVA_POOLS) {
      const geo = new THREE.CircleGeometry(1, 28);
      geo.rotateX(-PI / 2);
      const pos = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++)
        pos.setY(i, terrainH(p.x + pos.getX(i) * p.rx, p.y + pos.getZ(i) * p.ry) + 0.04);
      pos.needsUpdate = true;
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, mat);
      m.position.set(p.x, 0, p.y);
      m.scale.set(p.rx, 1, p.ry);
      this.scene.add(m);
    }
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
    this.rainStreakTex = new THREE.CanvasTexture(cv);
    const m = new THREE.PointsMaterial({
      map: this.rainStreakTex, size: 0.16, transparent: true,
      opacity: 0, depthWrite: false, sizeAttenuation: true,
    });
    this.rainPts = new THREE.Points(g, m);
    this.rainPts.frustumCulled = false;
    this.rainPts.visible = false;
    this.scene.add(this.rainPts);
  }

  // Night sky: a dome of pin-sharp star points (no size attenuation, so they
  // read as 2px dots) that fades in once the sun drops. Rendered between the
  // sky dome (-3) and the cloud bands (-1/0) so wisps pass in front of them.
  private buildStars() {
    const N = 240;
    const pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const a = Math.random() * PI * 2;
      const el = 0.12 + Math.random() * 0.88;          // elevation above horizon
      const r = Math.sqrt(Math.max(0, 1 - el * el));
      pos[i * 3] = Math.cos(a) * r * 420;
      pos[i * 3 + 1] = el * 420;
      pos[i * 3 + 2] = Math.sin(a) * r * 420;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const m = new THREE.PointsMaterial({
      color: 0xd8e6ff, size: 3.2, sizeAttenuation: false, map: dotTexture(),
      transparent: true, opacity: 0, depthWrite: false, fog: false,
      toneMapped: false,
    });
    this.starPts = new THREE.Points(g, m);
    this.starPts.frustumCulled = false;
    this.starPts.renderOrder = -2;
    this.scene.add(this.starPts);
  }

  // Fireflies: additive warm dots drifting low around the camera, only lit at
  // night and doused by rain. Positions are camera-relative offsets updated
  // per frame with per-particle sine drift.
  private buildFireflies() {
    this.flyPos = new Float32Array(this.FLY_N * 3);
    this.flyBase = new Float32Array(this.FLY_N * 3);
    this.flyPh = new Float32Array(this.FLY_N);
    for (let i = 0; i < this.FLY_N; i++) {
      this.flyBase[i * 3] = (Math.random() - 0.5) * 14;
      this.flyBase[i * 3 + 1] = 0;
      this.flyBase[i * 3 + 2] = (Math.random() - 0.5) * 14;
      this.flyPh[i] = Math.random() * PI * 2;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.flyPos, 3));
    const m = new THREE.PointsMaterial({
      color: 0xffd76a, size: 0.11, sizeAttenuation: true, map: dotTexture(),
      transparent: true, opacity: 0, depthWrite: false,
      blending: THREE.AdditiveBlending, fog: false, toneMapped: false,
    });
    this.flyPts = new THREE.Points(g, m);
    this.flyPts.frustumCulled = false;
    this.scene.add(this.flyPts);
  }

  // 0 = clear, 1 = rain; `instant` snaps the fade (screenshots/tests)
  setWeather(w: number, instant = false) {
    this.weather = w > 0.5 ? 1 : 0;
    if (instant) this.wet = this.weather;
  }

  private buildLavaLights() {
    // one warm glow over the four district pools
    for (const p of LAVA_POOLS.slice(0, 4)) {
      const l = new THREE.PointLight(0xff5a1e, 9, 13, 2);
      l.position.set(p.x, 0.7, p.y);
      this.scene.add(l);
      this.lavaLights.push(l);
    }
  }

  // Bake the whole floor into one texture: per-cell grass tint + dirt/gravel/
  // moss patches + wall-contact shadow edges. 32 px per cell -> 2048x2048.
  private buildFloor() {
    const CELL = 32;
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
        // per-cell 90° rotation breaks the tile grid so the lawn doesn't read
        // as one repeating stamp up close (rotations stay pixel-aligned)
        const rot = (hash(cx, cy, 79) * 4) | 0;
        ctx.save();
        ctx.translate(px + CELL / 2, py + CELL / 2);
        ctx.rotate(rot * PI / 2);
        ctx.drawImage(grass, 0, 0, TEX_SIZE, TEX_SIZE, -CELL / 2, -CELL / 2, CELL, CELL);
        ctx.restore();
        // terrain patch: dirt / gravel / moss island, otherwise plain grass
        const h = hash(cx, cy, 77);
        if (h < 0.08) { ctx.fillStyle = 'rgba(122,92,55,0.50)'; ctx.fillRect(px, py, CELL, CELL); }
        else if (h < 0.13) { ctx.fillStyle = 'rgba(140,140,133,0.42)'; ctx.fillRect(px, py, CELL, CELL); }
        else if (h < 0.21) { ctx.fillStyle = 'rgba(74,116,48,0.34)'; ctx.fillRect(px, py, CELL, CELL); }
        // per-cell brightness variation so large lawns don't read as one slab
        const tv = 0.86 + hash(cx, cy, 78) * 0.28;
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
    const ftex = this.mkTex(cv, true, false, 8);
    // Displace the plane onto the terrain heightfield (one segment per cell):
    // the lawn stops being one flat sheet. The mask keeps ground flat next to
    // walls, so baked wall-contact shadows still line up with the bases.
    const fgeo = new THREE.PlaneGeometry(MAP_W, MAP_H, MAP_W, MAP_H);
    fgeo.rotateX(-PI / 2);
    fgeo.translate(MAP_W / 2, 0, MAP_H / 2);
    const fp = fgeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < fp.count; i++)
      fp.setY(i, terrainH(fp.getX(i), fp.getZ(i)));
    fp.needsUpdate = true;
    fgeo.computeVertexNormals();
    const floorMat = new THREE.MeshStandardMaterial({ map: ftex, roughness: 0.96, metalness: 0 });
    this.tintReg.push({ m: floorMat, slot: 'ground' });
    const floor = new THREE.Mesh(fgeo, floorMat);
    floor.receiveShadow = true;
    this.scene.add(floor);
  }

  // Gentle wind sway for instanced foliage: two sine octaves phased by the
  // instance's world position (so neighbours don't move in lockstep) scaled by
  // local height (tips move more than bases). The shared uWindTime uniform is
  // advanced once per frame in render(). Shadows are baked, so they stay put —
  // the amplitude is small enough that the mismatch never reads.
  private windify(mat: THREE.MeshStandardMaterial, amp: number) {
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uWindTime = this.windU;
      sh.uniforms.uWindAmp = { value: amp };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>',
          '#include <common>\nuniform float uWindTime;\nuniform float uWindAmp;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
          vec3 wOff = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
#else
          vec3 wOff = vec3(0.0);
#endif
          float wPh = wOff.x * 1.7 + wOff.z * 2.3;
          float wS = sin(uWindTime * 1.6 + wPh) + 0.5 * sin(uWindTime * 3.1 + wPh * 1.9);
          float wH = clamp(transformed.y + 0.55, 0.15, 1.5);
          transformed.x += wS * uWindAmp * wH;
          transformed.z += wS * uWindAmp * 0.6 * wH;`);
    };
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

    // trunks (shared by broadleaf + pine)
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6d4c33, roughness: 0.95, metalness: 0, flatShading: true });
    this.tintReg.push({ m: trunkMat, slot: 'trunk' });
    const trunks = instanced(new THREE.CylinderGeometry(0.09, 0.15, 1.15, 6), trunkMat, trees.length);
    if (trunks) {
      trees.forEach((p, i) => {
        dummy.position.set(p.x, 0.575 * p.s + terrainH(p.x, p.y), p.y);
        dummy.rotation.set(0, p.r, 0);
        dummy.scale.set(p.s, p.s, p.s);
        dummy.updateMatrix();
        trunks.setMatrixAt(i, dummy.matrix);
        const v = 0.85 + p.v * 0.3;
        col.setRGB(0.42 * v, 0.30 * v, 0.20 * v);
        trunks.setColorAt(i, col);
      });
      trunks.instanceMatrix.needsUpdate = true;
      if (trunks.instanceColor) trunks.instanceColor.needsUpdate = true;
    }

    // broadleaf canopies: two flat-shaded icosahedron blobs per tree
    const leafMat = new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0, flatShading: true });
    this.tintReg.push({ m: leafMat, slot: 'canopy' });
    this.windify(leafMat, 0.022);
    const canopies = instanced(new THREE.IcosahedronGeometry(0.52, 1), leafMat, broad.length * 2);
    if (canopies) {
      let i = 0;
      for (const p of broad) {
        const side = p.v > 0.5 ? 1 : -1;
        // main crown
        dummy.position.set(p.x, 1.52 * p.s + terrainH(p.x, p.y), p.y);
        dummy.rotation.set(p.r * 0.3, p.r, p.r * 0.2);
        dummy.scale.set(p.s, p.s * 0.92, p.s);
        dummy.updateMatrix();
        canopies.setMatrixAt(i, dummy.matrix);
        this.leafColor(col, p.v, 1);
        canopies.setColorAt(i, col);
        i++;
        // side blob
        dummy.position.set(p.x + 0.3 * side * p.s, 1.14 * p.s + terrainH(p.x, p.y), p.y - 0.22 * side * p.s);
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
    const pineMat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, flatShading: true });
    this.tintReg.push({ m: pineMat, slot: 'pine' });
    this.windify(pineMat, 0.016);
    const cones = instanced(new THREE.ConeGeometry(0.5, 1.25, 7), pineMat, pines.length * 2);
    if (cones) {
      let i = 0;
      for (const p of pines) {
        const shade = 0.8 + p.v * 0.4;
        // lower skirt
        dummy.position.set(p.x, 0.98 * p.s + terrainH(p.x, p.y), p.y);
        dummy.rotation.set(0, p.r, 0);
        dummy.scale.set(p.s * 1.12, p.s, p.s * 1.12);
        dummy.updateMatrix();
        cones.setMatrixAt(i, dummy.matrix);
        col.setRGB(0.13 * shade, 0.30 * shade, 0.14 * shade);
        cones.setColorAt(i, col);
        i++;
        // upper spike
        dummy.position.set(p.x, 1.72 * p.s + terrainH(p.x, p.y), p.y);
        dummy.rotation.set(0, p.r + 0.4, 0);
        dummy.scale.set(p.s * 0.7, p.s * 0.82, p.s * 0.7);
        dummy.updateMatrix();
        cones.setMatrixAt(i, dummy.matrix);
        col.setRGB(0.15 * shade, 0.34 * shade, 0.16 * shade);
        cones.setColorAt(i, col);
        i++;
      }
      cones.instanceMatrix.needsUpdate = true;
      if (cones.instanceColor) cones.instanceColor.needsUpdate = true;
    }

    // bushes: squashed icosahedron, varied greens
    const bushMat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, flatShading: true });
    this.tintReg.push({ m: bushMat, slot: 'bush' });
    this.windify(bushMat, 0.02);
    const bushMesh = instanced(new THREE.IcosahedronGeometry(0.34, 1), bushMat, bushes.length);
    if (bushMesh) {
      bushes.forEach((p, i) => {
        dummy.position.set(p.x, 0.2 * p.s + terrainH(p.x, p.y), p.y);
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
    const rockMat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness:0.02, flatShading: true });
    this.tintReg.push({ m: rockMat, slot: 'rock' });
    const rockMesh = instanced(new THREE.DodecahedronGeometry(0.32, 1), rockMat, rocks.length);
    if (rockMesh) {
      rocks.forEach((p, i) => {
        dummy.position.set(p.x, 0.14 * p.s + terrainH(p.x, p.y), p.y);
        dummy.rotation.set(p.r * 0.25, p.r, p.r * 0.15);
        dummy.scale.set(p.s, p.s * 0.8, p.s);
        dummy.updateMatrix();
        rockMesh.setMatrixAt(i, dummy.matrix);
        const v = 0.72 + p.v * 0.5;
        col.setRGB(0.52 * v, 0.53 * v, 0.55 * v);
        rockMesh.setColorAt(i, col);
      });
      rockMesh.instanceMatrix.needsUpdate = true;
      if (rockMesh.instanceColor) rockMesh.instanceColor.needsUpdate = true;
    }

    // flowers: tiny stem cone + colored bloom icosahedron
    const stemMat = new THREE.MeshStandardMaterial({ color: 0x4a7a34, roughness: 0.9, flatShading: true });
    this.tintReg.push({ m: stemMat, slot: 'stem' });
    const stems = instanced(new THREE.ConeGeometry(0.055, 0.16, 5), stemMat, flowers.length, false);
    const bloomMat = new THREE.MeshStandardMaterial({ roughness: 0.7, flatShading: true });
    this.tintReg.push({ m: bloomMat, slot: 'flower' });
    this.windify(bloomMat, 0.03);
    const blooms = instanced(new THREE.IcosahedronGeometry(0.05, 0), bloomMat, flowers.length, false);
    if (stems && blooms) {
      const BLOOM: [number, number, number][] = [
        [0.92, 0.35, 0.30],  // red
        [0.95, 0.82, 0.30],  // yellow
        [0.92, 0.92, 0.95],  // white
        [0.70, 0.45, 0.90],  // violet
      ];
      flowers.forEach((p, i) => {
        dummy.position.set(p.x, 0.08 * p.s + terrainH(p.x, p.y), p.y);
        dummy.rotation.set(0, p.r, 0);
        dummy.scale.set(p.s, p.s, p.s);
        dummy.updateMatrix();
        stems.setMatrixAt(i, dummy.matrix);
        dummy.position.set(p.x, 0.17 * p.s + terrainH(p.x, p.y), p.y);
        dummy.updateMatrix();
        blooms.setMatrixAt(i, dummy.matrix);
        const c = BLOOM[Math.floor(p.v * BLOOM.length) % BLOOM.length];
        blooms.setColorAt(i, col.setRGB(c[0], c[1], c[2]));
      });
      stems.instanceMatrix.needsUpdate = true;
      blooms.instanceMatrix.needsUpdate = true;
      if (blooms.instanceColor) blooms.instanceColor.needsUpdate = true;
    }

    // organic solids (5-8): boulders / mounds / fallen logs / brambles. The
    // shape colliders in map.ts match these silhouettes radius-for-radius.
    const boulders = PROPS.filter(p => p.type === 5);
    const mounds = PROPS.filter(p => p.type === 6);
    const logs = PROPS.filter(p => p.type === 7);
    const brambles = PROPS.filter(p => p.type === 8);

    const boulderMat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0.02, flatShading: true });
    this.tintReg.push({ m: boulderMat, slot: 'rock' });
    const boulderMesh = instanced(new THREE.IcosahedronGeometry(0.34, 1), boulderMat, boulders.length);
    if (boulderMesh) {
      boulders.forEach((p, i) => {
        dummy.position.set(p.x, 0.2 * p.s + terrainH(p.x, p.y), p.y);
        dummy.rotation.set(p.r * 0.3, p.r, p.r * 0.2);
        dummy.scale.set(p.s, p.s * 0.78, p.s * 1.08);
        dummy.updateMatrix();
        boulderMesh.setMatrixAt(i, dummy.matrix);
        const v = 0.66 + p.v * 0.45;
        col.setRGB(0.5 * v, 0.5 * v, 0.53 * v);
        boulderMesh.setColorAt(i, col);
      });
      boulderMesh.instanceMatrix.needsUpdate = true;
      if (boulderMesh.instanceColor) boulderMesh.instanceColor.needsUpdate = true;
    }

    const moundMat = new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true });
    this.tintReg.push({ m: moundMat, slot: 'ground' });
    const moundMesh = instanced(
      new THREE.SphereGeometry(0.5, 7, 4, 0, Math.PI * 2, 0, Math.PI / 2), moundMat, mounds.length);
    if (moundMesh) {
      mounds.forEach((p, i) => {
        dummy.position.set(p.x, terrainH(p.x, p.y), p.y);
        dummy.rotation.set(0, p.r, 0);
        dummy.scale.set(p.s * 0.9, p.s * 0.5, p.s * 0.9);
        dummy.updateMatrix();
        moundMesh.setMatrixAt(i, dummy.matrix);
        const v = 0.85 + p.v * 0.3;
        col.setRGB(0.34 * v, 0.52 * v, 0.22 * v);
        moundMesh.setColorAt(i, col);
      });
      moundMesh.instanceMatrix.needsUpdate = true;
      if (moundMesh.instanceColor) moundMesh.instanceColor.needsUpdate = true;
    }

    // Logs lie along their yaw: RZ(90°) lays the cylinder horizontal, then the
    // yaw is PI - r so the long axis lands on the capsule direction (cos r, sin r).
    const logMat = new THREE.MeshStandardMaterial({ roughness: 0.92, flatShading: true });
    this.tintReg.push({ m: logMat, slot: 'trunk' });
    const logMesh = instanced(new THREE.CylinderGeometry(0.2, 0.22, 1.5, 6), logMat, logs.length);
    if (logMesh) {
      logs.forEach((p, i) => {
        dummy.position.set(p.x, 0.18 * p.s + terrainH(p.x, p.y), p.y);
        dummy.rotation.set(0, Math.PI - p.r, Math.PI / 2);
        dummy.scale.set(p.s, p.s, p.s);
        dummy.updateMatrix();
        logMesh.setMatrixAt(i, dummy.matrix);
        const v = 0.8 + p.v * 0.35;
        col.setRGB(0.42 * v, 0.31 * v, 0.2 * v);
        logMesh.setColorAt(i, col);
      });
      logMesh.instanceMatrix.needsUpdate = true;
      if (logMesh.instanceColor) logMesh.instanceColor.needsUpdate = true;
    }

    const brambleMat = new THREE.MeshStandardMaterial({ roughness: 0.85, flatShading: true });
    this.tintReg.push({ m: brambleMat, slot: 'bush' });
    const brambleMesh = instanced(new THREE.IcosahedronGeometry(0.26, 1), brambleMat, brambles.length * 3);
    if (brambleMesh) {
      let bi = 0;
      for (const p of brambles) {
        for (let k = 0; k < 3; k++) {
          const a = p.r + k * 2.094;
          dummy.position.set(p.x + Math.cos(a) * 0.22 * p.s, 0.16 * p.s + terrainH(p.x, p.y), p.y + Math.sin(a) * 0.22 * p.s);
          dummy.rotation.set(0, p.r + k, 0);
          dummy.scale.set(p.s, p.s * 0.72, p.s);
          dummy.updateMatrix();
          brambleMesh.setMatrixAt(bi, dummy.matrix);
          this.leafColor(col, p.v, 0.92);
          brambleMesh.setColorAt(bi, col);
          bi++;
        }
      }
      brambleMesh.instanceMatrix.needsUpdate = true;
      if (brambleMesh.instanceColor) brambleMesh.instanceColor.needsUpdate = true;
    }
  }

  // Leafy green with per-prop hue jitter (some yellow-green, some deep)
  private leafColor(col: THREE.Color, v: number, mul: number) {
    const t = v * 2 - 1; // -1..1
    col.setRGB(
      (0.20 + t * 0.10) * mul,
      (0.44 + t * 0.10) * mul,
      (0.14 + t * 0.04) * mul,
    );
  }

  // ---- dynamic sprite pools -------------------------------------------------
  private buildPools(enemyCount: number, pickupCount: number, remoteCount: number) {
    this.enemyGeoType = new Int16Array(enemyCount).fill(-1);
    this.enemyYaw = new Float32Array(enemyCount);
    this.enemyPrevX = new Float32Array(enemyCount);
    this.enemyPrevY = new Float32Array(enemyCount);
    this.enemyHadPrev = new Uint8Array(enemyCount);
    this.enemyDieT = new Float32Array(enemyCount).fill(-1);
    this.pickupType = new Int16Array(pickupCount).fill(-1);
    this.projType = new Int16Array(50).fill(-1);
    for (let i = 0; i < enemyCount; i++) {
      const rig = buildCritter(0);
      // YXZ so the walk waddle (Z) and the death topple (X) apply in the
      // facing frame instead of the world frame
      rig.group.rotation.order = 'YXZ';
      this.scene.add(rig.group);
      this.enemyRigs.push(rig);
    }
    for (let i = 0; i < remoteCount; i++) {
      const rig = buildMarine();
      rig.group.rotation.order = 'YXZ';
      this.scene.add(rig.group);
      this.remoteRigs.push(rig);
    }
    for (let i = 0; i < 50; i++) {
      const m = makeProjectile(0);
      this.scene.add(m);
      this.projModels.push(m);
    }
    for (let i = 0; i < pickupCount; i++) {
      const m = makePickup(1);
      this.scene.add(m);
      this.pickupModels.push(m);
    }

    // first-person weapon overlay scene (rendered after the world pass with a
    // cleared depth buffer so the gun never clips into the level geometry)
    this.wpnScene = new THREE.Scene();
    this.wpnCam = new THREE.PerspectiveCamera(55, RENDER_W / RENDER_H, 0.01, 10);
    const wHemi = new THREE.HemisphereLight(0xd8ecff, 0x40502c, 1.15);
    const wDir = new THREE.DirectionalLight(0xfff1cd, 1.7);
    wDir.position.set(0.6, 1.0, 0.7);
    this.wpnScene.add(wHemi, wDir);
    this.wpnRoot = new THREE.Group();
    this.wpnScene.add(this.wpnRoot);
    for (let w = 0; w < 7; w++) {
      const model = buildWeapon(w);
      model.group.visible = false;
      this.wpnRoot.add(model.group);
      this.wpnModels.push(model);
    }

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

    // nametags: small pixel-font sprites floating above remote players'
    // heads. One sprite per remote slot; textures are cached per name+colour
    // (see nameTagTex), so the per-frame cost is just position/scale writes.
    for (let i = 0; i < remoteCount; i++) {
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ transparent: true }));
      sprite.visible = false;
      this.scene.add(sprite);
      this.nameTags.push({ sprite, key: '' });
    }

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
      // soft round sprite (same dot as rain/stars/fireflies): blood, sparks
      // and smoke read as glowing motes instead of opaque squares
      map: dotTexture(), size: 0.09, vertexColors: true, sizeAttenuation: true,
      transparent: true, opacity: 0.95, depthWrite: false,
    }));
    this.points.frustumCulled = false;
    this.scene.add(this.points);
  }

  // Health bar canvas redraw (only when the fill width actually changes)
  // Theme switch: repaint the sky canvas in place, rebake the IBL env from
  // it, re-point fog/hemi and every tinted material. Topology never changes,
  // so a chapter change is pure recolour — no world regeneration, and
  // validateWorld invariants stay untouched.
  applyTheme(theme: WorldTheme) {
    SKY_TOP = theme.sky[0]; SKY_MID = theme.sky[1]; SKY_HORIZON = theme.sky[2];
    HAZE = theme.sky[3]; CLOUD = theme.sky[4];
    genSkyCanvas(this.skyCv);
    if (this.skyMat.map) this.skyMat.map.needsUpdate = true;
    // image-based ambient follows the sky: rebake the PMREM from the repaint
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    pmrem.compileEquirectangularShader();
    const envSrc = new THREE.CanvasTexture(this.skyCv);
    envSrc.mapping = THREE.EquirectangularReflectionMapping;
    envSrc.colorSpace = THREE.SRGBColorSpace;
    const oldEnv = this.scene.environment;
    this.scene.environment = pmrem.fromEquirectangular(envSrc).texture;
    envSrc.dispose();
    pmrem.dispose();
    if (oldEnv) oldEnv.dispose();
    const f = this.scene.fog as THREE.Fog;
    f.color.setRGB(theme.fog[0] / 255, theme.fog[1] / 255, theme.fog[2] / 255);
    this.hemi.color.setRGB(theme.hemi.sky[0] / 255, theme.hemi.sky[1] / 255,
      theme.hemi.sky[2] / 255);
    this.hemi.groundColor.setRGB(theme.hemi.ground[0] / 255,
      theme.hemi.ground[1] / 255, theme.hemi.ground[2] / 255);
    for (const { m, slot } of this.tintReg) {
      const t = slot === 'ground' ? theme.ground
        : slot === 'wall' ? theme.wall : theme.veg[slot as 'trunk'];
      m.color.setRGB(t[0] / 255, t[1] / 255, t[2] / 255);
    }
    const g = theme.grade;
    const u = this.gradePass.uniforms;
    u.desat.value = g.desat;
    (u.mul.value as THREE.Vector3).set(g.mul[0], g.mul[1], g.mul[2]);
    (u.lift.value as THREE.Vector3).set(g.lift[0], g.lift[1], g.lift[2]);
    // shadows are baked once; a new palette deserves a fresh bake
    this.renderer.shadowMap.needsUpdate = true;
  }

  // Swap a remote slot's rig for one in this player's avatar hue. Geometry
  // carries the palette as vertex colours (the material stays free for the
  // hit-flash tint), so uniqueness means rebuilding — done only when a slot
  // changes hands, never per frame.
  private rebuildRemoteRig(i: number, hue: number) {
    const old = this.remoteRigs[i];
    if (!old) return;
    this.scene.remove(old.group);
    old.body.geometry.dispose();
    old.legL.geometry.dispose();
    old.legR.geometry.dispose();
    old.mat.dispose();
    const rig = buildMarine(hue);
    rig.group.rotation.order = 'YXZ';
    this.scene.add(rig.group);
    this.remoteRigs[i] = rig;
  }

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
    this.wpnCam.aspect = RENDER_W / RENDER_H;
    this.wpnCam.updateProjectionMatrix();
    this.renderer.setSize(RENDER_W * 2, RENDER_H * 2, false);
    this.composer.setSize(RENDER_W * 2, RENDER_H * 2);
  }

  // Day/night grading (P2 #12): cheap per-frame tint of sky dome, clouds, fog,
  // sun and ambient — no sky re-bake, no shadow re-render (the shadow map is
  // baked once, so the light direction stays fixed and shadows stay coherent).
  // phase 0 = noon, 0.5 = midnight; the painted sun disc dims into a moon.
  setDayNight(phase: number) {
    const day = 0.5 + 0.5 * Math.cos(phase * PI * 2);   // 1 noon .. 0 midnight
    this.dayAmt = day;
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
    // sun: warm daylight -> dim cool moonlight (direction fixed: baked
    // shadows), tinted by the active theme's sun colour
    const tsun = activeTheme().sun;
    this.sun.intensity = 0.04 + 2.86 * day;
    this.sun.color.setRGB((0.55 + 0.45 * day) * tsun[0] / 255,
      (0.65 + 0.27 * day) * tsun[1] / 255, (1.0 - 0.21 * day) * tsun[2] / 255);
    this.hemi.intensity = 0.05 + 0.27 * day;
    this.scene.environmentIntensity = 0.08 + 0.42 * day;
  }

  // Test hook: how many projectile meshes are currently visible
  visibleProjectiles(): number {
    let n = 0;
    for (const m of this.projModels) if (m.visible) n++;
    return n;
  }

  // First-person weapon overlay: poses the active 3D viewmodel (bob, recoil,
  // switch dip, sprint tilt, action parts, muzzle flash) in its own scene;
  // rendered after the world pass.
  private renderViewmodel(p: Player, time: number, rdt: number) {
    const cur = Math.max(0, Math.min(6, p.currentWeapon | 0));
    for (let i = 0; i < this.wpnModels.length; i++)
      this.wpnModels[i].group.visible = i === cur;
    const wm = this.wpnModels[cur];
    // weapon switch: a quick dip-and-raise so swaps read as a motion
    if (cur !== this.lastWpn) { this.switchT = 0.22; this.lastWpn = cur; }
    if (this.switchT > 0) this.switchT -= rdt;
    const dip = this.switchT > 0
      ? Math.sin((1 - this.switchT / 0.22) * PI) : 0;
    // sprint: the gun leans and drops slightly, eased in/out
    const tiltT = p.sprinting ? 1 : 0;
    this.wpnTilt += (tiltT - this.wpnTilt) * Math.min(1, rdt * 8);
    const bobX = Math.sin(p.bobPhase) * p.bobAmount * 0.015;
    const bobY = Math.abs(Math.cos(p.bobPhase)) * p.bobAmount * 0.02;
    const k = p.weaponTimer > 0 ? Math.min(1, p.weaponTimer / 0.15) : 0;
    // landing sink rides the viewmodel too, slightly weaker than the camera
    const landSink = p.landT > 0
      ? Math.sin(Math.min(1, p.landT / 0.16) * PI) * 0.03 : 0;
    // held low-right and yawed so the side profile reads (classic FPS pose).
    // High enough that the gloved hands stay above the HUD ammo box — the
    // arms enter from the bottom corner, hands read on the grips.
    this.wpnRoot.position.set(
      0.12 + bobX + this.wpnTilt * 0.03,
      -0.17 + bobY - dip * 0.22 - this.wpnTilt * 0.06 - landSink,
      -0.86 + k * 0.05);
    this.wpnRoot.rotation.set(
      0.05 + k * 0.3 + dip * 0.5 + this.wpnTilt * 0.12,
      0.15 - this.wpnTilt * 0.22,
      -this.wpnTilt * 0.14);
    this.wpnRoot.scale.setScalar(0.95);
    // action parts: slide racks back, pump cycles, barrels spin, glow pulses
    if (wm.slide) wm.slide.position.z = k * 0.055;
    if (wm.pump) wm.pump.position.z = Math.sin(k * PI) * 0.055;
    if (wm.spin) {
      if (p.weaponTimer > 0) this.spinA += rdt * 22;
      wm.spin.rotation.z = this.spinA;
    }
    if (wm.glowMat) {
      const g = 1 + k * 0.9;
      wm.glowMat.color.setRGB(g, g, g);
    }
    const firing = p.weaponTimer > 0.08 && cur !== 0;
    wm.flash.visible = firing;
    if (firing) wm.flash.scale.setScalar(1.05 + 0.4 * Math.sin(time * 70));
  }

  // ---- combat FX pools: bullet tracers + ground shockwave rings ----------
  // Both are additive, depth-write-off meshes recycled from a fixed pool so
  // the hottest fight never allocates: 16 tracers, 8 rings.
  private buildFxPools() {
    for (let i = 0; i < 16; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 0, depthWrite: false,
        blending: THREE.AdditiveBlending, fog: false,
      });
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.025, 1), mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      this.tracers.push({ mesh, mat, t: 0, life: 1 });
    }
    const ringGeo = new THREE.RingGeometry(0.82, 1, 28);
    ringGeo.rotateX(-Math.PI / 2); // lie flat on the ground plane
    for (let i = 0; i < 8; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 0, depthWrite: false,
        side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false,
      });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      this.rings.push({ mesh, mat, t: 0, life: 1, r0: 0, r1: 1 });
    }
  }

  // Bullet tracer: a thin additive streak from (x0,y0,z0) to (x1,y1,z1) that
  // fades over ~0.08 s — sells hitscan speed and aim direction. Inputs are
  // map-space (x, y) + height z, converted to the scene's (x, height, y).
  spawnTracer(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number,
              color: number) {
    const tr = this.tracers.find(t => t.t <= 0) ?? this.tracers[0];
    const ax = x0, ay = z0, az = y0;
    const bx = x1, by = z1, bz = y1;
    const len = Math.hypot(bx - ax, by - ay, bz - az) || 0.001;
    tr.mesh.position.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
    tr.mesh.lookAt(bx, by, bz);
    tr.mesh.scale.set(1, 1, len);
    tr.mat.color.setHex(color);
    tr.mat.opacity = 0.9;
    tr.life = tr.t = 0.08;
    tr.mesh.visible = true;
  }

  // Expanding shockwave ring on the ground (explosions, nova blasts).
  spawnRing(x: number, y: number, color: number, r0: number, r1: number, life: number) {
    const rg = this.rings.find(r => r.t <= 0) ?? this.rings[0];
    rg.mesh.position.set(x, terrainH(x, y) + 0.06, y);
    rg.mat.color.setHex(color);
    rg.r0 = r0; rg.r1 = r1;
    rg.life = rg.t = life;
    rg.mesh.visible = true;
  }

  private updateFxPools(rdt: number) {
    for (const tr of this.tracers) {
      if (tr.t <= 0) continue;
      tr.t -= rdt;
      if (tr.t <= 0) { tr.mesh.visible = false; tr.mat.opacity = 0; continue; }
      tr.mat.opacity = 0.9 * (tr.t / tr.life);
    }
    for (const rg of this.rings) {
      if (rg.t <= 0) continue;
      rg.t -= rdt;
      if (rg.t <= 0) { rg.mesh.visible = false; rg.mat.opacity = 0; continue; }
      const prog = 1 - rg.t / rg.life;
      const ease = 1 - (1 - prog) * (1 - prog); // fast out, soft settle
      const r = rg.r0 + (rg.r1 - rg.r0) * ease;
      rg.mesh.scale.set(r, 1, r);
      rg.mat.opacity = 0.75 * (1 - prog);
    }
  }

  // Campaign reach-goal beacon: a tall translucent light column, a ground
  // ring scaled to the goal radius and a floating gem. Additive blending
  // lets the bloom pass pick it up from across the map.
  private buildBeacon() {
    this.beaconBeamMat = new THREE.MeshBasicMaterial({
      color: 0xffd24a, transparent: true, opacity: 0.22, depthWrite: false,
      side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false,
    });
    this.beaconBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.55, 9, 12, 1, true), this.beaconBeamMat);
    this.beaconBeam.position.y = 4.5;
    this.beaconRingMat = new THREE.MeshBasicMaterial({
      color: 0xffe878, transparent: true, opacity: 0.8, depthWrite: false,
      side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false,
    });
    this.beaconRing = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.72, 28), this.beaconRingMat);
    this.beaconRing.rotation.x = -PI / 2;
    this.beaconRing.position.y = 0.08;
    this.beaconGem = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.24, 0),
      new THREE.MeshBasicMaterial({
        color: 0xfff2a0, transparent: true, opacity: 0.95,
        blending: THREE.AdditiveBlending, fog: false,
      }));
    this.beaconGem.position.y = 1.5;
    this.beaconGroup.add(this.beaconBeam, this.beaconRing, this.beaconGem);
    this.beaconGroup.visible = false;
    this.scene.add(this.beaconGroup);
  }

  render(p: Player, enemies: Enemy[], projectiles: Projectile[], pickups: Pickup[],
         particles: Particle[], time: number, remotes: RemoteSprite[],
         beacon?: { x: number; y: number; r: number } | null) {
    const prevT = this.lastRenderT;
    const rdt = prevT < 0 ? 0.016 : Math.max(0, Math.min(0.1, time - prevT));
    const timeReset = prevT >= 0 && time < prevT;
    this.lastRenderT = time;
    this.setDayNight((time / DAY_LENGTH) % 1);
    if (beacon) {
      this.beaconGroup.visible = true;
      this.beaconGroup.position.set(beacon.x, terrainH(beacon.x, beacon.y), beacon.y);
      const pulse = 0.5 + 0.5 * Math.sin(time * 3.2);
      this.beaconBeam.scale.set(1 + pulse * 0.18, 1, 1 + pulse * 0.18);
      this.beaconBeamMat.opacity = 0.16 + 0.14 * pulse;
      this.beaconRing.scale.setScalar((beacon.r / 0.72) * (1 + pulse * 0.08));
      this.beaconRingMat.opacity = 0.55 + 0.35 * pulse;
      this.beaconGem.rotation.y = time * 2.0;
      this.beaconGem.position.y = 1.5 + Math.sin(time * 2.3) * 0.18;
    } else {
      this.beaconGroup.visible = false;
    }
    // Follow the terrain smoothly instead of sampling it raw every frame:
    // hills and the per-cell height mask would otherwise make the view hop.
    // Teleports/respawns and a fresh run snap immediately; normal steps ease.
    const gY = terrainH(p.x, p.y);
    if (!this.camInit || timeReset ||
        Math.hypot(p.x - this.camLastX, p.y - this.camLastY) > 2) {
      this.camGroundY = gY;
      this.camInit = true;
    } else {
      const k = 1 - Math.exp(-rdt * 7.5);
      this.camGroundY += (gY - this.camGroundY) * k;
    }
    this.camLastX = p.x;
    this.camLastY = p.y;
    // Landing sink: a short sine dip right after touchdown sells the weight
    // of the hop; sprint FOV kick widens the view a few degrees with speed.
    const landDip = p.landT > 0
      ? Math.sin(Math.min(1, p.landT / 0.16) * PI) * 0.045 : 0;
    this.camera.position.set(p.x, EYE + this.camGroundY + p.jumpZ - landDip, p.y);
    const wantKick = p.sprinting ? 6 : 0;
    this.fovKick += (wantKick - this.fovKick) * Math.min(1, rdt * 5);
    if (this.baseVFov && Math.abs(this.camera.fov - (this.baseVFov + this.fovKick)) > 0.01) {
      this.camera.fov = this.baseVFov + this.fovKick;
      this.camera.updateProjectionMatrix();
    }
    this.camera.rotation.y = -p.angle * PI / 180 - PI / 2;
    // pitch is a screen-pixel horizon shift; convert to a look angle
    this.camera.rotation.x = Math.atan(p.pitch * 0.0025367);

    let shI = 0; // ground-shadow pool cursor (enemies, then pickups, then remotes)

    // enemies: low-poly rigs standing on the local ground, swinging legs,
    // smoothed facing, hit/telegraph tints and death squash
    for (let i = 0; i < enemies.length && i < this.enemyRigs.length; i++) {
      const e = enemies[i];
      const rig = this.enemyRigs[i];
      const g0 = terrainH(e.x, e.y);
      const bar = this.hpBars[i];
      bar.sprite.visible = false;
      rig.group.visible = false;
      if (!e.inPlay) continue;               // pool slot not spawned (waves)
      const dead = e.state === ENTITY_DEAD;
      if (dead) continue;
      rig.group.visible = true;
      // pool slots recycle species: swap the shared per-type geometry in
      if (this.enemyGeoType[i] !== e.type) {
        this.enemyGeoType[i] = e.type;
        const g = getCritterGeo(e.type);
        rig.body.geometry = g.body;
        rig.legL.geometry = g.legL;
        rig.legR.geometry = g.legR;
      }
      const scale = (ENEMY_SCALE[e.type] ?? 0.75) *
        (e.boss ? 2.4 : e.elite ? 1.7 : 1);
      const dying = e.state === ENTITY_DYING;
      const walking = e.state === ENTITY_WALKING;
      rig.group.position.set(e.x, g0, e.y);
      // facing: yaw eases toward the movement direction (map +y = three +z)
      const dx = e.x - this.enemyPrevX[i], dy = e.y - this.enemyPrevY[i];
      let yaw = this.enemyYaw[i];
      if (this.enemyHadPrev[i] && dx * dx + dy * dy > 1e-8) {
        const target = Math.atan2(dx, dy);
        let d = target - yaw;
        while (d > PI) d -= 2 * PI;
        while (d < -PI) d += 2 * PI;
        yaw += d * Math.min(1, rdt * 10);
      }
      this.enemyYaw[i] = yaw;
      this.enemyPrevX[i] = e.x;
      this.enemyPrevY[i] = e.y;
      this.enemyHadPrev[i] = 1;
      rig.group.rotation.y = yaw;
      // walk cycle: pendulum legs while striding
      const swing = walking ? Math.sin(e.animPhase) * 0.55 : 0;
      rig.legL.rotation.x = swing;
      rig.legR.rotation.x = -swing;
      // body language: stride bob + waddle roll + forward lean while moving,
      // a slow breathing pulse while idle, and a backward topple when dying
      let bob = 0, roll = 0, pitch = 0, breathe = 1;
      if (walking) {
        bob = Math.abs(Math.sin(e.animPhase)) * 0.05;
        roll = Math.sin(e.animPhase) * 0.07;
        pitch = 0.07;
      } else if (!dying) {
        breathe = 1 + Math.sin(time * 2.2 + i * 1.7) * 0.012;
      }
      if (dying) {
        if (this.enemyDieT[i] < 0) this.enemyDieT[i] = time;
        const prog = Math.min(1, (time - this.enemyDieT[i]) / 0.45);
        pitch = -prog * 1.45;                 // fall backwards around the feet
        bob = -prog * 0.10;                   // sink a little while toppling
        roll = Math.sin(prog * PI) * 0.25;    // sideways wobble on the way down
      } else {
        this.enemyDieT[i] = -1;
      }
      if (!dying && e.windupTimer > 0) {
        // attack telegraph: coil forward and tuck in (the orange tint below
        // sells the same moment from further away)
        pitch += 0.16;
        breathe *= 0.96;
      }
      if (!dying && e.dashUntil > 0) {
        // charger dash: lean hard into the burst
        pitch += 0.24;
      }
      if (!dying && e.type === ENEMY_FROG && walking) {
        // springy double-time hop instead of the generic waddle
        bob = Math.abs(Math.sin(e.animPhase * 2)) * 0.10;
        rig.legL.rotation.x = -0.25 + swing * 0.45;
        rig.legR.rotation.x = -0.25 - swing * 0.45;
      }
      rig.group.position.y = g0 + bob;
      rig.group.rotation.z = roll;
      rig.group.rotation.x = pitch;
      rig.group.scale.set(
        scale * breathe,
        (dying ? scale * 0.45 : scale) * breathe,
        scale * breathe);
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
      if (e.enraged && !dying) {
        // enrage phase: a slow red throb — distinct from the fast windup
        // flicker, so a boss below its enrage threshold reads as angry even
        // at a glance from across the arena
        const f = 0.16 + 0.10 * Math.sin(time * 6);
        cr *= 1 + f; cg *= 1 - f * 0.55; cb *= 1 - f * 0.55;
      }
      if (dying) { cr = 1.4; cg = 0.5; cb = 0.5; }
      rig.mat.color.setRGB(cr, cg, cb);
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
        sh.position.set(e.x, g0 + 0.02, e.y);
        sh.scale.set(r, r, 1);
      }
    }

    // projectiles: bright low-poly meshes hovering just above the floor.
    // The game filters dead projectiles out of the array every frame, so
    // indices past the array length must be hidden explicitly — otherwise
    // spent shots (kill hits, misses into walls, lifetime timeouts) keep
    // their last mesh and hang in the air forever.
    for (let i = 0; i < projectiles.length && i < this.projModels.length; i++) {
      const pj = projectiles[i];
      const m = this.projModels[i];
      if (!pj.active) { m.visible = false; continue; }
      m.visible = true;
      if (this.projType[i] !== pj.type) {
        this.projType[i] = pj.type;
        const nm = makeProjectile(pj.type);
        m.geometry = nm.geometry;
        m.material = nm.material as THREE.Material;
      }
      m.position.set(pj.x, 0.50 + terrainH(pj.x, pj.y), pj.y);
      if (pj.type === 0) m.rotation.y = Math.atan2(pj.dx, pj.dy);
      else m.rotation.y = time * 3 + i;
    }
    for (let i = projectiles.length; i < this.projModels.length; i++)
      this.projModels[i].visible = false;

    // pickups: spinning low-poly models + ground shadows
    // collectible treats breathe (crystal / diamond glow pulse)
    pulsePickupGlow(time);
    for (let i = 0; i < pickups.length && i < this.pickupModels.length; i++) {
      const pk = pickups[i];
      const m = this.pickupModels[i];
      if (!pk.active) { m.visible = false; continue; }
      m.visible = true;
      if (this.pickupType[i] !== pk.type) {
        this.pickupType[i] = pk.type;
        const nm = makePickup(pk.type);
        m.geometry = nm.geometry;
        m.material = nm.material as THREE.Material;
      }
      const bob = Math.sin(pk.bobPhase) * 0.05;
      m.position.set(pk.x, terrainH(pk.x, pk.y) + bob, pk.y);
      m.rotation.y = time * 2 + pk.bobPhase;
      // spawn pop: pickups grow in over a quarter second when they appear
      const k = pk.popT > 0 ? 0.3 + 0.7 * (1 - pk.popT / 0.25) : 1;
      m.scale.setScalar(k);
      const sh = this.shadows[shI++];
      sh.visible = true;
      sh.position.set(pk.x, 0.02 + terrainH(pk.x, pk.y), pk.y);
      sh.scale.set(0.24, 0.24, 1);
    }

    // remote players: marine rigs + health bars + nametags + shadows
    let tagUsed = 0;
    for (let i = 0; i < remotes.length && i < this.remoteRigs.length; i++) {
      const r = remotes[i];
      // slot changes hands (or first sighting): rebuild in this player's hue
      const nk = r.name ?? '';
      if (nk && this.remoteKeys[i] !== nk) {
        this.remoteKeys[i] = nk;
        this.rebuildRemoteRig(i, avatarHue(nk));
      }
      const rig = this.remoteRigs[i];
      rig.group.visible = true;
      rig.group.rotation.y = Math.atan2(
        Math.cos(r.angle * PI / 180), Math.sin(r.angle * PI / 180));
      // smooth stride + stride bob while the snapshot says they're walking
      const swing = r.frame ? Math.sin(time * 10 + i * 2.1) * 0.5 : 0;
      rig.legL.rotation.x = swing;
      rig.legR.rotation.x = -swing;
      const rg = terrainH(r.x, r.y) + (r.jz || 0);
      rig.group.position.set(
        r.x, rg + (r.frame ? Math.abs(Math.sin(time * 10 + i * 2.1)) * 0.03 : 0), r.y);
      rig.group.rotation.z = r.frame ? Math.sin(time * 10 + i * 2.1) * 0.05 : 0;
      rig.group.scale.setScalar(0.78);
      const bar = this.hpBars[this.enemyRigs.length + i];
      const frac = r.hp < 100 ? Math.max(0, r.hp / 100) : -1;
      if (frac >= 0) {
        this.drawBar(bar, frac);
        bar.sprite.visible = true;
        bar.sprite.position.set(r.x, 0.88 + rg, r.y);
        bar.sprite.scale.set(0.55, 0.075, 1);
      } else bar.sprite.visible = false;
      // nickname above the head: sits over the health bar, ~1 font-pixel
      // tall per 0.01 world units keeps it small next to the ~1-unit marine
      const tag = this.nameTags[i];
      if (r.name) {
        const col = r.nc ?? 0xff90f090;
        const key = r.name + '|' + col;
        if (tag.key !== key) {
          (tag.sprite.material as THREE.SpriteMaterial).map = nameTagTex(r.name, col);
          tag.key = key;
        }
        tag.sprite.visible = true;
        tag.sprite.position.set(r.x, rg + 1.02, r.y);
        const tw = (tag.sprite.material as THREE.SpriteMaterial).map!.image as HTMLCanvasElement;
        tag.sprite.scale.set(tw.width * 0.01, tw.height * 0.01, 1);
        tagUsed++;
      } else tag.sprite.visible = false;
      const sh = this.shadows[shI++];
      sh.visible = true;
      sh.position.set(r.x, 0.02 + terrainH(r.x, r.y), r.y);
      sh.scale.set(0.48, 0.48, 1);
    }
    // hide whatever pool slots this frame did not use (shadows + nametags)
    for (; shI < this.shadows.length; shI++) this.shadows[shI].visible = false;
    for (; tagUsed < this.nameTags.length; tagUsed++)
      this.nameTags[tagUsed].sprite.visible = false;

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
    this.updateFxPools(rdt);

    // animated atmosphere: scrolling lava + pulsing glow + flickering lava
    // lights, drifting clouds
    if (this.lavaTex) {
      this.lavaTex.offset.y = (time * 0.0625) % 1;   // 8 px/s over a 128 px tile
      if (this.lavaMat) {
        const glow = 1 + 0.10 * Math.sin(time * 3);
        const hb = activeTheme().hazard.base;
        this.lavaMat.color.setRGB(glow * hb[0] / 255, glow * hb[1] / 255,
          glow * hb[2] / 255);
      }
    }
    this.lavaLights.forEach((l, i) => {
      l.intensity = 9 * (0.82 + 0.18 * Math.sin(time * 6.3 + i * 2.1)
                        + 0.08 * Math.sin(time * 17 + i));
    });
    this.cloudTex1.offset.x = (-time * 0.0035) % 1;
    this.cloudTex2.offset.x = (time * 0.006) % 1;
    this.windU.value = time;

    // Night atmosphere: stars fade in overhead (camera-locked), fireflies
    // drift low around the player; the storm washes both out.
    const night = 1 - this.dayAmt;
    if (this.starPts) {
      const sm = this.starPts.material as THREE.PointsMaterial;
      sm.opacity = Math.pow(night, 1.4) * (1 - 0.85 * this.wet) * 0.9;
      // cosmic themes keep their star field at any hour
      if (activeTheme().starSky) sm.opacity = Math.max(sm.opacity, 0.9);
      this.starPts.visible = sm.opacity > 0.02;
      this.starPts.position.copy(this.camera.position);
    }
    if (this.flyPts) {
      const fm = this.flyPts.material as THREE.PointsMaterial;
      fm.opacity = night * (1 - this.wet) * 0.85;
      this.flyPts.visible = fm.opacity > 0.02;
      if (this.flyPts.visible) {
        for (let i = 0; i < this.FLY_N; i++) {
          const ph = this.flyPh[i];
          this.flyPos[i * 3] = this.flyBase[i * 3] + Math.sin(time * 0.5 + ph) * 1.1;
          this.flyPos[i * 3 + 1] = this.camGroundY + 0.35 +
            0.45 * (0.5 + 0.5 * Math.sin(time * 0.9 + ph * 2));
          this.flyPos[i * 3 + 2] = this.flyBase[i * 3 + 2] + Math.cos(time * 0.4 + ph) * 1.1;
        }
        (this.flyPts.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
        this.flyPts.position.set(this.camera.position.x, 0, this.camera.position.z);
      }
    }

    // muzzle flash light rides with the camera
    const wt = p.weaponTimer;
    this.muzzle.intensity = wt > 0.08 ? Math.min(1, (wt - 0.08) / 0.07) * 14 : 0;
    this.muzzle.position.copy(this.camera.position);

    // lava flow: scroll the baked crust texture + a slow heat pulse
    if (this.lavaTex && this.lavaMat) {
      this.lavaTex.offset.x = (time * 0.02) % 1;
      const pulse = 0.92 + 0.08 * Math.sin(time * 1.7);
      const hb2 = activeTheme().hazard.base;
      this.lavaMat.color.setRGB(pulse * hb2[0] / 255, pulse * hb2[1] / 255,
        pulse * hb2[2] / 255);
    }

    // Weather (P2 #12): rain streaks wrapping around the camera, storm
    // grading (gray fog/sky, dim sun, denser fog) and random lightning.
    // setDayNight() above resets the tinted values each frame, so this block
    // modulates on top of the fresh baseline every tick.
    this.wet += (this.weather - this.wet) * Math.min(1, rdt * 0.7);
    if (this.weather === 0 && this.wet < 0.005) this.wet = 0;
    const rain = this.rainPts!;
    // precipitation follows the theme: rain streaks (storm-only), slow swaying
    // snow, rising embers, or nothing at all
    const mode = activeTheme().precip;
    const rm = rain.material as THREE.PointsMaterial;
    if (this.rainMode !== mode) {
      this.rainMode = mode;
      rm.map = mode === 'rain' ? this.rainStreakTex : dotTexture();
      rm.size = mode === 'rain' ? 0.16 : mode === 'snow' ? 0.13 : 0.1;
      if (mode === 'snow') rm.color.setRGB(1, 1, 1);
      else if (mode === 'embers') rm.color.setRGB(1, 0.55, 0.25);
      else rm.color.setRGB(0.82, 0.87, 0.95);
      rm.needsUpdate = true;
    }
    rain.visible = mode !== 'none' && (mode === 'rain' ? this.wet > 0.01 : true);
    if (rain.visible) {
      const pos = this.rainPos;
      const cx = this.camera.position.x, cy = this.camera.position.y;
      const cz = this.camera.position.z;
      const hb = this.RAIN_BOX / 2;
      const fall = mode === 'snow' ? 0.12 : mode === 'embers' ? -0.1 : 1;
      for (let i = 0; i < this.RAIN_N; i++) {
        const j = i * 3;
        pos[j + 1] -= this.rainSpd[i] * fall * rdt;
        pos[j] += (mode === 'snow' ? Math.sin(time * 1.7 + i) * 0.5 : 1.2) * rdt;
        if (pos[j + 1] < cy - this.RAIN_H / 2 || pos[j + 1] > cy + this.RAIN_H / 2) {
          pos[j + 1] = pos[j + 1] < cy ? cy + this.RAIN_H / 2 : cy - this.RAIN_H / 2;
          pos[j] = cx + (Math.random() - 0.5) * this.RAIN_BOX;
          pos[j + 2] = cz + (Math.random() - 0.5) * this.RAIN_BOX;
        }
        if (pos[j] - cx > hb) pos[j] -= this.RAIN_BOX;
        else if (cx - pos[j] > hb) pos[j] += this.RAIN_BOX;
        if (pos[j + 2] - cz > hb) pos[j + 2] -= this.RAIN_BOX;
        else if (cz - pos[j + 2] > hb) pos[j + 2] += this.RAIN_BOX;
      }
      (rain.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      rm.opacity = mode === 'rain' ? 0.7 * this.wet : mode === 'snow' ? 0.85 : 0.8;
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

    // first-person weapon overlay pose (its own scene, drawn last)
    this.renderViewmodel(p, time, rdt);

    if (this.quality === QUALITY_LOW)
      this.renderer.render(this.scene, this.camera);
    else
      this.composer.render();
    // weapon pass on top with a cleared depth buffer: the viewmodel floats
    // over the world instead of clipping into walls
    this.renderer.autoClear = false;
    this.renderer.clearDepth();
    this.renderer.render(this.wpnScene, this.wpnCam);
    this.renderer.autoClear = true;
  }
}