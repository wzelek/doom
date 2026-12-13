# DOOM — Raycasting Engine

A classic Doom-style FPS game, built from scratch in C++ using DDA raycasting and SDL2.

## 🎮 Features

- **DDA Raycasting** — real-time pseudo-3D rendering
- **11 wall types** — stone, brick, metal, wood, concrete, grate, door, corner, tall wall, lava
- **9 enemy types** — Pinky, Caco, Imp, Demon, Baron, Knight, Berserk, Cyborg
- **7 weapons** — fist, pistol, shotgun, chaingun, rocket launcher, plasma, BFG
- **Enemy AI** — detection, tracking, attacking, pathfinding
- **Projectiles** — rockets and plasma bolts with collision
- **Pickups** — health, armor, ammo
- **Procedural textures** — generated in code (noise, bricks, metal...)
- **Procedural audio** — gunshots, hits, deaths, pickups
- **HUD** — HP, armor, ammo, kills, FPS counter
- **Minimap** — map overview with player and enemy positions

## 🛠 Building

### Requirements

- C++17 compiler (g++ 9+, clang 10+)
- [SDL2](https://www.libsdl.org/) + SDL2_mixer + SDL2_ttf

### Building on Linux (Ubuntu/Debian)

```bash
sudo apt install -y libsdl2-dev libsdl2-mixer-dev libsdl2-ttf-dev g++ cmake

cmake -B build
cmake --build build
```

### Building on macOS (Homebrew)

```bash
brew install sdl2 sdl2_mixer sdl2_ttf cmake

cmake -B build
cmake --build build
```

### Building on Windows (MSVC)

```powershell
# Install SDL2, SDL2_mixer, SDL2_ttf via vcpkg
vcpkg install sdl2 sdl2-mixer sdl2-ttf

cmake -B build -DCMAKE_TOOLCHAIN_FILE=<vcpkg>/scripts/buildsystems/vcpkg.cmake
cmake --build build --config Release
```

## 🕹 Controls

| Key | Action |
|-----|--------|
| **W / ↑** | Move forward |
| **S / ↓** | Move backward |
| **A / ←** | Turn left |
| **D / →** | Turn right |
| **Mouse** | Look around |
| **Space / Left Click** | Shoot |
| **1** | Fist |
| **2** | Pistol |
| **3** | Shotgun |
| **4** | Chaingun |
| **5** | Rocket Launcher |
| **6** | Plasma Gun |
| **7** | BFG |
| **P** | Pause |
| **R** | Restart |
| **ESC** | Quit |

## 📁 Project Structure

```
include/
├── defines.h      # Constants, enums (weapons, walls, enemies)
├── player.h       # Player: position, health, weapons
├── map.h          # 32x32 map, walls, spawns
├── renderer.h     # SDL2 renderer, drawing helpers
├── raycaster.h    # DDA raycasting, sprite casting
├── entities.h     # Enemies, projectiles, pickups
├── textures.h     # Procedural texture generation
├── sound.h        # Procedural audio generation
└── game.h         # Main game class, game loop
src/
├── main.cpp       # Entry point
├── game.cpp       # Game loop, input, update, render, HUD
├── player.cpp     # Player movement, collision
├── map.cpp        # Map data, enemy/pickup spawns
├── renderer.cpp   # SDL2 renderer implementation
├── raycaster.cpp  # DDA + sprite casting (walls, enemies, projectiles)
├── textures.cpp   # Procedural wall, enemy, weapon textures
├── sound.cpp      # Procedural audio (Mix_QuickLoad_RAW)
└── entities.cpp   # Enemy AI, projectiles, pickups
CMakeLists.txt     # Build configuration
README.md          # This file
```

## 🔧 Architecture

### Raycasting (DDA)
Each screen column is rendered independently:
1. Cast a ray in the camera's direction
2. DDA (Digital Differential Analyzer) algorithm finds the first wall
3. Compute distance and texture coordinate
4. Draw column with distance shading
5. Sprite casting: enemies and projectiles sorted far to near

### Procedural Textures
All textures are generated mathematically in code:
- **Walls**: Perlin noise, brick patterns, metals, planks, lava glow
- **Enemies**: Pixel-art with type-specific color and red eyes
- **Weapons**: Simple gun shapes

### Enemy AI
- **Detection**: raycast check from enemy to player
- **State machine**: IDLE → WALKING → ATTACKING → DYING → DEAD
- **Pathfinding**: simple steering toward player with wall avoidance
- **Types**: each has unique HP, damage, speed, range

## 📝 License

Public Domain — do whatever you want.

## 🎮 Quick Play

Download pre-built binaries from GitHub Actions artifacts:

1. Go to the [Actions tab](https://github.com/wzelek/doom/actions)
2. Click the latest build run
3. Download `doom-windows.zip` (Windows) or `doom-linux` (Linux)

### Running on Windows with Wine

If you're on Linux and want to run the Windows build:

```bash
sudo apt install wine64
wine doom.exe
```

Or use [WinArk](https://github.com/bottles-org/winark) / [Bottles](https://usebottles.com/) for a managed Wine environment:

```bash
# With Bottles
bottles -e "doom.exe" --prefix "Doom"
```

## 🏗 Continuous Integration

This project uses GitHub Actions to automatically build on every push to `main`:

- **Linux** (Ubuntu 24.04) — builds with system SDL2 packages → uploads binary artifact
- **Windows** (Windows 2025) — builds with vcpkg → uploads `.zip` with executable + DLLs

Artifacts are available for 14 days in the [Actions → Artifacts](https://github.com/wzelek/doom/actions) section.
