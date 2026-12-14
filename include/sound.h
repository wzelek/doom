#pragma once
#include <vector>
#include <cstdint>

class SoundManager {
public:
    void init(int sampleRate = 22050);
    void shutdown();
    void playShoot(int weaponType);
    void playHit();
    void playEnemyDeath();
    void playPickup();
    void playStep();
    void playHurt();
    void playExplosion();
    void playWeaponPickup();
    void playVictory();
};
