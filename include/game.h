#pragma once
#include <SDL2/SDL.h>
#include <vector>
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
    void update(float dt);
    void render();
    void handleInput();
    void shoot();
    void hitscan(float halfAngleDeg, float range, float damage);

    void updateEnemies(float dt);
    void updateProjectiles(float dt);
    void updatePickups(float dt);

    // Back-buffer drawing
    void drawWeapon();
    void drawHUD();
    void drawMinimap();

    // Game state
    Player player_;
    std::vector<Enemy> enemies_;
    std::vector<Projectile> projectiles_;
    std::vector<Pickup> pickups_;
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

    // Input state
    float fwd_ = 0, strafe_ = 0, turn_ = 0;
    bool wantShoot_ = false;
};