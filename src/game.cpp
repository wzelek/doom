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
    map_.scatterObstacles();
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

    fprintf(stderr, "Doomcraft initialized! %d enemies, %d pickups\n",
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
        e.reset(ENEMY_SPAWNS[i][0] + 0.5f, ENEMY_SPAWNS[i][1] + 0.5f,
                (EnemyType)ENEMY_SPAWNS[i][2]);
        enemies_.push_back(e);
    }
    player_.totalEnemies = (int)enemies_.size();
    projectiles_.clear();
    particles_.clear();
    messages_.clear();
    pickups_.clear();
    for (int i = 0; i < NUM_PICKUP_SPAWNS; i++) {
        Pickup p;
        p.reset(PICKUP_SPAWNS[i][0] + 0.5f, PICKUP_SPAWNS[i][1] + 0.5f, (uint8_t)PICKUP_SPAWNS[i][2]);
        pickups_.push_back(p);
    }
    deathScreen_ = false;
    victoryScreen_ = false;
    paused_ = false;
    gameTime_ = 0;
    hitMarker_ = 0;
    shakeTimer_ = 0;
    shakeMag_ = 0;
}

void Game::handleInput() {
    SDL_Event event;
    while (SDL_PollEvent(&event)) {
        if (event.type == SDL_QUIT) { gameActive_ = false; return; }
        if (event.type == SDL_WINDOWEVENT &&
            event.window.event == SDL_WINDOWEVENT_FOCUS_LOST) {
            paused_ = true; // parity with web: auto-pause when focus is lost
        }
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

    // Mouse look: direct degrees, no dt scaling. Always drain the relative
    // queue, even while paused, so deltas can't accumulate into a view jump.
    int mdx, mdy;
    SDL_GetRelativeMouseState(&mdx, &mdy);
    if (!paused_) {
        player_.angle += mdx * MOUSE_SENS;
        while (player_.angle < 0) player_.angle += 360.0f;
        while (player_.angle >= 360.0f) player_.angle -= 360.0f;
        // Vertical look (pixels of horizon shift), clamped
        player_.pitch -= mdy * 0.25f;
        const float pitchLimit = RENDER_H / 3.0f;
        if (player_.pitch > pitchLimit) player_.pitch = pitchLimit;
        if (player_.pitch < -pitchLimit) player_.pitch = -pitchLimit;
    }

    // Weapon selection (only owned weapons; blocked on end screens)
    if (!deathScreen_ && !victoryScreen_) {
        if (ks[SDL_SCANCODE_1]) selectWeapon(WEAPON_FIST);
        if (ks[SDL_SCANCODE_2]) selectWeapon(WEAPON_PISTOL);
        if (ks[SDL_SCANCODE_3]) selectWeapon(WEAPON_SHOTGUN);
        if (ks[SDL_SCANCODE_4]) selectWeapon(WEAPON_CHAINGUN);
        if (ks[SDL_SCANCODE_5]) selectWeapon(WEAPON_ROCKET_LAUNCHER);
        if (ks[SDL_SCANCODE_6]) selectWeapon(WEAPON_PLASMA);
        if (ks[SDL_SCANCODE_7]) selectWeapon(WEAPON_BFG);
    }

    sprint_ = ks[SDL_SCANCODE_LSHIFT] || ks[SDL_SCANCODE_RSHIFT];

    Uint32 mask = SDL_GetMouseState(nullptr, nullptr);
    wantShoot_ = (mask & SDL_BUTTON_LMASK) || ks[SDL_SCANCODE_SPACE];
}

bool Game::lineOfSight(float x0, float y0, float x1, float y1) const {
    // DDA-ish march: sample along the segment, stop at first wall
    float dx = x1 - x0, dy = y1 - y0;
    float dist = sqrtf(dx * dx + dy * dy);
    if (dist < 0.01f) return true;
    int steps = (int)(dist * 6.0f) + 1;
    float sx = dx / steps, sy = dy / steps;
    float cx = x0, cy = y0;
    for (int i = 0; i < steps; i++) {
        cx += sx; cy += sy;
        int gx = (int)floorf(cx), gy = (int)floorf(cy);
        if (gx < 0 || gx >= MAP_WIDTH || gy < 0 || gy >= MAP_HEIGHT) return false;
        if (WALL_MAP[gy][gx] > 0) return false;
    }
    return true;
}

void Game::selectWeapon(WeaponType w) {
    if (player_.currentWeapon == w) return;
    bool owned = w == WEAPON_FIST || w == WEAPON_PISTOL || w == WEAPON_CHAINGUN ||
                 (w == WEAPON_SHOTGUN && player_.ownsShotgun) ||
                 (w == WEAPON_ROCKET_LAUNCHER && player_.ownsRocket) ||
                 (w == WEAPON_PLASMA && player_.ownsPlasma) ||
                 (w == WEAPON_BFG && player_.ownsBfg);
    if (owned) player_.currentWeapon = w;
}

void Game::addMessage(const char* text, uint32_t color) {
    messages_.push_back({text, 3.0f, color});
    if (messages_.size() > 4) messages_.erase(messages_.begin());
}

void Game::hitscan(float halfAngleDeg, float range, float damage) {
    float rad = player_.angle * (float)M_PI / 180.0f;
    float cosA = cosf(rad), sinA = sinf(rad);
    player_.shotsFired++;
    for (auto& e : enemies_) {
        if (e.state == ENTITY_DEAD) continue;
        float edx = e.x - player_.x, edy = e.y - player_.y;
        float edist = sqrtf(edx * edx + edy * edy);
        if (edist > range || edist < 0.01f) continue;
        float dot = (edx * cosA + edy * sinA) / edist;
        dot = std::max(-1.0f, std::min(1.0f, dot));
        float angDiff = acosf(dot) * 180.0f / (float)M_PI;
        if (angDiff <= halfAngleDeg && lineOfSight(player_.x, player_.y, e.x, e.y)) {
            e.takeDamage(damage);
            player_.shotsHit++;
            hitMarker_ = 0.18f;
            soundManager_.playHit();
            spawnBlood(e.x, e.y, 6);
        }
    }
}

void Game::shoot() {
    if (paused_ || !gameActive_ || deathScreen_ || victoryScreen_) return;
    if (player_.shootTimer > 0) return;

    WeaponType wp = player_.currentWeapon;
    switch (wp) {
        case WEAPON_PISTOL:
            if (player_.ammo <= 0) return;
            player_.ammo--;
            hitscan(3, 20, 25);
            break;
        case WEAPON_SHOTGUN:
            if (!player_.ownsShotgun || player_.ammo < 2) return;
            player_.ammo -= 2;
            hitscan(12, 8, 40);
            break;
        case WEAPON_CHAINGUN:
            if (player_.ammo <= 0) return;
            player_.ammo--;
            hitscan(4, 18, 12);
            break;
        case WEAPON_ROCKET_LAUNCHER: {
            if (!player_.ownsRocket || player_.rocketAmmo <= 0) return;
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
            if (!player_.ownsPlasma || player_.plasmaAmmo <= 0) return;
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
            if (!player_.ownsBfg || player_.bfgAmmo <= 0) return;
            player_.bfgAmmo--;
            hitscan(20, 30, 50);
            shakeTimer_ = 0.25f; shakeMag_ = 2.0f;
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
    const float* wm = reinterpret_cast<const float*>(WALL_MAP);
    for (auto& e : enemies_) {
        e.update(dt, wm, player_);
        if (e.fireRequest) {
            e.fireRequest = false;
            float dx = player_.x - e.x, dy = player_.y - e.y;
            float d = sqrtf(dx * dx + dy * dy);
            if (d > 0.01f) {
                Projectile p;
                p.x = e.x; p.y = e.y;
                p.dx = dx / d; p.dy = dy / d;
                p.speed = 4.5f;
                p.damage = e.damage > 25 ? 25 : e.damage; // fireballs hurt a bit less
                p.lifetime = 4;
                p.active = true; p.owner = 0; p.type = 2; // fireball
                projectiles_.push_back(p);
            }
        }
        if (e.state == ENTITY_DEAD && !e.killCounted) {
            e.killCounted = true;
            player_.kills++;
            soundManager_.playEnemyDeath();
            spawnBlood(e.x, e.y, 14);
        }
    }
    // Separation: push overlapping enemies apart so they don't stack into one blob
    for (size_t i = 0; i < enemies_.size(); i++) {
        if (enemies_[i].state == ENTITY_DEAD || enemies_[i].state == ENTITY_DYING) continue;
        for (size_t j = i + 1; j < enemies_.size(); j++) {
            if (enemies_[j].state == ENTITY_DEAD || enemies_[j].state == ENTITY_DYING) continue;
            float dx = enemies_[j].x - enemies_[i].x;
            float dy = enemies_[j].y - enemies_[i].y;
            float d2 = dx * dx + dy * dy;
            const float minD = 0.7f;
            if (d2 < minD * minD && d2 > 0.0001f) {
                float d = sqrtf(d2);
                float push = (minD - d) * 0.5f;
                float px = dx / d * push, py = dy / d * push;
                enemies_[i].x -= px; enemies_[i].y -= py;
                enemies_[j].x += px; enemies_[j].y += py;
            }
        }
    }
}

void Game::explodeRocket(float x, float y) {
    soundManager_.playExplosion();
    spawnExplosion(x, y);
    shakeTimer_ = 0.3f; shakeMag_ = 3.0f;
    // Splash damage in radius 1.6
    for (auto& e : enemies_) {
        if (e.state == ENTITY_DEAD) continue;
        float dx = e.x - x, dy = e.y - y;
        float d = sqrtf(dx * dx + dy * dy);
        if (d < 1.6f) {
            float dmg = 50.0f * (1.0f - d / 1.6f * 0.6f);
            e.takeDamage(dmg);
            hitMarker_ = 0.18f;
            player_.shotsHit++;
        }
    }
}

void Game::updateProjectiles(float dt) {
    const float* wm = reinterpret_cast<const float*>(WALL_MAP);
    for (auto& p : projectiles_) {
        bool wasActive = p.active;
        p.update(dt, wm);
        // Rocket that vanished (wall/lifetime) explodes with splash
        if (wasActive && !p.active && p.type == 0 && p.owner == 1)
            explodeRocket(p.x, p.y);
        // Enemy fireballs hit the player
        if (p.active && p.owner == 0) {
            float dx = player_.x - p.x, dy = player_.y - p.y;
            if (dx * dx + dy * dy < 0.25f) {
                p.active = false;
                damagePlayer(p.damage);
                spawnExplosion(p.x, p.y);
            }
        }
        // Player projectiles hit enemies
        if (p.active && p.owner == 1) {
            for (auto& e : enemies_) {
                if (e.state == ENTITY_DEAD) continue;
                float dx = e.x - p.x, dy = e.y - p.y;
                if (dx * dx + dy * dy < 0.6f) {
                    if (p.type == 0) { // rocket: splash
                        p.active = false;
                        explodeRocket(p.x, p.y);
                    } else {
                        e.takeDamage(p.damage);
                        player_.shotsHit++;
                        hitMarker_ = 0.18f;
                        soundManager_.playHit();
                        spawnBlood(e.x, e.y, 4);
                        p.active = false;
                    }
                    break;
                }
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
            bool took = false, newGun = false;
            switch (p.type) {
                case PICKUP_HEALTH:
                    if (player_.health < 100) { player_.health = std::min(100.0f, player_.health + 25); addMessage("+25 HEALTH", 0xff50e050u); took = true; }
                    break;
                case PICKUP_ARMOR:
                    if (player_.armor < 100) { player_.armor = std::min(100.0f, player_.armor + 50); addMessage("+50 ARMOR", 0xff40c0e0u); took = true; }
                    break;
                case PICKUP_AMMO:
                    player_.ammo += 10; addMessage("+10 AMMO", 0xffe8d060u); took = true;
                    break;
                case PICKUP_ROCKET_GUN:
                    if (!player_.ownsRocket) {
                        player_.ownsRocket = true; player_.rocketAmmo += 5;
                        addMessage("ROCKET LAUNCHER! (key 5)", 0xfff09040u);
                        if (player_.currentWeapon != WEAPON_SHOTGUN && player_.currentWeapon != WEAPON_CHAINGUN)
                            player_.currentWeapon = WEAPON_ROCKET_LAUNCHER;
                        took = true; newGun = true;
                    } else { player_.rocketAmmo += 5; addMessage("+5 ROCKETS", 0xfff09040u); took = true; }
                    break;
                case PICKUP_PLASMA_GUN:
                    if (!player_.ownsPlasma) {
                        player_.ownsPlasma = true; player_.plasmaAmmo += 20;
                        addMessage("PLASMA GUN! (key 6)", 0xff60c8f0u);
                        if (player_.currentWeapon != WEAPON_SHOTGUN && player_.currentWeapon != WEAPON_CHAINGUN)
                            player_.currentWeapon = WEAPON_PLASMA;
                        took = true; newGun = true;
                    } else { player_.plasmaAmmo += 20; addMessage("+20 CELLS", 0xff60c8f0u); took = true; }
                    break;
                case PICKUP_BFG:
                    if (!player_.ownsBfg) {
                        player_.ownsBfg = true; player_.bfgAmmo += 3;
                        addMessage("THE BFG!!! (key 7)", 0xff70f070u);
                        player_.currentWeapon = WEAPON_BFG;
                        took = true; newGun = true;
                    } else { player_.bfgAmmo += 3; addMessage("+3 BFG CELLS", 0xff70f070u); took = true; }
                    break;
                case PICKUP_ROCKET_AMMO:
                    player_.rocketAmmo += 4; addMessage("+4 ROCKETS", 0xfff09040u); took = true;
                    break;
                case PICKUP_PLASMA_AMMO:
                    player_.plasmaAmmo += 15; addMessage("+15 CELLS", 0xff60c8f0u); took = true;
                    break;
                case PICKUP_BFG_AMMO:
                    player_.bfgAmmo += 2; addMessage("+2 BFG CELLS", 0xff70f070u); took = true;
                    break;
            }
            if (took) {
                p.active = false;
                if (newGun) soundManager_.playWeaponPickup();
                else soundManager_.playPickup();
            }
        }
    }
    pickups_.erase(
        std::remove_if(pickups_.begin(), pickups_.end(),
            [](const Pickup& p){ return !p.active; }),
        pickups_.end());
}

void Game::damagePlayer(float dmg) {
    float before = player_.health;
    player_.takeHit(dmg);
    if (player_.health < before) {
        soundManager_.playHurt();
        shakeTimer_ = 0.2f; shakeMag_ = 2.5f;
    }
}

void Game::spawnBlood(float x, float y, int count) {
    for (int i = 0; i < count; i++) {
        Particle p;
        float a = (rand() % 360) * 3.14159265f / 180.0f;
        float sp = 0.8f + (rand() % 100) / 100.0f * 1.6f;
        p.x = x; p.y = y; p.z = 0.35f + (rand() % 50) / 100.0f;
        p.dx = cosf(a) * sp; p.dy = sinf(a) * sp;
        p.dz = 0.6f + (rand() % 100) / 100.0f * 1.4f;
        p.life = p.maxLife = 0.45f + (rand() % 40) / 100.0f;
        p.size = 0.05f + (rand() % 6) / 100.0f;
        int shade = 150 + rand() % 80;
        p.r = shade; p.g = 10 + rand() % 20; p.b = 10 + rand() % 15;
        particles_.push_back(p);
    }
}

void Game::spawnExplosion(float x, float y) {
    for (int i = 0; i < 18; i++) {
        Particle p;
        float a = (rand() % 360) * 3.14159265f / 180.0f;
        float sp = 1.0f + (rand() % 100) / 100.0f * 2.4f;
        p.x = x; p.y = y; p.z = 0.3f + (rand() % 40) / 100.0f;
        p.dx = cosf(a) * sp; p.dy = sinf(a) * sp;
        p.dz = 1.0f + (rand() % 100) / 100.0f * 2.0f;
        p.life = p.maxLife = 0.35f + (rand() % 45) / 100.0f;
        p.size = 0.07f + (rand() % 8) / 100.0f;
        int t = rand() % 3;
        if (t == 0) { p.r = 255; p.g = 220; p.b = 110; }        // yellow core
        else if (t == 1) { p.r = 250; p.g = 120; p.b = 30; }    // orange flame
        else { p.r = 90; p.g = 90; p.b = 95; }                  // grey smoke
        particles_.push_back(p);
    }
}

void Game::updateParticles(float dt) {
    for (auto& p : particles_) p.update(dt);
    particles_.erase(
        std::remove_if(particles_.begin(), particles_.end(),
            [](const Particle& p){ return p.life <= 0; }),
        particles_.end());
    if (particles_.size() > 300) particles_.erase(particles_.begin(), particles_.begin() + (particles_.size() - 300));
}

void Game::update(float dt) {
    handleInput();
    if (paused_ || !gameActive_ || deathScreen_) return;
    if (victoryScreen_) { updateParticles(dt); return; }
    gameTime_ += dt;

    player_.update(dt, fwd_, strafe_, turn_, sprint_);

    // Footsteps: one step per half cycle of the head-bob
    if (player_.moving) {
        int bucket = (int)(player_.bobPhase / (float)M_PI);
        if (bucket != lastStepBucket_) {
            lastStepBucket_ = bucket;
            soundManager_.playStep();
        }
    }

    updateEnemies(dt);
    updateProjectiles(dt);
    updatePickups(dt);
    updateParticles(dt);

    if (wantShoot_) shoot();

    // Timers
    if (hitMarker_ > 0) hitMarker_ -= dt;
    if (shakeTimer_ > 0) shakeTimer_ -= dt;
    for (auto& m : messages_) m.timer -= dt;
    messages_.erase(std::remove_if(messages_.begin(), messages_.end(),
        [](const Message& m){ return m.timer <= 0; }), messages_.end());

    if (player_.health <= 0) {
        player_.health = 0;
        deathScreen_ = true;
    } else if (player_.kills >= player_.totalEnemies && player_.totalEnemies > 0) {
        victoryScreen_ = true;
        soundManager_.playVictory();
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
    float kick = player_.weaponTimer > 0 ? player_.weaponTimer * 60 : 0;
    const int S = 4;
    const int ox = RENDER_W / 2 - 24 * S;
    const int oy = (int)(RENDER_H - 46 * S + fabsf(bob) * 4 + kick);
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
    renderer_.drawTextShadow(16, 16, snprintf(buf, sizeof(buf), "HP %d", hp) ? buf : buf, hpCol, 4);
    int ty = 52;
    if (player_.armor > 0) {
        renderer_.drawTextShadow(16, ty, snprintf(buf, sizeof(buf), "ARM %d", (int)player_.armor) ? buf : buf, 0xff40c0e0u, 2);
        ty += 20;
    }
    if (fps_ > 0) {
        renderer_.drawTextShadow(16, ty, snprintf(buf, sizeof(buf), "FPS %d", (int)fps_) ? buf : buf, 0xff909090u, 2);
    }
    const char* wn = WEAPON_NAMES[player_.currentWeapon];
    renderer_.drawTextShadow(RENDER_W - 16 - renderer_.textWidth(wn, 2), RENDER_H - 40, wn, 0xff30a0f0u, 2);
    int ammo = player_.ammo;
    switch (player_.currentWeapon) {
        case WEAPON_ROCKET_LAUNCHER: ammo = player_.rocketAmmo; break;
        case WEAPON_PLASMA: ammo = player_.plasmaAmmo; break;
        case WEAPON_BFG: ammo = player_.bfgAmmo; break;
        default: break;
    }
    if (player_.currentWeapon != WEAPON_FIST) {
        snprintf(buf, sizeof(buf), "AMMO %d", ammo);
        renderer_.drawTextShadow(RENDER_W - 16 - renderer_.textWidth(buf, 2), RENDER_H - 22,
            buf, 0xffe8e8e8u, 2);
    }
    renderer_.drawTextShadow(16, RENDER_H - 22,
        snprintf(buf, sizeof(buf), "KILLS %d/%d", player_.kills, player_.totalEnemies) ? buf : buf,
        0xffd0d0d0u, 2);

    // crosshair (+ hit marker flash when an enemy is hit), 2x2 pixel dots
    uint32_t* fb = renderer_.frame();
    int cx = RENDER_W / 2, cy = RENDER_H / 2;
    uint32_t chCol = hitMarker_ > 0 ? 0xff4040ffu : 0xffe0e0e0u; // red flash on hit
    int dxs[4] = {-1, 1, 0, 0}, dys[4] = {0, 0, -1, 1};
    auto dot = [&](int x, int y) {
        fb[y * RENDER_W + x] = chCol;
        fb[y * RENDER_W + x + 1] = chCol;
        fb[(y + 1) * RENDER_W + x] = chCol;
        fb[(y + 1) * RENDER_W + x + 1] = chCol;
    };
    int g1 = 2, g2 = hitMarker_ > 0 ? 6 : 4;
    for (int i = 0; i < 4; i++) {
        dot(cx + dxs[i] * g1, cy + dys[i] * g1);
        dot(cx + dxs[i] * g2, cy + dys[i] * g2);
    }
    if (hitMarker_ > 0) { // X-shaped marker (4 arms of 2x2 dots)
        dot(cx - 4, cy - 4);
        dot(cx + 3, cy + 3);
        dot(cx + 3, cy - 4);
        dot(cx - 4, cy + 3);
    }
}

void Game::drawMessages() {
    int y = 88;
    for (const auto& m : messages_) {
        renderer_.drawTextShadow(16, y, m.text.c_str(), m.color, 2);
        y += 20;
    }
}

void Game::applyMuzzleLight() {
    // Brief warm light flash when firing (weaponTimer counts down from 0.15)
    if (player_.weaponTimer <= 0.08f) return;
    float f = std::min(1.0f, (player_.weaponTimer - 0.08f) / 0.07f) * 0.16f;
    uint32_t* buf = renderer_.frame();
    for (int i = 0; i < RENDER_W * RENDER_H; i++) {
        uint32_t c = buf[i];
        int r = (c & 255), g = (c >> 8) & 255, b = (c >> 16) & 255;
        r += (int)((255 - r) * f);
        g += (int)((255 - g) * f * 0.75f);
        b += (int)((255 - b) * f * 0.4f);
        buf[i] = 0xff000000u | ((b << 16) & 0xff0000) | ((g << 8) & 0xff00) | (r & 0xff);
    }
}

void Game::applyDamageFlash() {
    if (player_.hurtTimer <= 0) return;
    float f = std::min(1.0f, player_.hurtTimer / 0.45f) * 0.4f;
    uint32_t* buf = renderer_.frame();
    for (int i = 0; i < RENDER_W * RENDER_H; i++) {
        uint32_t c = buf[i];
        int r = (c & 255), g = (c >> 8) & 255, b = (c >> 16) & 255;
        r += (int)((255 - r) * f * 0.55f);
        g = (int)(g * (1.0f - f * 0.35f));
        b = (int)(b * (1.0f - f * 0.35f));
        buf[i] = 0xff000000u | ((b << 16) & 0xff0000) | ((g << 8) & 0xff00) | (r & 0xff);
    }
}

void Game::drawMinimap() {
    // 11x11 cell window around the player, top-right corner of the back-buffer
    const int cell = 2;
    const int ox = RENDER_W - 13 * cell, oy = 2;
    static const uint32_t wallCols[15] = {
        0xff000000u, 0xff7d7d7du, 0xff3c5496u, 0xffaca5a5u, 0xff487da0u,
        0xff94c9d4u, 0xff5e5555u, 0xff42769bu, 0xff706e6eu, 0xff4a7a5du,
        0xff325269u, 0xff1e64e8u, 0xff427aa8u, 0xff9a9090u, 0xff5792b5u,
    };
    for (int gy = -5; gy <= 5; gy++) {
        for (int gx = -5; gx <= 5; gx++) {
            int wx = (int)floorf(player_.x) + gx, wy = (int)floorf(player_.y) + gy;
            if (wx < 0 || wx >= MAP_WIDTH || wy < 0 || wy >= MAP_HEIGHT) continue;
            int w = (int)map_.wallGrid[wy][wx];
            if (w <= 0) continue;
            renderer_.fillRect(ox + (gx + 5) * cell, oy + (gy + 5) * cell, cell, cell,
                               wallCols[std::min(w, 14)]);
        }
    }
    for (const auto& e : enemies_) {
        if (e.state == ENTITY_DEAD) continue;
        float gx = e.x - player_.x, gy = e.y - player_.y;
        if (fabsf(gx) > 5.5f || fabsf(gy) > 5.5f) continue;
        renderer_.fillRect(ox + (int)((gx + 5.5f) * cell), oy + (int)((gy + 5.5f) * cell), cell, cell, 0xff4040e0u);
    }
    renderer_.fillRect(ox + 5 * cell, oy + 5 * cell, cell, cell, 0xff70e040u);
}

void Game::render() {
    renderer_.clearFrame();

    // Screen shake: jitter the camera while shakeTimer_ > 0
    Player cam = player_;
    if (shakeTimer_ > 0 && shakeMag_ > 0) {
        float m = shakeMag_ * std::min(1.0f, shakeTimer_ / 0.2f);
        cam.x += (float)((rand() % 1000) / 500.0f - 1.0f) * m * 0.06f;
        cam.y += (float)((rand() % 1000) / 500.0f - 1.0f) * m * 0.06f;
        cam.angle += (float)((rand() % 1000) / 500.0f - 1.0f) * m * 0.4f;
    }

    raycaster_.render(cam, map_, enemies_.data(), (int)enemies_.size(),
                      projectiles_.data(), (int)projectiles_.size(),
                      pickups_.data(), (int)pickups_.size(),
                      particles_.data(), (int)particles_.size(),
                      gameTime_, renderer_);

    applyMuzzleLight();
    drawWeapon();
    applyDamageFlash();
    drawHUD();
    drawMessages();

    if (deathScreen_) {
        uint32_t* buf = renderer_.frame();
        for (int i = 0; i < RENDER_W * RENDER_H; i++) {
            uint32_t c = buf[i];
            int rr = (int)((c & 255) * 0.55f + 60);
            int gg = (int)(((c >> 8) & 255) * 0.25f);
            int bb = (int)(((c >> 16) & 255) * 0.25f);
            buf[i] = 0xff000000u | ((bb << 16) & 0xff0000) | ((gg << 8) & 0xff00) | (rr & 0xff);
        }
        renderer_.drawTextCentered("YOU DIED", RENDER_H / 2 - 48, 0xff3030e0u, 6);
        renderer_.drawTextCentered("PRESS R TO RESTART", RENDER_H / 2 + 8, 0xffe8e8e8u, 2);
        char tbuf[64];
        snprintf(tbuf, sizeof(tbuf), "KILLS %d/%d", player_.kills, player_.totalEnemies);
        renderer_.drawTextCentered(tbuf, RENDER_H / 2 + 28, 0xffd0d0d0u, 2);
    }

    if (victoryScreen_) {
        uint32_t* vbuf = renderer_.frame();
        for (int i = 0; i < RENDER_W * RENDER_H; i++) {
            uint32_t c = vbuf[i];
            int rr = (int)((c & 255) * 0.45f);
            int gg = (int)(((c >> 8) & 255) * 0.45f);
            int bb = (int)(((c >> 16) & 255) * 0.45f);
            vbuf[i] = 0xff000000u | ((bb << 16) & 0xff0000) | ((gg << 8) & 0xff00) | (rr & 0xff);
        }
        renderer_.drawTextCentered("LEVEL CLEAR!", RENDER_H / 2 - 64, 0xff50e050u, 6);
        char tbuf[64];
        snprintf(tbuf, sizeof(tbuf), "TIME %d:%02d", (int)gameTime_ / 60, (int)gameTime_ % 60);
        renderer_.drawTextCentered(tbuf, RENDER_H / 2 - 16, 0xffe8e8e8u, 2);
        int acc = player_.shotsFired > 0 ? player_.shotsHit * 100 / player_.shotsFired : 100;
        snprintf(tbuf, sizeof(tbuf), "KILLS %d/%d  ACC %d%%", player_.kills, player_.totalEnemies, std::min(100, acc));
        renderer_.drawTextCentered(tbuf, RENDER_H / 2 + 8, 0xffe8e8e8u, 2);
        renderer_.drawTextCentered("PRESS R TO PLAY AGAIN", RENDER_H / 2 + 36, 0xffd0d0d0u, 2);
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
        renderer_.drawTextCentered("PAUSED - PRESS P", RENDER_H / 2 - 14, 0xfff0f0f0u, 4);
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
