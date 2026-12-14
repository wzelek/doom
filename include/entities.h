#pragma once
#include "defines.h"
#include <vector>

struct Player;

struct Enemy {
    float x, y;
    float health;
    float maxHealth;
    EnemyType type;
    EntityState state;

    float damage;
    float attackCooldown;
    float moveSpeed;
    float sightRange;
    float attackRange;
    int damageDealt;

    float deathTimer;
    float hitFlash;
    bool killCounted;

    // Animation / attack telegraph
    float animPhase;        // walk cycle phase (drives 2-frame sprite anim)
    float windupTimer;      // >0: winding up an attack (telegraph, sprite tints)
    bool fireRequest;       // set when a ranged enemy releases a fireball

    // Sprite rendering
    float screenX;
    float screenY;
    float distance;
    int spriteSize;
    int spriteX1, spriteX2, spriteY1, spriteY2;

    // Pathfinding
    float targetX, targetY;

    Enemy();
    void reset(float x, float y, EnemyType t);
    void update(float dt, const float* map, Player& player);
    bool canSeeTarget(float tx, float ty, const float* map) const;
    // Axis-separated grid move; returns true if either axis was free
    bool tryMove(const float* map, float dirX, float dirY, float speed);
    void takeDamage(float amount);
    bool isDead() const { return state == ENTITY_DEAD; }
    bool isRanged() const { return attackRange > 2.0f; }
};

struct Projectile {
    float x, y;
    float dx, dy;
    float speed;
    float damage;
    float lifetime;
    bool active;
    int owner; // 0 = enemy, 1 = player, 2 = environmental
    uint8_t type; // 0 = rocket, 1 = plasma, 2 = enemy fireball

    Projectile();
    void update(float dt, const float* map);
};

struct Pickup {
    float x, y;
    bool active;
    uint8_t type; // PickupType
    float bobPhase;

    Pickup();
    void reset(float x, float y, uint8_t t);
    void update(float dt);
};

// Simple world-space particle (blood, sparks, smoke) rendered as a billboard square
struct Particle {
    float x, y, z;   // position (z = height above floor, 0..1)
    float dx, dy, dz; // velocity
    float life;       // seconds remaining
    float maxLife;
    float size;       // world-space size
    uint8_t r, g, b;

    Particle();
    void update(float dt);
};
