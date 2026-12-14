#pragma once
#include "defines.h"
#include "player.h"
#include "entities.h"
#include "map.h"
#include "renderer.h"

class Raycaster {
public:
    void render(const Player& player, const Map& map,
                const Enemy* enemies, int enemyCount,
                const Projectile* projectiles, int projCount,
                const Pickup* pickups, int pickupCount,
                float time, Renderer& renderer);
};