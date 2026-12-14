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
    void takeDamage(float amount);
    bool isDead() const { return state == ENTITY_DEAD; }
};

struct Projectile {
    float x, y;
    float dx, dy;
    float speed;
    float damage;
    float lifetime;
    bool active;
    int owner; // 0 = enemy, 1 = player, 2 = environmental
    uint8_t type; // projectile type

    Projectile();
    void update(float dt, const float* map);
};

struct Pickup {
    float x, y;
    bool active;
    uint8_t type; // health, armor, ammo, rocket, plasma
    float bobPhase;

    Pickup();
    void reset(float x, float y, uint8_t t);
    void update(float dt);
};
