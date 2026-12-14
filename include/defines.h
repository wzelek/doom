#ifndef DEFINES_H
#define DEFINES_H

#include <cstdint>

// Window settings
constexpr int SCREEN_WIDTH = 1024;
constexpr int SCREEN_HEIGHT = 768;
// Internal retro resolution, upscaled with nearest-neighbour (Minecraft-style chunky pixels)
constexpr int RENDER_W = 256;
constexpr int RENDER_H = 192;
constexpr int RENDER_SCALE = 4;
constexpr int TEX_SIZE = 64;
constexpr int TEX_LOGICAL = 16; // textures designed on a 16x16 grid (4px blocks)
constexpr int NUM_WALL_TYPES = 12;
constexpr int NUM_SPRITE_TYPES = 8;
constexpr int MAX_ENEMIES = 20;
constexpr int MAX_PROJECTILES = 50;
constexpr float FOV = 66.0f;
constexpr int MAP_WIDTH = 32;
constexpr int MAP_HEIGHT = 32;

// Texture atlas layout (indices into gTextures)
constexpr int TEX_WALL_BASE = 0;    // 11 wall textures (wall types 1..11)
constexpr int TEX_ENEMY_BASE = 16;  // 8 enemy sprites (types 0..7)
constexpr int TEX_PICKUP_BASE = 24; // health=24, armor=25, ammo=26
constexpr int TEX_PROJ_BASE = 27;   // rocket=27, plasma=28
constexpr int TEX_FLOOR_BASE = 29;  // grass floor=29
constexpr int TEX_ATLAS_COUNT = 30;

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
    WALL_LAVA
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