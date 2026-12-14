#ifndef DEFINES_H
#define DEFINES_H

#include <cstdint>

// Window settings
constexpr int SCREEN_WIDTH = 1024;
constexpr int SCREEN_HEIGHT = 768;
// Internal retro resolution, upscaled with nearest-neighbour (Minecraft-style chunky pixels)
constexpr int RENDER_W = 512;
constexpr int RENDER_H = 384;
constexpr int RENDER_SCALE = 2;
constexpr int TEX_SIZE = 128;
constexpr int TEX_LOGICAL = 16; // textures designed on a 16x16 grid (8px blocks)
constexpr int NUM_WALL_TYPES = 15;
constexpr int NUM_SPRITE_TYPES = 8;
constexpr int MAX_ENEMIES = 20;
constexpr int MAX_PROJECTILES = 50;
constexpr float FOV = 66.0f;
constexpr int MAP_WIDTH = 32;
constexpr int MAP_HEIGHT = 32;

// Texture atlas layout (indices into gTextures)
constexpr int TEX_WALL_BASE = 0;    // 14 wall textures (wall types 1..14)
constexpr int TEX_ENEMY_BASE = 16;  // 8 enemy types x 2 walk frames (16..31)
constexpr int TEX_PICKUP_BASE = 32; // 9 pickups: health=32, armor=33, ammo=34,
                                    // rocketGun=35, plasmaGun=36, bfg=37,
                                    // rocketAmmo=38, plasmaAmmo=39, bfgAmmo=40
constexpr int TEX_PROJ_BASE = 41;   // rocket=41, plasma=42, fireball=43
constexpr int TEX_FLOOR_BASE = 44;  // grass floor=44
constexpr int TEX_FLOOR_MIP1 = 45;  // box-filtered grass 8x8 (kills far shimmer)
constexpr int TEX_FLOOR_MIP2 = 46;  // box-filtered grass 4x4 (far rows)
constexpr int TEX_ATLAS_COUNT = 47;

// Pickup types (Pickup::type)
enum PickupType : uint8_t {
    PICKUP_HEALTH = 1,
    PICKUP_ARMOR,
    PICKUP_AMMO,
    PICKUP_ROCKET_GUN,
    PICKUP_PLASMA_GUN,
    PICKUP_BFG,
    PICKUP_ROCKET_AMMO,
    PICKUP_PLASMA_AMMO,
    PICKUP_BFG_AMMO,
};

// Enemy visual scale (fraction of wall height)
constexpr float ENEMY_SCALE[8] = {0.72f, 0.8f, 0.7f, 0.78f, 0.95f, 0.72f, 0.55f, 0.9f};

// Player
constexpr float PLAYER_SPEED = 3.4f;
constexpr float KEY_TURN_SPEED = 140.0f; // degrees per second (arrow keys)
constexpr float MOUSE_SENS = 0.16f;      // degrees per pixel of mouse movement

// Wall types
enum WallType : uint8_t {
    WALL_EMPTY = 0,
    WALL_STONE,
    WALL_BRICK,
    WALL_METAL,
    WALL_WOOD,
    WALL_CONCRETE,
    WALL_GRATE,
    WALL_DOOR,
    WALL_CORNER_OUT,
    WALL_CORNER_IN,
    WALL_TALL,
    WALL_LAVA,
    WALL_CRATE = 12,     // scattered obstacles (see Map::scatterObstacles)
    WALL_BLOCK,
    WALL_BARRICADE
};

// Enemy types
enum EnemyType : uint8_t {
    ENEMY_PINKY = 0,
    ENEMY_CACO,
    ENEMY_IMP,
    ENEMY_DEMON,
    ENEMY_BARON,
    ENEMY_KNIGHT,
    ENEMY_BERSERK,
    ENEMY_CYBORG
};

// Weapon types
enum WeaponType : uint8_t {
    WEAPON_FIST = 0,
    WEAPON_PISTOL,
    WEAPON_SHOTGUN,
    WEAPON_CHAINGUN,
    WEAPON_ROCKET_LAUNCHER,
    WEAPON_PLASMA,
    WEAPON_BFG
};

// Entity state
enum EntityState : uint8_t {
    ENTITY_IDLE = 0,
    ENTITY_WALKING,
    ENTITY_ATTACKING,
    ENTITY_DYING,
    ENTITY_DEAD
};

#endif // DEFINES_H