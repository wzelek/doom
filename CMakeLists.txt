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

# ── Debug output: what did find_package actually find? ──
message(STATUS "=== SDL2 ===")
message(STATUS "  SDL2_INCLUDE_DIRS = ${SDL2_INCLUDE_DIRS}")
message(STATUS "  SDL2_LIBRARIES = ${SDL2_LIBRARIES}")

message(STATUS "=== SDL2_mixer ===")
message(STATUS "  SDL2_mixer_INCLUDE_DIRS = ${SDL2_mixer_INCLUDE_DIRS}")
message(STATUS "  SDL2_mixer_LIBRARIES = ${SDL2_mixer_LIBRARIES}")

message(STATUS "=== SDL2_ttf ===")
message(STATUS "  SDL2_ttf_INCLUDE_DIRS = ${SDL2_ttf_INCLUDE_DIRS}")
message(STATUS "  SDL2_ttf_LIBRARIES = ${SDL2_ttf_LIBRARIES}")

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

target_include_directories(doom PRIVATE include ${SDL2_INCLUDE_DIRS} ${SDL2_mixer_INCLUDE_DIRS} ${SDL2_ttf_INCLUDE_DIRS})
target_link_libraries(doom PRIVATE ${SDL2_LIBRARIES} ${SDL2_mixer_LIBRARIES} ${SDL2_ttf_LIBRARIES})
