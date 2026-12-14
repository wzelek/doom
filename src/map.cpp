#include "map.h"
#include <cstdlib>

const float WALL_MAP[MAP_HEIGHT][MAP_WIDTH] = {
    {1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1},
    {1,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,3,0,0,3,0,0,1},
    {1,0,0,4,0,0,0,0,0,0,1,0,0,0,2,2,2,0,0,0,0,0,0,10,0,3,0,0,0,0,0,1},
    {1,0,0,4,0,0,0,0,0,0,0,0,0,0,2,2,2,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1},
    {1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,9,0,0,0,0,0,0,0,0,0,0,0,0,0,1},
    {1,0,0,0,0,0,0,0,0,0,1,0,9,0,0,0,0,0,0,0,0,0,0,0,0,3,0,0,0,0,0,1},
    {1,0,0,0,0,0,0,4,0,0,1,0,0,0,0,0,0,0,0,2,2,2,0,0,0,3,0,0,0,0,0,1},
    {1,0,0,0,0,0,0,0,0,0,1,0,0,10,0,0,0,0,0,2,2,2,0,0,0,3,3,0,0,0,0,1},
    {1,1,1,1,0,0,1,1,1,1,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,3,3,0,0,3,3,3},
    {1,0,0,0,0,0,0,0,0,0,0,1,1,0,0,1,1,1,1,1,1,0,0,1,1,1,0,0,0,0,0,1},
    {1,0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,1},
    {1,0,0,0,0,0,0,0,0,0,0,1,0,10,0,0,0,0,0,0,0,0,10,0,0,1,0,0,0,0,0,1},
    {1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,3,0,0,0,0,1},
    {1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,1},
    {1,0,0,0,0,0,0,0,0,0,0,1,0,0,0,11,11,11,11,11,11,0,0,0,0,0,0,0,0,0,0,1},
    {1,0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1},
    {1,0,0,0,0,0,0,0,0,0,0,1,0,9,0,0,0,0,0,0,0,0,9,0,0,1,0,0,5,0,0,1},
    {1,0,0,0,0,0,0,0,0,0,0,1,0,0,0,11,11,11,11,11,11,0,0,0,0,1,0,0,0,0,0,1},
    {1,1,1,0,0,1,1,1,1,1,1,1,0,0,0,0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,1},
    {1,0,0,0,0,0,0,0,3,0,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,3,1},
    {1,0,0,0,0,0,0,0,3,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,1},
    {1,0,0,0,0,0,0,0,3,0,0,0,0,10,0,0,0,0,0,0,0,0,10,0,0,1,0,0,0,0,0,1},
    {1,0,3,0,0,0,3,0,3,0,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,1},
    {1,0,0,0,0,0,0,0,3,0,0,1,1,1,1,1,1,0,0,1,1,1,1,1,1,1,0,0,0,0,0,1},
    {1,0,0,0,0,0,0,0,3,9,9,9,9,9,9,9,9,0,0,9,9,9,9,0,0,6,6,6,0,6,6,6},
    {1,0,0,0,0,0,0,0,3,9,0,0,0,10,0,0,0,0,0,0,10,0,9,0,0,6,0,0,0,0,0,1},
    {1,0,0,0,0,0,0,0,3,9,0,0,9,0,0,0,8,0,0,0,0,0,9,0,0,6,0,0,0,0,0,1},
    {1,0,3,0,0,0,0,0,3,9,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1},
    {1,0,0,0,0,0,0,0,3,9,0,9,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1},
    {1,0,0,0,0,0,0,0,3,9,0,0,0,0,0,0,0,0,0,9,0,0,9,0,0,6,0,0,0,0,0,1},
    {1,0,0,0,0,0,0,0,3,9,0,0,0,0,0,0,0,0,0,0,0,0,9,0,0,6,0,0,0,0,0,1},
    {1,1,1,1,1,1,1,1,1,9,1,1,1,1,1,1,1,1,1,1,1,1,9,1,1,6,1,1,1,1,1,1},
};

const float ENEMY_SPAWNS[][3] = {
    {12.0f, 3.0f, 0.0f},
    {20.0f, 4.0f, 0.0f},
    {17.0f, 6.0f, 2.0f},
    {28.0f, 5.0f, 5.0f},
    {28.0f, 12.0f, 6.0f},
    {14.0f, 12.0f, 0.0f},
    {20.0f, 20.0f, 2.0f},
    {17.0f, 19.0f, 3.0f},
    {5.0f, 12.0f, 6.0f},
    {4.0f, 25.0f, 5.0f},
    {13.0f, 27.0f, 3.0f},
    {19.0f, 26.0f, 4.0f},
    {16.0f, 29.0f, 7.0f},
    {28.0f, 27.0f, 4.0f},
    {23.0f, 26.0f, 2.0f},
    {10.0f, 21.0f, 0.0f},
};
const int NUM_ENEMY_SPAWNS = 16;

const float PICKUP_SPAWNS[][3] = {
    {7.0f, 2.0f, 1.0f},
    {2.0f, 6.0f, 3.0f},
    {15.0f, 5.0f, 3.0f},
    {23.0f, 4.0f, 1.0f},
    {28.0f, 2.0f, 5.0f},
    {27.0f, 5.0f, 8.0f},
    {29.0f, 5.0f, 8.0f},
    {30.0f, 22.0f, 1.0f},
    {12.0f, 11.0f, 2.0f},
    {21.0f, 11.0f, 3.0f},
    {12.0f, 21.0f, 1.0f},
    {21.0f, 21.0f, 2.0f},
    {9.0f, 21.0f, 2.0f},
    {10.0f, 22.0f, 3.0f},
    {4.0f, 21.0f, 4.0f},
    {2.0f, 24.0f, 7.0f},
    {6.0f, 28.0f, 7.0f},
    {1.0f, 30.0f, 1.0f},
    {16.0f, 28.0f, 6.0f},
    {14.0f, 27.0f, 9.0f},
    {18.0f, 29.0f, 9.0f},
    {11.0f, 30.0f, 1.0f},
    {20.0f, 30.0f, 3.0f},
    {27.0f, 27.0f, 1.0f},
    {29.0f, 27.0f, 2.0f},
    {28.0f, 29.0f, 3.0f},
    {23.0f, 25.0f, 1.0f},
    {24.0f, 29.0f, 2.0f},
};
const int NUM_PICKUP_SPAWNS = 28;

// WALL_MAP is defined above and exposed via map.h

void Map::load(const float (*src)[MAP_WIDTH]) {
    for (int y = 0; y < MAP_HEIGHT; y++)
        for (int x = 0; x < MAP_WIDTH; x++)
            wallGrid[y][x] = src[y][x];
}

// Deterministically sprinkle crate / block / barricade cells over the open
// map. The seed, LCG and check order are mirrored 1:1 in web/src/map.ts.
// A flood-fill connectivity check guarantees no placement can ever wall off
// a region of the level.
void Map::scatterObstacles() {
    uint32_t seed = 0x5eedc0de;
    auto rand = [&seed]() { seed = seed * 1103515245u + 12345u; return seed; };
    auto rnd = [&rand](int n) { return (int)(rand() >> 8) % n; };

    // Count cells reachable from the player start cell (5,5), 4-connected
    auto countReachable = [&]() {
        uint8_t seen[MAP_HEIGHT][MAP_WIDTH] = {};
        int stackX[MAP_HEIGHT * MAP_WIDTH], stackY[MAP_HEIGHT * MAP_WIDTH];
        int top = 0;
        seen[5][5] = 1;
        stackX[top] = 5; stackY[top] = 5; top++;
        int count = 1;
        const int dx[4] = {1, -1, 0, 0}, dy[4] = {0, 0, 1, -1};
        while (top > 0) {
            top--;
            int cx = stackX[top], cy = stackY[top];
            for (int d = 0; d < 4; d++) {
                int nx = cx + dx[d], ny = cy + dy[d];
                if (nx < 0 || nx >= MAP_WIDTH || ny < 0 || ny >= MAP_HEIGHT) continue;
                if (seen[ny][nx] || wallGrid[ny][nx] > 0) continue;
                seen[ny][nx] = 1; count++;
                stackX[top] = nx; stackY[top] = ny; top++;
            }
        }
        return count;
    };

    const int TARGET = 42;
    int placed = 0;
    for (int attempt = 0; attempt < 600 && placed < TARGET; attempt++) {
        int cx = rnd(MAP_WIDTH), cy = rnd(MAP_HEIGHT);
        if (wallGrid[cy][cx] != 0) continue;
        // Keep the player start area clear
        if (abs(cx - 5) <= 2 && abs(cy - 5) <= 2) continue;
        // Obstacles stay sparse: none within Chebyshev distance 1 of another
        bool near = false;
        for (int dy = -1; dy <= 1 && !near; dy++) {
            for (int dx = -1; dx <= 1; dx++) {
                int nx = cx + dx, ny = cy + dy;
                if (nx >= 0 && nx < MAP_WIDTH && ny >= 0 && ny < MAP_HEIGHT &&
                    wallGrid[ny][nx] >= WALL_CRATE) {
                    near = true; break;
                }
            }
        }
        if (near) continue;
        const int before = countReachable();
        const float types[3] = { (float)WALL_CRATE, (float)WALL_BLOCK, (float)WALL_BARRICADE };
        wallGrid[cy][cx] = types[rnd(3)];
        // The placed cell itself leaves the reachable set; only revert if the
        // placement also sealed off *other* cells (a true cut vertex).
        // Compare against the count BEFORE this placement, not the original one.
        if (countReachable() < before - 1) wallGrid[cy][cx] = 0;
        else placed++;
    }

    // Never bury an enemy or pickup spawn inside a new obstacle
    for (int i = 0; i < NUM_ENEMY_SPAWNS; i++) {
        int gx = (int)ENEMY_SPAWNS[i][0], gy = (int)ENEMY_SPAWNS[i][1];
        if (gy >= 0 && gy < MAP_HEIGHT && gx >= 0 && gx < MAP_WIDTH &&
            wallGrid[gy][gx] >= WALL_CRATE)
            wallGrid[gy][gx] = 0;
    }
    for (int i = 0; i < NUM_PICKUP_SPAWNS; i++) {
        int gx = (int)PICKUP_SPAWNS[i][0], gy = (int)PICKUP_SPAWNS[i][1];
        if (gy >= 0 && gy < MAP_HEIGHT && gx >= 0 && gx < MAP_WIDTH &&
            wallGrid[gy][gx] >= WALL_CRATE)
            wallGrid[gy][gx] = 0;
    }
}

bool Map::isWall(int x, int y) const {
    if (x < 0 || x >= MAP_WIDTH || y < 0 || y >= MAP_HEIGHT) return true;
    return wallGrid[y][x] > 0;
}

bool Map::isWall(float x, float y) const {
    return isWall((int)x, (int)y);
}

WallType Map::getWallType(int x, int y) const {
    if (x < 0 || x >= MAP_WIDTH || y < 0 || y >= MAP_HEIGHT) return WALL_STONE;
    return static_cast<WallType>(wallGrid[y][x]);
}

int Map::getSector(float x, float y) const {
    return (int)y * MAP_WIDTH + (int)x;
}
