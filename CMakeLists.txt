cmake_minimum_required(VERSION 3.16)
project(doom LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# ── SDL2_mixer: disable heavy optional backends ──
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

# ── Link libraries ──
if(TARGET SDL2::SDL2static)
    target_link_libraries(doom PRIVATE SDL2::SDL2static SDL2_mixer SDL2_ttf)
else()
    target_link_libraries(doom PRIVATE SDL2::SDL2 SDL2_mixer SDL2_ttf)
endif()
