# Doomcraft — 3D FPS (Three.js web + Android)

A classic Doom-style FPS with a **chunky pixel-art HUD** over a real-time 3D world, built from scratch in TypeScript:

- **Web / TypeScript + Three.js** (Vite) — real-time 3D: perspective walls, HDRI sky dome, PBR materials, billboard sprites. **Play in the browser: https://wzelek.github.io/doom/**
- **Android** — the same build wrapped in Capacitor; debug APK produced by CI on every push

The full build embeds CC0 **Poly Haven HDRI + ambientCG PBR textures** for a photoreal environment; sprites, mobs, HUD and audio remain procedurally generated in code. A lite build (`LITE=1`) drops the embedded assets and keeps the small procedural fallback. Three.js is the only runtime rendering dependency.

## 📸 Screenshots

| | |
|---|---|
| ![Start screen](web/screenshots/01_start.png) | ![Gameplay](web/screenshots/02_gameplay.png) |
| ![Mouse pitch: look up](web/screenshots/03_look_up.png) | ![Mouse pitch: look down](web/screenshots/04_look_down.png) |
| ![Combat: enemy health bars, blood, hit marker](web/screenshots/05_combat.png) | ![Muzzle flash light](web/screenshots/06_muzzle_flash.png) |
| ![Shotgun](web/screenshots/07_shotgun.png) | ![Rocket explosion](web/screenshots/08_rocket_explosion.png) |
| ![Plasma gun](web/screenshots/09_plasma.png) | ![BFG](web/screenshots/10_bfg.png) |
| ![Victory screen with stats](web/screenshots/11_victory.png) | ![Lava field](web/screenshots/12_lava.png) |
| ![Multiplayer: host watching a joiner](web/screenshots/13_multiplayer.png) | ![Night: the day/night cycle at midnight](web/screenshots/14_night.png) |
| ![Rain storm with lightning](web/screenshots/15_storm.png) | ![Collectibles: coin, crystal, diamond + invuln banner](web/screenshots/16_collectibles.png) |

## 🎮 Features

- **Three.js 3D rendering** — perspective wall cubes, sky dome with sun and drifting clouds, billboard sprites with true depth occlusion and ground shadows, **day/night cycle** (240 s: warm noon → deep blue night with dim moonlight; cheap per-frame grading, no re-bake), **subtle bloom** on sun/lava/plasma/muzzle flash, **animated lava flow**, **rain storms** on a 5-minute cycle (streaks around the camera, storm grading, lightning with delayed thunder)
- **Realistic world lighting** — PBR materials (roughness/metalness per surface), image-based ambient light baked from the sky itself (PMREM environment map), warm sun with baked soft PCF shadows, distance fog, ACES filmic tone mapping, anisotropic filtering
- **Photoreal CC0 environment (full build)** — embedded 2K Poly Haven `kloofendal_48d_partly_cloudy_puresky` HDRI drives the sky dome and PMREM ambient lighting; ambientCG CC0 PBR sets (colour + normal + roughness) texture walls (bricks, paving stone, metal, wood, grass hedges), photo grass floor and vegetation (bark, moss, rock); assets load asynchronously and patch the procedural scene in place; `npm run build:lite` swaps in a tiny procedural-only bundle
- **64×64 open world** — four districts around a central plaza: brick fortress, lava fields, hedge-maze forest, industrial yard; ring corridor along the border; ~3100 walkable cells
- **Organic vegetation** — instanced 3D trees, pines, bushes, rocks and flowers with per-instance tint variation and CC0 bark/moss/rock PBR maps in the full build; solid trunks with connectivity-checked placement; collision hugs the visible bark instead of the whole grid cell — no flat cube bushes
- **15 wall types** — stone, brick, metal, planks, sandstone, bars, door, cobble, mossy cobble, log, animated lava, hedges, plus **procedurally scattered obstacles** (crates, chiselled blocks, barricades) placed deterministically with a connectivity guarantee
- **Story campaign** — 5 chapters across all districts (fortress, forest, foundry, caldera, plaza), 3 named bosses (PROTOTYPE-9, ASH TYRANT, MATKA), goal types (survive timer, kill quota, reach beacons, boss fights), radio dialogue feed, chapter HUD with objective progress and a boss health bar, goal-level checkpoints on death, campaign progress persisted in `localStorage` (menu shows the current chapter / replay after completion)
- **13 cute critters, endless horde** — bunny, kitty, puppy, chick, piglet, hamster, panda, koala, penguin, fennec fox, owl, frog, red panda; **continuous spawn director**: monsters trickle in forever (no fixed roster to clear) and the pace ramps up the longer you survive; weapons/meds/ammo flow in the same way. Spawns land far from players and out of their sight, a spotting critter wakes the neighbourhood, every kill pops into a fountain of blood + fur, and after the opening minutes a giant **elite** critter (4x HP, hits harder, 1.7x size) joins the bursts — putting it down drops loot
- **7 weapons, 6 stashes** — fist, pistol, shotgun, chaingun, rocket launcher, plasma, BFG; **every gun draws from its own ammo** (bullets / shells / belts / rockets / cells / BFG cores — the HUD labels the active stash), no more shared pool
- **Basic character physics** — momentum movement (acceleration + friction glide instead of instant stop/strafe), solid-body collision with mobs (you and enemies push each other apart), knockback when hit and a blast shove from rocket explosions; mobs get crowd separation and hit knockback of their own
- **Enemy AI** — detection, tracking, attacking, wall sidestep so obstacles never trap them, idle drift toward the player (no monsters standing around) and an unstick hop when wedged
- **Projectiles** — rockets and plasma bolts with collision; rockets splash players in deathmatch
- **Pickups** — health, armor, per-weapon ammo (bullets, shells, belts, rockets, cells, BFG cores — each with its own crate sprite), guns (bobbing sprites); a director keeps the stash flowing: taken items are replaced over time, faster as the game runs. New treats: **coins** (counter in the HUD), pink **crystals** (full heal + 20 s invulnerability with a banner and a pink screen border) and blue **diamonds** — five of them earn a **nova blast**: press `X` (desktop) or the NVA button (touch, right corner) to kill everything within 10 m; in multiplayer the host applies the blast
- **Object physics** — crowd separation (overlapping mobs push each other apart so the horde reads as a crowd), directional hit knockback (hits shove mobs away from the source; elites resist, killing blows don't shove), blast shoves and momentum movement
- **Baked terrain floor** — per-cell grass tint, dirt/gravel/moss patches, wall-contact shadow ramps and a photo-grass base with normal/roughness maps in the full build; distance fog towards the horizon haze
- **Procedural audio** — gunshots, hits, deaths, pickups; **positional mixing**: critter deaths, explosions, remote gunshots and enemy melee growls pan between your ears and fade with distance (stereo panner + listener transform); **ambient layers**: district crossfades (wind / lava rumble / machine hum) + a night drone, plus **adaptive music** (a pentatonic pulse that rises with nearby critters and low HP)
- **HUD** — HP, armor, ammo, coins/gem progress, nova readiness, kills/frags, wave counter, FPS, pixel-font bitmap text; invulnerability banner during crystal time; minimap shows vegetation and monsters
- **Robust controls** — auto-pause on focus loss, no stuck keys, Esc pauses via pointer-lock loss; **fullscreen mode** (menu button or `F` — drops the browser bar; phones auto-enter on game start); **settings panel** with persisted mouse/touch/gamepad sensitivity, invert-Y, FOV (55-100°), graphics quality presets (LOW/MED/HIGH — shadow map size, bloom, direct render path on LOW) and rebindable keys (click a binding, press a key; collisions swap); **gamepad support** (standard layout: sticks move/look, RT fire, LT sprint, LB/RB weapon cycle, X nova, A confirm/respawn, Start pause, Back scoreboard); touch controls + fullscreen aspect handling on phones (portrait and landscape, no letterboxing); **dynamic resolution** — struggling phones trade internal pixels for a smooth frame rate automatically
- **Difficulty picker** — EASY / NORMAL / NIGHTMARE in the menu (persisted): scales the horde cap, spawn pace, monster speed and monster damage; NORMAL keeps the classic tuning
- **Best records** — kills/time (co-op), wave+kills (survival) and frags (deathmatch) persist in `localStorage` and show up on the menu
- **Hit-direction arrow** — a red arrow around the crosshair points at whatever just hurt you (works through the multiplayer damage channel too)
- **Multiplayer for up to 8 players** — three modes over WebRTC data channels: **CO-OP** (endless shared horde), **SURVIVAL** (endless monster waves, arcade respawn, game over when the whole team is down) and **DEATHMATCH** (players vs players, first to 15 frags wins; a kill never ends the game — the dead player respawns at a random safe spot). Quick match with a short room code (public broker pairs players, gameplay stays P2P), or manual copy-paste codes for zero-internet LAN. The host sanity-checks every client message (rate limit, position plausibility, fire-rate caps, shape checks), clients get a clear **HOST DISCONNECTED** screen when the room dies, holding **Tab** shows the scoreboard, and the deathmatch victory screen doubles as a **next-round mode vote** (keys 1-3 or tap; majority starts the new round). See [Multiplayer](#multiplayer)
- **Android app** — Capacitor shell around the web build; debug APK built by CI
- **Single-file web build** — `dist/index.html` is fully self-contained and runs straight from disk (`file://`), no server needed

## 🛠 Building

### Requirements

- Node.js 18+ (22 in CI)

### Web version

```bash
cd web
npm install
npm run dev        # dev server
npm run build      # full build: embeds CC0 HDRI + PBR assets (~16 MB index.html)
npm run build:lite # procedural-only fallback (~0.8 MB index.html)
python3 scripts/build-assets.py  # regenerate src/assets-data.ts (curl, unzip, ImageMagick)
```

The build inlines the JS/CSS bundle into `dist/index.html`, so you can open
that file directly (double-click, `file://`, USB stick) — no HTTP server or
CORS setup needed. The lite build keeps every gameplay feature and the
procedural sky/wall/floor/vegetation look; the full build upgrades the
environment to embedded CC0 photographic assets.

### Multiplayer

Multiplayer for up to **8 players**. The host picks the game mode in the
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
  and other players when possible), the camera spectates the leading player
  until then. The victory screen opens a **vote for the next round's mode**
  (CO-OP / SURVIVAL / DEATHMATCH) — majority wins.

Two ways to connect:

**Quick match (room code):**

1. Phone A: **MULTIPLAYER → CREATE ROOM** — gets a short 6-letter room code
   (e.g. `K7J2QF`) plus a **COPY INVITE LINK** button (`?room=K7J2QF`, opens
   the join screen with the code prefilled).
2. Phone B: **MULTIPLAYER → JOIN BY CODE**, types the code (or opens the
   invite link), presses **JOIN**. Both games start automatically; anyone with
   the code can join — no LAN or shared hotspot needed.
3. A public PeerJS broker only pairs the players (signalling); all gameplay
   traffic then flows directly peer-to-peer. STUN is on by default; for
   symmetric/CGNAT networks supply your own TURN relay via the custom ICE
   list (`window.__DOOMCRAFT_ICE__`, `localStorage['doomcraft:ice']` or
   `?ice=<JSON array>`; see `getIceServers` in `web/src/net.ts`).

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

- `web/src/settings.ts` — persisted player settings (mouse/touch sensitivity,
  invert-Y, FOV, quality preset) shared by the menu, input and renderer.
- `web/src/net.ts` — WebRTC transport, two modes. *Manual*: one
  `RTCPeerConnection` per peer (`iceServers: []` unless a custom ICE list is
  configured — host candidates only, no STUN/TURN by default); SDP is compacted to the lines that matter and base64-encoded
  into a short copy-paste code. *Room*: PeerJS registers the host under a
  short room id on the public broker; the broker only pairs peers. Both modes
  use two data channels (`reliable` for game events, `fast`
  unordered/unreliable for 20 Hz snapshots).
- **Host-authoritative simulation**: the host runs enemy AI, projectiles,
  pickup state, spawn directors and hit validation (including PvP in
  deathmatch); clients send transforms (20 Hz) and shot requests, and render
  snapshots with position smoothing. Remote players are interpolated
  billboards with their own sprite and health bar; the HUD lists everyone
  with HP (co-op) or frags (deathmatch).
- Death → **auto-respawn** (2.5–3.5 s countdown, tap / `R` skips it) at a
  random safe spot keeps your weapons; deathmatch awards the frag to the
  killer and ends the match at the frag limit, survival ends only when the
  whole team is down.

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
| **F** | Fullscreen on / off (also a menu button) |
| **X** | Nova blast (after collecting 5 diamonds) |
| **Tab** | Hold: multiplayer scoreboard |
| **P / ESC** | Pause |
| **R** | Restart (campaign: retry goal checkpoint on death, else chapter / campaign) |

On phones: left thumb virtual stick to move, right side drag to look, tap to
shoot; weapon/pause/nova buttons on the HUD; rotating to landscape also
enters fullscreen automatically.

## 📁 Project Structure

```
web/               # The game (TypeScript + Vite + Three.js) + Capacitor Android app
├── src/
│   ├── types.ts       # constants, weapon/critter stats, render resolution
│   ├── textures.ts    # procedural texture atlas + 13 critter sprites
│   ├── assets.ts      # decodes embedded HDRI + PBR texture sets
│   ├── assets-data.ts # GENERATED base64 CC0 payloads (full build)
│   ├── assets-lite-data.ts # empty stub swapped in by LITE=1 build
│   ├── map.ts         # 64×64 world generator, props, spawn tables, validation
│   ├── scene3d.ts     # three.js world: PBR walls, sky, floor, vegetation, sprites
│   ├── renderer.ts    # 2D HUD overlay: pixel font, bars, minimap
│   ├── entities.ts    # enemy/critter AI, projectiles, pickups, crowd separation
│   ├── combat.ts      # shooting, hitscan/projectiles, explosions, PvP damage
│   ├── mp.ts          # multiplayer: queue, snapshots, host/client handlers
│   ├── directors.ts   # horde/pickup directors, elite + loot rules
│   ├── screens.ts     # end screens, message feed, roster, scoreboard
│   ├── story.ts       # 5-chapter campaign, bosses, goals, checkpoints
│   ├── settings.ts    # persisted settings + keybinds
│   ├── gamepad.ts     # standard gamepad mapping + deadzone
│   ├── game.ts        # game loop, world state, directors, damage bookkeeping
│   ├── net.ts         # WebRTC data-channel transport
│   ├── player.ts      # player state
│   ├── sound.ts       # procedural WebAudio SFX
│   ├── touch.ts       # mobile controls
│   └── main.ts        # canvas wiring, menus, mode picker, aspect handling
├── test/unit.ts     # zero-dependency unit checks (esbuild + node)
├── scripts/         # mp/dm/survival/smoke/mobile/stress/longrun E2E + asset builder
├── vite.config.ts   # LITE=1 asset-stub swap plugin
├── android/         # Capacitor Android project
├── screenshot.ts    # Puppeteer screenshot generator
└── screenshots/     # README screenshots
.github/workflows/   # CI: web+APK build & release, GitHub Pages deploy
```

## 🔧 Architecture

### Three.js scene
The whole map lives in a real 3D scene (`web/src/scene3d.ts`):
1. **Walls** — one `InstancedMesh` of 1×1×1 cubes per wall type, with
   per-cell brightness variation baked into instance colors; PBR materials
   (metal/grate get metallic sheen, stone/wood stay rough). Once the embedded
   CC0 textures decode, each wall type gets its colour + normal + roughness
   maps (lava stays unlit animated; lite build keeps procedural embossed maps)
2. **Lighting** — the full build loads a 2K Poly Haven HDRI, uses it as the
   sky background and bakes it into a PMREM environment map
   (`scene.environment`) so every PBR surface picks up photographic sky
   ambient; a warm directional sun (aimed to match the HDRI's sun) + hemisphere
   fill sit on top. Lite / failed decode keeps the procedural sky canvas PMREM
3. **Sky** — full build swaps the equirect HDRI onto the back-side sky sphere
   (procedural cloud bands hidden because the HDRI has real clouds), still
   graded by the day/night cycle; lite keeps the canvas gradient + two
   scrolling cloud-band cylinders
4. **Floor** — a single baked 2048² terrain texture (grass tints, dirt/gravel/
   moss patches, wall-contact AO) repainted with tiled CC0 photo grass plus
   normal/roughness maps in the full build, anisotropic filtering, linear fog
   towards the horizon haze
5. **Vegetation** — instanced flora: cylinder trunks, icosahedron broadleaf
   crowns, cone pines, squashed bushes, dodecahedron rocks, flower tufts, all
   with per-instance tint jitter and trunk/blob shadows; the full build maps
   CC0 bark (`Bark016`), moss (`Moss002`) and rock (`Rock058`) colour/normal/
   roughness textures onto them
6. **Sprites** — pooled `THREE.Sprite` billboards (enemies, projectiles,
   pickups, remote players) with alpha cutout, per-entity HP bars and blob
   shadows; particles in one `THREE.Points` cloud
7. Lava faces are unlit and pulse over flickering point lights; the muzzle
   flash adds a brief point light
8. **HD pass** — the 3D layer renders at 1024×768 (2× the HUD) with MSAA,
   ACES filmic tone mapping and soft PCF sun shadows; the level is static so
   the 4096² shadow map is baked once (re-armed after the HDRI swaps the sun
   position)

### Retro pipeline
The game stacks a WebGL canvas under a transparent 2D HUD canvas, both
CSS-upscaled with `image-rendering: pixelated`. The HUD stays 512×384 (pixel
font, chunky plates), while the 3D world renders at 1024×768 for a crisp HD
scene inside the same retro frame. On phones the internal resolution follows
the device aspect ratio (`setRenderAspect` + `relayout`), so nothing is
stretched or letterboxed.

### Procedural Textures & CC0 Assets
The full build upgrades the environment with embedded CC0 assets
(`src/assets-data.ts`, generated by `scripts/build-assets.py`): Poly Haven
`kloofendal_48d_partly_cloudy_puresky` HDRI and ambientCG 1K PBR sets
(`Bricks105`, `Grass005`, `WoodFloor051`, `Metal046B`, `PavingStones070`,
`Bark016`, `Moss002`, `Rock058`). Everything else stays generated in code on
a 16×16 logical grid (8px blocks), and the lite build uses this procedural
path for walls/sky/floor too:
- **Walls**: stone noise, brick patterns, riveted metal, planks, cobble, animated lava
- **Critters**: 13 chunky pixel animals (bunny, kitty, puppy, chick, piglet,
  hamster, panda, koala, penguin, fennec, owl, frog, red panda) with 2-frame
  walk cycles and species-colored fluff for the death pop
- **Pickups**: heart, chestplate, ammo crates (bullets/shells/belts/rockets/
  cells/BFG), guns, coin, pink crystal, blue diamond; projectiles: rocket,
  plasma ball
- **Audio**: all gunshots, hits, ambience and adaptive music are synthesized
  with WebAudio

### Enemy AI
- **Detection**: raycast check from enemy to player; a spotting critter wakes
  the neighbourhood (alarm propagation)
- **State machine**: IDLE → WALKING → ATTACKING → DYING → DEAD
- **Movement**: steering toward the player with wall sidestep; idle drift
  converges on the player's neighbourhood and unstick-hops when wedged
- **Types**: 13 species with unique HP, damage, speed, range; a time-gated
  **elite** variant (4x HP, 1.6x damage, 1.7x sprite) drops loot on death

### Continuous spawning
No fixed monster/pickup counts — two directors run on game time:
- **Horde** (SP + co-op): spawn interval shrinks from 4.5 s to 0.8 s, the
  concurrent cap grows from 18 with time and player count (up to 60 slots),
  burst size grows every minute; spawns land far from players, out of sight
- **Pickups** (all modes): taken slots rest 6 s then refill, active cap grows
  over time, interval tightens from 6.5 s to 2 s

## 📝 License

Public Domain — do whatever you want.

Embedded full-build environment assets are **CC0** (no attribution required):
[Poly Haven](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky)
`kloofendal_48d_partly_cloudy_puresky` HDRI, and
[ambientCG](https://ambientcg.com/) materials `Bricks105`, `Grass005`,
`WoodFloor051`, `Metal046B`, `PavingStones070`, `Bark016`, `Moss002`,
`Rock058`.

## 🎮 Quick Play

**Play in the browser** — no download needed: [https://wzelek.github.io/doom/](https://wzelek.github.io/doom/)

Download pre-built packages from GitHub [Releases](https://github.com/wzelek/doom/releases):

- `doom-web.zip` — serve with any static server, e.g. `npx serve`
- `doom-android.apk` — sideload on Android (debug build, allow unknown sources)

Or build from source (see [Building](#-building) above).

## 🏗 Continuous Integration

GitHub Actions runs on every push to `main`:

- **Build** — typecheck + web bundle (`doom-web.zip` artifact), debug Android
  APK (`doom-android.apk` artifact), and a GitHub Release with both packages
- **GitHub Pages** — builds the web bundle and deploys it to
  [https://wzelek.github.io/doom/](https://wzelek.github.io/doom/)
  (one-time setup: Settings → Pages → Source: **GitHub Actions**)

The multiplayer layer has end-to-end tests (`web/scripts/`, headless Chrome,
pages connected over real WebRTC data channels):

```bash
cd web && npm run build
node scripts/mp-test.mjs        # co-op sync: rosters, pickups, director, rounds
node scripts/dm-test.mjs        # deathmatch: PvP damage, frags, auto-respawn, winner
node scripts/survival-test.mjs  # survival: wave loop, spawn distance, wave scaling
node scripts/smoke.mjs          # visual smoke test (screenshots to /tmp)
node scripts/stress-test.mjs    # 8-player soak: rosters, 20 Hz throughput, NaN/perf/heap
node scripts/mobile-test.mjs    # phone emulation: aspect fix + touch controls, both orientations
node scripts/longrun-test.mjs   # 10-min co-op soak: pools, NaN, director pacing, heap
```

Plus zero-dependency unit tests for the pure modules (map invariants, trunk
collision, atlas layout, difficulty curves, momentum physics):

```bash
cd web && npm run test:unit     # test/unit.ts, bundled by esbuild, runs in node
```

Artifacts are available for 14 days in the [Actions → Artifacts](https://github.com/wzelek/doom/actions) section.
