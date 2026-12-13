#include "game.h"
#include <SDL2/SDL.h>
#include <cstdio>
#include <algorithm>
#include <cstdlib>

extern Texture gTextures[256];
extern int gTexCount;
extern Renderer* gRendererPtr;

Game::Game() {
    player_.reset(5.5f, 5.5f, 0.0f);
    map_.load(WALL_MAP);
}

Game::~Game() { shutdown(); }

bool Game::init() {
    if (!renderer_.init()) {
        fprintf(stderr, "Renderer init failed\n");
        return false;
    }

    // Generate procedural textures
    TextureManager tm;
    tm.generateAll();

    // Load textures into renderer
    for (int i = 0; i < gTexCount && i < 256; i++) {
        renderer_.loadTextureFromFile("", i);
    }

    // Sound
    soundManager_.init(22050);

    // Spawn enemies
    for (int i = 0; i < NUM_ENEMY_SPAWNS && i < MAX_ENEMIES; i++) {
        Enemy e;
        uint8_t type = (uint8_t)(i % 8);
        e.reset(ENEMY_SPAWNS[i][0], ENEMY_SPAWNS[i][1], (EnemyType)type);
        enemies_.push_back(e);
    }
    player_.totalEnemies = enemies_.size();

    // Spawn pickups
    for (int i = 0; i < NUM_PICKUP_SPAWNS; i++) {
        Pickup p;
        p.reset(PICKUP_SPAWNS[i][0], PICKUP_SPAWNS[i][1], (uint8_t)PICKUP_SPAWNS[i][2]);
        pickups_.push_back(p);
    }

    fprintf(stderr, "DOOM initialized! %d enemies, %d pickups\n",
            (int)enemies_.size(), (int)pickups_.size());
    return true;
}

void Game::shutdown() {
    soundManager_.shutdown();
    renderer_.destroy();
}

void Game::handleInput() {
    SDL_Event event;
    while (SDL_PollEvent(&event)) {
        if (event.type == SDL_QUIT) {
            gameActive_ = false;
            return;
        }
        if (event.type == SDL_KEYDOWN) {
            switch (event.key.keysym.sym) {
                case SDLK_ESCAPE:
                    gameActive_ = false;
                    return;
                case SDLK_p:
                    paused_ = !paused_;
                    break;
                case SDLK_r:
                    // Restart
                    player_.reset(5.5f, 5.5f, 0.0f);
                    enemies_.clear();
                    for (int i = 0; i < NUM_ENEMY_SPAWNS && i < MAX_ENEMIES; i++) {
                        Enemy e;
                        uint8_t type = (uint8_t)(i % 8);
                        e.reset(ENEMY_SPAWNS[i][0], ENEMY_SPAWNS[i][1], (EnemyType)type);
                        enemies_.push_back(e);
                    }
                    player_.totalEnemies = enemies_.size();
                    deathScreen_ = false;
                    break;
            }
        }
    }

    if (paused_) return;

    static const Uint8* keystate = SDL_GetKeyboardState(nullptr);

    float moveInput = 0, rotInput = 0;

    if (keystate[SDL_SCANCODE_UP] || keystate[SDL_SCANCODE_W]) moveInput = 1;
    if (keystate[SDL_SCANCODE_DOWN] || keystate[SDL_SCANCODE_S]) moveInput = -1;
    if (keystate[SDL_SCANCODE_LEFT] || keystate[SDL_SCANCODE_A]) rotInput = -1;
    if (keystate[SDL_SCANCODE_RIGHT] || keystate[SDL_SCANCODE_D]) rotInput = 1;

    // Mouse rotation
    int dx, dy;
    SDL_GetRelativeMouseState(&dx, &dy);
    rotInput += dx * MOUSE_SENSITIVITY * ROTATION_SPEED * 180 / 3.14159;

    player_.update(frameTime_, moveInput, rotInput);

    // Weapon selection
    if (keystate[SDL_SCANCODE_1]) player_.currentWeapon = WEAPON_FIST;
    if (keystate[SDL_SCANCODE_2]) player_.currentWeapon = WEAPON_PISTOL;
    if (keystate[SDL_SCANCODE_3]) player_.currentWeapon = WEAPON_SHOTGUN;
    if (keystate[SDL_SCANCODE_4]) player_.currentWeapon = WEAPON_CHAINGUN;
    if (keystate[SDL_SCANCODE_5]) player_.currentWeapon = WEAPON_ROCKET_LAUNCHER;
    if (keystate[SDL_SCANCODE_6]) player_.currentWeapon = WEAPON_PLASMA;
    if (keystate[SDL_SCANCODE_7]) player_.currentWeapon = WEAPON_BFG;

    // Shoot
    if (keystate[SDL_SCANCODE_SPACE] || keystate[SDL_BUTTON(1)]) {
        if (player_.shootTimer <= 0) {
            WeaponType wp = player_.currentWeapon;
            player_.shootTimer = wp == WEAPON_SHOTGUN ? 0.5f :
                               wp == WEAPON_FIST ? 0.3f : 0.25f;

            switch (wp) {
                case WEAPON_PISTOL:
                    if (player_.ammo > 0) {
                        player_.ammo--;
                        // Raycast straight ahead, hit nearest enemy
                        for (auto& e : enemies_) {
                            if (e.isDead()) continue;
                            float edx = e.x - player_.x;
                            float edy = e.y - player_.y;
                            float edist = sqrtf(edx*edx + edy*edy);
                            float dot = (edx * cosf(player_.angle*3.14159/180) +
                                        edy * sinf(player_.angle*3.14159/180));
                            if (dot > 0 && dot < edist && edist < 20) {
                                // Check if crosshair is on enemy
                                float angleToEnemy = atan2f(edy, edx) * 180 / 3.14159;
                                float angleDiff = angleToEnemy - player_.angle;
                                while (angleDiff > 180) angleDiff -= 360;
                                while (angleDiff < -180) angleDiff += 360;
                                if (fabsf(angleDiff) < 3.0f) {
                                    e.takeDamage(25);
                                    soundManager_.playHit();
                                }
                            }
                        }
                        soundManager_.playShoot(WEAPON_PISTOL);
                    }
                    break;
                case WEAPON_SHOTGUN:
                    if (player_.ammo >= 2) {
                        player_.ammo -= 2;
                        for (auto& e : enemies_) {
                            if (e.isDead()) continue;
                            float edx = e.x - player_.x;
                            float edy = e.y - player_.y;
                            float edist = sqrtf(edx*edx + edy*edy);
                            if (edist < 8) {
                                float angleToEnemy = atan2f(edy, edx) * 180 / 3.14159;
                                float angleDiff = angleToEnemy - player_.angle;
                                while (angleDiff > 180) angleDiff -= 360;
                                while (angleDiff < -180) angleDiff += 360;
                                if (fabsf(angleDiff) < 12.0f) {
                                    e.takeDamage(40);
                                }
                            }
                        }
                        soundManager_.playShoot(WEAPON_SHOTGUN);
                    }
                    break;
                case WEAPON_ROCKET_LAUNCHER:
                    if (player_.rocketAmmo > 0) {
                        player_.rocketAmmo--;
                        // Spawn projectile
                        Projectile p;
                        p.x = player_.x; p.y = player_.y;
                        float rad = player_.angle * 3.14159 / 180;
                        p.dx = cosf(rad); p.dy = sinf(rad);
                        p.speed = 6; p.damage = 50; p.lifetime = 5;
                        p.active = true; p.owner = 1; p.type = 0;
                        projectiles_.push_back(p);
                        soundManager_.playShoot(WEAPON_ROCKET_LAUNCHER);
                    }
                    break;
                case WEAPON_PLASMA:
                    if (player_.plasmaAmmo > 0) {
                        player_.plasmaAmmo--;
                        Projectile p;
                        p.x = player_.x; p.y = player_.y;
                        float rad = player_.angle * 3.14159 / 180;
                        p.dx = cosf(rad + (rand()%20-10)*0.02f);
                        p.dy = sinf(rad + (rand()%20-10)*0.02f);
                        p.speed = 10; p.damage = 15; p.lifetime = 3;
                        p.active = true; p.owner = 1; p.type = 1;
                        projectiles_.push_back(p);
                        soundManager_.playShoot(WEAPON_PLASMA);
                    }
                    break;
                default:
                    soundManager_.playShoot(wp);
                    break;
            }

            player_.weaponFrame = 1;
            player_.weaponTimer = 0.15f;
        }
    }
}

void Game::updatePlayer(float dt) {
    player_.update(dt, 0, 0);
    if (player_.health <= 0) {
        player_.health = 0;
        deathScreen_ = true;
    }
}

void Game::updateEnemies(float dt) {
    for (auto& e : enemies_) {
        e.update(dt, (const float*)WALL_MAP, player_);
        if (e.isDead()) {
            player_.kills++;
        }
    }
    // Remove dead enemies after delay
    enemies_.erase(
        std::remove_if(enemies_.begin(), enemies_.end(),
            [](const Enemy& e){ return e.isDead(); }),
        enemies_.end());
}

void Game::updateProjectiles(float dt) {
    for (auto& p : projectiles_) {
        p.update(dt, (const float*)WALL_MAP);
    }
    projectiles_.erase(
        std::remove_if(projectiles_.begin(), projectiles_.end(),
            [](const Projectile& p){ return !p.active; }),
        projectiles_.end());

    // Check projectile hits
    for (auto& p : projectiles_) {
        if (!p.active || p.owner != 1) continue;
        for (auto& e : enemies_) {
            float dx = e.x - p.x, dy = e.y - p.y;
            if (dx*dx + dy*dy < 1.0f) {
                e.takeDamage(p.damage);
                p.active = false;
                soundManager_.playHit();
            }
        }
    }
}

void Game::updatePickups(float dt) {
    for (auto& p : pickups_) p.update(dt);

    for (auto& p : pickups_) {
        if (!p.active) continue;
        float dx = p.x - player_.x, dy = p.y - player_.y;
        if (dx*dx + dy*dy < 1.0f) {
            p.active = false;
            soundManager_.playPickup();
            switch (p.type) {
                case 1: player_.health = std::min(100.0f, player_.health + 25); break;
                case 2: player_.armor = std::min(100.0f, player_.armor + 50); break;
                case 3: player_.ammo += 10; break;
            }
        }
    }
}

void Game::update(float dt) {
    handleInput();
    if (paused_ || !gameActive_) return;

    updatePlayer(dt);
    updateEnemies(dt);
    updateProjectiles(dt);
    updatePickups(dt);
}

void Game::drawMinimap(int x, int y, int scale) {
    renderer_.fillRect(x, y, MAP_WIDTH*scale, MAP_HEIGHT*scale, 0x333333);

    for (int my = 0; my < MAP_HEIGHT; my++) {
        for (int mx = 0; mx < MAP_WIDTH; mx++) {
            if (map_.wallGrid[my][mx] > 0) {
                uint32_t colors[] = {0, 0x808080, 0x8B4513, 0x4682B4, 0x8B6914,
                                    0x999999, 0x404040, 0x808000, 0x696969, 0x444444,
                                    0x505060, 0xFF4500};
                uint32_t c = colors[std::min((int)map_.wallGrid[my][mx], 12)];
                renderer_.fillRect(x + mx*scale, y + my*scale, scale, scale, c);
            }
        }
    }

    // Enemies on minimap
    for (const auto& e : enemies_) {
        if (e.state != ENTITY_DEAD) {
            int ex = x + (int)e.x * scale;
            int ey = y + (int)e.y * scale;
            renderer_.fillRect(ex, ey, scale, scale, 0xFF0000);
        }
    }

    // Player on minimap
    int px = x + (int)player_.x * scale;
    int py = y + (int)player_.y * scale;
    renderer_.fillRect(px, py, scale, scale, 0x00FF00);
}

void Game::render() {
    renderer_.clear();

    // Render raycasted world
    raycaster_.render(player_, map_, enemies_.data(), (int)enemies_.size(),
                     projectiles_.data(), (int)projectiles_.size(), renderer_);

    // Weapon bob offset
    int bobY = 0;
    if (player_.moving) {
        bobY = (int)(sinf(player_.bobPhase) * player_.bobAmount);
    }

    // Draw weapon at bottom center
    int weaponX = SCREEN_WIDTH / 2 - 40 + bobY;
    int weaponY = SCREEN_HEIGHT - 180 + abs(bobY);
    renderer_.fillRect(weaponX, weaponY, 80, 160, 0x666666);
    renderer_.fillRect(weaponX + 10, weaponY + 20, 60, 80, 0x555555);

    // Muzzle flash
    if (player_.weaponTimer > 0) {
        renderer_.fillRect(weaponX + 25, weaponY - 20, 30, 30, 0xFFFF00);
    }

    // HUD bar (bottom)
    renderer_.fillRect(0, SCREEN_HEIGHT - 60, SCREEN_WIDTH, 60, 0x333333);

    // Health bar
    int hpW = (int)(player_.health * 2.5f);
    renderer_.fillRect(20, SCREEN_HEIGHT - 45, hpW, 15, player_.health > 30 ? 0x00AA00 : 0xAA0000);
    char buf[64];
    snprintf(buf, sizeof(buf), "HP: %d", (int)player_.health);
    renderer_.drawText(buf, 20, SCREEN_HEIGHT - 55, 0xFFFFFFFF);

    // Armor
    snprintf(buf, sizeof(buf), "ARMOR: %d", (int)player_.armor);
    renderer_.drawText(buf, 200, SCREEN_HEIGHT - 55, 0xFFFF00);

    // Ammo
    snprintf(buf, sizeof(buf), "AMMO: %d", player_.ammo);
    renderer_.drawText(buf, 400, SCREEN_HEIGHT - 55, 0xFFFFFF);

    // Weapon name
    const char* weaponNames[] = {"FIST", "PISTOL", "SHOTGUN", "CHAINGUN",
                                 "ROCKET", "PLASMA", "BFG"};
    snprintf(buf, sizeof(buf), "WEAPON: %s", weaponNames[player_.currentWeapon]);
    renderer_.drawText(buf, 600, SCREEN_HEIGHT - 55, 0xFFFFFF);

    // Kills
    snprintf(buf, sizeof(buf), "KILLS: %d/%d", player_.kills, player_.totalEnemies);
    renderer_.drawText(buf, 800, SCREEN_HEIGHT - 55, 0xFFFFFF);

    // FPS
    snprintf(buf, sizeof(buf), "FPS: %.0f", fps_);
    renderer_.drawText(buf, SCREEN_WIDTH - 80, 5, 0xFFFFFF);

    // Minimap
    drawMinimap(10, 10, 4);

    // Death screen
    if (deathScreen_) {
        renderer_.fillRect(0, 0, SCREEN_WIDTH, SCREEN_HEIGHT, 0x880000);
        renderer_.drawTextCentered("YOU DIED", SCREEN_HEIGHT/2 - 40, 0xFFFFFF, 48);
        renderer_.drawTextCentered("Press R to restart", SCREEN_HEIGHT/2 + 20, 0xFFFF00, 24);
        snprintf(buf, sizeof(buf), "Kills: %d/%d", player_.kills, player_.totalEnemies);
        renderer_.drawTextCentered(buf, SCREEN_HEIGHT/2 + 60, 0xFFFFFF, 20);
    }

    // Paused overlay
    if (paused_) {
        renderer_.fillRect(0, 0, SCREEN_WIDTH, SCREEN_HEIGHT, 0x00000080);
        renderer_.drawTextCentered("PAUSED - Press P to continue", SCREEN_HEIGHT/2, 0xFFFFFF, 32);
    }

    // Controls hint
    renderer_.drawText("WASD/Arrows: Move  Space:Shoot  1-7:Weapons  P:Pause  ESC:Quit",
                      10, SCREEN_HEIGHT - 48, 0x888888, 12);

    renderer_.present();
}

void Game::run() {
    Uint32 lastTime = SDL_GetTicks();
    while (gameActive_) {
        Uint32 now = SDL_GetTicks();
        frameTime_ = (now - lastTime) / 1000.0f;
        lastTime = now;
        if (frameTime_ > 0.1f) frameTime_ = 0.016f;

        update(frameTime_);
        render();

        // FPS counter
        frameCount_++;
        fpsTimer_ += frameTime_;
        if (fpsTimer_ >= 1.0f) {
            fps_ = frameCount_ / fpsTimer_;
            frameCount_ = 0;
            fpsTimer_ = 0;
        }

        SDL_Delay(1);
    }
}
