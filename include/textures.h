#pragma once
#include <cstdint>
#include <vector>
#include "defines.h"

struct Texture {
    uint8_t pixels[TEX_WIDTH][TEX_HEIGHT][4]; // RGBA
    uint8_t* data[TEX_WIDTH][TEX_HEIGHT];

    Texture();
    void generateWallStone();
    void generateWallBrick();
    void generateWallMetal();
    void generateWallWood();
    void generateWallConcrete();
    void generateWallGrate();
    void generateWallDoor();
    void generateWallCornerOut();
    void generateWallCornerIn();
    void generateWallTall();
    void generateWallLava();

    void generateEnemy(uint8_t type);
    void generateWeapon(uint8_t type);
    void generatePickup(uint8_t type);
    void generateSkyTop();
    void generateSkyBottom();
    void generateFloor();
    void generateCeiling();
};

class TextureManager {
public:
    void generateAll();
    uint8_t getPixel(const Texture& tex, int x, int y) const;
    void getTexturePixel(const Texture& tex, int x, int y, uint8_t& r, uint8_t& g, uint8_t& b) const;

private:
    std::vector<Texture> textures_;
    int nextId_;
};
