#define SDL_MAIN_HANDLED
#include <SDL2/SDL.h>
#include <cstdio>
#include "game.h"

int main(int argc, char* argv[]) {
    (void)argc; (void)argv;

    printf("Doomcraft - Raycasting Engine\n");
    printf("Controls: W/S forward-back, A/D strafe\n");
    printf("Arrows/Mouse to turn, Space to shoot\n");
    printf("1-7 weapons, P/ESC pause, R restart\n\n");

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
