// ---- world themes: eight unique map identities -----------------------------
//
// The 64×64 topology (zones, connectivity, spawn safety) is theme-agnostic —
// it stays the validated skeleton every suite checks. A theme re-skins the
// world on top of it: sky/fog/light palette, ground + wall tints, vegetation
// colours, hazard-pool palette and the precipitation mode. Switching themes
// is a recolour pass (materials + sky repaint), never a world regeneration,
// so a chapter change can swap identities mid-session without invalidating
// validateWorld invariants.
//
// Palette convention: RGB triplets 0..255; sky entries are [top, mid,
// horizon, haze, cloud]; veg tints MULTIPLY the per-species instance colours
// (material.color), so values near white keep the shipped look (the 'briar'
// theme is exactly the original palette).

export type RGB = [number, number, number];

export interface WorldTheme {
  id: string;
  sky: [RGB, RGB, RGB, RGB, RGB];   // top / mid / horizon / haze / cloud
  sun: RGB;                          // directional light colour
  sunIntensity: number;
  hemi: { sky: RGB; ground: RGB };   // hemisphere fill
  fog: RGB;                          // distance fog colour
  ground: RGB;                       // floor material tint (multiplier)
  wall: RGB;                         // wall material tint (multiplier)
  veg: {
    trunk: RGB; canopy: RGB; pine: RGB; bush: RGB;
    rock: RGB; flower: RGB; stem: RGB;
  };
  hazard: { base: RGB; glow: RGB; kind: string };  // pool look + pulse tint
  // per-theme texture weathering applied as a post-pass over the generated
  // canvases (snow caps, cracks, strata, moss, wet sheen, grain) — this is
  // what makes winter stone read as snowed basalt instead of tinted stone.
  tex: {
    snowCap: number;  // 0..1 white cap + speckle on top faces
    cracks: number;   // 0..1 dark crack veins
    strata: number;   // 0..1 horizontal sediment banding
    moss: number;     // 0..1 moss/lichen patches
    wet: number;      // 0..1 dark wet lower band + sheen
    grain: number;    // 0..1 noise grain strength
    floor: number;    // 0..1 floor hue push toward theme.ground (tints
                      // alone cannot turn green grass into sand)
  };
  precip: 'rain' | 'snow' | 'embers' | 'none';
  starSky: boolean;                  // stars visible regardless of time of day
  // full-frame colour grade (post pass): desaturate toward luma, multiply,
  // additive lift — linear values, NOT 0..255. This is what makes a theme
  // read instantly (green grass turns snowy/ash/sand), because plain
  // material tints can only darken hues, never desaturate them.
  grade: { desat: number; mul: [number, number, number]; lift: [number, number, number] };
  // layout knobs for the world generator: per-theme rng seeds and densities
  // make every identity a genuinely different map, not just a recolour.
  // briar keeps the shipped seeds/counts so its world stays byte-identical.
  layout: {
    seed: number;          // obstacle scatter
    propSeed: number;      // vegetation/props
    organicSeed: number;   // organic solids (bushes/rocks clusters)
    pillarSeed: number;    // fortress log pillars
    scatterTarget: number; // how many obstacles the scatter places
    poolSeed: number;      // 0 = shipped hand-placed hazard pools
    pools: number;         // hazard pool count when poolSeed != 0
    heightAmp: number;     // terrain amplitude multiplier
    landmarks: number;     // themed structure clusters stamped on top
  };
}

// Original shipped palette — the default and the suite's reference look.
const BRIAR: WorldTheme = {
  id: 'briar',
  sky: [[64, 122, 224], [126, 178, 240], [186, 218, 248], [216, 232, 250], [248, 250, 254]],
  sun: [255, 241, 205], sunIntensity: 1.7,
  hemi: { sky: [216, 236, 255], ground: [64, 80, 44] },
  fog: [216, 232, 250],
  ground: [255, 255, 255], wall: [255, 255, 255],
  veg: {
    trunk: [109, 76, 51], canopy: [255, 255, 255], pine: [255, 255, 255],
    bush: [255, 255, 255], rock: [255, 255, 255], flower: [255, 255, 255],
    stem: [74, 122, 52],
  },
  hazard: { base: [255, 255, 255], glow: [255, 255, 255] , kind: 'lava' },
    tex: { snowCap: 0, cracks: 0, strata: 0, moss: 0.5, wet: 0, floor: 0, grain: 0.3 },
  precip: 'rain', starSky: false,
    grade: { desat: 0, mul: [1, 1, 1], lift: [0, 0, 0] },
    layout: { seed: 0x5eedc0de, propSeed: 0xB5070DE, organicSeed: 0x5EEDB10B,
      pillarSeed: 0x10975, scatterTarget: 120, poolSeed: 0,
      pools: 0, heightAmp: 1, landmarks: 0 },
};

export const THEME_IDS = [
  'briar', 'winter', 'ice', 'volcanic', 'desert', 'tropical', 'cosmic',
  'industrial', 'water',
] as const;
export type ThemeId = typeof THEME_IDS[number];

export const THEMES: Record<ThemeId, WorldTheme> = {
  briar: BRIAR,
  winter: {
    id: 'winter',
    sky: [[96, 128, 196], [140, 170, 216], [196, 214, 236], [222, 232, 244], [250, 252, 255]],
    sun: [224, 232, 255], sunIntensity: 1.35,
    hemi: { sky: [214, 228, 248], ground: [150, 160, 176] },
    fog: [222, 232, 244],
    ground: [232, 238, 248], wall: [226, 232, 242],
    veg: {
      trunk: [92, 74, 60], canopy: [196, 214, 208], pine: [172, 198, 190],
      bush: [206, 220, 226], rock: [214, 220, 230], flower: [236, 240, 250],
      stem: [150, 170, 150],
    },
    hazard: { base: [120, 190, 220], glow: [160, 230, 255] , kind: 'ice' }, // frozen brine
    tex: { snowCap: 0.85, cracks: 0.15, strata: 0.1, moss: 0, wet: 0.15, floor: 0.8, grain: 0.4 },
    precip: 'snow', starSky: false,
    grade: { desat: 0.55, mul: [1, 1.02, 1.06], lift: [0.02, 0.03, 0.05] },
    layout: { seed: 0x1a2b3c4d, propSeed: 0x2b3c4d5e, organicSeed: 0x3c4d5e6f,
      pillarSeed: 0x4d5e6f70, scatterTarget: 90, poolSeed: 0x515051,
      pools: 4, heightAmp: 0.8, landmarks: 4 },
  },
  ice: {
    id: 'ice',
    sky: [[48, 84, 168], [86, 138, 208], [150, 196, 236], [200, 226, 246], [240, 248, 255]],
    sun: [208, 228, 255], sunIntensity: 1.25,
    hemi: { sky: [196, 224, 252], ground: [120, 150, 180] },
    fog: [200, 226, 246],
    ground: [206, 228, 246], wall: [196, 220, 240],
    veg: {
      trunk: [86, 82, 88], canopy: [168, 214, 236], pine: [140, 196, 226],
      bush: [186, 224, 242], rock: [196, 216, 236], flower: [214, 240, 252],
      stem: [130, 180, 200],
    },
    hazard: { base: [90, 200, 240], glow: [150, 240, 255] , kind: 'ice' }, // cryo rifts
    tex: { snowCap: 0.5, cracks: 0.5, strata: 0.2, moss: 0, wet: 0.5, floor: 0.85, grain: 0.5 },
    precip: 'snow', starSky: false,
    grade: { desat: 0.45, mul: [0.85, 0.95, 1.15], lift: [0, 0.02, 0.05] },
    layout: { seed: 0x60708090, propSeed: 0x708090a0, organicSeed: 0x8090a0b0,
      pillarSeed: 0x90a0b0c0, scatterTarget: 110, poolSeed: 0x616061,
      pools: 5, heightAmp: 0.7, landmarks: 5 },
  },
  volcanic: {
    id: 'volcanic',
    sky: [[56, 32, 40], [110, 52, 44], [188, 92, 52], [214, 140, 90], [250, 200, 150]],
    sun: [255, 176, 120], sunIntensity: 1.5,
    hemi: { sky: [214, 130, 90], ground: [70, 40, 34] },
    fog: [150, 84, 60],
    ground: [120, 96, 92], wall: [128, 100, 96],
    veg: {
      trunk: [58, 44, 40], canopy: [96, 84, 66], pine: [84, 76, 62],
      bush: [110, 92, 70], rock: [96, 84, 82], flower: [255, 150, 60],
      stem: [120, 90, 60],
    },
    hazard: { base: [255, 120, 40], glow: [255, 190, 90] , kind: 'lava' }, // open lava
    tex: { snowCap: 0, cracks: 0.8, strata: 0.3, moss: 0, wet: 0, floor: 0.85, grain: 0.7 },
    precip: 'embers', starSky: false,
    grade: { desat: 0.25, mul: [1.15, 0.75, 0.6], lift: [0.03, 0, 0] },
    layout: { seed: 0x71829304, propSeed: 0x82930415, organicSeed: 0x93041526,
      pillarSeed: 0xa4152637, scatterTarget: 130, poolSeed: 0x717071,
      pools: 7, heightAmp: 1.1, landmarks: 5 },
  },
  desert: {
    id: 'desert',
    sky: [[92, 148, 216], [150, 190, 232], [232, 220, 180], [244, 234, 200], [255, 250, 235]],
    sun: [255, 244, 214], sunIntensity: 1.9,
    hemi: { sky: [244, 234, 200], ground: [168, 138, 92] },
    fog: [238, 226, 190],
    ground: [238, 214, 160], wall: [228, 202, 152],
    veg: {
      trunk: [120, 96, 62], canopy: [168, 176, 96], pine: [140, 156, 92],
      bush: [176, 178, 104], rock: [196, 172, 132], flower: [250, 190, 90],
      stem: [150, 150, 80],
    },
    hazard: { base: [96, 66, 40], glow: [150, 100, 50] , kind: 'tar' }, // tar pits
    tex: { snowCap: 0, cracks: 0.2, strata: 0.9, moss: 0, wet: 0, floor: 0.95, grain: 0.8 },
    precip: 'none', starSky: false,
    grade: { desat: 0.15, mul: [1.12, 1.02, 0.72], lift: [0.02, 0.01, 0] },
    layout: { seed: 0x85a6b7c8, propSeed: 0x96b7c8d9, organicSeed: 0xa7c8d9ea,
      pillarSeed: 0xb8d9eaeb, scatterTarget: 140, poolSeed: 0x818081,
      pools: 3, heightAmp: 1.4, landmarks: 6 },
  },
  tropical: {
    id: 'tropical',
    sky: [[38, 132, 196], [86, 178, 224], [150, 214, 236], [200, 236, 244], [250, 255, 255]],
    sun: [255, 246, 214], sunIntensity: 1.8,
    hemi: { sky: [200, 236, 244], ground: [56, 96, 48] },
    fog: [200, 236, 244],
    ground: [148, 190, 110], wall: [168, 176, 140],
    veg: {
      trunk: [124, 92, 58], canopy: [72, 176, 84], pine: [56, 156, 96],
      bush: [96, 190, 96], rock: [148, 148, 128], flower: [255, 110, 160],
      stem: [60, 150, 60],
    },
    hazard: { base: [90, 170, 60], glow: [150, 240, 110] , kind: 'acid' }, // acid springs
    tex: { snowCap: 0, cracks: 0.1, strata: 0.2, moss: 0.7, wet: 0.3, floor: 0.4, grain: 0.4 },
    precip: 'rain', starSky: false,
    grade: { desat: 0, mul: [0.95, 1.05, 0.9], lift: [0, 0.02, 0] },
    layout: { seed: 0xc9dae8fb, propSeed: 0xdaebfc0c, organicSeed: 0xebfc0d1e,
      pillarSeed: 0xfc0d1e2f, scatterTarget: 95, poolSeed: 0x919091,
      pools: 4, heightAmp: 0.9, landmarks: 4 },
  },
  cosmic: {
    id: 'cosmic',
    sky: [[10, 8, 26], [24, 16, 52], [52, 28, 92], [84, 52, 128], [160, 120, 220]],
    sun: [196, 160, 255], sunIntensity: 1.1,
    hemi: { sky: [120, 90, 200], ground: [40, 28, 66] },
    fog: [40, 24, 72],
    ground: [104, 84, 148], wall: [116, 96, 160],
    veg: {
      trunk: [72, 56, 104], canopy: [80, 200, 220], pine: [120, 90, 220],
      bush: [160, 90, 220], rock: [120, 104, 160], flower: [255, 90, 190],
      stem: [120, 80, 200],
    },
    hazard: { base: [140, 60, 220], glow: [220, 140, 255] , kind: 'rift' }, // void rifts
    tex: { snowCap: 0, cracks: 0.6, strata: 0.4, moss: 0, wet: 0.2, floor: 0.85, grain: 0.9 },
    precip: 'none', starSky: true,
    grade: { desat: 0.35, mul: [0.75, 0.6, 1.2], lift: [0.02, 0, 0.04] },
    layout: { seed: 0x3d4e5f60, propSeed: 0x4e5f6071, organicSeed: 0x5f607182,
      pillarSeed: 0x60718293, scatterTarget: 100, poolSeed: 0xa1a0a1,
      pools: 6, heightAmp: 0.6, landmarks: 6 },
  },
  industrial: {
    id: 'industrial',
    sky: [[84, 92, 104], [116, 124, 136], [156, 160, 168], [180, 184, 190], [210, 214, 218]],
    sun: [224, 220, 210], sunIntensity: 1.3,
    hemi: { sky: [180, 184, 190], ground: [70, 66, 60] },
    fog: [156, 160, 168],
    ground: [128, 124, 118], wall: [140, 136, 130],
    veg: {
      trunk: [86, 70, 54], canopy: [120, 132, 96], pine: [104, 120, 92],
      bush: [128, 138, 104], rock: [132, 128, 124], flower: [190, 170, 90],
      stem: [110, 110, 80],
    },
    hazard: { base: [230, 120, 50], glow: [255, 170, 80] , kind: 'lava' }, // slag runs
    tex: { snowCap: 0, cracks: 0.3, strata: 0.2, moss: 0.1, wet: 0.25, floor: 0.5, grain: 0.5 },
    precip: 'none', starSky: false,
    grade: { desat: 0.3, mul: [1, 0.98, 0.94], lift: [0, 0, 0] },
    layout: { seed: 0xb2c3d4e5, propSeed: 0xc3d4e5f6, organicSeed: 0xd4e5f607,
      pillarSeed: 0xe5f60718, scatterTarget: 125, poolSeed: 0xb1b0b1,
      pools: 5, heightAmp: 1.0, landmarks: 5 },
  },
  water: {
    id: 'water',
    sky: [[40, 120, 180], [90, 170, 215], [160, 215, 235], [200, 232, 240], [245, 250, 255]],
    sun: [255, 248, 224], sunIntensity: 1.75,
    hemi: { sky: [200, 232, 240], ground: [40, 80, 90] },
    fog: [196, 228, 238],
    ground: [110, 145, 145], wall: [125, 145, 148],
    veg: {
      trunk: [116, 88, 56], canopy: [64, 168, 116], pine: [52, 148, 112],
      bush: [86, 182, 128], rock: [128, 148, 148], flower: [255, 150, 120],
      stem: [56, 140, 96],
    },
    hazard: { base: [60, 140, 200], glow: [120, 200, 240], kind: 'water' },
    tex: { snowCap: 0, cracks: 0.2, strata: 0.4, moss: 0.3, wet: 0.7, floor: 0.6, grain: 0.5 },
    precip: 'rain', starSky: false,
    grade: { desat: 0, mul: [0.95, 1.03, 1.08], lift: [0, 0.02, 0.03] },
    layout: { seed: 0x0badcafe, propSeed: 0x0dd1cafe, organicSeed: 0x0babeeca,
      pillarSeed: 0x0cadcafe, scatterTarget: 100, poolSeed: 0x0c0cafed,
      pools: 7, heightAmp: 0.8, landmarks: 4 },
  },
};

// Mutable current identity: modules read activeTheme() at build/recolor time.
// ?theme=<id> boots straight into an identity (dev screenshots, MP client
// landing); the world generator reads it at module scope, so it must run here.
let activeId: ThemeId = 'briar';
if (typeof location !== 'undefined') {
  const q = new URLSearchParams(location.search).get('theme');
  if (q && (THEME_IDS as readonly string[]).includes(q)) activeId = q as ThemeId;
}
export function activeTheme(): WorldTheme { return THEMES[activeId]; }
export function activeThemeId(): ThemeId { return activeId; }
export function setThemeId(id: ThemeId) { activeId = id; }