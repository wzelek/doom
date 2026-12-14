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

    float pitch;        // vertical look offset in pixels (horizon shift)

    int kills;
    int totalEnemies;

    // Combat feedback / progression
    float hurtTimer;   // >0: i-frames after taking damage (also drives red flash)
    bool ownsShotgun;
    bool ownsRocket;
    bool ownsPlasma;
    bool ownsBfg;
    int shotsFired;
    int shotsHit;

    Player();
    void reset(float startX, float startY, float startAngle);
    void update(float dt, float inputForward, float inputStrafe, float inputTurn, bool sprint);
    bool canMoveTo(float x, float y, const float* map) const;
    void takeHit(float dmg); // applies armor absorption + i-frames
};
