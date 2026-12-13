cmake_minimum_required(VERSION 3.16)
project(doom LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# ── Static SDL2 preference (must be set BEFORE find_package) ──
set(SDL2_BUILDING_LIBRARY OFF)
option(SDL2_STATIC ON)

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
# SDL2 provides SDL2::SDL2 (shared) and SDL2::SDL2static (static) imported targets
# SDL2_mixer and SDL2_ttf do not export namespaced targets; link by library name
if(TARGET SDL2::SDL2static)
    target_link_libraries(doom PRIVATE SDL2::SDL2static SDL2_mixer SDL2_ttf)
else()
    target_link_libraries(doom PRIVATE SDL2::SDL2 SDL2_mixer SDL2_ttf)
endif()
