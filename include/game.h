#pragma once
#include <SDL2/SDL.h>
#include <vector>
#include <string>
#include "defines.h"
#include "player.h"
#include "entities.h"
#include "map.h"
#include "renderer.h"
#include "raycaster.h"
#include "sound.h"

class Game {
public:
    Game();
    ~Game();

    bool init();
    void run();
    void shutdown();

    void resetGame();

private:
    struct Message { std::string text; float timer; uint32_t color; };

    void update(float dt);
    void render();
    void handleInput();
    void shoot();
    void hitscan(float halfAngleDeg, float range, float damage);
    bool lineOfSight(float x0, float y0, float x1, float y1) const;

    void updateEnemies(float dt);
    void updateProjectiles(float dt);
    void updatePickups(float dt);
    void updateParticles(float dt);
    void spawnBlood(float x, float y, int count);
    void spawnExplosion(float x, float y);
    void explodeRocket(float x, float y);
    void damagePlayer(float dmg);
    void addMessage(const char* text, uint32_t color);
    void selectWeapon(WeaponType w);

    // Back-buffer drawing
    void drawWeapon();
    void drawHUD();
    void drawMinimap();
    void drawMessages();
    void applyMuzzleLight();
    void applyDamageFlash();

    // Game state
    Player player_;
    std::vector<Enemy> enemies_;
    std::vector<Projectile> projectiles_;
    std::vector<Pickup> pickups_;
    std::vector<Particle> particles_;
    std::vector<Message> messages_;
    Map map_;

    Renderer renderer_;
    Raycaster raycaster_;
    SoundManager soundManager_;

    float frameTime_ = 0.0f;
    int frameCount_ = 0;
    float fps_ = 0.0f;
    float fpsTimer_ = 0.0f;
    float gameTime_ = 0.0f;

    bool paused_ = false;
    bool gameActive_ = true;
    bool deathScreen_ = false;
    bool victoryScreen_ = false;

    // Feedback timers
    float hitMarker_ = 0.0f;   // crosshair flashes when an enemy is hit
    float shakeTimer_ = 0.0f;  // screen shake
    float shakeMag_ = 0.0f;
    int lastStepBucket_ = 0;   // footstep trigger (bobPhase / PI)

    // Input state
    float fwd_ = 0, strafe_ = 0, turn_ = 0;
    bool wantShoot_ = false;
    bool sprint_ = false;
};