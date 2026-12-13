cmake_minimum_required(VERSION 3.16)
project(doom LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# Find SDL2 via vcpkg/find_library
find_path(SDL2_INCLUDE_DIR SDL.h PATHS "${CMAKE_SOURCE_DIR}/vcpkg/installed/x64-windows/include" NO_DEFAULT_PATH)
find_library(SDL2_LIBRARY NAMES SDL2 SDL2d PATHS "${CMAKE_SOURCE_DIR}/vcpkg/installed/x64-windows/lib" NO_DEFAULT_PATH)

# Find SDL2_ttf via vcpkg/find_library
find_path(SDL2_TTF_INCLUDE_DIR SDL_ttf.h PATHS "${CMAKE_SOURCE_DIR}/vcpkg/installed/x64-windows/include" NO_DEFAULT_PATH)
find_library(SDL2_TTF_LIBRARY NAMES SDL2_ttf SDL2_ttfdd PATHS "${CMAKE_SOURCE_DIR}/vcpkg/installed/x64-windows/lib" NO_DEFAULT_PATH)

if(NOT SDL2_LIBRARY)
    message(FATAL_ERROR "SDL2 library not found")
endif()
if(NOT SDL2_TTF_LIBRARY)
    message(FATAL_ERROR "SDL2_ttf library not found. Looking at: ${CMAKE_SOURCE_DIR}/vcpkg/installed/x64-windows/lib")
endif()

message(STATUS "SDL2_INCLUDE_DIR: ${SDL2_INCLUDE_DIR}")
message(STATUS "SDL2_LIBRARY: ${SDL2_LIBRARY}")
message(STATUS "SDL2_TTF_INCLUDE_DIR: ${SDL2_TTF_INCLUDE_DIR}")
message(STATUS "SDL2_TTF_LIBRARY: ${SDL2_TTF_LIBRARY}")

add_executable(doom
    src/main.cpp
    src/player.cpp
    src/map.cpp
    src/renderer.cpp
    src/raycaster.cpp
    src/textures.cpp
    src/entities.cpp
    src/game.cpp
)

target_include_directories(doom PRIVATE include ${SDL2_INCLUDE_DIR} ${SDL2_TTF_INCLUDE_DIR})
target_link_libraries(doom PRIVATE ${SDL2_LIBRARY} ${SDL2_TTF_LIBRARY})
