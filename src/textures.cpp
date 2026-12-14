// Minecraft-style procedural pixel-art textures (C++ port of web/src/textures.ts).
// Textures are 64x64 designed on a 16x16 logical grid (4px blocks).
// Pixel format: uint32 ABGR (0xAABBGGRR).

#include "textures.h"
#include <cstring>
#include <cmath>

uint32_t gTextures[TEX_ATLAS_COUNT][TEX_SIZE * TEX_SIZE];

static const int B = 4; // block size: logical pixel -> 4x4 real pixels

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
// ---- enemy sprites (blocky Minecraft-style mobs) ---------------------------

struct MobPalette { RGB skin, shirt, pants, eye, mouth; };

struct MobOpts { bool horns = false, brows = false, teeth = false, bareChest = false; };

static void genHumanoid(uint32_t* t, MobPalette pal, int seedBase, MobOpts opts = {}) {
    int s = seedBase;
    RGB skin = pal.skin, shirt = pal.shirt, pants = pal.pants;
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
    // Arms
    box(t, 3, 7, 4, 11, scaled(bodyC, 0.85f), s + 13, 8);
    box(t, 11, 7, 12, 11, scaled(bodyC, 0.85f), s + 14, 8);
    box(t, 3, 10, 4, 11, skin, s + 15, 6);
    box(t, 11, 10, 12, 11, skin, s + 16, 6);
    // Legs
    box(t, 5, 12, 6, 15, pants, s + 17, 8);
    box(t, 9, 12, 10, 15, pants, s + 18, 8);
    box(t, 5, 15, 6, 15, scaled(pants, 0.6f), s + 19, 4);
    box(t, 9, 15, 10, 15, scaled(pants, 0.6f), s + 20, 4);
}

static void genMob(uint32_t* t, int type) {
    switch (type) {
    case 0: // Zombie
        genHumanoid(t, {{98,150,78},{72,110,158},{58,58,110},{30,30,34},{42,62,36}}, 100);
        break;
    case 1: { // Creeper
        RGB green{88, 168, 64};
        box(t, 4, 1, 11, 6, green, 200, 16);
        box(t, 5, 7, 10, 11, scaled(green, 0.92f), 201, 14);
        box(t, 4, 12, 6, 15, scaled(green, 0.8f), 202, 12);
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
        genHumanoid(t, {{172,92,52},{112,60,34},{82,46,28},{255,214,64},{70,34,18}}, 300, {true});
        break;
    case 3: // Demon
        genHumanoid(t, {{152,52,52},{152,52,52},{92,36,36},{242,242,242},{58,18,18}}, 400,
                    {true, false, true, true});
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
        box(t, 4, 12, 6, 15, pants, 510, 8);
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
        box(t, 5, 12, 6, 15, scaled(bone, 0.95f), 609, 6);
        box(t, 9, 12, 10, 15, scaled(bone, 0.95f), 610, 6);
        break;
    }
    case 6: // Berserk
        genHumanoid(t, {{136,194,94},{110,160,76},{64,94,54},{222,52,40},{56,78,40}}, 700,
                    {false, true, false, true});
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
        box(t, 5, 13, 7, 15, dark, 809, 6);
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

    for (int i = 0; i < NUM_SPRITE_TYPES; i++)
        genMob(gTextures[TEX_ENEMY_BASE + i], i);

    genHeart(gTextures[TEX_PICKUP_BASE + 0]);
    genChestplate(gTextures[TEX_PICKUP_BASE + 1]);
    genAmmoBox(gTextures[TEX_PICKUP_BASE + 2]);

    genRocket(gTextures[TEX_PROJ_BASE + 0]);
    genPlasma(gTextures[TEX_PROJ_BASE + 1]);

    genGrass(gTextures[TEX_FLOOR_BASE]);
}
