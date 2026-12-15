// === Constants ===
export const SCREEN_W = 1024;
export const SCREEN_H = 768;
// Internal retro resolution, upscaled 2x with nearest-neighbour (Minecraft-style chunky pixels)
export const RENDER_W = 512;
export const RENDER_H = 384;
export const RENDER_SCALE = 2;
export const TEX_SIZE = 128;
export const TEX_LOGICAL = 16; // textures are designed on a 16x16 grid (8px blocks)
export const MAP_W = 64;
export const MAP_H = 64;
export const FOV = 66;
export const MAX_ENEMIES = 40;   // enemy sprite/sim pool (waves reuse slots)
export const MAX_PROJECTILES = 50;
export const NUM_WALL_TYPES = 16;
export const NUM_SPRITE_TYPES = 8;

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
export const TEX_WALL_BASE = 0;    // 14 wall textures (wall types 1..14)
export const TEX_ENEMY_BASE = 16;  // 8 enemy types x 2 walk frames (16..31)
export const TEX_PICKUP_BASE = 32; // health=32, armor=33, ammo=34, rocketGun=35,
                                   // plasmaGun=36, bfg=37, rocketAmmo=38, plasmaAmmo=39, bfgAmmo=40
export const TEX_PROJ_BASE = 41;   // rocket=41, plasma=42, fireball=43
export const TEX_FLOOR_BASE = 44;  // grass floor=44
export const TEX_FLOOR_MIP1 = 45;  // box-filtered grass 8x8 (kills far shimmer)
export const TEX_FLOOR_MIP2 = 46;  // box-filtered grass 4x4 (far rows)
export const TEX_PLAYER_BASE = 47; // remote players: 2 walk frames (47..48)
export const TEX_ATLAS_COUNT = 49;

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

// Enemy visual scale (fraction of wall height)
export const ENEMY_SCALE: Record<number, number> = {
  0: 0.72, 1: 0.8, 2: 0.7, 3: 0.78, 4: 0.95, 5: 0.72, 6: 0.55, 7: 0.9,
};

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

// Enemy types
export const ENEMY_PINKY = 0;
export const ENEMY_CACO = 1;
export const ENEMY_IMP = 2;
export const ENEMY_DEMON = 3;
export const ENEMY_BARON = 4;
export const ENEMY_KNIGHT = 5;
export const ENEMY_BERSERK = 6;
export const ENEMY_CYBORG = 7;

// Weapon types
export const WEAPON_FIST = 0;
export const WEAPON_PISTOL = 1;
export const WEAPON_SHOTGUN = 2;
export const WEAPON_CHAINGUN = 3;
export const WEAPON_ROCKET_LAUNCHER = 4;
export const WEAPON_PLASMA = 5;
export const WEAPON_BFG = 6;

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

// Wall colors for minimap (Minecraft-style palette)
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

// Enemy colors
export const ENEMY_COLORS: Record<number, [number, number, number]> = {
  [ENEMY_PINKY]: [180, 80, 120],
  [ENEMY_CACO]: [100, 160, 80],
  [ENEMY_IMP]: [160, 100, 60],
  [ENEMY_DEMON]: [140, 60, 60],
  [ENEMY_BARON]: [100, 50, 100],
  [ENEMY_KNIGHT]: [80, 120, 140],
  [ENEMY_BERSERK]: [180, 140, 40],
  [ENEMY_CYBORG]: [160, 60, 60],
};

// Enemy stats: HP, damage, speed, sightRange, attackRange, attackCooldown, attackDamage, deathTimer, moveSpeed
export const ENEMY_STATS: Record<number, number[]> = {
  [ENEMY_PINKY]: [40, 8, 1.5, 15, 1.5, 1.0, 8, 1.0, 1.5],
  [ENEMY_CACO]: [60, 12, 1.2, 20, 10, 1.5, 12, 1.5, 1.2],
  [ENEMY_IMP]: [35, 10, 2.0, 12, 1.5, 0.8, 10, 1.0, 2.0],
  [ENEMY_DEMON]: [80, 15, 2.5, 10, 1.5, 1.0, 15, 1.5, 2.5],
  [ENEMY_BARON]: [150, 20, 1.0, 25, 15, 2.0, 20, 2.0, 1.0],
  [ENEMY_KNIGHT]: [120, 18, 2.0, 12, 1.5, 1.2, 18, 2.0, 2.0],
  [ENEMY_BERSERK]: [60, 12, 3.0, 8, 1.5, 0.6, 12, 1.0, 3.0],
  [ENEMY_CYBORG]: [200, 25, 0.8, 30, 20, 2.5, 25, 3.0, 0.8],
};

export const WEAPON_NAMES = ['FIST', 'PISTOL', 'SHOTGUN', 'CHAINGUN', 'ROCKET', 'PLASMA', 'BFG'];
