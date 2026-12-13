cmake_minimum_required(VERSION 3.16)
project(doom LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# SDL2 via find_package (works with vcpkg)
find_package(SDL2 REQUIRED)

# SDL2_ttf: find library explicitly for vcpkg compatibility
find_path(SDL2_TTF_INCLUDE_DIRS SDL_ttf.h)
find_library(SDL2_TTF_LIBRARIES NAMES SDL2_ttf)

if(NOT SDL2_TTF_LIBRARIES)
    message(FATAL_ERROR "SDL2_ttf library not found")
endif()

message(STATUS "SDL2 found: ${SDL2_INCLUDE_DIRS}")
message(STATUS "SDL2_LIBRARIES: ${SDL2_LIBRARIES}")
message(STATUS "SDL2_TTF_FOUND: ${SDL2_TTF_FOUND}")
message(STATUS "SDL2_TTF_INCLUDE_DIRS: ${SDL2_TTF_INCLUDE_DIRS}")
message(STATUS "SDL2_TTF_LIBRARIES: ${SDL2_TTF_LIBRARIES}")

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

target_include_directories(doom PRIVATE include ${SDL2_TTF_INCLUDE_DIRS})
target_link_libraries(doom PRIVATE SDL2::SDL2 ${SDL2_TTF_LIBRARIES})
