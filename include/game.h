#pragma once
#include <SDL2/SDL.h>
#include <memory>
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

private:
    void update(float dt);
    void render();
    void handleInput();

    // Game systems
    void updatePlayer(float dt);
    void updateEnemies(float dt);
    void updateProjectiles(float dt);
    void updatePickups(float dt);
    void processCombat();

    // Minimap
    void drawMinimap(int x, int y, int scale);

    // Ammo drop
    struct AmmoDrop {
        float x, y;
        uint8_t type; // 0=health, 1=armor, 2=ammo, 3=rockets
        int amount;
        float spawnTime;
        bool active;
    };
    std::vector<AmmoDrop> ammoDrops_;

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

    bool paused_ = false;
    bool gameActive_ = true;
    bool deathScreen_ = false;

    // Weapon bob
    int stepCounter_ = 0;
};
