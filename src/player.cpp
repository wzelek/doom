#include "player.h"
#include <cmath>
extern const float WALL_MAP[32][32];

Player::Player()
    : x(0), y(0), angle(0), fov(FOV), speed(PLAYER_SPEED),
      health(100), maxHealth(100), armor(0), ammo(40), rocketAmmo(0),
      plasmaAmmo(0), bfgAmmo(0), currentWeapon(WEAPON_PISTOL),
      weaponFrame(0), weaponTimer(0), shootTimer(0),
      bobPhase(0), bobAmount(0), moving(false), kills(0), totalEnemies(0),
      hurtTimer(0), ownsShotgun(true), ownsRocket(false), ownsPlasma(false),
      ownsBfg(false), shotsFired(0), shotsHit(0) {}

void Player::reset(float startX, float startY, float startAngle) {
    x = startX; y = startY; angle = startAngle;
    health = maxHealth; armor = 0;
    ammo = 40; rocketAmmo = 0; plasmaAmmo = 0; bfgAmmo = 0;
    currentWeapon = WEAPON_PISTOL; weaponFrame = 0;
    weaponTimer = 0; shootTimer = 0;
    bobPhase = 0; bobAmount = 0; moving = false;
    pitch = 0;
    kills = 0;
    hurtTimer = 0;
    ownsShotgun = true; ownsRocket = false; ownsPlasma = false; ownsBfg = false;
    shotsFired = 0; shotsHit = 0;
}

void Player::takeHit(float dmg) {
    if (hurtTimer > 0.0f) return; // i-frames
    if (armor > 0) {
        float absorbed = fminf(dmg * 0.5f, armor);
        armor -= absorbed;
        dmg -= absorbed;
    }
    health -= dmg;
    hurtTimer = 0.45f;
}

bool Player::canMoveTo(float nx, float ny, const float* map) const {
    const float r = 0.2f;
    for (int dy = -1; dy <= 1; dy += 2) {
        for (int dx = -1; dx <= 1; dx += 2) {
            float cx = nx + dx * r;
            float cy = ny + dy * r;
            int gx = (int)cx;
            int gy = (int)cy;
            if (gx < 0 || gx >= MAP_WIDTH || gy < 0 || gy >= MAP_HEIGHT) return false;
            if (map[gy * MAP_WIDTH + gx] > 0) return false;
        }
    }
    return true;
}

void Player::update(float dt, float inputForward, float inputStrafe, float inputTurn, bool sprint) {
    angle += inputTurn * KEY_TURN_SPEED * dt;
    while (angle < 0) angle += 360.0f;
    while (angle >= 360.0f) angle -= 360.0f;

    float rad = angle * 3.14159265f / 180.0f;
    float cosA = cosf(rad), sinA = sinf(rad);

    // Minecraft-style: W/S forward-back along view, A/D strafe perpendicular
    float mx = cosA * inputForward - sinA * inputStrafe;
    float my = sinA * inputForward + cosA * inputStrafe;
    float len = sqrtf(mx * mx + my * my);
    if (len > 1.0f) { mx /= len; my /= len; }

    float spd = sprint ? speed * 1.6f : speed;
    float dx = mx * spd * dt;
    float dy = my * spd * dt;

    moving = (len > 0.1f);

    if (moving) {
        bobPhase += dt * (sprint ? 13.0f : 9.0f);
        bobAmount = fminf(bobAmount + dt * 24.0f, sprint ? 9.0f : 6.0f);
    } else {
        bobAmount = fmaxf(bobAmount - dt * 30.0f, 0.0f);
    }

    const float* map = reinterpret_cast<const float*>(WALL_MAP);
    if (dx != 0 && canMoveTo(x + dx, y, map)) x += dx;
    if (dy != 0 && canMoveTo(x, y + dy, map)) y += dy;

    if (hurtTimer > 0) hurtTimer -= dt;
    if (shootTimer > 0) shootTimer -= dt;
    if (weaponTimer > 0) {
        weaponTimer -= dt;
        if (weaponTimer <= 0) {
            weaponFrame = 0;
            weaponTimer = 0;
        }
    }
}
