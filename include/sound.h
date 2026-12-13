#pragma once
#include <cstdint>
#include <vector>

struct Sound {
    int id;
    uint8_t* data;
    int length;
    int freq;
};

class SoundManager {
public:
    void init(int sampleRate = 22050);
    void shutdown();
    void play(int soundId, float volume = 1.0f);
    void playShoot(int weaponType);
    void playHit();
    void playEnemyDeath();
    void playPickup();
    void playStep();

private:
    int sampleRate_;
    std::vector<int16_t> audioBuffer_;
    int bufferPos_ = 0;
    int bufferLen_ = 0;

    // Generate procedural sounds
    void generateShootSound(int weaponType, std::vector<int16_t>& buf) const;
    void generateHitSound(std::vector<int16_t>& buf) const;
    void generateDeathSound(std::vector<int16_t>& buf) const;
    void generatePickupSound(std::vector<int16_t>& buf) const;
    void generateStepSound(std::vector<int16_t>& buf) const;
};
