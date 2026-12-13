#pragma once
#include <SDL2/SDL.h>
#include <vector>
#include <string>
#include <functional>
#include <memory>
#include "defines.h"

class Renderer {
public:
    bool init();
    void destroy();

    void present();
    void clear();

    // Drawing helpers
    void drawLine(int x0, int y0, int x1, int y1, uint32_t color);
    void drawRect(int x, int y, int w, int h, uint32_t color);
    void fillRect(int x, int y, int w, int h, uint32_t color);

    void drawText(const char* text, int x, int y, uint32_t color, int fontSize = 16);
    void drawTextCentered(const char* text, int y, uint32_t color, int fontSize = 16);

    // Texture loading
    bool loadTextureFromFile(const std::string& path, int id);
    SDL_Texture* getTexture(int id) const { return textures_[id]; }

    uint32_t mapColor(uint8_t r, uint8_t g, uint8_t b, uint8_t a = 255);

private:
    SDL_Window* window_ = nullptr;
    SDL_Renderer* renderer_ = nullptr;
    SDL_Texture* textures_[256] = {};

    std::function<void(const char*, int)> debugTextCallback_ = nullptr;
};
