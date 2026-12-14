#pragma once
#include <SDL2/SDL.h>
#include <cstdint>
#include "defines.h"

// Retro renderer: software back-buffer (RENDER_W x RENDER_H, ABGR pixels)
// upscaled with nearest-neighbour to the window (chunky Minecraft look).
class Renderer {
public:
    bool init();
    void destroy();

    uint32_t* frame() { return frame_; }
    void clearFrame();
    void present();

    // Pixel-font drawing into the back-buffer
    void drawText(int x, int y, const char* text, uint32_t color, int scale = 1);
    void drawTextShadow(int x, int y, const char* text, uint32_t color, int scale = 1);
    void drawTextCentered(const char* text, int y, uint32_t color, int scale = 1);
    int textWidth(const char* text, int scale = 1) const;
    void fillRect(int x, int y, int w, int h, uint32_t color);

private:
    SDL_Window* window_ = nullptr;
    SDL_Renderer* renderer_ = nullptr;
    SDL_Texture* frameTex_ = nullptr;
    uint32_t frame_[RENDER_W * RENDER_H];
};