#include "entities.h"
#include "player.h"
#include <cmath>
#include <cstdlib>
#include <algorithm>

static const float ENEMY_STATS[][9] = {
    // HP, damage, speed, sightRange, attackRange, attackCooldown, attackDamage, deathTimer, moveSpeed
    {40, 8, 1.5f, 15, 1.5f, 1.0f, 8, 1.0f, 1.5f},  // Pinky
    {60, 12, 1.2f, 20, 10, 1.5f, 12, 1.5f, 1.2f},   // Caco (ranged)
    {35, 10, 2.0f, 12, 1.5f, 0.8f, 10, 1.0f, 2.0f},  // Imp (fast melee)
    {80, 15, 2.5f, 10, 1.5f, 1.0f, 15, 1.5f, 2.5f},  // Demon (fast, tanky)
    {150, 20, 1.0f, 25, 15, 2.0f, 20, 2.0f, 1.0f},   // Baron (heavy ranged)
    {120, 18, 2.0f, 12, 1.5f, 1.2f, 18, 2.0f, 2.0f},  // Knight
    {60, 12, 3.0f, 8, 1.5f, 0.6f, 12, 1.0f, 3.0f},   // Berserk (very fast)
    {200, 25, 0.8f, 30, 20, 2.5f, 25, 3.0f, 0.8f},   // Cyborg (boss)
};

Enemy::Enemy()
    : x(0), y(0), health(100), maxHealth(100), type(ENEMY_PINKY),
      state(ENTITY_IDLE), damage(8), attackCooldown(0), moveSpeed(1.5f),
      sightRange(15), attackRange(1.5f), damageDealt(0),
      deathTimer(0), hitFlash(0), killCounted(false),
      animPhase(0), windupTimer(0), fireRequest(false),
      screenX(0), screenY(0), distance(0),
      spriteSize(0), spriteX1(0), spriteX2(0), spriteY1(0), spriteY2(0),
      targetX(0), targetY(0) {}

void Enemy::reset(float x, float y, EnemyType t) {
    this->x = x; this->y = y; type = t;
    const float* s = ENEMY_STATS[t];
    maxHealth = health = s[0];
    damage = s[1]; moveSpeed = s[8];
    sightRange = s[3]; attackRange = s[4];
    attackCooldown = s[5];
    deathTimer = s[7];
    state = ENTITY_IDLE;
    this->hitFlash = 0;
    this->killCounted = false;
    this->animPhase = 0;
    this->windupTimer = 0;
    this->fireRequest = false;
    targetX = x; targetY = y;
}

bool Enemy::tryMove(const float* map, float dirX, float dirY, float speed) {
    float nx = x + dirX * speed, ny = y + dirY * speed;
    int gx1 = (int)nx, gy1 = (int)y;
    int gx2 = (int)x, gy2 = (int)ny;
    bool moved = false;
    if (gx1 >= 0 && gx1 < MAP_WIDTH && map[gy1 * MAP_WIDTH + gx1] == 0) { x = nx; moved = true; }
    if (gy2 >= 0 && gy2 < MAP_HEIGHT && map[gy2 * MAP_WIDTH + gx2] == 0) { y = ny; moved = true; }
    return moved;
}

bool Enemy::canSeeTarget(float tx, float ty, const float* map) const {
    float dx = tx - x, dy = ty - y;
    float dist = sqrtf(dx*dx + dy*dy);
    if (dist <= 0.01f) return true;
    float steps = (int)(dist * 4);
    float stepX = dx / steps, stepY = dy / steps;
    float cx = x + stepX, cy = y + stepY;
    for (int i = 0; i < steps; i++) {
        int gx = (int)cx, gy = (int)cy;
        if (gx < 0 || gx >= MAP_WIDTH || gy < 0 || gy >= MAP_HEIGHT) return false;
        if (map[gy * MAP_WIDTH + gx] > 0) return false;
        cx += stepX; cy += stepY;
    }
    return true;
}

void Enemy::takeDamage(float amount) {
    health -= amount;
    hitFlash = 0.15f;
    if (health <= 0) {
        state = ENTITY_DYING;
        deathTimer = 0;
    }
}

void Enemy::update(float dt, const float* map, Player& player) {
    if (state == ENTITY_DEAD) return;
    if (hitFlash > 0) hitFlash -= dt;

    if (state == ENTITY_DYING) {
        deathTimer -= dt;
        if (deathTimer <= 0) state = ENTITY_DEAD;
        return;
    }

    float dx = player.x - x, dy = player.y - y;
    float dist = sqrtf(dx*dx + dy*dy);

    if (dist < sightRange && canSeeTarget(player.x, player.y, map)) {
        if (state == ENTITY_IDLE || state == ENTITY_WALKING) {
            state = ENTITY_WALKING;
        }

        bool ranged = isRanged();

        if (windupTimer > 0) {
            // Telegraphing an attack: stand still, sprite tints (handled in renderer)
            windupTimer -= dt;
            state = ENTITY_ATTACKING;
            if (windupTimer <= 0) {
                attackCooldown = ENEMY_STATS[type][5];
                if (ranged) {
                    fireRequest = true; // game spawns the fireball toward the player
                } else {
                    // Melee release (takeHit respects player i-frames)
                    player.takeHit(damage);
                    damageDealt = (int)damage;
                }
            }
        } else if (dist <= attackRange && attackCooldown <= 0) {
            // Start wind-up instead of hitting instantly (fair telegraph)
            state = ENTITY_ATTACKING;
            windupTimer = ranged ? 0.55f : 0.3f;
        } else if (dist <= attackRange && dist > attackRange * 0.45f) {
            attackCooldown -= dt;
        } else if (ranged && dist <= attackRange * 0.45f) {
            // Ranged enemies too close: back away while reloading
            attackCooldown -= dt;
            float nx = -dx / dist, ny = -dy / dist;
            float speed = moveSpeed * 0.8f * dt;
            float nx2 = x + nx * speed;
            float ny2 = y + ny * speed;
            int gx1 = (int)nx2, gy1 = (int)y;
            int gx2 = (int)x, gy2 = (int)ny2;
            if (gx1 >= 0 && gx1 < MAP_WIDTH && map[gy1 * MAP_WIDTH + gx1] == 0)
                x = nx2;
            if (gy2 >= 0 && gy2 < MAP_HEIGHT && map[gy2 * MAP_WIDTH + gx2] == 0)
                y = ny2;
        } else {
            // Move toward player; if a corner blocks both axes, sidestep
            // perpendicular so obstacles never permanently trap an enemy
            float nx = dx / dist, ny = dy / dist;
            float speed = moveSpeed * dt;
            bool moved = tryMove(map, nx, ny, speed) ||
                         tryMove(map, -ny, nx, speed) ||
                         tryMove(map, ny, -nx, speed);
            if (moved) animPhase += dt * moveSpeed * 3.0f;
        }
    } else {
        // Wander toward target
        float wdx = targetX - x, wdy = targetY - y;
        float wdist = sqrtf(wdx*wdx + wdy*wdy);
        if (wdist < 0.5f) {
            targetX = x + (rand() % 20 - 10);
            targetY = y + (rand() % 20 - 10);
        }
        if (wdist > 0.01f) {
            float nx = wdx / wdist, ny = wdy / wdist;
            float speed = moveSpeed * 0.5f * dt;
            float nx2 = x + nx * speed;
            float ny2 = y + ny * speed;
            int gx1 = (int)nx2, gy1 = (int)y;
            int gx2 = (int)x, gy2 = (int)ny2;
            bool moved = false;
            if (gx1 >= 0 && gx1 < MAP_WIDTH && map[gy1 * MAP_WIDTH + gx1] == 0) {
                x = nx2; moved = true;
            }
            if (gy2 >= 0 && gy2 < MAP_HEIGHT && map[gy2 * MAP_WIDTH + gx2] == 0) {
                y = ny2; moved = true;
            }
            if (moved) animPhase += dt * moveSpeed * 1.5f;
        }
        if (state == ENTITY_ATTACKING) state = ENTITY_WALKING; // lost sight: cancel attack
    }

    attackCooldown = fmaxf(0.0f, attackCooldown - dt);
}

Projectile::Projectile()
    : x(0), y(0), dx(0), dy(0), speed(8), damage(10),
      lifetime(3), active(false), owner(0), type(0) {}

void Projectile::update(float dt, const float* map) {
    if (!active) return;
    lifetime -= dt;
    if (lifetime <= 0) { active = false; return; }

    float nx = x + dx * speed * dt;
    float ny = y + dy * speed * dt;
    int gx = (int)nx, gy = (int)ny;
    if (gx < 0 || gx >= MAP_WIDTH || gy < 0 || gy >= MAP_HEIGHT || map[gy*MAP_WIDTH+gx] > 0) {
        active = false; return;
    }
    x = nx; y = ny;
}

Pickup::Pickup() : x(0), y(0), active(false), type(0), bobPhase(0) {}

void Pickup::reset(float x, float y, uint8_t t) {
    this->x = x; this->y = y; type = t; active = true; bobPhase = 0;
}

void Pickup::update(float dt) {
    if (!active) return;
    bobPhase += dt * 3.0f;
}

Particle::Particle()
    : x(0), y(0), z(0), dx(0), dy(0), dz(0),
      life(0), maxLife(1), size(0.06f), r(255), g(0), b(0) {}

void Particle::update(float dt) {
    life -= dt;
    x += dx * dt;
    y += dy * dt;
    z += dz * dt;
    dz -= 3.2f * dt; // gravity
    if (z < 0.02f) { z = 0.02f; dz = 0; dx *= 0.6f; dy *= 0.6f; } // skid on floor
}
