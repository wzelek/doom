cmake_minimum_required(VERSION 3.16)
project(doom LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# ── Prefer static SDL libraries (works with vcpkg -static triplet) ──
option(SDL2_STATIC ON)
set(SDL2_MIXER_DISABLE_FLAC ON CACHE BOOL "")
set(SDL2_MIXER_DISABLE_FLUIDSYNTH ON CACHE BOOL "")
set(SDL2_MIXER_DISABLE_LIBMODPLUG ON CACHE BOOL "")
set(SDL2_MIXER_DISABLE_LIBSNDFILE ON CACHE BOOL "")

find_package(SDL2 REQUIRED)
find_package(SDL2_mixer REQUIRED)
find_package(SDL2_ttf REQUIRED)

add_executable(doom
    src/main.cpp
    src/player.cpp
    src/map.cpp
    src/renderer.cpp
    src/raycaster.cpp
    src/textures.cpp
    src/sound.cpp
    src/entities.cpp
    src/game.cpp
)

target_include_directories(doom PRIVATE include)

# Use static targets when available (vcpkg static triplet)
if(TARGET SDL2-static)
    set(SDL_LIB SDL2-static)
else()
    set(SDL_LIB SDL2)
endif()

target_link_libraries(doom PRIVATE
    ${SDL_LIB}
    SDL2_mixer
    SDL2_ttf
)
