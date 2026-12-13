#ifndef DEFINES_H
#define DEFINES_H

#include <cstdint>

// Window settings
constexpr int SCREEN_WIDTH = 1024;
constexpr int SCREEN_HEIGHT = 768;
constexpr int TEX_WIDTH = 64;
constexpr int TEX_HEIGHT = 64;
constexpr int NUM_WALL_TYPES = 12;
constexpr int NUM_SPRITE_TYPES = 8;
constexpr int MAX_ENEMIES = 20;
constexpr int MAX_PROJECTILES = 50;
constexpr int FOV = 60.0f;
constexpr int MAP_WIDTH = 32;
constexpr int MAP_HEIGHT = 32;

// Player
constexpr float PLAYER_SPEED = 3.0f;
constexpr float ROTATION_SPEED = 2.0f;
constexpr float MOUSE_SENSITIVITY = 0.003f;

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
