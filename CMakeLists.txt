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

# ── SDL2_mixer / SDL2_ttf: find_library z wprost podanymi ścieżkami (vcpkg config nie eksportuje lib) ──
set(VCPKG_INSTALLED "${CMAKE_SOURCE_DIR}/vcpkg/installed/x64-windows")

find_library(SDL2_MIXER_LIB SDL2_mixer PATHS "${VCPKG_INSTALLED}/lib" NO_DEFAULT_PATH)
find_path(SDL2_MIXER_INC SDL_mixer.h PATHS "${VCPKG_INSTALLED}/include" NO_DEFAULT_PATH)

find_library(SDL2_TTF_LIB SDL2_ttf PATHS "${VCPKG_INSTALLED}/lib" NO_DEFAULT_PATH)
find_path(SDL2_TTF_INC SDL_ttf.h PATHS "${VCPKG_INSTALLED}/include" NO_DEFAULT_PATH)

if(NOT SDL2_MIXER_LIB)
    message(FATAL_ERROR "SDL2_mixer.lib not found at ${VCPKG_INSTALLED}/lib. vcpkg install might be broken.")
endif()
if(NOT SDL2_TTF_LIB)
    message(FATAL_ERROR "SDL2_ttf.lib not found at ${VCPKG_INSTALLED}/lib. vcpkg install might be broken.")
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

target_include_directories(doom PRIVATE include ${SDL2_MIXER_INC} ${SDL2_TTF_INC})
target_link_libraries(doom PRIVATE SDL2::SDL2 ${SDL2_MIXER_LIB} ${SDL2_TTF_LIB})
