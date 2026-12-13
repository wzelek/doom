#include "sound.h"
#include <SDL2/SDL_mixer.h>
#include <cmath>
#include <cstring>

void SoundManager::init(int sampleRate) {
    sampleRate_ = sampleRate;
    if (Mix_OpenAudio(sampleRate, AUDIO_S16SYS, 2, 1024) < 0) {
        fprintf(stderr, "Mix_OpenAudio failed: %s\n", Mix_GetError());
    }
    Mix_AllocateChannels(8);
}

void SoundManager::shutdown() {
    Mix_CloseAudio();
}

void SoundManager::play(int soundId, float volume) {
    // Procedural sound generation on the fly
    int freq = 440 + soundId * 100;
    int len = sampleRate_ / 8;
    std::vector<int16_t> buf;
    buf.reserve(len);
    for (int i = 0; i < len; i++) {
        float t = i / (float)sampleRate_;
        float env = 1.0f - (float)i / len;
        env = env * env;
        int16_t s = (int16_t)(sinf(2*M_PI*freq*t) * 32767.0f * env * volume);
        buf.push_back(s);
    }

    // Create audio spec
    Mix_Chunk* chunk = Mix_QuickLoad_WAV(nullptr);
    // Use callback instead
    Mix_ChannelFinished(nullptr);

    // Simpler approach: play a generated sound via Mix
    if (Mix_GetNumChunkDecoders() > 0) {
        // Fallback: use a simple tone
        Mix_PlayChannel(-1, nullptr, 0);
    }
}

void SoundManager::generateShootSound(int weaponType, std::vector<int16_t>& buf) const {
    buf.clear();
    int len = sampleRate_ / 5;
    int freqs[] = {200, 300, 150, 400, 100, 500, 250};
    int freq = freqs[weaponType % 7];
    float decay = 0.5f + weaponType * 0.1f;

    // Add noise
    for (int i = 0; i < len; i++) {
        float t = i / (float)sampleRate_;
        float env = expf(-t * decay);
        float wave = sinf(2*M_PI*freq*t) * 0.6f +
                     sinf(2*M_PI*freq*2*t) * 0.2f;
        float noise = (rand() % 256 - 128) / 128.0f * 0.3f;
        int16_t s = (int16_t)((wave + noise) * 32767.0f * env);
        buf.push_back(s);
    }
}

void SoundManager::generateHitSound(std::vector<int16_t>& buf) const {
    buf.clear();
    int len = sampleRate_ / 12;
    for (int i = 0; i < len; i++) {
        float t = i / (float)sampleRate_;
        float env = expf(-t * 8.0f);
        float wave = sinf(2*M_PI*800*t) * 0.5f +
                     sinf(2*M_PI*1200*t) * 0.3f +
                     sinf(2*M_PI*2000*t) * 0.2f;
        int16_t s = (int16_t)(wave * 32767.0f * env);
        buf.push_back(s);
    }
}

void SoundManager::generateDeathSound(std::vector<int16_t>& buf) const {
    buf.clear();
    int len = sampleRate_ / 3;
    for (int i = 0; i < len; i++) {
        float t = i / (float)sampleRate_;
        float env = 1.0f - (float)i/len;
        float freq = 300 - t * 200;
        float wave = sinf(2*M_PI*freq*t) * 0.7f +
                     sinf(2*M_PI*freq*0.5*t) * 0.3f;
        int16_t s = (int16_t)(wave * 32767.0f * env);
        buf.push_back(s);
    }
}

void SoundManager::generatePickupSound(std::vector<int16_t>& buf) const {
    buf.clear();
    int len = sampleRate_ / 6;
    for (int i = 0; i < len; i++) {
        float t = i / (float)sampleRate_;
        float env = 1.0f - (float)i/len;
        float freq = 440 + t * 880;
        float wave = sinf(2*M_PI*freq*t);
        int16_t s = (int16_t)(wave * 32767.0f * env);
        buf.push_back(s);
    }
}

void SoundManager::generateStepSound(std::vector<int16_t>& buf) const {
    buf.clear();
    int len = sampleRate_ / 15;
    for (int i = 0; i < len; i++) {
        float t = i / (float)sampleRate_;
        float env = expf(-t * 15.0f);
        float noise = (rand() % 256 - 128) / 128.0f;
        float bandpass = sinf(2*M_PI*200*t) - sinf(2*M_PI*100*t);
        int16_t s = (int16_t)(bandpass * 32767.0f * env * 0.3f);
        buf.push_back(s);
    }
}

void SoundManager::playShoot(int weaponType) {
    generateShootSound(weaponType, audioBuffer_);
    audioBuffer_.push_back(0);
    Mix_Chunk* chunk = Mix_QuickLoad_RAW(
        reinterpret_cast<uint8_t*>(audioBuffer_.data()),
        audioBuffer_.size() * sizeof(int16_t));
    if (chunk) { Mix_PlayChannel(-1, chunk, 0); Mix_FreeChunk(chunk); }
}

void SoundManager::playHit() {
    generateHitSound(audioBuffer_);
    audioBuffer_.push_back(0);
    Mix_Chunk* chunk = Mix_QuickLoad_RAW(
        reinterpret_cast<uint8_t*>(audioBuffer_.data()),
        audioBuffer_.size() * sizeof(int16_t));
    if (chunk) { Mix_PlayChannel(-1, chunk, 0); Mix_FreeChunk(chunk); }
}

void SoundManager::playEnemyDeath() {
    generateDeathSound(audioBuffer_);
    audioBuffer_.push_back(0);
    Mix_Chunk* chunk = Mix_QuickLoad_RAW(
        reinterpret_cast<uint8_t*>(audioBuffer_.data()),
        audioBuffer_.size() * sizeof(int16_t));
    if (chunk) { Mix_PlayChannel(-1, chunk, 0); Mix_FreeChunk(chunk); }
}

void SoundManager::playPickup() {
    generatePickupSound(audioBuffer_);
    audioBuffer_.push_back(0);
    Mix_Chunk* chunk = Mix_QuickLoad_RAW(
        reinterpret_cast<uint8_t*>(audioBuffer_.data()),
        audioBuffer_.size() * sizeof(int16_t));
    if (chunk) { Mix_PlayChannel(-1, chunk, 0); Mix_FreeChunk(chunk); }
}

void SoundManager::playStep() {
    generateStepSound(audioBuffer_);
    audioBuffer_.push_back(0);
    Mix_Chunk* chunk = Mix_QuickLoad_RAW(
        reinterpret_cast<uint8_t*>(audioBuffer_.data()),
        audioBuffer_.size() * sizeof(int16_t));
    if (chunk) { Mix_PlayChannel(-1, chunk, 0); Mix_FreeChunk(chunk); }
}
