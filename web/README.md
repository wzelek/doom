# Doomcraft - Web Edition

Raycasting FPS engine built with **TypeScript** and **HTML5 Canvas 2D**.

## Features
- DDA raycasting engine (same algorithm as the original DOOM)
- Procedural textures (walls, enemies, weapons, pickups)
- 8 enemy types with AI (sight, pathfinding, attacks)
- 7 weapons (fist, pistol, shotgun, chaingun, rocket launcher, plasma, BFG)
- Projectiles (rockets, plasma bolts)
- Pickups (health, armor, ammo)
- Procedural audio via Web Audio API
- Minimap overlay
- HUD with health, armor, ammo, kills, FPS

## Controls
| Key | Action |
|-----|--------|
| WASD / Arrows | Move |
| Mouse | Look (after clicking to capture) |
| Left Click / Space | Shoot |
| 1-7 | Select weapon |
| P | Pause |
| R | Restart (after death) |
| ESC | Quit / release mouse |

## Screenshots

| # | Screenshot |
|---|------------|
| 1 | ![Start Position](screenshots/01_start.png) |
| 2 | ![Moving Through Map](screenshots/02_moving.png) |
| 3 | ![Exploring the Map](screenshots/03_exploring.png) |
| 4 | ![Combat](screenshots/04_combat.png) |
| 5 | ![Rocket Launcher](screenshots/05_rocket_launcher.png) |
| 6 | ![Shotgun](screenshots/06_shotgun.png) |
| 7 | ![Different Angle](screenshots/07_different_angle.png) |
| 8 | ![Chaingun](screenshots/08_chaingun.png) |
| 9 | ![Deep in Map](screenshots/09_deep_map.png) |
| 10 | ![BFG](screenshots/10_bfg.png) |

## Run Locally

### Requirements
- Node.js 18+
- npm

### Setup
```bash
cd web
npm install
```

### Development
```bash
npm run dev
```
Opens a dev server at `http://localhost:5173`

### Production Build
```bash
npm run build
```
Outputs to `dist/`

### Preview
```bash
npm run preview
```

## Architecture

```
web/
├── src/
│   ├── main.ts       # Entry point, input handling
│   ├── game.ts       # Game loop, state management
│   ├── types.ts      # Constants, enums, shared types
│   ├── map.ts        # Map data, collision detection
│   ├── player.ts     # Player movement, state
│   ├── entities.ts   # Enemies, projectiles, pickups
│   ├── raycaster.ts  # DDA raycasting + sprite rendering
│   ├── textures.ts   # Procedural texture generation
│   ├── renderer.ts   # Canvas 2D drawing, HUD
│   └── sound.ts      # Web Audio API procedural sounds
├── index.html        # HTML page
├── package.json      # Dependencies (typescript, vite)
└── tsconfig.json     # TypeScript configuration
```

## Comparison: Native vs Web

| Feature | Native (C++/SDL2) | Web (TypeScript/Canvas) |
|---------|-------------------|------------------------|
| Engine | DDA raycasting | DDA raycasting |
| Rendering | SDL2 Renderer | Canvas 2D |
| Audio | SDL2_mixer | Web Audio API |
| Input | SDL2 events | DOM events + Pointer Lock |
| Textures | Procedural (in-memory) | Procedural (in-memory) |
| Build | CMake + vcpkg | Vite + TypeScript |
| Deploy | Windows zip release | Static hosting (GitHub Pages) |

## License
MIT
