// === Constants ===
export const SCREEN_W = 1024;
export const SCREEN_H = 768;
export const TEX_SIZE = 64;
export const MAP_W = 32;
export const MAP_H = 32;
export const FOV = 60;
export const MAX_ENEMIES = 20;
export const MAX_PROJECTILES = 50;
export const NUM_WALL_TYPES = 12;
export const NUM_SPRITE_TYPES = 8;

export const PI = Math.PI;
export const DEG2RAD = PI / 180;
export const RAD2DEG = 180 / PI;

// Player
export const PLAYER_SPEED = 3.0;
export const ROTATION_SPEED = 2.0;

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

// Wall colors for minimap
export const WALL_COLORS: Record<number, string> = {
  [WALL_STONE]: '#808080',
  [WALL_BRICK]: '#8B4513',
  [WALL_METAL]: '#4682B4',
  [WALL_WOOD]: '#8B6914',
  [WALL_CONCRETE]: '#999999',
  [WALL_GRATE]: '#404040',
  [WALL_DOOR]: '#808000',
  [WALL_CORNER_OUT]: '#696969',
  [WALL_CORNER_IN]: '#444444',
  [WALL_TALL]: '#505060',
  [WALL_LAVA]: '#FF4500',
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
