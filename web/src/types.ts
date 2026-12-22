// === Constants ===
export const SCREEN_W = 1024;
export const SCREEN_H = 768;
// Internal retro resolution. The short side stays 384 px (HUD scale); the
// long side follows the stage aspect so phones get a full-screen image
// without letterboxing. Mutated by setRenderAspect() — importers read the
// live ESM binding.
export let RENDER_W = 512;
export let RENDER_H = 384;
export const RENDER_SCALE = 2;

// Recompute the internal resolution from the stage's pixel aspect.
// Returns true when the value actually changed. The stage size is remembered
// so setRenderScale() can recompute without another resize event.
let stageW = 0, stageH = 0;
let renderScale = 1;
export function setRenderAspect(sw: number, sh: number): boolean {
  if (sw <= 0 || sh <= 0) return false;
  stageW = sw; stageH = sh;
  const aspect = stageW / stageH;
  const base = 384 * renderScale;
  let w: number, h: number;
  if (aspect >= 1) { h = base; w = Math.round(base * aspect); } // landscape
  else { w = base; h = Math.round(base / aspect); }             // portrait
  w = Math.max(240, Math.min(960, w));
  h = Math.max(240, Math.min(960, h));
  if (w === RENDER_W && h === RENDER_H) return false;
  RENDER_W = w;
  RENDER_H = h;
  return true;
}

// Dynamic resolution (perf on low-end phones): trade internal pixels for a
// smooth frame rate. game.ts steps through RES_STEPS while fps sags.
export const RES_STEPS = [1, 0.85, 0.7, 0.55];
export function setRenderScale(scale: number): boolean {
  const s = Math.max(0.5, Math.min(1, scale));
  if (s === renderScale) return false;
  renderScale = s;
  return stageW > 0 && setRenderAspect(stageW, stageH);
}
export function getRenderSize(): { w: number; h: number } {
  return { w: RENDER_W, h: RENDER_H };
}
export const TEX_SIZE = 256;
export const TEX_LOGICAL = 64; // textures are designed on a 64x64 grid (4px blocks)
export const MAP_W = 64;
export const MAP_H = 64;
export const FOV = 66;
export const MAX_ENEMIES = 60;   // enemy sprite/sim pool (waves reuse slots)
export const DAY_LENGTH = 240;   // seconds per full day/night cycle (scene3d)
export const MAX_PROJECTILES = 50;
export const NUM_WALL_TYPES = 16;
export const NUM_SPRITE_TYPES = 13;

// Multiplayer limits
export const MAX_PLAYERS = 8;        // host + 7 joiners per room
export const FRAG_LIMIT = 15;        // deathmatch: first to this many frags wins
export const DM_RESPAWN_DELAY = 2.5; // seconds after a deathmatch death
export const COOP_RESPAWN_DELAY = 3.5; // seconds after a co-op/survival death

// Game modes
export const MODE_COOP = 0;      // classic: clear the level together
export const MODE_SURVIVAL = 1; // endless monster waves, arcade respawn
export const MODE_DM = 2;       // deathmatch: players vs players, frag limit
export const MODE_NAMES = ['CO-OP', 'SURVIVAL', 'DEATHMATCH'];

// Texture atlas indices
export const TEX_WALL_BASE = 0;    // 15 wall textures (wall types 1..15)
export const TEX_ENEMY_BASE = 16;  // 13 critter types x 2 walk frames (16..41)
export const TEX_PICKUP_BASE = 42; // health=42, armor=43, ammo=44, rocketGun=45,
                                   // plasmaGun=46, bfg=47, rocketAmmo=48, plasmaAmmo=49,
                                   // bfgAmmo=50, shells=51, belts=52, coin=53,
                                   // crystal=54, diamond=55
export const TEX_PROJ_BASE = 56;   // rocket=56, plasma=57, fireball=58
export const TEX_FLOOR_BASE = 59;  // grass floor=59
export const TEX_FLOOR_MIP1 = 60;  // box-filtered grass 8x8 (kills far shimmer)
export const TEX_FLOOR_MIP2 = 61;  // box-filtered grass 4x4 (far rows)
export const TEX_PLAYER_BASE = 62; // remote players: 2 walk frames (62..63)
export const TEX_ATLAS_COUNT = 64;

// Pickup types
export const PICKUP_HEALTH = 1;
export const PICKUP_ARMOR = 2;
export const PICKUP_AMMO = 3;
export const PICKUP_ROCKET_GUN = 4;
export const PICKUP_PLASMA_GUN = 5;
export const PICKUP_BFG = 6;
export const PICKUP_ROCKET_AMMO = 7;
export const PICKUP_PLASMA_AMMO = 8;
export const PICKUP_BFG_AMMO = 9;
export const PICKUP_SHELLS = 10;    // shotgun ammo (every weapon has its own)
export const PICKUP_BELTS = 11;     // chaingun ammo
export const PICKUP_COIN = 12;      // score coin
export const PICKUP_CRYSTAL = 13;   // pink crystal: full heal + 20 s invulnerability
export const PICKUP_DIAMOND = 14;   // blue diamond: 5 of them = one nova blast charge
// Crystal / diamond rules
export const INVULN_TIME = 20;      // seconds of invulnerability a crystal grants
export const DIAMONDS_PER_NOVA = 5; // diamonds per nova blast charge
export const NOVA_RADIUS = 10;      // nova blast kills everything within this radius

export const PI = Math.PI;
export const DEG2RAD = PI / 180;
export const RAD2DEG = 180 / PI;

// Player
export const PLAYER_SPEED = 3.4;
export const KEY_TURN_SPEED = 140; // degrees per second (arrow keys)
export const MOUSE_SENS = 0.16;    // degrees per pixel of mouse movement

// Wall types
export const WALL_EMPTY = 0;
export const WALL_STONE = 1;
export const WALL_BRICK = 2;
export const WALL_METAL = 3;
export const WALL_WOOD = 4;
export const WALL_CONCRETE = 5;
export const WALL_GRATE = 6;
export const WALL_DOOR = 7;
export const WALL_CORNER_OUT = 8;
export const WALL_CORNER_IN = 9;
export const WALL_TALL = 10;
export const WALL_LAVA = 11;
export const WALL_CRATE = 12;      // scattered obstacles (see map.ts)
export const WALL_BLOCK = 13;
export const WALL_BARRICADE = 14;
export const WALL_HEDGE = 15;      // leafy forest wall (see textures.ts)

// Enemy types: the "monsters" are universally-adored critters
export const ENEMY_BUNNY = 0;
export const ENEMY_KITTY = 1;
export const ENEMY_PUPPY = 2;
export const ENEMY_CHICK = 3;
export const ENEMY_PIGLET = 4;
export const ENEMY_HAMSTER = 5;
export const ENEMY_PANDA = 6;
export const ENEMY_KOALA = 7;
export const ENEMY_PENGUIN = 8;
export const ENEMY_FENNEC = 9;
export const ENEMY_OWL = 10;
export const ENEMY_FROG = 11;
export const ENEMY_REDPANDA = 12;

// Boss variants (story goals assign one per boss — see CHAPTERS):
export const BOSS_TRAIT_NONE = 0;
export const BOSS_TRAIT_CHARGER = 1;   // periodic dash bursts toward the player
export const BOSS_TRAIT_SUMMONER = 2;  // wakes pool slots as brood minions
export const BOSS_TRAIT_QUAKER = 3;    // melee slams shove the player + shockwave

// Enemy visual scale (fraction of wall height) — small and huggable
export const ENEMY_SCALE: Record<number, number> = {
  0: 0.62, 1: 0.62, 2: 0.68, 3: 0.52, 4: 0.72, 5: 0.52, 6: 0.9, 7: 0.72, 8: 0.68, 9: 0.62,
  10: 0.58, 11: 0.46, 12: 0.7,
};

// Fur color used by the death "pop" particles (fluff cloud, per species)
export const ENEMY_FLUFF: Record<number, [number, number, number]> = {
  [ENEMY_BUNNY]: [250, 250, 250],
  [ENEMY_KITTY]: [240, 170, 90],
  [ENEMY_PUPPY]: [200, 160, 110],
  [ENEMY_CHICK]: [250, 220, 90],
  [ENEMY_PIGLET]: [250, 180, 190],
  [ENEMY_HAMSTER]: [240, 200, 120],
  [ENEMY_PANDA]: [230, 230, 235],
  [ENEMY_KOALA]: [180, 188, 198],
  [ENEMY_PENGUIN]: [230, 240, 248],
  [ENEMY_FENNEC]: [240, 210, 150],
  [ENEMY_OWL]: [186, 150, 104],
  [ENEMY_FROG]: [138, 214, 116],
  [ENEMY_REDPANDA]: [214, 116, 70],
};

// Weapon types
export const WEAPON_FIST = 0;
export const WEAPON_PISTOL = 1;
export const WEAPON_SHOTGUN = 2;
export const WEAPON_CHAINGUN = 3;
export const WEAPON_ROCKET_LAUNCHER = 4;
export const WEAPON_PLASMA = 5;
export const WEAPON_BFG = 6;

// Difficulty (chosen in the menu, persisted in localStorage). Multipliers:
// [horde cap, spawn interval, enemy speed, enemy damage] — everything is 1.0
// on NORMAL, so NORMAL plays exactly like the classic tuning.
export const DIFF_EASY = 0;
export const DIFF_NORMAL = 1;
export const DIFF_NIGHTMARE = 2;
export const DIFFICULTY_NAMES = ['EASY', 'NORMAL', 'NIGHTMARE'];
export const DIFFICULTY_MUL: Record<number, [number, number, number, number]> = {
  [DIFF_EASY]: [0.7, 1.5, 0.85, 0.6],
  [DIFF_NORMAL]: [1, 1, 1, 1],
  [DIFF_NIGHTMARE]: [1.4, 0.6, 1.2, 1.5],
};

// Entity states
export const ENTITY_IDLE = 0;
export const ENTITY_WALKING = 1;
export const ENTITY_ATTACKING = 2;
export const ENTITY_DYING = 3;
export const ENTITY_DEAD = 4;

// Weapon fire rates
export const WEAPON_FIRE_RATE: Record<number, number> = {
  [WEAPON_FIST]: 0.3,
  [WEAPON_PISTOL]: 0.25,
  [WEAPON_SHOTGUN]: 0.5,
  [WEAPON_CHAINGUN]: 0.15,
  [WEAPON_ROCKET_LAUNCHER]: 0.7,
  [WEAPON_PLASMA]: 0.2,
  [WEAPON_BFG]: 1.0,
};

// Weapon damage
export const WEAPON_DAMAGE: Record<number, number> = {
  [WEAPON_FIST]: 5,
  [WEAPON_PISTOL]: 25,
  [WEAPON_SHOTGUN]: 40,
  [WEAPON_CHAINGUN]: 12,
  [WEAPON_ROCKET_LAUNCHER]: 50,
  [WEAPON_PLASMA]: 15,
  [WEAPON_BFG]: 50,
};

// Wall colors for minimap (bold saturated palette)
export const WALL_COLORS: Record<number, string> = {
  [WALL_STONE]: '#7d7d7d',
  [WALL_BRICK]: '#96543c',
  [WALL_METAL]: '#a5a5ac',
  [WALL_WOOD]: '#a07d48',
  [WALL_CONCRETE]: '#d4c994',
  [WALL_GRATE]: '#55555e',
  [WALL_DOOR]: '#9b7642',
  [WALL_CORNER_OUT]: '#6e6e70',
  [WALL_CORNER_IN]: '#5d7a4a',
  [WALL_TALL]: '#695232',
  [WALL_LAVA]: '#e8641e',
  [WALL_CRATE]: '#a87a42',
  [WALL_BLOCK]: '#90909a',
  [WALL_BARRICADE]: '#b59257',
  [WALL_HEDGE]: '#4f8a3d',
};

// Enemy colors (minimap / debug tints)
export const ENEMY_COLORS: Record<number, [number, number, number]> = {
  [ENEMY_BUNNY]: [242, 242, 242],
  [ENEMY_KITTY]: [232, 150, 64],
  [ENEMY_PUPPY]: [168, 120, 72],
  [ENEMY_CHICK]: [248, 216, 64],
  [ENEMY_PIGLET]: [244, 168, 182],
  [ENEMY_HAMSTER]: [236, 180, 96],
  [ENEMY_PANDA]: [240, 240, 240],
  [ENEMY_KOALA]: [150, 158, 168],
  [ENEMY_PENGUIN]: [44, 48, 56],
  [ENEMY_FENNEC]: [238, 196, 128],
};

// Enemy stats: HP, damage, speed, sightRange, attackRange, attackCooldown, attackDamage, deathTimer, moveSpeed
export const ENEMY_STATS: Record<number, number[]> = {
  [ENEMY_BUNNY]: [40, 8, 1.5, 15, 1.5, 1.0, 8, 1.0, 1.5],
  [ENEMY_KITTY]: [60, 12, 1.2, 20, 10, 1.5, 12, 1.5, 1.2],   // lobs yarn balls
  [ENEMY_PUPPY]: [35, 10, 2.0, 12, 1.5, 0.8, 10, 1.0, 2.0],
  [ENEMY_PIGLET]: [80, 15, 2.5, 10, 1.5, 1.0, 15, 1.5, 2.5],
  [ENEMY_PANDA]: [150, 20, 1.0, 25, 15, 2.0, 20, 2.0, 1.0],
  [ENEMY_KOALA]: [120, 18, 2.0, 12, 1.5, 1.2, 18, 2.0, 2.0],
  [ENEMY_CHICK]: [60, 12, 3.0, 8, 1.5, 0.6, 12, 1.0, 3.0],   // zoomies
  [ENEMY_HAMSTER]: [200, 25, 0.8, 30, 20, 2.5, 25, 3.0, 0.8],
  [ENEMY_PENGUIN]: [90, 12, 1.6, 18, 9, 1.4, 12, 1.4, 1.6],  // ice balls
  [ENEMY_FENNEC]: [45, 10, 2.8, 16, 1.5, 0.7, 10, 1.0, 2.8],
  [ENEMY_OWL]: [70, 12, 1.4, 24, 11, 1.6, 12, 1.4, 1.4],     // lobbed seed balls
  [ENEMY_FROG]: [45, 9, 2.6, 14, 1.5, 0.8, 9, 1.0, 2.6],      // springy hops
  [ENEMY_REDPANDA]: [110, 16, 1.8, 18, 1.5, 1.1, 16, 1.5, 1.8],
};

export const WEAPON_NAMES = ['FIST', 'PISTOL', 'SHOTGUN', 'CHAINGUN', 'ROCKET', 'PLASMA', 'BFG'];

// Bullet-tracer tint per weapon (additive streaks; index = weapon type).
// Fist has no tracer (melee); the rest read as hot metal / energy.
export const TRACER_COLORS = [
  0xffffff, 0xffe9a8, 0xffc070, 0xffd060, 0xff9050, 0x70c8ff, 0x80ff90,
];

// Hitscan tuning per weapon: [half-angle deg, range, damage]. Combat module.
export const HITSCAN_PARAMS: Record<number, [number, number, number]> = {
  [WEAPON_FIST]: [6, 2.6, WEAPON_DAMAGE[WEAPON_FIST]],
  [WEAPON_PISTOL]: [4, 36, WEAPON_DAMAGE[WEAPON_PISTOL]],
  [WEAPON_SHOTGUN]: [12, 14, WEAPON_DAMAGE[WEAPON_SHOTGUN]],
  [WEAPON_CHAINGUN]: [4, 32, WEAPON_DAMAGE[WEAPON_CHAINGUN]],
  [WEAPON_BFG]: [20, 48, WEAPON_DAMAGE[WEAPON_BFG]],
};
