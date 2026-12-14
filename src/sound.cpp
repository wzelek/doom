#include "sound.h"
#include <SDL2/SDL_mixer.h>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <vector>

// Create a WAV chunk from a simple sine wave
static Mix_Chunk* makeWaveChunk(float freq, float duration, float decay,
                                 int sampleRate) {
    int numSamples = (int)(duration * sampleRate);
    std::vector<int16_t> samples(numSamples);
    for (int i = 0; i < numSamples; i++) {
        float t = (float)i / sampleRate;
        float env = expf(-decay * t);
        float s = sinf(2.0f * 3.14159265f * freq * t) * env;
        int16_t val = (int16_t)(s * 16384.0f);
        val = (val < -32768) ? -32768 : (val > 32767) ? 32767 : val;
        samples[i] = val;
    }

    // Build WAV in memory
    std::vector<uint8_t> wav;
    int32_t dataLen = numSamples * 2;
    int32_t riffLen = dataLen + 36;

    wav.insert(wav.end(), {'R', 'I', 'F', 'F'});
    wav.push_back(riffLen & 0xff);
    wav.push_back(riffLen >> 8 & 0xff);
    wav.push_back(riffLen >> 16 & 0xff);
    wav.push_back(riffLen >> 24 & 0xff);
    wav.insert(wav.end(), {'W', 'A', 'V', 'E'});
    wav.insert(wav.end(), {'f', 'm', 't', ' '});
    wav.push_back(16); wav.push_back(0);
    wav.push_back(1); wav.push_back(0); // PCM, mono
    wav.push_back(sampleRate & 0xff);
    wav.push_back(sampleRate >> 8 & 0xff);
    wav.push_back(sampleRate >> 16 & 0xff);
    wav.push_back(sampleRate >> 24 & 0xff);
    wav.push_back(sampleRate * 2 & 0xff);
    wav.push_back(sampleRate * 2 >> 8 & 0xff);
    wav.push_back(sampleRate * 2 >> 16 & 0xff);
    wav.push_back(sampleRate * 2 >> 24 & 0xff);
    wav.push_back(1); wav.push_back(0); // block align
    wav.push_back(16); wav.push_back(0); // bits per sample
    wav.insert(wav.end(), {'d', 'a', 't', 'a'});
    wav.push_back(dataLen & 0xff);
    wav.push_back(dataLen >> 8 & 0xff);
    wav.push_back(dataLen >> 16 & 0xff);
    wav.push_back(dataLen >> 24 & 0xff);
    for (int16_t s : samples) {
        wav.push_back(s & 0xff);
        wav.push_back(s >> 8 & 0xff);
    }

    // Load from memory
    SDL_RWops* rw = SDL_RWFromMem(&wav[0], (int)wav.size());
    if (!rw) return nullptr;
    Mix_Chunk* chunk = Mix_LoadWAV_RW(rw, 1);
    return chunk;
}

void SoundManager::init(int sampleRate) {
    if (Mix_OpenAudio(sampleRate, AUDIO_S16SYS, 1, 1024) < 0) {
        fprintf(stderr, "Mix_OpenAudio failed: %s\n", Mix_GetError());
        return;
    }
    Mix_AllocateChannels(8);
}

void SoundManager::shutdown() {
    if (Mix_Playing(-1) > 0) Mix_HaltChannel(-1);
    Mix_CloseAudio();
}

void SoundManager::playShoot(int weaponType) {
    // Generate and play: freq, duration, decay
    auto play = [&](float freq, float dur, float decay) {
        Mix_Chunk* ch = makeWaveChunk(freq, dur, decay, 22050);
        if (ch) { Mix_PlayChannel(-1, ch, 0); Mix_FreeChunk(ch); }
    };
    switch (weaponType) {
        case 0: play(200, 0.15f, 10.0f); break; // pistol
        case 1: play(100, 0.25f, 6.0f);  break; // shotgun
        case 2: play(80,  0.35f, 4.0f);  break; // rocket
        case 3: play(800, 0.1f,  12.0f); break; // plasma
        default: play(300, 0.12f, 8.0f); break;
    }
}

void SoundManager::playHit() {
    Mix_Chunk* ch = makeWaveChunk(400, 0.08f, 15.0f, 22050);
    if (ch) { Mix_PlayChannel(-1, ch, 0); Mix_FreeChunk(ch); }
}

void SoundManager::playEnemyDeath() {
    Mix_Chunk* ch = makeWaveChunk(150, 0.3f, 5.0f, 22050);
    if (ch) { Mix_PlayChannel(-1, ch, 0); Mix_FreeChunk(ch); }
}

void SoundManager::playPickup() {
    Mix_Chunk* ch = makeWaveChunk(600, 0.15f, 8.0f, 22050);
    if (ch) { Mix_PlayChannel(-1, ch, 0); Mix_FreeChunk(ch); }
}

void SoundManager::playStep() {
    Mix_Chunk* ch = makeWaveChunk(80, 0.05f, 20.0f, 22050);
    if (ch) { Mix_PlayChannel(-1, ch, 0); Mix_FreeChunk(ch); }
}

void SoundManager::playHurt() {
    // Low descending groan
    Mix_Chunk* ch = makeWaveChunk(160, 0.25f, 8.0f, 22050);
    if (ch) { Mix_PlayChannel(-1, ch, 0); Mix_FreeChunk(ch); }
}

void SoundManager::playExplosion() {
    // Noise burst: layered low sines with fast decay
    Mix_Chunk* ch = makeWaveChunk(55, 0.5f, 5.0f, 22050);
    if (ch) { Mix_PlayChannel(-1, ch, 0); Mix_FreeChunk(ch); }
    Mix_Chunk* ch2 = makeWaveChunk(110, 0.3f, 7.0f, 22050);
    if (ch2) { Mix_PlayChannel(-1, ch2, 0); Mix_FreeChunk(ch2); }
}

void SoundManager::playWeaponPickup() {
    // Rising two-tone chirp
    Mix_Chunk* ch = makeWaveChunk(500, 0.12f, 8.0f, 22050);
    if (ch) { Mix_PlayChannel(-1, ch, 0); Mix_FreeChunk(ch); }
    Mix_Chunk* ch2 = makeWaveChunk(750, 0.18f, 6.0f, 22050);
    if (ch2) { Mix_PlayChannel(-1, ch2, 0); Mix_FreeChunk(ch2); }
}

void SoundManager::playVictory() {
    Mix_Chunk* ch = makeWaveChunk(440, 0.5f, 3.0f, 22050);
    if (ch) { Mix_PlayChannel(-1, ch, 0); Mix_FreeChunk(ch); }
    Mix_Chunk* ch2 = makeWaveChunk(660, 0.6f, 2.5f, 22050);
    if (ch2) { Mix_PlayChannel(-1, ch2, 0); Mix_FreeChunk(ch2); }
}
