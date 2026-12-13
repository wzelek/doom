#include "raycaster.h"
#include <cmath>
#include <algorithm>
#include <cstring>

extern Texture gTextures[256];
extern int gTexCount;
extern SDL_Renderer* gRenderer_;
#define gRenderer gRenderer_

static const float DEG2RAD = 3.14159265f / 180.0f;
static const float RAD2DEG = 180.0f / 3.14159265f;
static int zBuffer[SCREEN_WIDTH];

float Raycaster::computeShade(float distance, int side) const {
    float shade = 1.0f / (1.0f + distance * 0.15f);
    if (side == 1) shade *= 0.7f;
    return shade;
}

void Raycaster::renderSprite(const Enemy& enemy, int pitch, int drawStartY,
                             float rayDist, float shade, int screenX1, int screenX2) const {
    // Draw sprite column by column
    int texW = screenX2 - screenX1;
    if (texW < 1) return;

    int startY = drawStartY;
    int endY = drawStartY + (int)((float)(SCREEN_HEIGHT * 2) / rayDist);
    if (endY > SCREEN_HEIGHT) endY = SCREEN_HEIGHT;

    int texH = endY - startY;
    if (texH < 1) return;

    // Pick enemy texture
    int texId = 11 + (int)enemy.type; // enemies start at index 11
    if (texId >= gTexCount) texId = 11;

    const Texture& tex = gTextures[texId];
    float texStepX = TEX_WIDTH / (float)texW;
    float texStartX = (screenX1 - (SCREEN_WIDTH/2 - texW/2)) * texStepX;

    for (int x = screenX1; x <= screenX2; x++) {
        if (x >= 0 && x < SCREEN_WIDTH && zBuffer[x] > rayDist) {
            int tx = (int)texStartX & (TEX_WIDTH - 1);
            if (tx < 0) tx += TEX_WIDTH;
            for (int y = startY; y < endY; y++) {
                float texYf = (float)(y - drawStartY) / texH * TEX_HEIGHT;
                int ty = (int)texYf;
                if (ty < 0) ty = 0;
                if (ty >= TEX_HEIGHT) ty = TEX_HEIGHT - 1;

                uint8_t r = tex.pixels[ty][tx][0];
                uint8_t g = tex.pixels[ty][tx][1];
                uint8_t b = tex.pixels[ty][tx][2];
                uint8_t a = tex.pixels[ty][tx][3];
                if (a == 0) continue;

                r = (uint8_t)(r * shade);
                g = (uint8_t)(g * shade);
                b = (uint8_t)(b * shade);

                // Enemy hit flash
                if (enemy.hitFlash > 0) {
                    r = std::min(255, r + 100);
                    g = std::min(255, g + 100);
                    b = std::min(255, b + 100);
                }

                SDL_SetRenderDrawColor(gRenderer, r, g, b, 255);
                SDL_RenderDrawPoint(gRenderer, x, y);
            }
        }
    }
}

void Raycaster::renderProjectile(const Projectile& proj, int pitch, int drawStartY,
                                  float rayDist, float shade) const {
    // Draw a small dot for projectiles
    int r = 50 * shade, g = 255 * shade, b = 50 * shade;
    SDL_SetRenderDrawColor(gRenderer, r, g, b, 255);
    SDL_RenderDrawPoint(gRenderer, proj.x * 2, SCREEN_HEIGHT/2 + proj.y * 2);
}

void Raycaster::render(const Player& player, const Map& map,
                       const Enemy* enemies, int enemyCount,
                       const Projectile* projectiles, int projCount,
                       Renderer& renderer) {
    float halfFov = FOV / 2.0f;
    float radAngle = player.angle * DEG2RAD;

    // Draw sky and floor
    renderer.fillRect(0, 0, SCREEN_WIDTH, SCREEN_HEIGHT/2, 0x101020);
    renderer.fillRect(0, SCREEN_HEIGHT/2, SCREEN_WIDTH, SCREEN_HEIGHT/2, 0x1a1a1a);

    // DDA Raycasting
    for (int col = 0; col < SCREEN_WIDTH; col++) {
        float rayAngle = radAngle + atanf((col - SCREEN_WIDTH/2) / (SCREEN_WIDTH/2 / tanf(halfFov * DEG2RAD)));

        // DDA
        float rayDirX = cosf(rayAngle);
        float rayDirY = sinf(rayAngle);

        int mapX = (int)player.x;
        int mapY = (int)player.y;

        float deltaDistX = fabsf(1.0f / rayDirX);
        float deltaDistY = fabsf(1.0f / rayDirY);

        int stepX, stepY;
        float sideDistX, sideDistY;

        if (rayDirX < 0) {
            stepX = -1;
            sideDistX = (player.x - mapX) * deltaDistX;
        } else {
            stepX = 1;
            sideDistX = (mapX + 1.0f - player.x) * deltaDistX;
        }
        if (rayDirY < 0) {
            stepY = -1;
            sideDistY = (player.y - mapY) * deltaDistY;
        } else {
            stepY = 1;
            sideDistY = (mapY + 1.0f - player.y) * deltaDistY;
        }

        bool hit = false;
        int side = 0;
        int wallType = WALL_STONE;

        for (int i = 0; i < 64; i++) {
            if (sideDistX < sideDistY) {
                sideDistX += deltaDistX;
                mapX += stepX;
                side = 0;
            } else {
                sideDistY += deltaDistY;
                mapY += stepY;
                side = 1;
            }
            if (mapX < 0 || mapX >= MAP_WIDTH || mapY < 0 || mapY >= MAP_HEIGHT) break;
            float wallVal = map.wallGrid[mapY][mapX];
            if (wallVal > 0) {
                hit = true;
                wallType = (int)wallVal;
                break;
            }
        }

        float perpDist;
        if (side == 0) {
            perpDist = (mapX - player.x + (1 - stepX) / 2) / rayDirX;
        } else {
            perpDist = (mapY - player.y + (1 - stepY) / 2) / rayDirY;
        }

        zBuffer[col] = (int)(perpDist * 10);

        if (hit) {
            float wallDist = perpDist;
            float lineHeight = (int)(SCREEN_HEIGHT / wallDist);
            int drawStartY = (SCREEN_HEIGHT - lineHeight) / 2;
            int drawEndY = drawStartY + lineHeight;

            // Texture coordinate
            float wallX;
            if (side == 0) {
                wallX = player.y + wallDist * rayDirY;
            } else {
                wallX = player.x + wallDist * rayDirX;
            }
            wallX -= (int)wallX;

            int texId = std::max(0, std::min(wallType - 1, gTexCount - 1));
            const Texture& tex = gTextures[texId];
            int drawStart = std::max(0, drawStartY);
            int drawEnd = std::min(SCREEN_HEIGHT, drawEndY);

            float texStep = TEX_WIDTH / (float)lineHeight;
            float texStart = (wallX - 0.5f) * TEX_WIDTH;
            if (texStart < 0) texStart += TEX_WIDTH;

            float shade = computeShade(wallDist, side);

            for (int y = drawStart; y < drawEnd; y++) {
                float texYf = (float)(y - drawStartY) / lineHeight * TEX_HEIGHT;
                int texY = (int)texYf & (TEX_HEIGHT - 1);
                if (texY < 0) texY += TEX_HEIGHT;

                float texXf = texStart + (float)(y - drawStart) * texStep;
                int texX = (int)texXf & (TEX_WIDTH - 1);
                if (texX < 0) texX += TEX_WIDTH;

                uint8_t r = tex.pixels[texY][texX][0] * shade;
                uint8_t g = tex.pixels[texY][texX][1] * shade;
                uint8_t b = tex.pixels[texY][texX][2] * shade;

                // Lava glow
                if (wallType == WALL_LAVA) {
                    float glow = sinf(col * 0.1f + wallDist * 0.5f) * 0.3f + 0.7f;
                    r = (uint8_t)(r + 80 * glow);
                    g = (uint8_t)(g + 40 * glow);
                }

                SDL_SetRenderDrawColor(gRenderer, r, g, b, 255);
                SDL_RenderDrawPoint(gRenderer, col, y);
            }
        }
    }

    // Collect and sort sprites by distance
    struct SpriteInfo {
        const void* ptr;
        bool isEnemy;
        float dist;
        int idx;
    };

    SpriteInfo sprites[256];
    int spriteCount = 0;

    // Add enemies
    for (int i = 0; i < enemyCount; i++) {
        if (enemies[i].state == ENTITY_DEAD || enemies[i].state == ENTITY_DYING) {
            float dx = enemies[i].x - player.x;
            float dy = enemies[i].y - player.y;
            sprites[spriteCount].ptr = &enemies[i];
            sprites[spriteCount].isEnemy = true;
            sprites[spriteCount].dist = dx*dx + dy*dy;
            sprites[spriteCount].idx = i;
            spriteCount++;
        }
    }

    // Add projectiles
    for (int i = 0; i < projCount; i++) {
        if (projectiles[i].active) {
            float dx = projectiles[i].x - player.x;
            float dy = projectiles[i].y - player.y;
            sprites[spriteCount].ptr = &projectiles[i];
            sprites[spriteCount].isEnemy = false;
            sprites[spriteCount].dist = dx*dx + dy*dy;
            sprites[spriteCount].idx = i;
            spriteCount++;
        }
    }

    // Sort back to front
    for (int i = 0; i < spriteCount - 1; i++)
        for (int j = i + 1; j < spriteCount; j++)
            if (sprites[j].dist < sprites[i].dist) {
                SpriteInfo tmp = sprites[i];
                sprites[i] = sprites[j];
                sprites[j] = tmp;
            }

    // Render sprites
    for (int s = 0; s < spriteCount; s++) {
        float dx, dy;
        int screenX;

        if (sprites[s].isEnemy) {
            const Enemy* enemy = static_cast<const Enemy*>(sprites[s].ptr);
            dx = enemy->x - player.x;
            dy = enemy->y - player.y;
        } else {
            const Projectile* proj = static_cast<const Projectile*>(sprites[s].ptr);
            dx = proj->x - player.x;
            dy = proj->y - player.y;
        }

        float invDet = 1.0f / (cosf(player.angle * DEG2RAD - 0) * sinf(halfFov * DEG2RAD) +
                               sinf(player.angle * DEG2RAD - 0) * (-cosf(halfFov * DEG2RAD)));

        // Rotate sprite position relative to player
        float planeX = -sinf(player.angle * DEG2RAD) * sinf(halfFov * DEG2RAD);
        float planeY = cosf(player.angle * DEG2RAD) * sinf(halfFov * DEG2RAD);
        float dirX = cosf(player.angle * DEG2RAD);
        float dirY = sinf(player.angle * DEG2RAD);

        float transformX = dirX * dx + dirY * dy;
        float transformY = planeX * dx + planeY * dy;

        if (transformX <= 0.1f) continue;

        float shade = computeShade(sqrtf(dx*dx + dy*dy), 0);

        int spriteScreenX = (int)((SCREEN_WIDTH / 2) * (1 + transformY / transformX));
        float spriteDist = sqrtf(dx*dx + dy*dy);
        int spriteHeight = abs((int)(SCREEN_HEIGHT / spriteDist));
        int spriteWidth = spriteHeight;

        int drawStartX = spriteScreenX - spriteWidth / 2;
        int drawEndX = spriteScreenX + spriteWidth / 2;
        int drawStartY = (SCREEN_HEIGHT - spriteHeight) / 2;

        if (sprites[s].isEnemy) {
            const Enemy& enemy = *static_cast<const Enemy*>(sprites[s].ptr);
            renderSprite(enemy, spriteHeight, drawStartY,
                        spriteDist, shade, drawStartX, drawEndX);
        } else {
            const Projectile& proj = *static_cast<const Projectile*>(sprites[s].ptr);
            renderProjectile(proj, spriteHeight, drawStartY,
                            spriteDist, shade);
        }
    }
}
