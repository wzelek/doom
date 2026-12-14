// Software raycaster writing into the renderer's back-buffer (ABGR pixels).
// C++ port of web/src/raycaster.ts: dir/plane DDA, textured floor, sky, sprites.

#include "raycaster.h"
#include "textures.h"
#include <cmath>
#include <algorithm>
#include <vector>

#ifndef M_PI
#define M_PI 3.14159265358979323846
#endif

static const int SKY_TOP[3] = {88, 148, 238};
static const int SKY_HORIZON[3] = {172, 212, 248};
static const int CLOUD[3] = {242, 246, 252};

static float hashf(int x, int y, int seed = 0) {
    uint32_t n = (uint32_t)x * 374761393u + (uint32_t)y * 668265263u + (uint32_t)seed * 1442695041u;
    n = (n ^ (n >> 13)) * 1274126177u;
    n = n ^ (n >> 16);
    return (float)(n & 0xffffffffu) / 4294967296.0f;
}

struct SpriteItem {
    float x, y;
    int texIndex;     // -1 = flat-colour particle
    float scale;
    float distSq;
    float hitFlash;
    bool dying;
    float bobPhase;
    bool windup;      // enemy telegraphing an attack: tint red
    float z;          // height above floor (world units); 0 = standing on floor
    uint8_t pr, pg, pb; // particle colour
    float hpFrac;     // enemy health 0..1, -1 = no bar (non-enemy / full health)
};

void Raycaster::render(const Player& player, const Map& map,
                       const Enemy* enemies, int enemyCount,
                       const Projectile* projectiles, int projCount,
                       const Pickup* pickups, int pickupCount,
                       const Particle* particles, int particleCount,
                       float time, Renderer& renderer) {
    const int W = RENDER_W, H = RENDER_H;
    uint32_t* buf = renderer.frame();
    static float zbuf[W];

    const float rad = player.angle * (float)M_PI / 180.0f;
    const float dirX = cosf(rad), dirY = sinf(rad);
    const float tanHalf = tanf((FOV / 2.0f) * (float)M_PI / 180.0f);
    const float planeX = -dirY * tanHalf, planeY = dirX * tanHalf;
    const float horizon = H / 2.0f + player.pitch; // vertical mouse look

    // ---- sky ----------------------------------------------------------------
    const float degPerPx = FOV / W;
    for (int y = 0; y < (int)horizon; y++) {
        float t = std::min(1.0f, y / std::max(1.0f, horizon));
        float br = SKY_TOP[0] + (SKY_HORIZON[0] - SKY_TOP[0]) * t;
        float bg = SKY_TOP[1] + (SKY_HORIZON[1] - SKY_TOP[1]) * t;
        float bb = SKY_TOP[2] + (SKY_HORIZON[2] - SKY_TOP[2]) * t;
        int rowOff = y * W;
        for (int x = 0; x < W; x++) {
            int r = (int)br, g = (int)bg, b = (int)bb;
            if (y < horizon * 0.8f) {
                float az = rad * 180.0f / (float)M_PI + (x - W / 2) * degPerPx;
                int cu = (int)floorf(az / 5.0f);
                int cv = (int)floorf(y / 12.0f);
                float h = hashf(cu, cv, 31);
                if (h > 0.74f) {
                    float fade = std::min(1.0f, (horizon * 0.8f - y) / (horizon * 0.35f));
                    float a = 0.75f * fade;
                    r += (int)((CLOUD[0] - r) * a);
                    g += (int)((CLOUD[1] - g) * a);
                    b += (int)((CLOUD[2] - b) * a);
                }
            }
            buf[rowOff + x] = 0xff000000u | ((b & 0xff) << 16) | ((g & 0xff) << 8) | (r & 0xff);
        }
    }

    // ---- textured floor (grass) with fog -------------------------------------
    // Raw grass noise shimmers badly when moving, so rows blend into
    // box-filtered mips with distance (rowDist is constant per row, so the
    // LOD mix changes smoothly row to row — no banding seams).
    const uint32_t* grass = gTextures[TEX_FLOOR_BASE];
    const uint32_t* grassMip1 = gTextures[TEX_FLOOR_MIP1];
    const uint32_t* grassMip2 = gTextures[TEX_FLOOR_MIP2];
    const float rayX0 = dirX - planeX, rayY0 = dirY - planeY;
    const float stepX = (2 * planeX) / W, stepY = (2 * planeY) / W;
    for (int y = (int)horizon + 1; y < H; y++) {
        float dy = y - horizon;
        if (dy <= 0) continue;
        float rowDist = (0.5f * H) / dy;
        if (rowDist > 60) continue;
        float shade = 1.0f / (1.0f + rowDist * 0.075f);
        float fog = std::min(0.85f, std::max(0.0f, (rowDist - 7.0f) / 26.0f));
        // per-row mip selection: near = sharp, far = flat
        const uint32_t* texA = grass;
        const uint32_t* texB = grass;
        float mix = 0.0f;
        if (rowDist > 10.0f) { texA = grassMip1; texB = grassMip2; mix = std::min(1.0f, (rowDist - 10.0f) / 10.0f); }
        else if (rowDist > 4.0f) { texA = grass; texB = grassMip1; mix = (rowDist - 4.0f) / 6.0f; }
        float fx = player.x + rowDist * rayX0;
        float fy = player.y + rowDist * rayY0;
        int rowOff = y * W;
        for (int x = 0; x < W; x++) {
            int cx = (int)floorf(fx), cy = (int)floorf(fy);
            int tx = (int)((fx - cx) * TEX_SIZE) & (TEX_SIZE - 1);
            int ty = (int)((fy - cy) * TEX_SIZE) & (TEX_SIZE - 1);
            int ti = ty * TEX_SIZE + tx;
            uint32_t c = texA[ti];
            int r = (int)((c & 255) * shade);
            int g = (int)(((c >> 8) & 255) * shade);
            int b = (int)(((c >> 16) & 255) * shade);
            if (mix > 0.0f) {
                uint32_t cB = texB[ti];
                int rB = (int)((cB & 255) * shade);
                int gB = (int)(((cB >> 8) & 255) * shade);
                int bB = (int)(((cB >> 16) & 255) * shade);
                r += (int)((rB - r) * mix);
                g += (int)((gB - g) * mix);
                b += (int)((bB - b) * mix);
            }
            r += (int)((SKY_HORIZON[0] - r) * fog);
            g += (int)((SKY_HORIZON[1] - g) * fog);
            b += (int)((SKY_HORIZON[2] - b) * fog);
            buf[rowOff + x] = 0xff000000u | ((b << 16) & 0xff0000) | ((g << 8) & 0xff00) | (r & 0xff);
            fx += stepX; fy += stepY;
        }
    }

    // ---- walls (DDA) ----------------------------------------------------------
    const int lavaScroll = ((int)(time * 8)) & (TEX_SIZE - 1);
    for (int x = 0; x < W; x++) {
        float cameraX = (2.0f * x) / W - 1.0f;
        float rayDirX = dirX + planeX * cameraX;
        float rayDirY = dirY + planeY * cameraX;

        int mapX = (int)floorf(player.x);
        int mapY = (int)floorf(player.y);

        float deltaDistX = rayDirX == 0 ? 1e30f : fabsf(1.0f / rayDirX);
        float deltaDistY = rayDirY == 0 ? 1e30f : fabsf(1.0f / rayDirY);
        int stepXi, stepYi;
        float sideDistX, sideDistY;
        if (rayDirX < 0) { stepXi = -1; sideDistX = (player.x - mapX) * deltaDistX; }
        else { stepXi = 1; sideDistX = (mapX + 1 - player.x) * deltaDistX; }
        if (rayDirY < 0) { stepYi = -1; sideDistY = (player.y - mapY) * deltaDistY; }
        else { stepYi = 1; sideDistY = (mapY + 1 - player.y) * deltaDistY; }

        bool hit = false;
        int side = 0, wallType = 1;
        for (int i = 0; i < 96; i++) {
            if (sideDistX < sideDistY) {
                sideDistX += deltaDistX; mapX += stepXi; side = 0;
            } else {
                sideDistY += deltaDistY; mapY += stepYi; side = 1;
            }
            if (mapX < 0 || mapX >= MAP_WIDTH || mapY < 0 || mapY >= MAP_HEIGHT) break;
            float w = map.wallGrid[mapY][mapX];
            if (w > 0) { hit = true; wallType = (int)w; break; }
        }
        if (!hit) { zbuf[x] = 1e30f; continue; }

        float perpDist = side == 0
            ? (mapX - player.x + (1 - stepXi) / 2.0f) / rayDirX
            : (mapY - player.y + (1 - stepYi) / 2.0f) / rayDirY;
        zbuf[x] = perpDist;
        if (perpDist <= 0.01f) continue;

        float wallX = side == 0
            ? player.y + perpDist * rayDirY
            : player.x + perpDist * rayDirX;
        wallX -= floorf(wallX);
        int texX = (int)(wallX * TEX_SIZE);
        if ((side == 0 && rayDirX > 0) || (side == 1 && rayDirY < 0))
            texX = TEX_SIZE - texX - 1;
        texX = std::max(0, std::min(TEX_SIZE - 1, texX));

        float lineHeight = H / perpDist;
        float drawStartF = horizon - lineHeight / 2.0f;
        int drawStart = std::max(0, (int)ceilf(drawStartF));
        int drawEnd = std::min(H, (int)ceilf(drawStartF + lineHeight));

        const uint32_t* tex = gTextures[TEX_WALL_BASE + std::max(0, std::min(10, wallType - 1))];
        float shade = (side == 1 ? 0.76f : 1.0f) / (1.0f + perpDist * 0.085f);
        float fog = std::min(0.75f, std::max(0.0f, (perpDist - 10.0f) / 30.0f));
        float texStep = TEX_SIZE / lineHeight;
        float texPos = (drawStart - drawStartF) * texStep;
        bool isLava = wallType == WALL_LAVA;

        for (int y = drawStart; y < drawEnd; y++) {
            int texY = ((int)texPos) & (TEX_SIZE - 1);
            if (isLava) texY = (texY + lavaScroll) & (TEX_SIZE - 1);
            texPos += texStep;
            uint32_t c = tex[texY * TEX_SIZE + texX];
            float r = (c & 255) * shade;
            float g = ((c >> 8) & 255) * shade;
            float b = ((c >> 16) & 255) * shade;
            if (isLava) {
                float glow = 1.0f + 0.18f * sinf(time * 3.0f + x * 0.15f);
                r *= glow; g *= glow;
            }
            r += (SKY_HORIZON[0] - r) * fog;
            g += (SKY_HORIZON[1] - g) * fog;
            b += (SKY_HORIZON[2] - b) * fog;
            buf[y * W + x] = 0xff000000u | (((int)b << 16) & 0xff0000) |
                            (((int)g << 8) & 0xff00) | ((int)r & 0xff);
        }
    }

    // ---- sprites ---------------------------------------------------------------
    std::vector<SpriteItem> items;
    for (int i = 0; i < enemyCount; i++) {
        const Enemy& e = enemies[i];
        if (e.state == ENTITY_DEAD) continue;
        float dx = e.x - player.x, dy = e.y - player.y;
        int frame = (e.state == ENTITY_WALKING && ((int)e.animPhase & 1)) ? 1 : 0;
        items.push_back({e.x, e.y, TEX_ENEMY_BASE + e.type * 2 + frame,
                         ENEMY_SCALE[e.type & 7], dx * dx + dy * dy, e.hitFlash,
                         e.state == ENTITY_DYING, 0, e.windupTimer > 0, 0, 0, 0, 0,
                         e.health < e.maxHealth ? std::max(0.0f, e.health / e.maxHealth) : -1.0f});
    }
    for (int i = 0; i < projCount; i++) {
        const Projectile& p = projectiles[i];
        if (!p.active) continue;
        float dx = p.x - player.x, dy = p.y - player.y;
        items.push_back({p.x, p.y, TEX_PROJ_BASE + std::min(2, (int)p.type),
                         0.16f, dx * dx + dy * dy, 0, false, 0, false, 0.42f, 0, 0, 0, -1.0f});
    }
    for (int i = 0; i < pickupCount; i++) {
        const Pickup& pk = pickups[i];
        if (!pk.active) continue;
        float dx = pk.x - player.x, dy = pk.y - player.y;
        items.push_back({pk.x, pk.y,
                         TEX_PICKUP_BASE + std::max(0, std::min(8, (int)pk.type - 1)),
                         0.32f, dx * dx + dy * dy, 0, false, pk.bobPhase, false, 0, 0, 0, 0, -1.0f});
    }
    for (int i = 0; i < particleCount; i++) {
        const Particle& pa = particles[i];
        float dx = pa.x - player.x, dy = pa.y - player.y;
        float sz = pa.size * std::min(1.0f, pa.life / 0.35f); // fade out at end of life
        items.push_back({pa.x, pa.y, -1, sz, dx * dx + dy * dy, 0, false, 0, false,
                         pa.z, pa.r, pa.g, pa.b, -1.0f});
    }
    std::sort(items.begin(), items.end(),
              [](const SpriteItem& a, const SpriteItem& b) { return a.distSq > b.distSq; });

    const float invDet = 1.0f / (planeX * dirY - dirX * planeY);
    for (const auto& it : items) {
        float relX = it.x - player.x;
        float relY = it.y - player.y;
        float transformX = invDet * (dirY * relX - dirX * relY);
        float transformY = invDet * (-planeY * relX + planeX * relY);
        if (transformY <= 0.12f) continue;

        float screenX = (W / 2.0f) * (1.0f + transformX / transformY);
        float spriteH = fabsf((H / transformY) * it.scale);
        float spriteW = spriteH;
        float vMove = it.bobPhase > 0 ? sinf(it.bobPhase) * 0.05f * (H / transformY) : 0;
        float zOff = it.z * (H / transformY); // particles hover above the floor
        int drawStartY = (int)floorf(horizon + (H / transformY) / 2.0f - spriteH - zOff + vMove);
        int drawStartX = (int)floorf(screenX - spriteW / 2.0f);

        const uint32_t* tex = it.texIndex >= 0 ? gTextures[it.texIndex] : nullptr;
        float shade = 1.0f / (1.0f + transformY * 0.085f);
        float fog = std::min(0.75f, std::max(0.0f, (transformY - 10.0f) / 30.0f));
        float dyingSquash = it.dying ? 0.45f : 1.0f;

        int x0 = std::max(0, drawStartX);
        int x1 = std::min(W, (int)ceilf(drawStartX + spriteW));
        for (int sx = x0; sx < x1; sx++) {
            if (transformY >= zbuf[sx]) continue;
            int texX = (int)(((sx - drawStartX) / spriteW) * TEX_SIZE);
            if (texX < 0 || texX >= TEX_SIZE) continue;
            int yTop = std::max(0, (int)floorf(drawStartY + (1 - dyingSquash) * spriteH));
            int yBot = std::min(H, (int)ceilf(drawStartY + spriteH));
            for (int sy = yTop; sy < yBot; sy++) {
                int texY = (int)(((sy - drawStartY) / (spriteH * dyingSquash)) * TEX_SIZE);
                if (texY < 0 || texY >= TEX_SIZE) continue;
                int r, g, b;
                if (tex) {
                    uint32_t c = tex[texY * TEX_SIZE + texX];
                    if ((c >> 24) == 0) continue;
                    r = (c & 255) * shade;
                    g = ((c >> 8) & 255) * shade;
                    b = ((c >> 16) & 255) * shade;
                } else {
                    r = it.pr * shade; g = it.pg * shade; b = it.pb * shade;
                }
                if (it.hitFlash > 0) {
                    float f = std::min(1.0f, it.hitFlash * 5.0f);
                    r += (255 - r) * f; g += (255 - g) * f; b += (255 - b) * f;
                }
                if (it.windup) {
                    // Attack telegraph: pulse towards hot orange
                    float f = 0.25f + 0.2f * sinf(time * 22.0f);
                    r += (255 - r) * f; g *= (1.0f - f * 0.5f); b *= (1.0f - f * 0.7f);
                }
                if (it.dying) {
                    r = r * 0.4f + 200 * 0.6f; g = g * 0.4f + 40 * 0.6f; b = b * 0.4f + 40 * 0.6f;
                }
                if (tex) {
                    r += (SKY_HORIZON[0] - r) * fog;
                    g += (SKY_HORIZON[1] - g) * fog;
                    b += (SKY_HORIZON[2] - b) * fog;
                }
                buf[sy * W + sx] = 0xff000000u | (((int)b << 16) & 0xff0000) |
                                   (((int)g << 8) & 0xff00) | ((int)r & 0xff);
            }
        }

        // Health bar above damaged enemies (hidden when occluded)
        if (it.hpFrac >= 0 && !it.dying) {
            int barY = std::max(2, drawStartY - 6);
            int cx = (int)screenX;
            if (cx >= 0 && cx < W && transformY < zbuf[cx]) {
                int bw = std::max(12, std::min(48, (int)(spriteW * 0.7f)));
                int bx = cx - bw / 2;
                int fill = std::max(1, (int)std::round(bw * it.hpFrac));
                uint32_t col = it.hpFrac > 0.5f ? 0xff50e050u :
                               it.hpFrac > 0.25f ? 0xff40d0e0u : 0xff3030f0u;
                for (int sx = bx; sx < bx + bw; sx++) {
                    if (sx < 0 || sx >= W) continue;
                    buf[barY * W + sx] = 0xff101010u; // dark backdrop
                    buf[(barY + 1) * W + sx] = 0xff101010u;
                }
                for (int sx = bx; sx < bx + fill; sx++) {
                    if (sx < 0 || sx >= W) continue;
                    buf[barY * W + sx] = col;
                    buf[(barY + 1) * W + sx] = col;
                }
            }
        }
    }
}