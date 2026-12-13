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

# ── Manually find SDL2_mixer and SDL2_ttf (vcpkg toolchain sets search paths) ──
find_path(SDL2_MIXER_INCLUDE_DIR SDL_mixer.h)
find_library(SDL2_MIXER_LIBRARY SDL2_mixer)

find_path(SDL2_TTF_INCLUDE_DIR SDL_ttf.h)
find_library(SDL2_TTF_LIBRARY SDL2_ttf)

# Verify
if(NOT SDL2_MIXER_LIBRARY)
    message(FATAL_ERROR "SDL2_mixer library not found. Check vcpkg installation.")
endif()
if(NOT SDL2_TTF_LIBRARY)
    message(FATAL_ERROR "SDL2_ttf library not found. Check vcpkg installation.")
endif()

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

target_include_directories(doom PRIVATE include ${SDL2_MIXER_INCLUDE_DIR} ${SDL2_TTF_INCLUDE_DIR})

# ── Link libraries ──
if(TARGET SDL2::SDL2static)
    target_link_libraries(doom PRIVATE SDL2::SDL2static ${SDL2_MIXER_LIBRARY} ${SDL2_TTF_LIBRARY})
else()
    target_link_libraries(doom PRIVATE SDL2::SDL2 ${SDL2_MIXER_LIBRARY} ${SDL2_TTF_LIBRARY})
endif()
