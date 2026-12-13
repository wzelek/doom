#define SDL_MAIN_HANDLED
#include <SDL2/SDL.h>
#include <cstdio>
#include "game.h"

int main(int argc, char* argv[]) {
    (void)argc; (void)argv;

    printf("DOOM - Raycasting Engine\n");
    printf("Controls: WASD/Arrows to move, Mouse to look\n");
    printf("Space to shoot, 1-7 for weapons, P for pause\n");
    printf("ESC to quit, R to restart\n\n");

    Game game;
    if (!game.init()) {
        fprintf(stderr, "Failed to initialize game\n");
        return 1;
    }

    game.run();
    game.shutdown();
    printf("Game exited.\n");
    return 0;
}
