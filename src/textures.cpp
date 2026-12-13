#include "textures.h"
#include <cstdlib>
#include <cstring>
#include <cmath>

static float noise2d(int x, int y) {
    int n = x * 12.9898f + y * 78.233f;
    n = (int)(n * 43758.5453f) % 43758;
    return n / 43758.0f * 2.0f - 1.0f;
}

static float smoothNoise(int x, int y) {
    int ix = x, iy = y;
    float fx = x - ix, fy = y - iy;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    float a = noise2d(ix, iy), b = noise2d(ix+1, iy);
    float c = noise2d(ix, iy+1), d = noise2d(ix+1, iy+1);
    return a + (b-a)*fx + (c-a)*fy + (a-b-c+d)*fx*fy;
}

static void setPx(uint8_t(&px)[TEX_WIDTH][TEX_HEIGHT][4], int x, int y,
                  uint8_t r, uint8_t g, uint8_t b, uint8_t a=255) {
    px[y][x][0]=r; px[y][x][1]=g; px[y][x][2]=b; px[y][x][3]=a;
}

Texture::Texture() { memset(pixels, 0, sizeof(pixels)); }

void Texture::generateWallStone() {
    for (int y = 0; y < TEX_HEIGHT; y++)
        for (int x = 0; x < TEX_WIDTH; x++) {
            float n = smoothNoise(x*0.15, y*0.15)*0.5 + smoothNoise(x*0.3, y*0.3)*0.25;
            uint8_t v = (uint8_t)(100 + n*60);
            setPx(pixels, x, y, v, v, v+5);
        }
}

void Texture::generateWallBrick() {
    for (int y = 0; y < TEX_HEIGHT; y++)
        for (int x = 0; x < TEX_WIDTH; x++) {
            int brickH = 8, brickW = 16;
            int row = y / brickH;
            int offset = (row % 2) * (brickW/2);
            int bx = (x + offset) % brickW;
            int by = y % brickH;
            if (by == 0 || bx == 0) { setPx(pixels, x, y, 80, 70, 65); }
            else {
                uint8_t r = 140 + (uint8_t)(smoothNoise(x*0.3, y*0.3)*30);
                uint8_t g = (uint8_t)(50 + r*0.3);
                uint8_t b = (uint8_t)(30 + r*0.2);
                setPx(pixels, x, y, r, g, b);
            }
        }
}

void Texture::generateWallMetal() {
    for (int y = 0; y < TEX_HEIGHT; y++)
        for (int x = 0; x < TEX_WIDTH; x++) {
            bool grid = (x % 16 < 1) || (y % 16 < 1);
            if (grid) { setPx(pixels, x, y, 60, 65, 70); continue; }
            float n = smoothNoise(x*0.2, y*0.2)*20;
            float shine = sinf(x * 0.5f + y * 0.3f) * 15;
            uint8_t v = (uint8_t)(140 + n + shine);
            setPx(pixels, x, y, v, v+5, v+10);
        }
}

void Texture::generateWallWood() {
    for (int y = 0; y < TEX_HEIGHT; y++)
        for (int x = 0; x < TEX_WIDTH; x++) {
            float grain = sinf(y * 0.5f + noise2d(x, y)*3) * 0.5 + 0.5;
            float plank = (x % 16 < 1) ? 0.4f : 1.0f;
            uint8_t base = (uint8_t)(120 + grain*40);
            setPx(pixels, x, y, (uint8_t)(base*plank), (uint8_t)(base*0.7*plank), (uint8_t)(base*0.4*plank));
        }
}

void Texture::generateWallConcrete() {
    for (int y = 0; y < TEX_HEIGHT; y++)
        for (int x = 0; x < TEX_WIDTH; x++) {
            float n = smoothNoise(x*0.2, y*0.2)*30 + smoothNoise(x*0.5, y*0.5)*15;
            uint8_t v = (uint8_t)(160 + n);
            setPx(pixels, x, y, v, v, v-5);
        }
}

void Texture::generateWallGrate() {
    for (int y = 0; y < TEX_HEIGHT; y++)
        for (int x = 0; x < TEX_WIDTH; x++) {
            bool bar = (x % 8 < 1) || (y % 8 < 1);
            bool cross = (x % 16 == 8) && (y % 16 == 8);
            if (bar || cross) { setPx(pixels, x, y, 70, 75, 80); }
            else { setPx(pixels, x, y, 20, 22, 25); }
        }
}

void Texture::generateWallDoor() {
    for (int y = 0; y < TEX_HEIGHT; y++)
        for (int x = 0; x < TEX_WIDTH; x++) {
            bool frame = x < 2 || x >= 62 || y < 2;
            bool handle = x == 58 && y > 25 && y < 38;
            if (frame) { setPx(pixels, x, y, 60, 60, 65); }
            else if (handle) { setPx(pixels, x, y, 180, 160, 50); }
            else {
                uint8_t v = 100 + (uint8_t)(smoothNoise(x*0.1, y*0.1)*20);
                setPx(pixels, x, y, v, v-10, v-20);
            }
        }
}

void Texture::generateWallCornerOut() {
    for (int y = 0; y < TEX_HEIGHT; y++)
        for (int x = 0; x < TEX_WIDTH; x++) {
            float nx = (float)x / TEX_WIDTH, ny = (float)y / TEX_HEIGHT;
            float dist = sqrtf((nx-0.5f)*(nx-0.5f) + (ny-0.5f)*(ny-0.5f));
            uint8_t v = (uint8_t)(130 + (1.0f-dist)*60);
            setPx(pixels, x, y, v, v+3, v);
        }
}

void Texture::generateWallCornerIn() {
    for (int y = 0; y < TEX_HEIGHT; y++)
        for (int x = 0; x < TEX_WIDTH; x++) {
            float nx = (float)x / TEX_WIDTH, ny = (float)y / TEX_HEIGHT;
            float dist = sqrtf((nx-0.5f)*(nx-0.5f) + (ny-0.5f)*(ny-0.5f));
            uint8_t v = (uint8_t)(80 + dist*80);
            setPx(pixels, x, y, v, v, v+5);
        }
}

void Texture::generateWallTall() {
    for (int y = 0; y < TEX_HEIGHT; y++)
        for (int x = 0; x < TEX_WIDTH; x++) {
            float stripe = sinf(y * 0.8f + smoothNoise(x*0.05, y*0.1)*2) * 0.5 + 0.5;
            uint8_t v = (uint8_t)(90 + stripe * 50);
            setPx(pixels, x, y, v, v, v+8);
        }
}

void Texture::generateWallLava() {
    for (int y = 0; y < TEX_HEIGHT; y++)
        for (int x = 0; x < TEX_WIDTH; x++) {
            float n = smoothNoise(x*0.1+100, y*0.1) * 0.5;
            float n2 = smoothNoise(x*0.2+200, y*0.2) * 0.3;
            uint8_t r = (uint8_t)(200 + 55*(n+0.5));
            uint8_t g = (uint8_t)(60 + 80*n2);
            uint8_t b = (uint8_t)(10 + 20*n2);
            setPx(pixels, x, y, r, g, b);
        }
}

void Texture::generateEnemy(uint8_t type) {
    memset(pixels, 0, sizeof(pixels));
    int cx = TEX_WIDTH/2, cy = TEX_HEIGHT/2;
    uint8_t colors[][3] = {
        {180, 80, 120},  // Pinky
        {100, 160, 80},  // Caco
        {160, 100, 60},  // Imp
        {140, 60, 60},   // Demon
        {100, 50, 100},  // Baron
        {80, 120, 140},  // Knight
        {180, 140, 40},  // Berserk
        {160, 60, 60},   // Cyborg
    };
    uint8_t c[3];
    memcpy(c, colors[type % 8], 3);

    // Draw a blob-like shape
    for (int y = 8; y < TEX_HEIGHT-4; y++) {
        for (int x = 12; x < TEX_WIDTH-12; x++) {
            float dx2 = (x - cx) / 18.0f;
            float dy2 = (y - cy) / 22.0f;
            float d = dx2*dx2 + dy2*dy2;
            float edge = 0.8f + 0.15f * sinf(x*0.5f)*cosf(y*0.7f);
            if (d < edge) {
                uint8_t shade = (uint8_t)(120 + (1-d/edge)*135);
                pixels[y][x][0] = (uint8_t)(c[0] * shade / 255);
                pixels[y][x][1] = (uint8_t)(c[1] * shade / 255);
                pixels[y][x][2] = (uint8_t)(c[2] * shade / 255);
                pixels[y][x][3] = 255;
            }
        }
    }
    // Eyes
    int ey = cy - 6;
    for (int ex : {cx-5, cx+5}) {
        for (int dy = -2; dy <= 2; dy++)
            for (int dx = -2; dx <= 2; dx++)
                if (dx*dx+dy*dy <= 4) {
                    int px = ex+dx, py = ey+dy;
                    if (py >= 0 && py < TEX_HEIGHT && px >= 0 && px < TEX_WIDTH) {
                        pixels[py][px][0]=255; pixels[py][px][1]=50;
                        pixels[py][px][2]=50; pixels[py][px][3]=255;
                    }
                }
    }
}

void Texture::generateWeapon(uint8_t type) {
    memset(pixels, 0, sizeof(pixels));
    int cx = TEX_WIDTH/2;
    // Simple gun shape
    for (int y = 20; y < TEX_HEIGHT; y++) {
        for (int x = cx-8; x < cx+8; x++) {
            pixels[y][x][0] = 100; pixels[y][x][1] = 100; pixels[y][x][2] = 110; pixels[y][x][3] = 255;
        }
    }
    for (int y = 10; y < 20; y++) {
        for (int x = cx-4; x < cx+4; x++) {
            pixels[y][x][0] = 80; pixels[y][x][1] = 80; pixels[y][x][2] = 90; pixels[y][x][3] = 255;
        }
    }
}

void Texture::generatePickup(uint8_t type) {
    memset(pixels, 0, sizeof(pixels));
    int cx = TEX_WIDTH/2, cy = TEX_HEIGHT/2;
    uint8_t colors[][3] = {
        {255, 50, 50},   // health
        {50, 50, 255},   // armor
        {255, 255, 50},  // ammo
        {255, 100, 0},   // rockets
        {0, 255, 255},   // plasma
    };
    uint8_t c[3];
    if (type < 5) memcpy(c, colors[type], 3);
    else { c[0]=200; c[1]=200; c[2]=255; }

    for (int y = 10; y < TEX_HEIGHT-10; y++)
        for (int x = 10; x < TEX_WIDTH-10; x++) {
            float dx2 = (x-cx)/14.0f, dy2 = (y-cy)/14.0f;
            float d = sqrtf(dx2*dx2 + dy2*dy2);
            if (d < 0.8f) {
                uint8_t shade = (uint8_t)(150 + (1-d/0.8f)*105);
                pixels[y][x][0] = (uint8_t)(c[0]*shade/255);
                pixels[y][x][1] = (uint8_t)(c[1]*shade/255);
                pixels[y][x][2] = (uint8_t)(c[2]*shade/255);
                pixels[y][x][3] = 255;
            }
        }
}

void Texture::generateSkyTop() {
    for (int y = 0; y < TEX_HEIGHT; y++)
        for (int x = 0; x < TEX_WIDTH; x++) {
            float n = smoothNoise(x*0.05, y*0.05)*0.3;
            uint8_t v = (uint8_t)(30 + n*20);
            setPx(pixels, x, y, v, v, v+10);
        }
}

void Texture::generateSkyBottom() {
    for (int y = 0; y < TEX_HEIGHT; y++)
        for (int x = 0; x < TEX_WIDTH; x++) {
            uint8_t v = 20;
            setPx(pixels, x, y, v, v, v+5);
        }
}

void Texture::generateFloor() {
    for (int y = 0; y < TEX_HEIGHT; y++)
        for (int x = 0; x < TEX_WIDTH; x++) {
            float n = smoothNoise(x*0.2, y*0.2)*20;
            uint8_t v = (uint8_t)(50 + n);
            setPx(pixels, x, y, v, v, v+3);
        }
}

void Texture::generateCeiling() {
    for (int y = 0; y < TEX_HEIGHT; y++)
        for (int x = 0; x < TEX_WIDTH; x++) {
            uint8_t v = (uint8_t)(35 + smoothNoise(x*0.15, y*0.15)*15);
            setPx(pixels, x, y, v, v, v+5);
        }
}

// TextureManager - global textures
Texture gTextures[256];
int gTexCount = 0;

void TextureManager::generateAll() {
    gTexCount = 0;

    // Wall textures
    for (int i = 1; i <= NUM_WALL_TYPES; i++) {
        Texture& t = gTextures[gTexCount++];
        switch (i) {
            case WALL_STONE: t.generateWallStone(); break;
            case WALL_BRICK: t.generateWallBrick(); break;
            case WALL_METAL: t.generateWallMetal(); break;
            case WALL_WOOD: t.generateWallWood(); break;
            case WALL_CONCRETE: t.generateWallConcrete(); break;
            case WALL_GRATE: t.generateWallGrate(); break;
            case WALL_DOOR: t.generateWallDoor(); break;
            case WALL_CORNER_OUT: t.generateWallCornerOut(); break;
            case WALL_CORNER_IN: t.generateWallCornerIn(); break;
            case WALL_TALL: t.generateWallTall(); break;
            case WALL_LAVA: t.generateWallLava(); break;
        }
    }

    // Enemy textures
    for (int i = 0; i < NUM_SPRITE_TYPES; i++) {
        Texture& t = gTextures[gTexCount++];
        t.generateEnemy(i);
    }

    // Weapon textures
    for (int i = 0; i < 7; i++) {
        Texture& t = gTextures[gTexCount++];
        t.generateWeapon(i);
    }

    // Pickup textures
    for (int i = 0; i < 5; i++) {
        Texture& t = gTextures[gTexCount++];
        t.generatePickup(i);
    }

    // Environment
    Texture& skyTop = gTextures[gTexCount++]; skyTop.generateSkyTop();
    Texture& skyBot = gTextures[gTexCount++]; skyBot.generateSkyBottom();
    Texture& floor = gTextures[gTexCount++]; floor.generateFloor();
    Texture& ceil = gTextures[gTexCount++]; ceil.generateCeiling();
}

uint8_t TextureManager::getPixel(const Texture& tex, int x, int y) const {
    return tex.pixels[y][x][0];
}

void TextureManager::getTexturePixel(const Texture& tex, int x, int y,
                                     uint8_t& r, uint8_t& g, uint8_t& b) const {
    r = tex.pixels[y][x][0];
    g = tex.pixels[y][x][1];
    b = tex.pixels[y][x][2];
}
