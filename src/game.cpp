#include "game.h"
#include "textures.h"
#include <cstdio>
#include <algorithm>
#include <cmath>

#ifndef M_PI
#define M_PI 3.14159265358979323846
#endif

static const char* WEAPON_NAMES[] = {"FIST", "PISTOL", "SHOTGUN", "CHAINGUN",
                                     "ROCKET", "PLASMA", "BFG"};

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

    // Minecraft-style: capture the mouse for look
    SDL_SetRelativeMouseMode(SDL_TRUE);

    generateAllTextures();
    soundManager_.init(22050);
    resetGame();

    fprintf(stderr, "DOOM initialized! %d enemies, %d pickups\n",
            (int)enemies_.size(), (int)pickups_.size());
    return true;
}

void Game::shutdown() {
    soundManager_.shutdown();
    renderer_.destroy();
}

void Game::resetGame() {
    player_.reset(5.5f, 5.5f, 0.0f);
    enemies_.clear();
    for (int i = 0; i < NUM_ENEMY_SPAWNS && i < MAX_ENEMIES; i++) {
        Enemy e;
        e.reset(ENEMY_SPAWNS[i][0] + 0.5f, ENEMY_SPAWNS[i][1] + 0.5f, (EnemyType)(i % 8));
        enemies_.push_back(e);
    }
    player_.totalEnemies = (int)enemies_.size();
    projectiles_.clear();
    pickups_.clear();
    for (int i = 0; i < NUM_PICKUP_SPAWNS; i++) {
        Pickup p;
        p.reset(PICKUP_SPAWNS[i][0] + 0.5f, PICKUP_SPAWNS[i][1] + 0.5f, (uint8_t)PICKUP_SPAWNS[i][2]);
        pickups_.push_back(p);
    }
    deathScreen_ = false;
    paused_ = false;
    gameTime_ = 0;
}

void Game::handleInput() {
    SDL_Event event;
    while (SDL_PollEvent(&event)) {
        if (event.type == SDL_QUIT) { gameActive_ = false; return; }
        if (event.type == SDL_KEYDOWN) {
            switch (event.key.keysym.sym) {
                case SDLK_ESCAPE: paused_ = !paused_; break;
                case SDLK_p: paused_ = !paused_; break;
                case SDLK_r: resetGame(); break;
            }
        }
    }

    const Uint8* ks = SDL_GetKeyboardState(nullptr);
    fwd_ = 0; strafe_ = 0; turn_ = 0;
    if (ks[SDL_SCANCODE_W] || ks[SDL_SCANCODE_UP]) fwd_ = 1;
    if (ks[SDL_SCANCODE_S] || ks[SDL_SCANCODE_DOWN]) fwd_ = -1;
    if (ks[SDL_SCANCODE_A]) strafe_ = -1;
    if (ks[SDL_SCANCODE_D]) strafe_ = 1;
    if (ks[SDL_SCANCODE_LEFT]) turn_ = -1;
    if (ks[SDL_SCANCODE_RIGHT]) turn_ = 1;

    // Mouse look: direct degrees, no dt scaling
    if (!paused_) {
        int mdx, mdy;
        SDL_GetRelativeMouseState(&mdx, &mdy);
        player_.angle += mdx * MOUSE_SENS;
        while (player_.angle < 0) player_.angle += 360.0f;
        while (player_.angle >= 360.0f) player_.angle -= 360.0f;
    }

    // Weapon selection
    if (ks[SDL_SCANCODE_1]) player_.currentWeapon = WEAPON_FIST;
    if (ks[SDL_SCANCODE_2]) player_.currentWeapon = WEAPON_PISTOL;
    if (ks[SDL_SCANCODE_3]) player_.currentWeapon = WEAPON_SHOTGUN;
    if (ks[SDL_SCANCODE_4]) player_.currentWeapon = WEAPON_CHAINGUN;
    if (ks[SDL_SCANCODE_5]) player_.currentWeapon = WEAPON_ROCKET_LAUNCHER;
    if (ks[SDL_SCANCODE_6]) player_.currentWeapon = WEAPON_PLASMA;
    if (ks[SDL_SCANCODE_7]) player_.currentWeapon = WEAPON_BFG;

    Uint32 mask = SDL_GetMouseState(nullptr, nullptr);
    wantShoot_ = (mask & SDL_BUTTON_LMASK) || ks[SDL_SCANCODE_SPACE];
}

void Game::hitscan(float halfAngleDeg, float range, float damage) {
    float rad = player_.angle * (float)M_PI / 180.0f;
    float cosA = cosf(rad), sinA = sinf(rad);
    for (auto& e : enemies_) {
        if (e.state == ENTITY_DEAD) continue;
        float edx = e.x - player_.x, edy = e.y - player_.y;
        float edist = sqrtf(edx * edx + edy * edy);
        if (edist > range || edist < 0.01f) continue;
        float dot = (edx * cosA + edy * sinA) / edist;
        dot = std::max(-1.0f, std::min(1.0f, dot));
        float angDiff = acosf(dot) * 180.0f / (float)M_PI;
        if (angDiff <= halfAngleDeg) {
            e.takeDamage(damage);
            soundManager_.playHit();
        }
    }
}

void Game::shoot() {
    if (paused_ || !gameActive_ || deathScreen_) return;
    if (player_.shootTimer > 0) return;

    WeaponType wp = player_.currentWeapon;
    switch (wp) {
        case WEAPON_PISTOL:
            if (player_.ammo <= 0) return;
            player_.ammo--;
            hitscan(3, 20, 25);
            break;
        case WEAPON_SHOTGUN:
            if (player_.ammo < 2) return;
            player_.ammo -= 2;
            hitscan(12, 8, 40);
            break;
        case WEAPON_CHAINGUN:
            if (player_.ammo <= 0) return;
            player_.ammo--;
            hitscan(4, 18, 12);
            break;
        case WEAPON_ROCKET_LAUNCHER: {
            if (player_.rocketAmmo <= 0) return;
            player_.rocketAmmo--;
            Projectile p;
            p.x = player_.x; p.y = player_.y;
            float rad = player_.angle * (float)M_PI / 180.0f;
            p.dx = cosf(rad); p.dy = sinf(rad);
            p.speed = 6; p.damage = 50; p.lifetime = 5;
            p.active = true; p.owner = 1; p.type = 0;
            projectiles_.push_back(p);
            break;
        }
        case WEAPON_PLASMA: {
            if (player_.plasmaAmmo <= 0) return;
            player_.plasmaAmmo--;
            Projectile p;
            p.x = player_.x; p.y = player_.y;
            float rad = player_.angle * (float)M_PI / 180.0f;
            p.dx = cosf(rad); p.dy = sinf(rad);
            p.speed = 10; p.damage = 15; p.lifetime = 3;
            p.active = true; p.owner = 1; p.type = 1;
            projectiles_.push_back(p);
            break;
        }
        case WEAPON_BFG:
            if (player_.bfgAmmo <= 0) return;
            player_.bfgAmmo--;
            hitscan(20, 30, 50);
            break;
        case WEAPON_FIST:
            hitscan(6, 2.2f, 5);
            break;
    }

    player_.shootTimer = wp == WEAPON_SHOTGUN ? 0.5f : wp == WEAPON_FIST ? 0.3f :
                       wp == WEAPON_ROCKET_LAUNCHER ? 0.7f : wp == WEAPON_BFG ? 1.0f :
                       wp == WEAPON_CHAINGUN ? 0.15f : 0.25f;
    soundManager_.playShoot(wp);
    player_.weaponFrame = 1;
    player_.weaponTimer = 0.15f;
}

void Game::updateEnemies(float dt) {
    for (auto& e : enemies_) {
        e.update(dt, reinterpret_cast<const float*>(WALL_MAP), player_);
        if (e.state == ENTITY_DEAD && !e.killCounted) {
            e.killCounted = true;
            player_.kills++;
            soundManager_.playEnemyDeath();
        }
    }
}

void Game::updateProjectiles(float dt) {
    for (auto& p : projectiles_) p.update(dt, reinterpret_cast<const float*>(WALL_MAP));
    for (auto& p : projectiles_) {
        if (!p.active || p.owner != 1) continue;
        for (auto& e : enemies_) {
            if (e.state == ENTITY_DEAD) continue;
            float dx = e.x - p.x, dy = e.y - p.y;
            if (dx * dx + dy * dy < 0.6f) {
                e.takeDamage(p.damage);
                p.active = false;
                soundManager_.playHit();
                break;
            }
        }
    }
    projectiles_.erase(
        std::remove_if(projectiles_.begin(), projectiles_.end(),
            [](const Projectile& p){ return !p.active; }),
        projectiles_.end());
}

void Game::updatePickups(float dt) {
    for (auto& p : pickups_) p.update(dt);
    for (auto& p : pickups_) {
        if (!p.active) continue;
        float dx = p.x - player_.x, dy = p.y - player_.y;
        if (dx * dx + dy * dy < 0.5f) {
            p.active = false;
            switch (p.type) {
                case 1: player_.health = std::min(100.0f, player_.health + 25); break;
                case 2: player_.armor = std::min(100.0f, player_.armor + 50); break;
                case 3: player_.ammo += 10; break;
            }
            soundManager_.playPickup();
        }
    }
    pickups_.erase(
        std::remove_if(pickups_.begin(), pickups_.end(),
            [](const Pickup& p){ return !p.active; }),
        pickups_.end());
}

void Game::update(float dt) {
    handleInput();
    if (paused_ || !gameActive_ || deathScreen_) return;
    gameTime_ += dt;

    player_.update(dt, fwd_, strafe_, turn_);
    updateEnemies(dt);
    updateProjectiles(dt);
    updatePickups(dt);

    if (wantShoot_) shoot();

    if (player_.health <= 0) {
        player_.health = 0;
        deathScreen_ = true;
    }
}
// ---- back-buffer drawing ------------------------------------------------------

void Game::drawWeapon() {
    auto rgb = [](int r, int g, int b) {
        return (uint32_t)0xff000000u | ((uint32_t)b << 16) | ((uint32_t)g << 8) | (uint32_t)r;
    };
    auto set = [&](int x, int y, uint32_t col) {
        uint32_t* buf = renderer_.frame();
        int px = x, py = y;
        if (px >= 0 && py >= 0 && px < RENDER_W && py < RENDER_H) buf[py * RENDER_W + px] = col;
    };
    auto rect = [&](int x0, int y0, int x1, int y1, uint32_t col) {
        for (int y = y0; y <= y1; y++)
            for (int x = x0; x <= x1; x++) set(x, y, col);
    };

    float bob = sinf(player_.bobPhase) * player_.bobAmount * 0.5f;
    float kick = player_.weaponTimer > 0 ? player_.weaponTimer * 30 : 0;
    const int S = 2;
    const int ox = RENDER_W / 2 - 24 * S;
    const int oy = (int)(RENDER_H - 46 * S + fabsf(bob) * 2 + kick);
    WeaponType w = player_.currentWeapon;

    // scale logical coords by S
    auto R = [&](int x0, int y0, int x1, int y1, uint32_t col) {
        for (int y = y0; y <= y1; y++)
            for (int x = x0; x <= x1; x++) {
                int qx = ox + x * S, qy = oy + y * S;
                for (int dy = 0; dy < S; dy++)
                    for (int dx = 0; dx < S; dx++) set(qx + dx, qy + dy, col);
            }
    };

    uint32_t dark = rgb(58, 58, 66), mid = rgb(108, 108, 118), light = rgb(156, 156, 166);
    uint32_t wood = rgb(138, 106, 60), skin = rgb(200, 152, 120);

    R(20, 20, 30, 34, skin);
    R(20, 20, 30, 22, rgb(216, 168, 136));
    if (w == WEAPON_FIST) {
        R(18, 12, 32, 24, skin);
        R(18, 12, 32, 14, rgb(216, 168, 136));
        R(20, 16, 30, 16, rgb(176, 128, 96));
    } else if (w == WEAPON_PISTOL || w == WEAPON_CHAINGUN) {
        R(17, 6, 32, 17, mid);
        R(17, 6, 32, 8, light);
        R(23, 0, 26, 6, dark);
        R(24, 0, 25, 1, rgb(32, 32, 40));
        R(27, 10, 30, 13, rgb(70, 70, 80));
        R(21, 17, 27, 25, wood);
        R(19, 17, 20, 23, rgb(106, 80, 48));
        if (w == WEAPON_CHAINGUN) {
            R(12, 6, 17, 14, dark);
            R(32, 6, 37, 14, dark);
            R(13, 7, 16, 8, light);
            R(33, 7, 36, 8, light);
        }
    } else if (w == WEAPON_SHOTGUN) {
        R(17, 2, 31, 10, dark);
        R(17, 2, 31, 4, mid);
        R(22, 2, 23, 10, rgb(32, 32, 40));
        R(19, 10, 29, 22, wood);
        R(19, 10, 29, 12, rgb(160, 120, 72));
    } else if (w == WEAPON_ROCKET_LAUNCHER) {
        R(10, 4, 38, 12, mid);
        R(10, 4, 38, 6, light);
        R(10, 4, 12, 12, dark);
        R(36, 4, 38, 12, dark);
        R(20, 12, 28, 26, dark);
        R(22, 0, 26, 4, rgb(192, 48, 48));
    } else if (w == WEAPON_PLASMA) {
        R(17, 4, 31, 14, mid);
        R(17, 4, 31, 6, light);
        R(20, 0, 28, 4, rgb(48, 112, 224));
        R(22, 0, 26, 2, rgb(144, 208, 255));
        R(21, 14, 27, 26, wood);
    } else if (w == WEAPON_BFG) {
        R(8, 2, 40, 12, mid);
        R(8, 2, 40, 4, light);
        R(12, 0, 36, 2, rgb(48, 192, 64));
        R(16, 0, 32, 1, rgb(128, 255, 144));
        R(20, 12, 28, 26, dark);
        R(22, 6, 26, 10, rgb(64, 224, 80));
    }

    if (player_.weaponTimer > 0.08f && w != WEAPON_FIST) {
        int fy = w == WEAPON_SHOTGUN ? 0 : w == WEAPON_ROCKET_LAUNCHER ? 2 : w == WEAPON_BFG ? 0 : -2;
        R(22, fy - 2, 26, fy + 2, rgb(255, 224, 96));
        R(23, fy - 1, 25, fy + 1, rgb(255, 255, 240));
    }
}

void Game::drawHUD() {
    char buf[64];
    int hp = (int)(player_.health + 0.5f);
    if (hp < 0) hp = 0;
    uint32_t hpCol = hp > 60 ? 0xff50e050u : hp > 25 ? 0xff50d0e0u : 0xff4040f0u;
    renderer_.drawTextShadow(8, 8, snprintf(buf, sizeof(buf), "HP %d", hp) ? buf : buf, hpCol, 2);
    int ty = 26;
    if (player_.armor > 0) {
        renderer_.drawTextShadow(8, ty, snprintf(buf, sizeof(buf), "ARM %d", (int)player_.armor) ? buf : buf, 0xff40c0e0u, 1);
        ty += 10;
    }
    if (fps_ > 0) {
        renderer_.drawTextShadow(8, ty, snprintf(buf, sizeof(buf), "FPS %d", (int)fps_) ? buf : buf, 0xff909090u, 1);
    }
    const char* wn = WEAPON_NAMES[player_.currentWeapon];
    renderer_.drawTextShadow(RENDER_W - 8 - renderer_.textWidth(wn, 1), RENDER_H - 20, wn, 0xff30a0f0u, 1);
    snprintf(buf, sizeof(buf), "AMMO %d", player_.ammo);
    renderer_.drawTextShadow(RENDER_W - 8 - renderer_.textWidth(buf, 1), RENDER_H - 11,
        buf, 0xffe8e8e8u, 1);
    renderer_.drawTextShadow(8, RENDER_H - 11,
        snprintf(buf, sizeof(buf), "KILLS %d/%d", player_.kills, player_.totalEnemies) ? buf : buf,
        0xffd0d0d0u, 1);

    // crosshair
    uint32_t* fb = renderer_.frame();
    int cx = RENDER_W / 2, cy = RENDER_H / 2;
    int dxs[4] = {-1, 1, 0, 0}, dys[4] = {0, 0, -1, 1};
    for (int i = 0; i < 4; i++) {
        fb[(cy + dys[i]) * RENDER_W + (cx + dxs[i])] = 0xffe0e0e0u;
        fb[(cy + dys[i] * 2) * RENDER_W + (cx + dxs[i] * 2)] = 0xffe0e0e0u;
    }
}

void Game::drawMinimap() {
    // 11x11 cell window around the player, top-right corner of the back-buffer
    const int cell = 1;
    const int ox = RENDER_W - 13, oy = 2;
    static const uint32_t wallCols[12] = {
        0xff000000u, 0xff7d7d7du, 0xff3c5496u, 0xffaca5a5u, 0xff487da0u,
        0xff94c9d4u, 0xff5e5555u, 0xff42769bu, 0xff706e6eu, 0xff4a7a5du,
        0xff325269u, 0xff1e64e8u,
    };
    for (int gy = -5; gy <= 5; gy++) {
        for (int gx = -5; gx <= 5; gx++) {
            int wx = (int)floorf(player_.x) + gx, wy = (int)floorf(player_.y) + gy;
            if (wx < 0 || wx >= MAP_WIDTH || wy < 0 || wy >= MAP_HEIGHT) continue;
            int w = (int)map_.wallGrid[wy][wx];
            if (w <= 0) continue;
            renderer_.fillRect(ox + (gx + 5) * cell, oy + (gy + 5) * cell, cell, cell,
                               wallCols[std::min(w, 11)]);
        }
    }
    for (const auto& e : enemies_) {
        if (e.state == ENTITY_DEAD) continue;
        float gx = e.x - player_.x, gy = e.y - player_.y;
        if (fabsf(gx) > 5.5f || fabsf(gy) > 5.5f) continue;
        renderer_.fillRect(ox + (int)(gx + 5.5f), oy + (int)(gy + 5.5f), cell, cell, 0xff4040e0u);
    }
    renderer_.fillRect(ox + 5, oy + 5, cell, cell, 0xff70e040u);
}

void Game::render() {
    renderer_.clearFrame();

    raycaster_.render(player_, map_, enemies_.data(), (int)enemies_.size(),
                      projectiles_.data(), (int)projectiles_.size(),
                      pickups_.data(), (int)pickups_.size(), gameTime_, renderer_);

    drawWeapon();
    drawHUD();

    if (deathScreen_) {
        uint32_t* buf = renderer_.frame();
        for (int i = 0; i < RENDER_W * RENDER_H; i++) {
            uint32_t c = buf[i];
            int rr = (int)((c & 255) * 0.55f + 60);
            int gg = (int)(((c >> 8) & 255) * 0.25f);
            int bb = (int)(((c >> 16) & 255) * 0.25f);
            buf[i] = 0xff000000u | ((bb << 16) & 0xff0000) | ((gg << 8) & 0xff00) | (rr & 0xff);
        }
        renderer_.drawTextCentered("YOU DIED", RENDER_H / 2 - 24, 0xff3030e0u, 3);
        renderer_.drawTextCentered("PRESS R TO RESTART", RENDER_H / 2 + 4, 0xffe8e8e8u, 1);
        char tbuf[64];
        snprintf(tbuf, sizeof(tbuf), "KILLS %d/%d", player_.kills, player_.totalEnemies);
        renderer_.drawTextCentered(tbuf, RENDER_H / 2 + 14, 0xffd0d0d0u, 1);
    }

    if (paused_) {
        uint32_t* buf = renderer_.frame();
        for (int i = 0; i < RENDER_W * RENDER_H; i++) {
            uint32_t c = buf[i];
            int rr = (int)((c & 255) * 0.3f);
            int gg = (int)(((c >> 8) & 255) * 0.3f);
            int bb = (int)(((c >> 16) & 255) * 0.3f);
            buf[i] = 0xff000000u | ((bb << 16) & 0xff0000) | ((gg << 8) & 0xff00) | (rr & 0xff);
        }
        renderer_.drawTextCentered("PAUSED - PRESS P", RENDER_H / 2 - 7, 0xfff0f0f0u, 2);
    }

    drawMinimap();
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
