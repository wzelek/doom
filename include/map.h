#pragma once
#include "defines.h"

// Map: 32x32 grid, 0 = empty, >0 = wall type
extern const float WALL_MAP[MAP_HEIGHT][MAP_WIDTH];
extern const float ENEMY_SPAWNS[][3]; // x, y, type
extern const int NUM_ENEMY_SPAWNS;
extern const float PICKUP_SPAWNS[][3]; // x, y, type
extern const int NUM_PICKUP_SPAWNS;

class Map {
public:
    float wallGrid[MAP_HEIGHT][MAP_WIDTH];

    void load(const float (*src)[MAP_WIDTH]);
    // Sprinkle crate/block/barricade cells over open space (deterministic,
    // mirrored 1:1 with web/src/map.ts so both editions share one map)
    void scatterObstacles();
    bool isWall(int x, int y) const;
    bool isWall(float x, float y) const;
    WallType getWallType(int x, int y) const;

    // BSP-like sector queries
    int getSector(float x, float y) const;
};
