// Minecraft-style procedural pixel-art textures (C++ port of web/src/textures.ts).
// Textures are 64x64 designed on a 16x16 logical grid (4px blocks).
// Pixel format: uint32 ABGR (0xAABBGGRR).

#include "textures.h"
#include <cstring>
#include <cmath>

uint32_t gTextures[TEX_ATLAS_COUNT][TEX_SIZE * TEX_SIZE];

static const int B = TEX_SIZE / TEX_LOGICAL; // block size: logical pixel -> BxB real pixels

static inline void px(uint32_t* t, int x, int y, int r, int g, int b, int a = 255) {
    if (x < 0 || y < 0 || x >= TEX_SIZE || y >= TEX_SIZE) return;
    r = r < 0 ? 0 : r > 255 ? 255 : r;
    g = g < 0 ? 0 : g > 255 ? 255 : g;
    b = b < 0 ? 0 : b > 255 ? 255 : b;
    t[y * TEX_SIZE + x] = ((uint32_t)a << 24) | ((uint32_t)b << 16) | ((uint32_t)g << 8) | (uint32_t)r;
}

static inline void blk(uint32_t* t, int lx, int ly, int r, int g, int b, int a = 255) {
    for (int dy = 0; dy < B; dy++)
        for (int dx = 0; dx < B; dx++)
            px(t, lx * B + dx, ly * B + dy, r, g, b, a);
}

static float hash(int x, int y, int seed = 0) {
    uint32_t n = (uint32_t)x * 374761393u + (uint32_t)y * 668265263u + (uint32_t)seed * 1442695041u;
    n = (n ^ (n >> 13)) * 1274126177u;
    n = n ^ (n >> 16);
    return (float)(n & 0xffffffffu) / 4294967296.0f;
}

struct RGB { int r, g, b; };

static void box(uint32_t* t, int x0, int y0, int x1, int y1, RGB c, int seed, int noise = 10) {
    for (int ly = y0; ly <= y1; ly++)
        for (int lx = x0; lx <= x1; lx++) {
            float n = (hash(lx, ly, seed) - 0.5f) * 2 * noise;
            blk(t, lx, ly, (int)(c.r + n), (int)(c.g + n), (int)(c.b + n));
        }
}

static RGB scaled(RGB c, float f) { return { (int)(c.r * f), (int)(c.g * f), (int)(c.b * f) }; }

// ---- wall textures ---------------------------------------------------------

static void genStone(uint32_t* t) {
    for (int ly = 0; ly < TEX_LOGICAL; ly++)
        for (int lx = 0; lx < TEX_LOGICAL; lx++) {
            float v = 118 + (hash(lx, ly, 1) - 0.5f) * 34;
            if (hash(lx, ly, 2) > 0.9f) v -= 26;
            else if (hash(lx, ly, 3) > 0.92f) v += 18;
            blk(t, lx, ly, (int)v, (int)v, (int)(v + 3));
        }
}

static void genBrick(uint32_t* t) {
    for (int ly = 0; ly < TEX_LOGICAL; ly++)
        for (int lx = 0; lx < TEX_LOGICAL; lx++) {
            int row = ly / 4;
            int mortarRow = (ly % 4) == 3;
            int off = (row % 2) * 4;
            int mortarCol = ((lx + off) % 8) == 7;
            int r, g, b;
            if (mortarRow || mortarCol) {
                int m = 165 + (int)((hash(lx, ly, 4) - 0.5f) * 16);
                r = m; g = m - 6; b = m - 10;
            } else {
                float n = (hash(lx, ly, 5) - 0.5f) * 26;
                r = 152 + (int)n; g = 84 + (int)(n * 0.6f); b = 62 + (int)(n * 0.5f);
            }
            blk(t, lx, ly, r, g, b);
        }
}

static void genMetal(uint32_t* t) {
    for (int ly = 0; ly < TEX_LOGICAL; ly++)
        for (int lx = 0; lx < TEX_LOGICAL; lx++) {
            int border = lx == 0 || ly == 0 || lx == 15 || ly == 15;
            int rivet = (lx == 2 || lx == 13) && (ly == 2 || ly == 13);
            int r, g, b;
            if (rivet) { r = 88; g = 88; b = 96; }
            else if (border) { r = 118; g = 118; b = 126; }
            else {
                float n = (hash(lx, ly, 6) - 0.5f) * 14;
                r = 162 + (int)n; g = 162 + (int)n; b = 170 + (int)n;
                if (lx == 1 || ly == 1) { r += 14; g += 14; b += 14; }
            }
            blk(t, lx, ly, r, g, b);
        }
}

static void genPlanks(uint32_t* t) {
    for (int ly = 0; ly < TEX_LOGICAL; ly++)
        for (int lx = 0; lx < TEX_LOGICAL; lx++) {
            int seam = (ly % 4) == 0;
            float rowShade = (hash(0, ly / 4, 7) - 0.5f) * 18;
            int grain = hash(lx, ly / 2, 8) > 0.82f ? -26 : 0;
            float n = (hash(lx, ly, 9) - 0.5f) * 12;
            float r = 162 + rowShade + grain + n;
            float g = 126 + rowShade * 0.8f + grain + n;
            float b = 74 + rowShade * 0.5f + grain * 0.6f + n;
            if (seam) { r *= 0.68f; g *= 0.68f; b *= 0.68f; }
            blk(t, lx, ly, (int)r, (int)g, (int)b);
        }
}

static void genSandstone(uint32_t* t) {
    for (int ly = 0; ly < TEX_LOGICAL; ly++)
        for (int lx = 0; lx < TEX_LOGICAL; lx++) {
            int r = 214, g = 202, b = 150;
            int n = (int)((hash(lx, ly, 10) - 0.5f) * 14);
            r += n; g += n; b += n;
            if (ly % 5 == 4) { r -= 26; g -= 24; b -= 18; }
            if (ly < 2) { r += 10; g += 10; b += 8; }
            blk(t, lx, ly, r, g, b);
        }
}

static void genBars(uint32_t* t) {
    for (int ly = 0; ly < TEX_LOGICAL; ly++)
        for (int lx = 0; lx < TEX_LOGICAL; lx++) {
            int isBar = (lx % 4) == 0;
            int isRail = ly == 7 || ly == 8;
            int r, g, b;
            if (isBar || isRail) {
                int n = (int)((hash(lx, ly, 11) - 0.5f) * 18);
                r = 148 + n; g = 148 + n; b = 156 + n;
                if ((lx % 4) == 0 && !isRail) { r += 24; g += 24; b += 24; }
            } else {
                int n = (int)((hash(lx, ly, 12) - 0.5f) * 8);
                r = 26 + n; g = 27 + n; b = 32 + n;
            }
            blk(t, lx, ly, r, g, b);
        }
}

static void genDoor(uint32_t* t) {
    for (int ly = 0; ly < TEX_LOGICAL; ly++)
        for (int lx = 0; lx < TEX_LOGICAL; lx++) {
            int frame = lx == 0 || ly == 0 || lx == 15 || ly == 15;
            int seam = (lx % 4) == 0;
            int handle = (lx == 12 || lx == 13) && (ly == 7 || ly == 8);
            int r, g, b;
            if (frame) { r = 108; g = 80; b = 46; }
            else if (handle) {
                r = 66; g = 66; b = 72;
                if (lx == 12 && ly == 7) { r = 190; g = 190; b = 200; }
            } else {
                int n = (int)((hash(lx, ly, 13) - 0.5f) * 14);
                r = 156 + n; g = 118 + n; b = 66 + n;
                if (seam) { r = r * 72 / 100; g = g * 72 / 100; b = b * 72 / 100; }
            }
            blk(t, lx, ly, r, g, b);
        }
}

static void genCobble(uint32_t* t) {
    for (int ly = 0; ly < TEX_LOGICAL; ly++)
        for (int lx = 0; lx < TEX_LOGICAL; lx++) {
            int off = ((ly / 4) % 2) * 2;
            int cellX = (lx + off) / 4, cellY = ly / 4;
            int mortar = (ly % 4) == 0 || ((lx + off) % 4) == 0;
            int r, g, b;
            if (mortar) {
                int m = 58 + (int)((hash(lx, ly, 14) - 0.5f) * 14);
                r = m; g = m; b = m + 2;
            } else {
                int base = 92 + (int)(hash(cellX, cellY, 15) * 52);
                int n = (int)((hash(lx, ly, 16) - 0.5f) * 16);
                r = base + n; g = base + n; b = base + n + 3;
            }
            blk(t, lx, ly, r, g, b);
        }
}

static void genMossyCobble(uint32_t* t) {
    genCobble(t);
    for (int ly = 0; ly < TEX_LOGICAL; ly++)
        for (int lx = 0; lx < TEX_LOGICAL; lx++) {
            if (hash(lx, ly, 17) > 0.6f) {
                int mr = 88 + (int)((hash(lx, ly, 18) - 0.5f) * 30);
                int mg = 122 + (int)((hash(lx, ly, 19) - 0.5f) * 30);
                int mb = 58;
                for (int dy = 0; dy < B; dy++)
                    for (int dx = 0; dx < B; dx++) {
                        uint32_t p = t[(ly * B + dy) * TEX_SIZE + lx * B + dx];
                        int r = p & 0xff, g = (p >> 8) & 0xff, b = (p >> 16) & 0xff;
                        px(t, lx * B + dx, ly * B + dy,
                           (int)(r * 0.45f + mr * 0.55f), (int)(g * 0.45f + mg * 0.55f),
                           (int)(b * 0.45f + mb * 0.55f));
                    }
            }
        }
}

static void genLog(uint32_t* t) {
    for (int ly = 0; ly < TEX_LOGICAL; ly++)
        for (int lx = 0; lx < TEX_LOGICAL; lx++) {
            float colShade = (hash(lx, 0, 20) - 0.5f) * 30;
            float n = (hash(lx, ly, 21) - 0.5f) * 12;
            float r = 106 + colShade + n;
            float g = 82 + colShade * 0.8f + n;
            float b = 50 + colShade * 0.5f + n;
            if (hash(lx, ly / 2, 22) > 0.8f) { r *= 0.72f; g *= 0.72f; b *= 0.72f; }
            blk(t, lx, ly, (int)r, (int)g, (int)b);
        }
}

static void genLava(uint32_t* t) {
    for (int ly = 0; ly < TEX_LOGICAL; ly++)
        for (int lx = 0; lx < TEX_LOGICAL; lx++) {
            float v = hash(lx, ly, 23);
            int r, g, b;
            if (v > 0.78f) { r = 252; g = 176; b = 44; }
            else if (v < 0.2f) { r = 148; g = 44; b = 10; }
            else {
                float n = (hash(lx, ly, 24) - 0.5f) * 30;
                r = 216 + (int)n; g = 96 + (int)(n * 0.6f); b = 16;
            }
            blk(t, lx, ly, r, g, b);
        }
}

// 12. Crate (wooden shipping crate: dark frame, cross braces, metal corners)
static void genCrate(uint32_t* t) {
    for (int ly = 0; ly < TEX_LOGICAL; ly++)
        for (int lx = 0; lx < TEX_LOGICAL; lx++) {
            int metalCorner = (lx <= 2 || lx >= 13) && (ly <= 2 || ly >= 13);
            int diag = lx == ly || lx + ly == 15; // X braces
            int r, g, b;
            if (metalCorner) {
                int n = (int)((hash(lx, ly, 61) - 0.5f) * 10);
                r = 112 + n; g = 112 + n; b = 120 + n;
            } else if (lx <= 1 || ly <= 1 || lx >= 14 || ly >= 14) {
                int n = (int)((hash(lx, ly, 62) - 0.5f) * 12); // outer dark frame
                r = 96 + n; g = 66 + n; b = 38 + n;
            } else if (diag) {
                int n = (int)((hash(lx, ly, 63) - 0.5f) * 14); // braces catch light
                r = 182 + n; g = 132 + (int)(n * 0.7f); b = 72 + (int)(n * 0.5f);
            } else {
                int n = (int)((hash(lx, ly, 64) - 0.5f) * 18);
                r = 150 + n; g = 108 + (int)(n * 0.7f); b = 60 + (int)(n * 0.5f);
            }
            blk(t, lx, ly, r, g, b);
        }
}

// 13. Block (chiselled stone block: raised rim, carved groove, speckled fill)
static void genBlock(uint32_t* t) {
    for (int ly = 0; ly < TEX_LOGICAL; ly++)
        for (int lx = 0; lx < TEX_LOGICAL; lx++) {
            int rim = lx == 1 || ly == 1 || lx == 14 || ly == 14;
            int groove = lx == 4 || ly == 4 || lx == 11 || ly == 11;
            int inner = lx > 4 && lx < 11 && ly > 4 && ly < 11;
            int v = 128 + (int)((hash(lx, ly, 65) - 0.5f) * 16);
            if (lx == 0 || ly == 0 || lx == 15 || ly == 15) v -= 36; // mortar edges
            else if (rim) v += 16;
            else if (groove) v -= 24;
            else if (inner) v += 6;
            if (hash(lx, ly, 66) > 0.92f) v -= 14; // speckles
            blk(t, lx, ly, v, v, v + 4);
        }
}

// 14. Barricade (two horizontal planks nailed over vertical posts)
static void genBarricade(uint32_t* t) {
    for (int ly = 0; ly < TEX_LOGICAL; ly++)
        for (int lx = 0; lx < TEX_LOGICAL; lx++) {
            int post = lx == 2 || lx == 3 || lx == 12 || lx == 13;
            int plankA = ly >= 3 && ly <= 6;
            int plankB = ly >= 9 && ly <= 12;
            int r, g, b;
            if (plankA || plankB) {
                int n = (int)((hash(lx, ly, 67) - 0.5f) * 16);
                r = 170 + n; g = 124 + (int)(n * 0.7f); b = 68 + (int)(n * 0.5f);
                if (ly == (plankA ? 3 : 9)) { r += 18; g += 14; b += 8; }  // top shine
                if (ly == (plankA ? 6 : 12)) { r -= 30; g -= 22; b -= 12; } // bottom shade
            } else if (post) {
                int n = (int)((hash(lx, ly, 68) - 0.5f) * 10);
                r = 108 + n; g = 78 + n; b = 46 + n;
            } else {
                int n = (int)((hash(lx, ly, 69) - 0.5f) * 12); // dark backing
                r = 50 + n; g = 42 + n; b = 36 + n;
            }
            // nails where the planks cross the posts
            if (post && (plankA || plankB) && (lx == 2 || lx == 13) &&
                (ly == 4 || ly == 5 || ly == 10 || ly == 11)) {
                r = 156; g = 156; b = 164;
            }
            blk(t, lx, ly, r, g, b);
        }
}

static void genGrass(uint32_t* t) {
    for (int ly = 0; ly < TEX_LOGICAL; ly++)
        for (int lx = 0; lx < TEX_LOGICAL; lx++) {
            int r = 104, g = 160, b = 66;
            float n = (hash(lx, ly, 25) - 0.5f) * 36;
            r += (int)(n * 0.6f); g += (int)n; b += (int)(n * 0.5f);
            if (hash(lx, ly, 27) < 0.07f) { r -= 16; g -= 20; b -= 10; }
            blk(t, lx, ly, r, g, b);
        }
}

// Distance-filtered grass mip: box-average `per x per` logical pixels of the
// source into one flat colour, producing a gridN x gridN texture. Used to
// blend the floor into smooth colour at range, killing point-sampling shimmer.
static void makeGrassMip(const uint32_t* src, uint32_t* t, int gridN) {
    const int cell = TEX_SIZE / gridN;    // real pixels per mip cell
    const int per = TEX_LOGICAL / gridN;  // source logical px per mip cell
    for (int gy = 0; gy < gridN; gy++) {
        for (int gx = 0; gx < gridN; gx++) {
            int r = 0, g = 0, b = 0;
            const int n = per * per;
            for (int sy = 0; sy < per; sy++) {
                for (int sx = 0; sx < per; sx++) {
                    // sample the centre of each source logical block (grass is flat per block)
                    uint32_t c = src[((gy * per + sy) * B + (B >> 1)) * TEX_SIZE
                                   + (gx * per + sx) * B + (B >> 1)];
                    r += (int)(c & 255); g += (int)((c >> 8) & 255); b += (int)((c >> 16) & 255);
                }
            }
            r /= n; g /= n; b /= n;
            for (int iy = 0; iy < cell; iy++)
                for (int ix = 0; ix < cell; ix++)
                    px(t, gx * cell + ix, gy * cell + iy, r, g, b);
        }
    }
}
// ---- enemy sprites (blocky Minecraft-style mobs) ---------------------------

struct MobPalette { RGB skin, shirt, pants, eye, mouth; };

struct MobOpts { bool horns = false, brows = false, teeth = false, bareChest = false; };

static void genHumanoid(uint32_t* t, MobPalette pal, int seedBase, MobOpts opts = {}, bool walk = false) {
    int s = seedBase;
    RGB skin = pal.skin, shirt = pal.shirt, pants = pal.pants;
    // Walk frame: left leg raised 1 block, arms swing opposite (diagonal stride)
    int legL = walk ? -1 : 0, legR = walk ? 0 : 0;
    int armL = walk ? 1 : 0, armR = walk ? -1 : 0;
    // Head (x4..11, y1..6)
    box(t, 4, 1, 11, 6, skin, s + 1, 9);
    box(t, 4, 6, 11, 6, scaled(skin, 0.82f), s + 2, 6);
    // Eyes
    box(t, 5, 3, 6, 3, pal.eye, s + 3, 0);
    box(t, 9, 3, 10, 3, pal.eye, s + 4, 0);
    // Mouth
    box(t, 6, 5, 9, 5, pal.mouth, s + 5, 0);
    if (opts.teeth) {
        int txs[2] = {6, 8};
        for (int i = 0; i < 2; i++) box(t, txs[i], 5, txs[i], 5, RGB{235, 235, 225}, s + 6, 0);
    }
    if (opts.brows) {
        box(t, 5, 2, 6, 2, scaled(pal.eye, 0.55f), s + 7, 0);
        box(t, 9, 2, 10, 2, scaled(pal.eye, 0.55f), s + 8, 0);
    }
    if (opts.horns) {
        box(t, 4, 0, 4, 0, RGB{62, 38, 20}, s + 9, 0);
        box(t, 11, 0, 11, 0, RGB{62, 38, 20}, s + 10, 0);
    }
    // Body
    RGB bodyC = opts.bareChest ? scaled(skin, 0.9f) : shirt;
    box(t, 5, 7, 10, 11, bodyC, s + 11, 9);
    box(t, 5, 11, 10, 11, scaled(pants, 0.7f), s + 12, 4);
    // Arms (swing with walk frame)
    box(t, 3, 7 + armL, 4, 11 + armL, scaled(bodyC, 0.85f), s + 13, 8);
    box(t, 11, 7 + armR, 12, 11 + armR, scaled(bodyC, 0.85f), s + 14, 8);
    box(t, 3, 10 + armL, 4, 11 + armL, skin, s + 15, 6);
    box(t, 11, 10 + armR, 12, 11 + armR, skin, s + 16, 6);
    // Legs
    box(t, 5, 12 + legL, 6, 15 + legL, pants, s + 17, 8);
    box(t, 9, 12 + legR, 10, 15 + legR, pants, s + 18, 8);
    box(t, 5, 15 + legL, 6, 15 + legL, scaled(pants, 0.6f), s + 19, 4);
    box(t, 9, 15 + legR, 10, 15 + legR, scaled(pants, 0.6f), s + 20, 4);
}

static void genMob(uint32_t* t, int type, bool walk = false) {
    int legL = walk ? -1 : 0; // left leg raised on walk frame
    switch (type) {
    case 0: // Zombie
        genHumanoid(t, {{98,150,78},{72,110,158},{58,58,110},{30,30,34},{42,62,36}}, 100, {}, walk);
        break;
    case 1: { // Creeper
        RGB green{88, 168, 64};
        box(t, 4, 1, 11, 6, green, 200, 16);
        box(t, 5, 7, 10, 11, scaled(green, 0.92f), 201, 14);
        box(t, 4, 12 + legL, 6, 15 + legL, scaled(green, 0.8f), 202, 12);
        box(t, 9, 12, 11, 15, scaled(green, 0.8f), 203, 12);
        RGB black{22, 28, 22};
        box(t, 5, 3, 6, 4, black, 204, 0);
        box(t, 9, 3, 10, 4, black, 205, 0);
        box(t, 7, 5, 8, 6, black, 206, 0);
        box(t, 6, 6, 6, 6, black, 207, 0);
        box(t, 9, 6, 9, 6, black, 208, 0);
        box(t, 6, 7, 6, 8, black, 209, 0);
        box(t, 9, 7, 9, 8, black, 210, 0);
        break;
    }
    case 2: // Imp
        genHumanoid(t, {{172,92,52},{112,60,34},{82,46,28},{255,214,64},{70,34,18}}, 300, {true}, walk);
        break;
    case 3: // Demon
        genHumanoid(t, {{152,52,52},{152,52,52},{92,36,36},{242,242,242},{58,18,18}}, 400,
                    {true, false, true, true}, walk);
        break;
    case 4: { // Baron
        RGB skin{96, 142, 72}, shirt{74, 104, 58}, pants{58, 84, 46};
        box(t, 3, 0, 12, 6, skin, 500, 10);
        box(t, 5, 3, 6, 3, RGB{255, 66, 44}, 501, 0);
        box(t, 9, 3, 10, 3, RGB{255, 66, 44}, 502, 0);
        box(t, 5, 5, 10, 5, RGB{40, 56, 30}, 503, 0);
        int txs[3] = {5, 7, 9};
        for (int i = 0; i < 3; i++) box(t, txs[i], 5, txs[i], 5, RGB{225,225,210}, 504, 0);
        box(t, 4, 7, 11, 11, shirt, 505, 9);
        box(t, 2, 7, 3, 11, scaled(shirt, 0.85f), 506, 8);
        box(t, 12, 7, 13, 11, scaled(shirt, 0.85f), 507, 8);
        box(t, 2, 10, 3, 11, skin, 508, 6);
        box(t, 12, 10, 13, 11, skin, 509, 6);
        box(t, 4, 12 + legL, 6, 15 + legL, pants, 510, 8);
        box(t, 9, 12, 11, 15, pants, 511, 8);
        break;
    }
    case 5: { // Skeleton
        RGB bone{206, 206, 198};
        box(t, 4, 1, 11, 6, bone, 600, 8);
        box(t, 5, 3, 6, 4, RGB{40, 40, 38}, 601, 0);
        box(t, 9, 3, 10, 4, RGB{40, 40, 38}, 602, 0);
        box(t, 6, 5, 9, 5, RGB{120, 120, 114}, 603, 0);
        box(t, 5, 7, 10, 11, bone, 604, 7);
        box(t, 5, 8, 10, 8, RGB{148, 148, 140}, 605, 0);
        box(t, 5, 10, 10, 10, RGB{148, 148, 140}, 606, 0);
        box(t, 3, 7, 4, 11, scaled(bone, 0.9f), 607, 6);
        box(t, 11, 7, 12, 11, scaled(bone, 0.9f), 608, 6);
        box(t, 5, 12 + legL, 6, 15 + legL, scaled(bone, 0.95f), 609, 6);
        box(t, 9, 12, 10, 15, scaled(bone, 0.95f), 610, 6);
        break;
    }
    case 6: // Berserk
        genHumanoid(t, {{136,194,94},{110,160,76},{64,94,54},{222,52,40},{56,78,40}}, 700,
                    {false, true, false, true}, walk);
        break;
    case 7: { // Cyborg
        RGB gray{158, 158, 164}, dark{122, 122, 130};
        box(t, 5, 1, 10, 5, gray, 800, 8);
        box(t, 6, 3, 6, 3, RGB{255, 74, 54}, 801, 0);
        box(t, 9, 3, 9, 3, RGB{255, 74, 54}, 802, 0);
        box(t, 7, 4, 8, 5, dark, 803, 4);
        box(t, 4, 6, 11, 12, gray, 804, 9);
        box(t, 2, 6, 3, 12, scaled(gray, 0.9f), 805, 8);
        box(t, 12, 6, 13, 12, scaled(gray, 0.9f), 806, 8);
        box(t, 2, 11, 3, 12, dark, 807, 4);
        box(t, 12, 11, 13, 12, dark, 808, 4);
        box(t, 5, 13 + legL, 7, 15 + legL, dark, 809, 6);
        box(t, 8, 13, 10, 15, dark, 810, 6);
        break;
    }
    }
}

// ---- pickups ----------------------------------------------------------------

static void genHeart(uint32_t* t) {
    RGB red{224, 44, 48};
    int rows[][3] = {
        {4, 5, 6}, {4, 9, 10},
        {5, 4, 11}, {6, 4, 11}, {7, 4, 11},
        {8, 5, 10}, {9, 6, 9}, {10, 7, 8}, {11, 7, 8},
    };
    for (int i = 0; i < 9; i++) {
        RGB c = i >= 5 ? scaled(red, 0.85f) : red;
        box(t, rows[i][1], rows[i][0], rows[i][2], rows[i][0], c, 900 + i, 6);
    }
    box(t, 4, 5, 5, 5, RGB{255, 150, 150}, 910, 0);
    box(t, 4, 6, 4, 6, RGB{255, 190, 190}, 911, 0);
}

static void genChestplate(uint32_t* t) {
    RGB cyan{86, 204, 224}, dark{56, 150, 172};
    box(t, 4, 3, 5, 3, cyan, 920, 4);
    box(t, 10, 3, 11, 3, cyan, 921, 4);
    box(t, 3, 4, 6, 4, cyan, 922, 5);
    box(t, 9, 4, 12, 4, cyan, 923, 5);
    box(t, 3, 5, 12, 6, cyan, 924, 6);
    box(t, 4, 7, 11, 8, cyan, 925, 6);
    box(t, 5, 9, 10, 10, scaled(cyan, 0.92f), 926, 5);
    box(t, 6, 11, 9, 11, scaled(cyan, 0.85f), 927, 4);
    box(t, 11, 5, 12, 8, dark, 928, 4);
    box(t, 3, 4, 3, 6, RGB{170, 240, 250}, 929, 0);
    box(t, 4, 5, 4, 6, RGB{140, 225, 240}, 930, 0);
}

static void genAmmoBox(uint32_t* t) {
    RGB olive{98, 116, 62};
    box(t, 3, 5, 12, 12, olive, 940, 8);
    box(t, 3, 5, 12, 6, RGB{76, 92, 46}, 941, 6);
    box(t, 3, 8, 12, 9, RGB{228, 198, 64}, 942, 5);
    box(t, 3, 5, 3, 12, RGB{60, 72, 38}, 943, 3);
    box(t, 12, 5, 12, 12, RGB{60, 72, 38}, 944, 3);
    box(t, 3, 12, 12, 12, RGB{60, 72, 38}, 945, 3);
}

static void genRocket(uint32_t* t) {
    box(t, 6, 5, 9, 11, RGB{172, 172, 178}, 950, 6);
    box(t, 7, 3, 8, 4, RGB{206, 54, 44}, 951, 4);
    box(t, 5, 10, 5, 11, RGB{150, 62, 52}, 952, 4);
    box(t, 10, 10, 10, 11, RGB{150, 62, 52}, 953, 4);
    box(t, 6, 12, 9, 13, RGB{255, 178, 44}, 954, 8);
    box(t, 7, 12, 8, 12, RGB{255, 236, 130}, 955, 4);
}

static void genPlasma(uint32_t* t) {
    for (int ly = 0; ly < TEX_LOGICAL; ly++)
        for (int lx = 0; lx < TEX_LOGICAL; lx++) {
            float d = sqrtf((float)((lx - 7.5f) * (lx - 7.5f) + (ly - 7.5f) * (ly - 7.5f)));
            if (d <= 1.8f) blk(t, lx, ly, 228, 250, 255);
            else if (d <= 2.8f) blk(t, lx, ly, 120, 232, 255);
            else if (d <= 3.8f) blk(t, lx, ly, 52, 168, 225);
        }
}

static void genFireball(uint32_t* t) {
    for (int ly = 0; ly < TEX_LOGICAL; ly++)
        for (int lx = 0; lx < TEX_LOGICAL; lx++) {
            float d = sqrtf((float)((lx - 7.5f) * (lx - 7.5f) + (ly - 7.5f) * (ly - 7.5f)));
            if (d <= 1.8f) blk(t, lx, ly, 255, 236, 140);
            else if (d <= 2.8f) blk(t, lx, ly, 252, 152, 40);
            else if (d <= 3.8f) blk(t, lx, ly, 196, 64, 16);
        }
}

// ---- weapon / ammo pickups ---------------------------------------------------

static void genRocketGun(uint32_t* t) {
    RGB tube{120, 124, 132}, dark{70, 72, 80};
    box(t, 2, 6, 13, 9, tube, 960, 6);          // tube
    box(t, 2, 6, 13, 7, RGB{156, 160, 168}, 961, 4);
    box(t, 2, 6, 3, 9, dark, 962, 4);           // rear cone
    box(t, 12, 6, 13, 9, dark, 963, 4);         // front ring
    box(t, 14, 7, 14, 8, RGB{192, 60, 52}, 964, 0); // red tip
    box(t, 6, 10, 8, 13, dark, 965, 5);         // grip
    box(t, 9, 4, 10, 5, RGB{192, 60, 52}, 966, 0);  // sight
}

static void genPlasmaGun(uint32_t* t) {
    RGB body{96, 104, 140}, dark{60, 66, 96};
    box(t, 4, 5, 12, 10, body, 970, 6);         // body
    box(t, 4, 5, 12, 6, RGB{130, 140, 180}, 971, 4);
    box(t, 12, 6, 14, 9, dark, 972, 4);         // barrel
    box(t, 6, 7, 10, 8, RGB{80, 200, 255}, 973, 0);  // energy line
    box(t, 5, 11, 7, 13, dark, 974, 5);         // grip
    box(t, 13, 7, 14, 8, RGB{140, 225, 255}, 975, 0); // emitter glow
}

static void genBFG(uint32_t* t) {
    RGB shell{84, 96, 84}, dark{52, 62, 52};
    box(t, 3, 4, 12, 11, shell, 980, 7);        // housing
    box(t, 3, 4, 12, 5, RGB{116, 132, 116}, 981, 5);
    box(t, 12, 6, 14, 9, dark, 982, 4);         // muzzle
    box(t, 5, 6, 10, 9, RGB{64, 224, 80}, 983, 0);   // green core
    box(t, 6, 7, 9, 8, RGB{150, 255, 160}, 984, 0);
    box(t, 4, 12, 6, 13, dark, 985, 5);         // grip
    box(t, 8, 12, 10, 13, dark, 986, 5);
}

static void genRocketAmmo(uint32_t* t) {
    RGB boxC{140, 56, 48}, dark{96, 36, 30};
    box(t, 3, 6, 12, 12, boxC, 990, 7);
    box(t, 3, 6, 12, 7, RGB{176, 80, 68}, 991, 5);
    box(t, 5, 3, 6, 5, RGB{206, 54, 44}, 992, 0);   // rocket tips
    box(t, 8, 3, 9, 5, RGB{206, 54, 44}, 993, 0);
    box(t, 5, 2, 6, 2, RGB{172, 172, 178}, 994, 0);
    box(t, 8, 2, 9, 2, RGB{172, 172, 178}, 995, 0);
    box(t, 3, 12, 12, 12, dark, 996, 3);
}

static void genPlasmaAmmo(uint32_t* t) {
    RGB cell{52, 132, 196}, glow{120, 225, 255};
    box(t, 5, 3, 10, 12, cell, 1000, 6);
    box(t, 6, 4, 9, 11, glow, 1001, 0);
    box(t, 7, 5, 8, 10, RGB{210, 245, 255}, 1002, 0);
    box(t, 5, 3, 10, 3, RGB{36, 88, 140}, 1003, 0);
    box(t, 5, 12, 10, 12, RGB{36, 88, 140}, 1004, 0);
}

static void genBFGAmmo(uint32_t* t) {
    RGB cell{56, 120, 60}, glow{96, 232, 104};
    box(t, 4, 4, 11, 12, cell, 1010, 6);
    box(t, 5, 5, 10, 11, glow, 1011, 0);
    box(t, 6, 6, 9, 10, RGB{190, 255, 196}, 1012, 0);
    box(t, 6, 2, 9, 3, RGB{140, 150, 140}, 1013, 0); // terminal
    box(t, 4, 12, 11, 12, RGB{38, 84, 42}, 1014, 0);
}

// ---- atlas --------------------------------------------------------------------

void generateAllTextures() {
    for (int i = 0; i < TEX_ATLAS_COUNT; i++)
        memset(gTextures[i], 0, sizeof(gTextures[i]));

    uint32_t* T = gTextures[0];
    genStone(T); T = gTextures[TEX_WALL_BASE + 1]; genBrick(T);
    T = gTextures[TEX_WALL_BASE + 2]; genMetal(T);
    T = gTextures[TEX_WALL_BASE + 3]; genPlanks(T);
    T = gTextures[TEX_WALL_BASE + 4]; genSandstone(T);
    T = gTextures[TEX_WALL_BASE + 5]; genBars(T);
    T = gTextures[TEX_WALL_BASE + 6]; genDoor(T);
    T = gTextures[TEX_WALL_BASE + 7]; genCobble(T);
    T = gTextures[TEX_WALL_BASE + 8]; genMossyCobble(T);
    T = gTextures[TEX_WALL_BASE + 9]; genLog(T);
    T = gTextures[TEX_WALL_BASE + 10]; genLava(T);
    T = gTextures[TEX_WALL_BASE + 11]; genCrate(T);
    T = gTextures[TEX_WALL_BASE + 12]; genBlock(T);
    T = gTextures[TEX_WALL_BASE + 13]; genBarricade(T);

    // Enemies: 2 walk frames each (idle uses frame 0)
    for (int i = 0; i < NUM_SPRITE_TYPES; i++) {
        genMob(gTextures[TEX_ENEMY_BASE + i * 2], i, false);
        genMob(gTextures[TEX_ENEMY_BASE + i * 2 + 1], i, true);
    }

    genHeart(gTextures[TEX_PICKUP_BASE + 0]);
    genChestplate(gTextures[TEX_PICKUP_BASE + 1]);
    genAmmoBox(gTextures[TEX_PICKUP_BASE + 2]);
    genRocketGun(gTextures[TEX_PICKUP_BASE + 3]);
    genPlasmaGun(gTextures[TEX_PICKUP_BASE + 4]);
    genBFG(gTextures[TEX_PICKUP_BASE + 5]);
    genRocketAmmo(gTextures[TEX_PICKUP_BASE + 6]);
    genPlasmaAmmo(gTextures[TEX_PICKUP_BASE + 7]);
    genBFGAmmo(gTextures[TEX_PICKUP_BASE + 8]);

    genRocket(gTextures[TEX_PROJ_BASE + 0]);
    genPlasma(gTextures[TEX_PROJ_BASE + 1]);
    genFireball(gTextures[TEX_PROJ_BASE + 2]);

    // Floor: sharp grass + box-filtered mips for distance blending
    uint32_t* grass = gTextures[TEX_FLOOR_BASE];
    genGrass(grass);
    makeGrassMip(grass, gTextures[TEX_FLOOR_MIP1], 8);
    makeGrassMip(grass, gTextures[TEX_FLOOR_MIP2], 4);
}
