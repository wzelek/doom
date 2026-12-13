#include "renderer.h"
#include <cstdio>
#include <cstring>
#include <SDL2/SDL_ttf.h>

static SDL_Window* gWindow_ = nullptr;
SDL_Renderer* gRenderer_ = nullptr;
static TTF_Font* gFont = nullptr;

bool Renderer::init() {
    if (SDL_Init(SDL_INIT_VIDEO | SDL_INIT_AUDIO) < 0) {
        fprintf(stderr, "SDL init failed: %s\n", SDL_GetError());
        return false;
    }
    if (TTF_Init() < 0) {
        fprintf(stderr, "TTF init failed: %s\n", TTF_GetError());
    }
    window_ = SDL_CreateWindow("DOOM", SDL_WINDOWPOS_CENTERED, SDL_WINDOWPOS_CENTERED,
                                SCREEN_WIDTH, SCREEN_HEIGHT, SDL_WINDOW_SHOWN);
    if (!window_) {
        fprintf(stderr, "Window create failed: %s\n", SDL_GetError());
        return false;
    }
    renderer_ = SDL_CreateRenderer(window_, -1, SDL_RENDERER_ACCELERATED);
    if (!renderer_) {
        fprintf(stderr, "Renderer create failed: %s\n", SDL_GetError());
        return false;
    }
    SDL_SetRenderDrawBlendMode(renderer_, SDL_BLENDMODE_BLEND);
    gWindow_ = window_;
    gRenderer_ = renderer_;
    gFont = TTF_OpenFont("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 16);
    if (!gFont) {
        gFont = TTF_OpenFont("/usr/share/fonts/truetype/liberation/LiberationMono-Regular.ttf", 16);
    }
    return true;
}

void Renderer::destroy() {
    for (int i = 0; i < 256; i++) {
        if (textures_[i]) { SDL_DestroyTexture(textures_[i]); textures_[i] = nullptr; }
    }
    if (gFont) { TTF_CloseFont(gFont); gFont = nullptr; }
    if (renderer_) SDL_DestroyRenderer(renderer_);
    if (window_) SDL_DestroyWindow(window_);
    if (gFont) TTF_Quit();
    SDL_Quit();
}

void Renderer::present() { SDL_RenderPresent(renderer_); }

void Renderer::clear() {
    SDL_SetRenderDrawColor(renderer_, 0, 0, 0, 255);
    SDL_RenderClear(renderer_);
}

void Renderer::drawLine(int x0, int y0, int x1, int y1, uint32_t color) {
    uint8_t c[4] = {(color>>24)&0xff, (color>>16)&0xff, (color>>8)&0xff, color&0xff};
    int dx = abs(x1-x0), dy = abs(y1-y0);
    int sx = x0<x1?1:-1, sy = y0<y1?1:-1;
    int err = dx-dy;
    SDL_SetRenderDrawColor(renderer_, c[0], c[1], c[2], c[3]);
    while (true) {
        SDL_RenderDrawPoint(renderer_, x0, y0);
        if (x0==x1 && y0==y1) break;
        int e2 = 2*err;
        if (e2 > -dy) { err -= dy; x0 += sx; }
        if (e2 <  dx) { err += dx; y0 += sy; }
    }
}

void Renderer::drawRect(int x, int y, int w, int h, uint32_t color) {
    uint8_t c[4] = {(color>>24)&0xff, (color>>16)&0xff, (color>>8)&0xff, color&0xff};
    SDL_Rect r = {x, y, w, h};
    SDL_SetRenderDrawColor(renderer_, c[0], c[1], c[2], c[3]);
    SDL_RenderDrawRect(renderer_, &r);
}

void Renderer::fillRect(int x, int y, int w, int h, uint32_t color) {
    uint8_t c[4] = {(color>>24)&0xff, (color>>16)&0xff, (color>>8)&0xff, color&0xff};
    SDL_Rect r = {x, y, w, h};
    SDL_SetRenderDrawColor(renderer_, c[0], c[1], c[2], c[3]);
    SDL_RenderFillRect(renderer_, &r);
}

void Renderer::drawText(const char* text, int x, int y, uint32_t color, int) {
    uint8_t c[4] = {(color>>24)&0xff, (color>>16)&0xff, (color>>8)&0xff, color&0xff};
    if (!gFont) return;
    SDL_Color sc = {c[0], c[1], c[2], c[3]};
    SDL_Surface* s = TTF_RenderText_Solid(gFont, text, sc);
    if (!s) return;
    SDL_Texture* t = SDL_CreateTextureFromSurface(renderer_, s);
    SDL_FreeSurface(s);
    if (t) {
        SDL_Rect r = {x, y, 0, 0};
        SDL_QueryTexture(t, nullptr, nullptr, &r.w, &r.h);
        SDL_RenderCopy(renderer_, t, nullptr, &r);
        SDL_DestroyTexture(t);
    }
}

void Renderer::drawTextCentered(const char* text, int y, uint32_t color, int) {
    if (!gFont) return;
    uint8_t c[4] = {(color>>24)&0xff, (color>>16)&0xff, (color>>8)&0xff, color&0xff};
    SDL_Color sc = {c[0], c[1], c[2], c[3]};
    SDL_Surface* s = TTF_RenderText_Solid(gFont, text, sc);
    if (!s) return;
    int tw = s->w;
    SDL_Texture* t = SDL_CreateTextureFromSurface(renderer_, s);
    SDL_FreeSurface(s);
    if (t) {
        SDL_Rect r = {(SCREEN_WIDTH-tw)/2, y, 0, 0};
        SDL_QueryTexture(t, nullptr, nullptr, &r.w, &r.h);
        SDL_RenderCopy(renderer_, t, nullptr, &r);
        SDL_DestroyTexture(t);
    }
}

bool Renderer::loadTextureFromFile(const std::string&, int id) {
    uint8_t* pixels = new uint8_t[TEX_WIDTH * TEX_HEIGHT * 4];
    for (int i = 0; i < TEX_WIDTH * TEX_HEIGHT; i++) {
        pixels[i*4]   = (id * 30) % 256;
        pixels[i*4+1] = (id * 40 + 50) % 256;
        pixels[i*4+2] = (id * 50 + 100) % 256;
        pixels[i*4+3] = 255;
    }
    SDL_Surface* surf = SDL_CreateRGBSurfaceFrom(pixels, TEX_WIDTH, TEX_HEIGHT, 32,
                                                  TEX_WIDTH * 4, 0x00ff0000, 0x0000ff00,
                                                  0x000000ff, 0xff000000);
    delete[] pixels;
    if (!surf) return false;
    textures_[id] = SDL_CreateTextureFromSurface(renderer_, surf);
    SDL_FreeSurface(surf);
    return textures_[id] != nullptr;
}

uint32_t Renderer::mapColor(uint8_t r, uint8_t g, uint8_t b, uint8_t a) {
    return (a << 24) | (r << 16) | (g << 8) | b;
}
