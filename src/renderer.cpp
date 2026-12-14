#include "renderer.h"
#include <cstdio>
#include <cstring>
#include <cstdarg>

// ---- bitmap pixel font (5x7 glyphs) -----------------------------------------

struct Glyph { char c; const char* rows; };

static const Glyph GLYPHS[] = {
    {' ', "00000/00000/00000/00000/00000/00000/00000"},
    {'A', "01110/10001/10001/11111/10001/10001/10001"},
    {'B', "11110/10001/10001/11110/10001/10001/11110"},
    {'C', "01110/10001/10000/10000/10000/10001/01110"},
    {'D', "11110/10001/10001/10001/10001/10001/11110"},
    {'E', "11111/10000/10000/11110/10000/10000/11111"},
    {'F', "11111/10000/10000/11110/10000/10000/10000"},
    {'G', "01110/10001/10000/10111/10001/10001/01110"},
    {'H', "10001/10001/10001/11111/10001/10001/10001"},
    {'I', "11111/00100/00100/00100/00100/00100/11111"},
    {'J', "00111/00010/00010/00010/00010/10010/01100"},
    {'K', "10001/10010/10100/11000/10100/10010/10001"},
    {'L', "10000/10000/10000/10000/10000/10000/11111"},
    {'M', "10001/11011/10101/10101/10001/10001/10001"},
    {'N', "10001/11001/10101/10011/10001/10001/10001"},
    {'O', "01110/10001/10001/10001/10001/10001/01110"},
    {'P', "11110/10001/10001/11110/10000/10000/10000"},
    {'Q', "01110/10001/10001/10001/10101/10010/01101"},
    {'R', "11110/10001/10001/11110/10100/10010/10001"},
    {'S', "01111/10000/10000/01110/00001/00001/11110"},
    {'T', "11111/00100/00100/00100/00100/00100/00100"},
    {'U', "10001/10001/10001/10001/10001/10001/01110"},
    {'V', "10001/10001/10001/10001/10001/01010/00100"},
    {'W', "10001/10001/10001/10101/10101/11011/10001"},
    {'X', "10001/10001/01010/00100/01010/10001/10001"},
    {'Y', "10001/10001/01010/00100/00100/00100/00100"},
    {'Z', "11111/00001/00010/00100/01000/10000/11111"},
    {'0', "01110/10001/10011/10101/11001/10001/01110"},
    {'1', "00100/01100/00100/00100/00100/00100/01110"},
    {'2', "01110/10001/00001/00010/00100/01000/11111"},
    {'3', "11110/00001/00001/01110/00001/00001/11110"},
    {'4', "00010/00110/01010/10010/11111/00010/00010"},
    {'5', "11111/10000/11110/00001/00001/10001/01110"},
    {'6', "01110/10000/10000/11110/10001/10001/01110"},
    {'7', "11111/00001/00010/00100/01000/01000/01000"},
    {'8', "01110/10001/10001/01110/10001/10001/01110"},
    {'9', "01110/10001/10001/01111/00001/00001/01110"},
    {':', "00000/01100/01100/00000/01100/01100/00000"},
    {'-', "00000/00000/00000/11111/00000/00000/00000"},
    {'+', "00000/00100/00100/11111/00100/00100/00000"},
    {'/', "00001/00010/00010/00100/01000/01000/10000"},
    {'.', "00000/00000/00000/00000/00000/01100/01100"},
    {'!', "00100/00100/00100/00100/00100/00000/00100"},
    {'?', "01110/10001/00001/00110/00100/00000/00100"},
    {'%', "10001/10010/00100/00100/00100/01001/10001"},
};

static const uint8_t* glyphBitmap(char ch) {
    if (ch >= 'a' && ch <= 'z') ch = (char)(ch - 'a' + 'A');
    for (const auto& g : GLYPHS)
        if (g.c == ch) {
            // decode once into a static cache per glyph char
            static uint8_t cache[128][35];
            static bool done[128] = {};
            int idx = (unsigned char)ch;
            if (!done[idx]) {
                const char* rows = g.rows;
                for (int y = 0; y < 7; y++) {
                    for (int x = 0; x < 5; x++) {
                        // rows is "abcde/abcde/..." 7 groups of 5
                        const char* p = rows + y * 6 + x;
                        cache[idx][y * 5 + x] = (*p == '1') ? 1 : 0;
                    }
                }
                done[idx] = true;
            }
            return cache[idx];
        }
    return nullptr;
}

// ---- renderer -----------------------------------------------------------------

bool Renderer::init() {
    if (SDL_Init(SDL_INIT_VIDEO | SDL_INIT_AUDIO) < 0) {
        fprintf(stderr, "SDL init failed: %s\n", SDL_GetError());
        return false;
    }
    SDL_SetHint(SDL_HINT_RENDER_SCALE_QUALITY, "0"); // nearest neighbour
    window_ = SDL_CreateWindow("Doomcraft", SDL_WINDOWPOS_CENTERED, SDL_WINDOWPOS_CENTERED,
                                SCREEN_WIDTH, SCREEN_HEIGHT, SDL_WINDOW_SHOWN);
    if (!window_) {
        fprintf(stderr, "Window create failed: %s\n", SDL_GetError());
        return false;
    }
    renderer_ = SDL_CreateRenderer(window_, -1, SDL_RENDERER_ACCELERATED);
    if (!renderer_)
        renderer_ = SDL_CreateRenderer(window_, -1, SDL_RENDERER_SOFTWARE);
    if (!renderer_) {
        fprintf(stderr, "Renderer create failed: %s\n", SDL_GetError());
        return false;
    }
    frameTex_ = SDL_CreateTexture(renderer_, SDL_PIXELFORMAT_ARGB8888,
                                   SDL_TEXTUREACCESS_STREAMING, RENDER_W, RENDER_H);
    if (!frameTex_) {
        fprintf(stderr, "Frame texture create failed: %s\n", SDL_GetError());
        return false;
    }
    clearFrame();
    return true;
}

void Renderer::destroy() {
    if (frameTex_) SDL_DestroyTexture(frameTex_);
    if (renderer_) SDL_DestroyRenderer(renderer_);
    if (window_) SDL_DestroyWindow(window_);
    SDL_Quit();
}

void Renderer::clearFrame() {
    for (int i = 0; i < RENDER_W * RENDER_H; i++) frame_[i] = 0xff000000u;
}

void Renderer::present() {
    SDL_UpdateTexture(frameTex_, nullptr, frame_, RENDER_W * 4);
    SDL_SetRenderDrawColor(renderer_, 0, 0, 0, 255);
    SDL_RenderClear(renderer_);
    SDL_Rect dst = {0, 0, SCREEN_WIDTH, SCREEN_HEIGHT};
    SDL_RenderCopy(renderer_, frameTex_, nullptr, &dst);
    SDL_RenderPresent(renderer_);
}

void Renderer::fillRect(int x, int y, int w, int h, uint32_t color) {
    for (int yy = y; yy < y + h; yy++) {
        if (yy < 0 || yy >= RENDER_H) continue;
        for (int xx = x; xx < x + w; xx++) {
            if (xx < 0 || xx >= RENDER_W) continue;
            frame_[yy * RENDER_W + xx] = color;
        }
    }
}

void Renderer::drawText(int x, int y, const char* text, uint32_t color, int scale) {
    int cx = x;
    for (const char* p = text; *p; p++) {
        char ch = *p;
        if (ch == ' ') { cx += 6 * scale; continue; }
        const uint8_t* g = glyphBitmap(ch);
        if (!g) { cx += 6 * scale; continue; }
        for (int gy = 0; gy < 7; gy++)
            for (int gx = 0; gx < 5; gx++) {
                if (!g[gy * 5 + gx]) continue;
                for (int sy = 0; sy < scale; sy++)
                    for (int sx = 0; sx < scale; sx++) {
                        int px = cx + gx * scale + sx;
                        int py = y + gy * scale + sy;
                        if (px < 0 || py < 0 || px >= RENDER_W || py >= RENDER_H) continue;
                        frame_[py * RENDER_W + px] = color;
                    }
            }
        cx += 6 * scale;
    }
}

void Renderer::drawTextShadow(int x, int y, const char* text, uint32_t color, int scale) {
    drawText(x + scale, y + scale, text, 0xff202020u, scale);
    drawText(x, y, text, color, scale);
}

int Renderer::textWidth(const char* text, int scale) const {
    int len = 0;
    for (const char* p = text; *p; p++) len++;
    return len * 6 * scale - scale;
}

void Renderer::drawTextCentered(const char* text, int y, uint32_t color, int scale) {
    drawTextShadow((RENDER_W - textWidth(text, scale)) / 2, y, text, color, scale);
}