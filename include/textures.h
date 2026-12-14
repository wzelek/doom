#pragma once
#include <cstdint>
#include "defines.h"

// Texture atlas: TEX_ATLAS_COUNT textures of TEX_SIZE x TEX_SIZE.
// Pixel format: uint32 ABGR (0xAABBGGRR) — directly usable as ARGB8888 texture data.
extern uint32_t gTextures[TEX_ATLAS_COUNT][TEX_SIZE * TEX_SIZE];

void generateAllTextures();