cmake_minimum_required(VERSION 3.16)
project(doom LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# vcpkg install path
set(VCPKG_INSTALLED "${CMAKE_SOURCE_DIR}/vcpkg/installed/x64-windows")

# SDL2
find_path(SDL2_INCLUDE_DIR SDL2/SDL.h PATHS "${VCPKG_INSTALLED}/include" NO_DEFAULT_PATH)
find_library(SDL2_LIBRARY NAMES SDL2 SDL2d PATHS "${VCPKG_INSTALLED}/lib" NO_DEFAULT_PATH)

# SDL2_ttf
find_path(SDL2_TTF_INCLUDE_DIR SDL2/SDL_ttf.h PATHS "${VCPKG_INSTALLED}/include" NO_DEFAULT_PATH)
find_library(SDL2_TTF_LIBRARY NAMES SDL2_ttf SDL2_ttfdd PATHS "${VCPKG_INSTALLED}/lib" NO_DEFAULT_PATH)

# SDL2_mixer
find_library(SDL2_MIXER_LIBRARY NAMES SDL2_mixer SDL2_mixerdd PATHS "${VCPKG_INSTALLED}/lib" NO_DEFAULT_PATH)

if(NOT SDL2_LIBRARY)
    message(FATAL_ERROR "SDL2 library not found")
endif()
if(NOT SDL2_TTF_LIBRARY)
    message(FATAL_ERROR "SDL2_ttf library not found")
endif()
if(NOT SDL2_MIXER_LIBRARY)
    message(FATAL_ERROR "SDL2_mixer library not found")
endif()

message(STATUS "SDL2_INCLUDE_DIR: ${SDL2_INCLUDE_DIR}")
message(STATUS "SDL2_LIBRARY: ${SDL2_LIBRARY}")
message(STATUS "SDL2_TTF_INCLUDE_DIR: ${SDL2_TTF_INCLUDE_DIR}")
message(STATUS "SDL2_TTF_LIBRARY: ${SDL2_TTF_LIBRARY}")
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

target_include_directories(doom PRIVATE include 
    ${SDL2_INCLUDE_DIR} 
    ${SDL2_TTF_INCLUDE_DIR}
    "${VCPKG_INSTALLED}/include/SDL2"
    "${VCPKG_INSTALLED}/include"
)
target_link_libraries(doom PRIVATE ${SDL2_LIBRARY} ${SDL2_TTF_LIBRARY} ${SDL2_MIXER_LIBRARY})
