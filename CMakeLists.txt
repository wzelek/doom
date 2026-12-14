cmake_minimum_required(VERSION 3.16)
project(doomcraft LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# vcpkg install path (Windows CI)
set(VCPKG_INSTALLED "${CMAKE_SOURCE_DIR}/vcpkg/installed/x64-windows")

# SDL2 + SDL2_mixer: try vcpkg first, then fall back to system packages (pkg-config)
find_path(SDL2_INCLUDE_DIR SDL2/SDL.h PATHS "${VCPKG_INSTALLED}/include" NO_DEFAULT_PATH)
find_library(SDL2_LIBRARY NAMES SDL2 SDL2d PATHS "${VCPKG_INSTALLED}/lib" NO_DEFAULT_PATH)
find_library(SDL2_MIXER_LIBRARY NAMES SDL2_mixer SDL2_mixerdd PATHS "${VCPKG_INSTALLED}/lib" NO_DEFAULT_PATH)

if(NOT SDL2_LIBRARY OR NOT SDL2_MIXER_LIBRARY)
    find_package(PkgConfig REQUIRED)
    pkg_check_modules(SDL2 REQUIRED sdl2)
    pkg_check_modules(SDLMIXER REQUIRED SDL2_mixer)
    set(SDL2_INCLUDE_DIR ${SDL2_INCLUDE_DIRS})
    set(SDL2_LIBRARY ${SDL2_LINK_LIBRARIES})
    set(SDL2_MIXER_LIBRARY ${SDLMIXER_LINK_LIBRARIES})
    link_directories(${SDL2_LIBRARY_DIRS} ${SDLMIXER_LIBRARY_DIRS})
endif()

message(STATUS "SDL2_INCLUDE_DIR: ${SDL2_INCLUDE_DIR}")
message(STATUS "SDL2_LIBRARY: ${SDL2_LIBRARY}")
message(STATUS "SDL2_MIXER_LIBRARY: ${SDL2_MIXER_LIBRARY}")

add_executable(doom
    src/main.cpp
    src/player.cpp
    src/map.cpp
    src/renderer.cpp
    src/raycaster.cpp
    src/textures.cpp
    src/entities.cpp
    src/game.cpp
    src/sound.cpp
)

target_include_directories(doom PRIVATE include ${SDL2_INCLUDE_DIR})
target_link_libraries(doom PRIVATE ${SDL2_LIBRARY} ${SDL2_MIXER_LIBRARY})

if(WIN32)
    # Static-link the runtime for a portable exe
    target_link_options(doom PRIVATE -static)
endif()