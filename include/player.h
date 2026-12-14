#pragma once
#include <cstdint>
#include "defines.h"

struct Player {
    float x, y;
    float angle;
    float fov;
    float speed;

    float health;
    float maxHealth;
    float armor;
    int ammo;
    int rocketAmmo;
    int plasmaAmmo;
    int bfgAmmo;

    WeaponType currentWeapon;
    int weaponFrame;
    float weaponTimer;
    float shootTimer;

    float bobPhase;
    float bobAmount;
    bool moving;

    int kills;
    int totalEnemies;

    Player();
    void reset(float startX, float startY, float startAngle);
    void update(float dt, float inputForward, float inputStrafe, float inputTurn);
    bool canMoveTo(float x, float y, const float* map) const;
};
