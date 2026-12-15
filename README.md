# Doomcraft — 3D FPS (Three.js web + C++ raycaster)

A classic Doom-style FPS with a **Minecraft-like chunky-pixel look**, built from scratch in two versions:

- **Web / TypeScript + Three.js** (Vite) — real-time 3D: perspective walls, sky dome, billboard sprites. **Play in the browser: https://wzelek.github.io/doom/**
- **C++ / SDL2** (Windows + Linux) — classic software raycaster, back-buffer upscaled with nearest-neighbour

No external asset libraries — textures, mobs and sounds are all generated procedurally in code; the web renderer is three.js, the only rendering dependency.

## 📸 Screenshots

| | |
|---|---|
| ![Start screen](web/screenshots/01_start.png) | ![Gameplay](web/screenshots/02_gameplay.png) |
| ![Mouse pitch: look up](web/screenshots/03_look_up.png) | ![Mouse pitch: look down](web/screenshots/04_look_down.png) |
| ![Combat: enemy health bars, blood, hit marker](web/screenshots/05_combat.png) | ![Muzzle flash light](web/screenshots/06_muzzle_flash.png) |
| ![Shotgun](web/screenshots/07_shotgun.png) | ![Rocket explosion](web/screenshots/08_rocket_explosion.png) |
| ![Plasma gun](web/screenshots/09_plasma.png) | ![BFG](web/screenshots/10_bfg.png) |
| ![Victory screen with stats](web/screenshots/11_victory.png) | ![Lava field](web/screenshots/12_lava.png) |
| ![Multiplayer: host watching a joiner](web/screenshots/13_multiplayer.png) | |

## 🎮 Features

- **Three.js 3D rendering** — perspective wall cubes, sky dome with sun and drifting clouds, billboard sprites with true depth occlusion and ground shadows (the C++ build keeps the classic DDA raycaster)
- **Realistic world lighting** — PBR materials (roughness/metalness per surface), image-based ambient light baked from the sky itself (PMREM environment map), warm sun with baked soft PCF shadows, distance fog, ACES filmic tone mapping, anisotropic filtering
- **64×64 open world** — four districts around a central plaza: brick fortress, lava fields, hedge-maze forest, industrial yard; ring corridor along the border; ~3100 walkable cells (4× the old arena)
- **Organic vegetation** — real low-poly 3D trees, pines, bushes, rocks and flowers (flat-shaded instanced geometry, solid trunks with connectivity-checked placement) — no Minecraft-style cube bushes
- **15 wall types** — stone, brick, metal, planks, sandstone, bars, door, cobble, mossy cobble, log, animated lava, hedges, plus **procedurally scattered obstacles** (crates, chiselled blocks, barricades) placed deterministically with a connectivity guarantee
- **10 cute critters, endless horde** — bunny, kitty, puppy, chick, piglet, hamster, panda, koala, penguin, fennec fox; **continuous spawn director**: monsters trickle in forever (no fixed roster to clear) and the pace ramps up the longer you survive; weapons/meds/ammo flow in the same way. Spawns land far from players and out of their sight, a spotting critter wakes the neighbourhood, and every kill pops into a fountain of blood + fur
- **7 weapons** — fist, pistol, shotgun, chaingun, rocket launcher, plasma, BFG
- **Basic character physics (web)** — momentum movement (acceleration + friction glide instead of instant stop/strafe), solid-body collision with mobs (you and enemies push each other apart), knockback when hit and a blast shove from rocket explosions
- **Enemy AI** — detection, tracking, attacking, wall sidestep so obstacles never trap them
- **Projectiles** — rockets and plasma bolts with collision; rockets splash players in deathmatch
- **Pickups** — health, armor, ammo, guns (bobbing sprites); a director keeps the stash flowing: taken items are replaced over time, faster as the game runs
- **Baked terrain floor** — per-cell grass tint, dirt/gravel/moss patches, wall-contact shadow ramps; distance fog towards the horizon haze
- **Procedural audio** — gunshots, hits, deaths, pickups
- **HUD** — HP, armor, ammo, kills/frags, wave counter, FPS, pixel-font bitmap text; minimap shows vegetation and monsters
- **Robust controls** — auto-pause on focus loss, no stuck keys, Esc pauses via pointer-lock loss
- **Multiplayer for up to 8 players (web only)** — three modes over WebRTC data channels: **CO-OP** (clear the level together), **SURVIVAL** (endless monster waves, arcade respawn, game over when the whole team is down) and **DEATHMATCH** (players vs players, first to 15 frags wins; a kill never ends the game — the dead player respawns at a random safe spot). Quick match with a short room code (public broker pairs players, gameplay stays P2P), or manual copy-paste codes for zero-internet LAN. See [Multiplayer](#multiplayer-web-only)
- **Android app** — Capacitor shell around the web build; debug APK built by CI
- **Single-file web build** — `dist/index.html` is fully self-contained and runs straight from disk (`file://`), no server needed

## 🛠 Building

### Requirements

- C++17 compiler (g++ 9+, clang 10+, MSVC 2019+)
- [SDL2](https://www.libsdl.org/) + SDL2_mixer

### Building on Linux (Ubuntu/Debian)

```bash
sudo apt install -y libsdl2-dev libsdl2-mixer-dev g++ cmake

cmake -B build
cmake --build build
./build/doom
```

### Building on macOS (Homebrew)

```bash
brew install sdl2 sdl2_mixer cmake

cmake -B build
cmake --build build
```

### Building on Windows (MSVC)

```powershell
vcpkg install sdl2 sdl2-mixer

cmake -B build -DCMAKE_TOOLCHAIN_FILE=<vcpkg>/scripts/buildsystems/vcpkg.cmake
cmake --build build --config Release
```

### Web version

```bash
cd web
npm install
npm run dev      # dev server
npm run build    # production build in dist/ (single self-contained index.html)
```

The build inlines the JS/CSS bundle into `dist/index.html`, so you can open
that file directly (double-click, `file://`, USB stick) — no HTTP server or
CORS setup needed.

### Multiplayer (web only)

Multiplayer for up to **8 players** in the web build — **the C++ version stays
single player** (WebRTC is a browser API). The host picks the game mode in the
menu before creating a room; joiners inherit it automatically:

- **CO-OP** — shared endless horde run: the spawn director trickles monsters
  (and pickups) in forever and the pace ramps up over time; the run ends only
  when the whole team is down at the same time.
- **SURVIVAL** — endless co-op waves: bigger monster mixes each wave, spawned
  far from the players and out of their sight; clearing a wave refills part of
  the pickup stash. Death never ends the run (3.5 s auto-respawn); the game is
  over only when the whole team is down at the same time.
- **DEATHMATCH** — players vs players on the same map (no monsters): hitscan
  and splash damage each other, frag scoreboard in the HUD, first to **15
  frags** wins the match. A kill does **not** end the game — the dead player
  respawns after 2.5 s at a random safe spot of the world (far from monsters
  and other players when possible).

Two ways to connect:

**Quick match (room code):**

1. Phone A: **MULTIPLAYER → CREATE ROOM** — gets a short 6-letter room code
   (e.g. `K7J2QF`) to share with anyone.
2. Phone B: **MULTIPLAYER → JOIN BY CODE**, types the code, presses **JOIN**.
   Both games start automatically; anyone with the code can join.
3. A public PeerJS broker only pairs the players (signalling); all gameplay
   traffic then flows directly peer-to-peer (STUN helps across NATs).

**Manual LAN mode (zero internet):**

Designed for phones sharing a hotspot with no internet access: signalling is
fully manual (copy-paste codes), and all game traffic then flows directly
peer-to-peer over the local network.

1. Open the game on two phones (same hotspot — no internet required).
2. Phone A: **MULTIPLAYER → MANUAL HOST (LAN)**, then send the generated code
   to phone B (any channel: chat, notes app, QR of a screenshot…).
3. Phone B: **MULTIPLAYER → MANUAL JOIN (LAN)**, paste the code, press
   **GENERATE REPLY** and send the reply back.
4. Phone A: paste the reply, press **CONNECT**. Both games start
   automatically. **"+ NEXT PLAYER"** on the host generates another code for
   a third player (repeat the exchange).

**Architecture:**

- `web/src/net.ts` — WebRTC transport, two modes. *Manual*: one
  `RTCPeerConnection` per peer (`iceServers: []` — host candidates only, no
  STUN/TURN); SDP is compacted to the lines that matter and base64-encoded
  into a short copy-paste code. *Room*: PeerJS registers the host under a
  short room id on the public broker; the broker only pairs peers. Both modes
  use two data channels (`reliable` for game events, `fast`
  unordered/unreliable for 20 Hz snapshots).
- **Host-authoritative simulation**: the host runs enemy AI, projectiles,
  pickup state, wave scheduling and hit validation (including PvP in
  deathmatch); clients send transforms (20 Hz) and shot requests, and render
  snapshots with position smoothing. Remote players are interpolated
  billboards with their own sprite and health bar; the HUD lists everyone
  with HP (co-op) or frags (deathmatch).
- Death → **auto-respawn** (2.5–3.5 s countdown, tap / `R` skips it) at a
  random safe spot keeps your weapons; deathmatch awards the frag to the
  killer and ends the match at the frag limit, survival ends only when the
  whole team is down. When all enemies are down (co-op) the host declares the
  round over and any player can start a new round.

### Android app (Capacitor)

The web build doubles as an Android app. The debug APK is produced by the
**Build** workflow (job `build-apk`) on every push — download it from the
run's artifacts or from [Releases](https://github.com/wzelek/doom/releases)
as `doom-android.apk`. The **Android APK** workflow is kept for manual runs
(`workflow_dispatch`). To build locally:

```bash
# requirements: JDK 17 + Android SDK (ANDROID_HOME)
cd web
npm install
npm run build
npx cap sync android
cd android
./gradlew assembleDebug        # APK: app/build/outputs/apk/debug/app-debug.apk
```

Install on a phone with `adb install app-debug.apk` or by copying the APK and
opening it (allow install-from-unknown-sources). The app is fully offline —
textures, sprites and sounds are all generated in code.

## 🕹 Controls

| Key | Action |
|-----|--------|
| **W / ↑** | Move forward |
| **S / ↓** | Move backward |
| **A** | Strafe left |
| **D** | Strafe right |
| **← / →** | Turn left / right |
| **Mouse** | Look around |
| **Space / Left Click** | Shoot |
| **1–7** | Select weapon (fist → BFG) |
| **P / ESC** | Pause |
| **R** | Restart |

## 📁 Project Structure

```
include/           # C++ headers (defines, player, map, renderer, raycaster, entities, textures, sound, game)
src/               # C++ sources
web/               # Web version (TypeScript + Vite + Three.js)
├── src/
│   ├── types.ts       # constants, atlas layout
│   ├── textures.ts    # procedural texture atlas
│   ├── scene3d.ts     # three.js world: walls, sky, floor, sprites, particles
│   ├── renderer.ts    # 2D HUD overlay: pixel font, weapon, minimap
│   ├── game.ts        # game loop, input, combat, MP host/client
│   ├── net.ts         # WebRTC data-channel transport
│   └── main.ts        # canvas wiring, menus, keyboard/mouse
├── scripts/       # mp-test / dm-test / survival-test (E2E), smoke, map check
├── screenshot.ts  # Puppeteer screenshot generator
└── screenshots/   # README screenshots
CMakeLists.txt     # Build configuration
```

## 🔧 Architecture

### Web: Three.js scene
The whole map lives in a real 3D scene (`web/src/scene3d.ts`):
1. **Walls** — one `InstancedMesh` of 1×1×1 textured cubes per wall type, with
   per-cell brightness variation baked into instance colors; PBR materials
   (metal/grate get metallic sheen, stone/wood stay rough)
2. **Lighting** — the sky canvas is baked into a PMREM environment map
   (`scene.environment`), so every PBR surface picks up sky-blue ambient;
   warm directional sun + hemisphere fill on top
3. **Sky** — equirectangular canvas gradient (sun + horizon haze) on a
   back-side sphere, plus two scrolling cloud-band cylinders
4. **Floor** — a single baked 2048² terrain texture (grass tints, dirt/gravel/
   moss patches, wall-contact AO, two-octave grain pass), anisotropic
   filtering, linear fog towards the horizon haze
5. **Vegetation** — instanced low-poly flora: cylinder trunks, icosahedron
   broadleaf crowns, cone pines, squashed bushes, dodecahedron rocks, flower
   tufts; all flat-shaded with per-instance color jitter, trunk shadows baked
6. **Sprites** — pooled `THREE.Sprite` billboards (enemies, projectiles,
   pickups, remote players) with alpha cutout, per-entity HP bars and blob
   shadows; particles in one `THREE.Points` cloud
7. Lava faces are unlit and pulse over flickering point lights; the muzzle
   flash adds a brief point light
8. **HD pass** — the 3D layer renders at 1024×768 (2× the HUD) with MSAA,
   ACES filmic tone mapping and soft PCF sun shadows; the level is static so
   the 4096² shadow map is baked once. Wall/floor textures get a luminance
   emboss pass ("chiselled" block relief) on top of the pixel art

The camera matches the classic 4:3 raycaster FOV, so gameplay feel is unchanged.

### C++: Raycasting (DDA)
Each screen column is rendered independently:
1. Cast a ray in the camera's direction (Lodev-style dir/plane formulation)
2. DDA (Digital Differential Analyzer) algorithm finds the first wall
3. Compute perpendicular distance and texture coordinate
4. Draw textured column with distance shading and fog
5. Textured floor casting below the horizon; sky gradient with blocky clouds above
6. Sprite casting: enemies, projectiles and pickups sorted far→near with a float z-buffer

### Retro pipeline
Both versions keep the chunky Minecraft-style look: the C++ build renders at a
fixed 512×384 into a software back-buffer (`SDL_HINT_RENDER_SCALE_QUALITY = 0`);
the web build stacks a WebGL canvas under a transparent 2D HUD canvas, both
CSS-upscaled with `image-rendering: pixelated`. The HUD stays 512×384 (pixel
font, chunky plates), while the 3D world renders at 1024×768 for a crisp HD
scene inside the same retro frame.

### Procedural Textures
All textures are generated mathematically in code on a 16×16 logical grid (8px blocks):
- **Walls**: stone noise, brick patterns, riveted metal, planks, cobble, animated lava
- **Enemies**: blocky Minecraft-style mobs (head/body/arms/legs, type-specific palettes)
- **Pickups**: heart, chestplate, ammo box; projectiles: rocket, plasma ball

### Enemy AI
- **Detection**: raycast check from enemy to player
- **State machine**: IDLE → WALKING → ATTACKING → DYING → DEAD
- **Pathfinding**: simple steering toward player with wall avoidance
- **Types**: each has unique HP, damage, speed, range

## 📝 License

Public Domain — do whatever you want.

## 🎮 Quick Play

**Play in the browser** — no download needed: [https://wzelek.github.io/doom/](https://wzelek.github.io/doom/)

Download pre-built binaries from GitHub [Releases](https://github.com/wzelek/doom/releases):

- `doom-windows.zip` — run `doom.exe` (SDL2 DLLs included)
- `doom-linux.zip` — run `./doom` (needs `libsdl2`, `libsdl2-mixer`)
- `doom-web.zip` — serve with any static server, e.g. `npx serve`
- `doom-android.apk` — sideload on Android (debug build, allow unknown sources)

Or build everything from source (see [Building](#-building) above).

## 🏗 Continuous Integration

This project uses GitHub Actions to automatically build on every push to `main`:

- **Windows** (Windows 2025) — builds with vcpkg → uploads `.zip` with executable + DLLs
- **Android** (Ubuntu) — web bundle + Capacitor → uploads `doom-android.apk`
- **GitHub Pages** — builds the web bundle and deploys it to
  [https://wzelek.github.io/doom/](https://wzelek.github.io/doom/)
  (one-time setup: Settings → Pages → Source: **GitHub Actions**)

The multiplayer layer has end-to-end tests (`web/scripts/`, headless Chrome,
pages connected over real WebRTC data channels):

```bash
cd web && npm run build
node scripts/mp-test.mjs        # co-op sync: rosters, pickups, damage, death, rounds
node scripts/dm-test.mjs        # deathmatch: PvP damage, frags, auto-respawn, winner
node scripts/survival-test.mjs  # survival: wave loop, spawn distance, wave scaling
node scripts/smoke.mjs          # visual smoke test (screenshots to /tmp)
```

Artifacts are available for 14 days in the [Actions → Artifacts](https://github.com/wzelek/doom/actions) section.
