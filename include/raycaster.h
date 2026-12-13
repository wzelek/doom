#pragma once
#include "defines.h"
#include "textures.h"
#include "renderer.h"
#include "player.h"
#include "entities.h"
#include "map.h"

class Raycaster {
public:
    void render(const Player& player, const Map& map,
                const Enemy* enemies, int enemyCount,
                const Projectile* projectiles, int projCount,
                Renderer& renderer);

private:
    // DDA raycasting
    struct HitInfo {
        float wallDist;
        int wallX, wallY;
        float wallTexX;
        uint8_t wallType;
        float stepX, stepY;
        float sideDistX, sideDistY;
        int side; // 0 = NS, 1 = EW
    };

    HitInfo castRay(const Player& player, float rayAngle) const;

    // Dithering / shade computation
    float computeShade(float distance, int side) const;

    // Sprite rendering
    void renderSprite(const Enemy& enemy, int pitch, int drawStartY,
                      float rayDist, float shade, int screenX1, int screenX2) const;
    void renderProjectile(const Projectile& proj, int pitch, int drawStartY,
                          float rayDist, float shade) const;
};
