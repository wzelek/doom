# Doomcraft — retro pixel-art FPS (web + Android)

A classic Doom-style FPS with a **chunky pixel-art look**, built from scratch in TypeScript:

- **Web / Vite** — first-person pixel-art world with perspective walls, sky dome, terrain and low-poly 3D critters. **Play in the browser: https://wzelek.github.io/doom/**
- **Android** — the same build wrapped in Capacitor; debug APK produced by CI on every push

No external asset libraries — textures, sprites, weapon viewmodels and sounds are all generated procedurally in code.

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

- **Pixel-art world** — low-poly perspective walls with chamfered tops and world-space textures, sky dome with sun and drifting clouds, **real 3D low-poly characters / pickups / projectiles** (merged flat-shaded geometry with ground shadows and true depth occlusion), **day/night cycle** (240 s: warm noon → deep blue night with dim moonlight; cheap per-frame grading, no re-bake), **subtle bloom** on sun/lava/plasma/muzzle flash, **animated ground lava pools** that burn on contact, **rain storms** on a 5-minute cycle (streaks around the camera, storm grading, lightning with delayed thunder)
- **World lighting** — PBR materials (roughness/metalness per surface), image-based ambient light baked from the sky itself (PMREM environment map), warm sun with baked soft PCF shadows, distance fog, ACES filmic tone mapping, anisotropic filtering
- **64×64 open world** — four districts around a central plaza: brick fortress, lava fields, hedge-maze forest, industrial yard; ring corridor along the border; rolling terrain heightfield away from walls; ~3100 walkable cells; tree trunks keep a wall-free ring so every gap the eye sees through stays walkable
- **Smoothed terrain & hop** — bilinear-interpolated terrain heightmap keeps the ground continuous across grid cells, and the camera damps vertically over bumps while jumps stay responsive; **Space hops** low organic masses while walls and tree trunks remain solid
- **Organic vegetation & solids** — low-poly trees, pines, bushes, rocks and flowers (flat-shaded instanced geometry, solid trunks with connectivity-checked placement) plus boulders, grass mounds, fallen logs and brambles with shape-accurate collision instead of grid cells
- **15 wall types** — stone, brick, metal, planks, sandstone, bars, door, cobble, mossy cobble, log, animated lava, hedges, plus **procedurally scattered obstacles** (crates, chiselled blocks, barricades) placed deterministically with a connectivity guarantee
- **Story campaign** — 7 chapters across all districts (fortress, forest, foundry, briar court, caldera, slag heart, plaza), 5 named bosses (PROTOTYPE-9, BRIAR MAW, ASH TYRANT, SLAG COLOSSUS, MATKA) each with its own **variant gimmick** — charger bosses dash-burst at you, summoner bosses call brood minions, quaker bosses slam the ground and shove you off — plus a shared **enrage phase** below 35% HP (faster, harder-hitting, red pulsing tint; MATKA flips at half HP), goal types (survive timer, kill quota, reach beacons, boss fights), radio dialogue feed, chapter HUD with objective progress, boss health bar and reach-goal beacon, heavier weapon loadouts in later chapters, goal-level checkpoints on death, campaign progress persisted in `localStorage` (menu shows the current chapter / replay after completion), and a proper ending with an explicit **MAIN MENU** button
- **Gamification** — lifetime **XP, levels and ranks** (RECRUIT → LEGEND) fed by kills, coins, diamonds, frags, waves and campaign milestones; a gold **LV badge + XP bar** in the HUD; **14 achievements** (first blood, boss slayer, flawless chapter, nova, coin hoards, wave 10, …) that toast in the feed with their own jingle; **per-weapon mastery** — landed hits earn points, kills add a bonus, and each weapon's damage climbs through three tiers (+15% per tier, badge on the ammo plate, feed toast + persist on tier-up); everything persists in `localStorage` and the menu shows `LV n RANK · x/14 ACHIEVEMENTS · k KILLS`
- **Obstacle impact FX** — shots that miss living targets die on the geometry they touched: `rayHit` marches the real collision shapes (wall cells, trunk bark, boulders, logs, mounds, brambles) and spawns material-flavoured destruction — sparks off metal, splinters off wood, chips and dust off stone, embers off lava, leaf bursts off hedges — plus an impact flash, a positional material tick, petals scattering from nearby flowers and leaves shaken from nearby trees; MP peers replay the same impacts through relayed `shotfx`/`impfx` messages
- **Combat feel & atmosphere** — weapon-tinted bullet tracers to the exact stop point, brass casings ejecting from shotgun/chaingun fire, ground shockwave rings on rocket blasts and nova detonations, muzzle smoke puffs, footfall dust and sunlit pollen drifting in open ground; every particle billboard renders as a soft round mote (same sprite as rain/stars/fireflies) so blood, sparks and smoke glow instead of reading as squares
- **13 cute critters, endless horde** — bunny, kitty, puppy, chick, piglet, hamster, panda, koala, penguin, fennec fox, owl, frog, red panda; **continuous spawn director**: monsters trickle in forever (no fixed roster to clear) and the pace ramps up the longer you survive; weapons/meds/ammo flow in the same way. Spawns land far from players and out of their sight, a spotting critter wakes the neighbourhood, every kill pops into a fountain of blood + fur, and after the opening minutes a giant **elite** critter (4x HP, hits harder, 1.7x size) joins the bursts — putting it down drops loot
- **7 weapons, 6 stashes** — fist, pistol, shotgun, chaingun, rocket launcher, plasma, BFG; **every gun draws from its own ammo** (bullets / shells / belts / rockets / cells / BFG cores — the HUD labels the active stash), no more shared pool; each weapon has a procedural **low-poly 3D first-person viewmodel** rendered in its own overlay scene — with the player's arms and dark-olive gloved hands (knuckle caps, cuffs, elbow pads) reaching to the grips, posed so the hands stay above the HUD — plus walk bob, recoil, switch dip, sprint tilt, landing sink and muzzle flashes; weapon pickups carry shaded multi-tone sprites (panel lines, highlights, glowing cores)
- **Weighted character physics** — momentum movement with an eased accel curve (strong pull at low speed, momentum carries near top speed) and friction glide instead of instant stop/strafe, a sprint wind-up that builds into the fast gait over a quarter second, a landing sink when a hop touches down, and a sprint FOV kick so raw speed shows in the peripherals; **circle-vs-square wall collision** (the body rounds convex corners smoothly instead of snagging on corner "air", movement is substepped so sprinting never tunnels, and a stuck or embedded body — explosion shove, crowd push, stray MP snapshot — steps itself free), solid-body collision with mobs (you and enemies push each other apart), knockback when hit and a blast shove from rocket explosions; mobs get crowd separation and hit knockback of their own
- **Enemy AI** — detection, tracking, attacking, wall sidestep so obstacles never trap them, idle drift toward the player (no monsters standing around) and an unstick hop when wedged; **geometric line of sight**: trunks block sight (and hitscan) only inside their bark circle, so shots fly through gaps the eye can see through instead of dying on an "invisible wall" beside a tree
- **Projectiles** — rockets and plasma bolts with collision; rockets splash players in deathmatch
- **Pickups** — health, armor, per-weapon ammo (bullets, shells, belts, rockets, cells, BFG cores — each with its own crate sprite), guns (bobbing sprites); a director keeps the stash flowing: taken items are replaced over time, faster as the game runs. New treats: **coins** (counter in the HUD), pink **crystals** (full heal + 20 s invulnerability with a banner and a pink screen border) and blue **diamonds** — five of them earn a **nova blast**: press `X` (desktop) or the NVA button (touch, right corner) to kill everything within 10 m; in multiplayer the host applies the blast
- **Object physics** — crowd separation (overlapping mobs push each other apart so the horde reads as a crowd), directional hit knockback (hits shove mobs away from the source; elites resist, killing blows don't shove), blast shoves and momentum movement
- **Ground lava** — district lava pools and occasional puddles are flat animated melt surfaces instead of solid cubes; standing in them burns over time (30/s for you, 40/s for enemies), and hitscan shots stop at the first target in the firing cone
- **Baked terrain floor** — per-cell grass tint, dirt/gravel/moss patches, wall-contact shadow ramps; heightfield-displaced floor with distance fog towards the horizon haze
- **Procedural audio** — gunshots, hits, deaths, pickups; **positional mixing**: critter deaths, explosions, remote gunshots and enemy melee growls pan between your ears and fade with distance (stereo panner + listener transform); **ambient layers**: district crossfades (wind / lava rumble / machine hum) + a night drone, plus **adaptive music** (a pentatonic pulse that rises with nearby critters and low HP)
- **Compact pixel HUD** — HP, armor, ammo, icon counters for coins and diamonds (0–5), nova readiness, **LV badge + XP bar**, kills/frags, wave counter, objective plates and minimap with vegetation and monsters; no FPS readout; scales cleanly from desktop to portrait phones and keeps the touch buttons clear
- **Robust controls** — auto-pause on focus loss, no stuck keys, **Space jumps** and **Ctrl/click fires** by default; holding the fire button (mouse, touch, gamepad RT) keeps firing at the weapon's rate — the chaingun sings without click-spam; **fullscreen mode** (menu button or `F` — drops the browser bar; phones auto-enter on game start); **settings panel** with persisted mouse/touch/gamepad sensitivity, invert-Y, FOV (55-100°), graphics quality presets (LOW/MED/HIGH — shadow map size, bloom, direct render path on LOW) and rebindable keys (click a binding, press a key; collisions swap); **gamepad support** (standard layout: sticks move/look, RT fire, LT sprint, LB/RB weapon cycle, X nova, A confirm/respawn, Start pause, Back scoreboard, B jump); touch controls + fullscreen aspect handling on phones (portrait and landscape, no letterboxing); **dynamic resolution** — struggling phones trade internal pixels for a smooth frame rate automatically
- **Forest-wood pixel menu** — dark green forest backdrop, wooden plank board, leaf corners and chunky pixel buttons; difficulty picker (EASY / NORMAL / NIGHTMARE, persisted), campaign progress, best records and the **language switch (EN/PL) lives only in the main menu**; Escape/P on the main menu does nothing
- **Best records** — kills/time (co-op), wave+kills (survival) and frags (deathmatch) persist in `localStorage` and show up on the menu, each tagged with the **difficulty** it was set on; a per-difficulty record table rides along in storage for future records screens
- **Hit-direction arrow** — a red arrow around the crosshair points at whatever just hurt you; when another **player** lands the hit it turns into an orange diamond, so PvP fire is tellable at a glance (works through the multiplayer damage channel too)
- **Player identity in multiplayer** — every nickname maps to a stable armor hue (the same name wears the same colours on every machine), roster and scoreboard tints match it, and a small pixel-font nametag floats above each remote player (green for allies, orange for DM rivals)
- **Nine unique map identities** — classic, winter, ice, volcanic, desert, tropical, cosmic, industrial and water: each campaign chapter loads its own map (layout seeds, hazard-pool geography, landmark clusters, terrain amplitude, palette, sky, colour grade) and the multiplayer menu picks the map for the room — joiners inherit it through the welcome message. `?theme=<id>` boots straight into any identity. Each identity also weathers the generated textures (snow caps, crack veins, sediment strata, moss, wet sheen, grain), paints its hazard pools in its own surface style (molten lava / cracked ice / tar / acid / void rift / rippled water) and drives its precipitation (storm rain, swaying snow, rising embers)
- **Multiplayer for up to 8 players** — three modes over WebRTC data channels: **CO-OP** (endless shared horde), **SURVIVAL** (endless monster waves, arcade respawn, game over when the whole team is down) and **DEATHMATCH** (players vs players, first to 15 frags wins; a kill never ends the game — the dead player respawns at a random safe spot). Quick match with a short room code (public broker pairs players, gameplay stays P2P), a **PUBLIC ROOMS** browser listing every open room on the internet (MQTT directory), or manual copy-paste codes for zero-internet LAN. The host sanity-checks every client message (rate limit, position plausibility + walkability, fire-rate caps, shape checks), clients get a clear **HOST DISCONNECTED** screen when the room dies, holding **Tab** shows the scoreboard, and the deathmatch victory screen doubles as a **next-round mode vote** (keys 1-3 or tap; majority starts the new round). See [Multiplayer](#multiplayer)
- **Android app** — Capacitor shell around the web build; debug APK built by CI; hardware/gesture Back closes menus first, pauses the run, returns from end screens to the main menu, and only exits the app from the main menu
- **Single-file web build** — `dist/index.html` is fully self-contained and runs straight from disk (`file://`), no server needed

## 🛠 Building

### Requirements

- Node.js 18+ (22 in CI)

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
   the code can join.
3. A public PeerJS broker only pairs the players (signalling); all gameplay
   traffic then flows directly peer-to-peer. STUN is on by default; for
   symmetric/CGNAT networks supply your own TURN relay via the custom ICE
   list (`window.__DOOMCRAFT_ICE__`, `localStorage['doomcraft:ice']` or
   `?ice=<JSON array>`; see `getIceServers` in `web/src/net.ts`).

**Public room list:**

**MULTIPLAYER → PUBLIC ROOMS** shows every room currently open on the
internet, with mode, player count and a JOIN button. Discovery rides on
public MQTT brokers (EMQX / HiveMQ / Mosquitto, tried in order): a host
publishes a retained heartbeat to `doomcraft/v1/rooms/<CODE>` every 3 s,
browsers subscribe to the wildcard topic and get the live list. Listings
whose heartbeat goes stale (>12 s) drop off automatically, so a crashed
host vanishes without cleanup. The directory is best effort — join-by-code
and invite links keep working when no broker is reachable; the broker list
can be overridden with `?rooms=<url>` or `localStorage['doomcraft:rooms']`.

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
  3D rigs with their own health bar; the HUD lists everyone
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

Touch controls use `env(safe-area-inset-*)` so the FIRE / JUMP / WPN / MENU /
NVA buttons stay clear of the notch and home indicator, and the viewport uses
`viewport-fit=cover` for full-bleed rendering.

Install on a phone with `adb install app-debug.apk` or by copying the APK and
opening it (allow install-from-unknown-sources). The app is fully offline —
textures, sprites, weapon viewmodels and sounds are all generated in code.

## 🕹 Controls

| Key | Action |
|-----|--------|
| **W / S / ↑ / ↓** | Move forward / backward |
| **A / D** | Strafe left / right |
| **← / →** | Turn left / right |
| **Mouse** | Look around |
| **Ctrl / Left Click** | Shoot (hold for automatic weapons) |
| **Space** | Jump — hop low masses |
| **Shift** | Sprint |
| **1–7** | Select weapon (fist → BFG) |
| **F** | Fullscreen on / off (also a menu button) |
| **X** | Nova blast (after collecting 5 diamonds) |
| **Tab** | Hold: multiplayer scoreboard |
| **P / Esc** | In-game menu while playing (resume, settings, end game → menu); on the main menu these keys do nothing |
| **Enter / R** | End screens: retry / respawn / play again (click or tap elsewhere does the same) |
| **M / Esc** | End screens: explicit **MAIN MENU** button (also clickable / tappable) |

Default keys can be rebound in **SETTINGS** (Space jumps and Ctrl/click fires by default; a legacy saved binding is migrated automatically). On phones: left thumb virtual stick to move, right side drag to look, and **FIRE / JUMP / WPN / MENU / NVA** touch buttons on the HUD; rotating to landscape also enters fullscreen automatically. The in-game menu (MENU button, `P`, gamepad Start) pauses the run and offers RESUME, SETTINGS and **END GAME — MAIN MENU**. On death, victory or game-over screens the **MAIN MENU** button exits immediately; Escape or `M` works too, and in deathmatch victory keys `1`–`3` or taps cast the next-round mode vote. Settings (sensitivity, invert-Y, FOV, quality presets, keybinds) apply to the current game immediately. The whole UI is localized: the **EN / PL switch lives only in the main menu** and relabels the menu, HUD and messages; the canvas HUD folds Polish diacritics to keep the pixel font.

## 📁 Project Structure

```
web/               # The game (TypeScript + Vite) + Capacitor Android app
├── src/
│   ├── types.ts       # constants, weapon/critter stats, render resolution
│   ├── textures.ts    # procedural 64×64 texture atlas + 13 species palettes
│   ├── models3d.ts    # procedural low-poly 3D rigs: critters, marine, pickups, projectiles, weapon viewmodels
│   ├── map.ts         # 64×64 world generator, terrain heightfield, blobs, lava, spawn tables
│   ├── scene3d.ts     # world renderer: walls, sky, terrain, vegetation, sprites, camera smoothing
│   ├── renderer.ts    # 2D HUD overlay: pixel font, compact HUD icons, weapon viewmodel, minimap
│   ├── entities.ts    # enemy/critter AI, projectiles, pickups, crowd separation
│   ├── combat.ts      # shooting, hitscan/projectiles, explosions, PvP damage
│   ├── story.ts       # campaign chapters, goals, loadouts, checkpoints, ending
│   ├── progress.ts    # gamification: XP curve, levels, ranks, achievements
│   ├── settings.ts    # persisted settings + rebindable keys
│   ├── i18n.ts        # EN/PL dictionary + language persistence
│   ├── mp.ts          # multiplayer: queue, snapshots, host/client handlers
│   ├── directors.ts   # horde/pickup directors, elite + loot rules
│   ├── screens.ts     # end screens + MAIN MENU button, message feed, roster, scoreboard
│   ├── game.ts        # game loop, world state, directors, damage bookkeeping
│   ├── net.ts         # WebRTC data-channel transport
│   ├── player.ts      # player state
│   ├── sound.ts       # procedural WebAudio SFX
│   ├── touch.ts       # mobile controls
│   └── main.ts        # canvas wiring, menus, language switch, pause/settings, Android back
├── scripts/           # E2E tests (mp/dm/survival/mobile/smoke/longrun), unit runner
├── android/           # Capacitor Android project
├── screenshot.ts      # Puppeteer screenshot generator
└── screenshots/       # README screenshots
.github/workflows/   # CI: web build, APK, release, GitHub Pages deploy
```

## 🔧 Architecture

### World renderer
The map is drawn as a pixel-art world (`web/src/scene3d.ts`):
1. **Walls** — one merged static mesh per wall type with only exposed faces, continuous world-space UVs and chamfered tops with mitered corners; per-cell brightness lives in vertex colours, with PBR materials (metal/grate get metallic sheen, stone/wood stay rough)
2. **Lighting** — the sky canvas is baked into a PMREM environment map (`scene.environment`), so every PBR surface picks up sky-blue ambient; warm directional sun + hemisphere fill on top, with soft PCF sun shadows baked once for the static level
3. **Sky** — equirectangular canvas gradient (sun + horizon haze) on a back-side sphere, plus two scrolling cloud-band cylinders; the clouds are three-octave value noise with soft puff edges (no hard quantised blocks); day/night and storm grading run per-frame
4. **Floor & terrain** — a single baked 2048² terrain texture (grass tints, dirt/gravel/moss patches, wall-contact AO, two-octave grain pass, per-cell 90° rotation so the lawn never reads as one repeating stamp) draped over a per-cell displaced heightfield; bilinear height sampling keeps hills continuous and the camera height is exponentially damped over bumps; ground lava pools use the same terrain-displaced surface
5. **Vegetation & scenery** — instanced low-poly flora (cylinder trunks, icosahedron broadleaf crowns, cone pines, squashed bushes, dodecahedron rocks, flower tufts) plus matching boulders, mounds, logs and brambles for the shape-collision blobs; all flat-shaded with per-instance colour jitter and terrain-following placement
6. **3D characters & props** — pooled low-poly rigs for critters and remote players (one merged vertex-colored body mesh + two swinging leg meshes, per-instance tint for hit flashes / telegraphs), 3D pickups and projectiles, per-entity HP bars, ground shadows and terrain height; particles render in one point batch
7. Lava pools are unlit emissive surfaces that pulse alongside flickering point lights; the muzzle flash adds a brief point light
8. **HD pass** — the world layer renders at 2× the HUD resolution with MSAA, ACES filmic tone mapping and soft PCF sun shadows; wall/floor textures keep their pixel-art nearest sampling with nearest-mipmap minification so distant detail stops shimmering without blurring

### Retro pipeline
The game stacks a WebGL canvas under a transparent 2D HUD canvas, both CSS-upscaled with `image-rendering: pixelated`. The HUD uses a 512×384 design grid (pixel font, compact icon plates), while the world — including the first-person weapon viewmodel, drawn in a separate overlay scene after the depth-cleared world pass — renders at twice that resolution for a crisp scene inside the same retro frame. On phones the internal resolution follows the device aspect ratio (`setRenderAspect` + `relayout`), so nothing is stretched or letterboxed, and the HUD switches to its compact phone scale.

### Procedural Textures
All textures are generated mathematically in code on a 64×64 logical grid (256px texture, shape primitives instead of stacked blocks):
- **Walls**: stone noise, brick patterns, riveted metal, planks, cobble, animated lava
- **Critters**: 13 chunky animals (bunny, kitty, puppy, chick, piglet, hamster, panda, koala, penguin, fennec, owl, frog, red panda) built as low-poly 3D rigs from the same species palettes, with layered faces (sclera/pupil/catchlight eyes, brow ridges, cheek ruffs), two-segment legs with talons/claws per species, per-species marks (tabby stripes + whiskers, puppy tongue, chick tuft, hamster saddle, penguin patches, owl speckles, frog throat pouch, red panda mask + ear tufts), swinging-leg walk cycles and species-colored fluff for the death pop
- **Weapons**: seven low-poly 3D first-person viewmodels (fist, pistol, shotgun, chaingun, rocket launcher, plasma, BFG) with muzzle flashes
- **Pickups**: heart, chestplate, ammo crates (bullets/shells/belts/rockets/cells/BFG), guns, coin, pink crystal, blue diamond; projectiles: rocket, plasma ball

### Enemy AI
- **Detection**: raycast check from enemy to player; a spotting critter wakes the neighbourhood (alarm propagation)
- **State machine**: IDLE → WALKING → ATTACKING → DYING → DEAD
- **Movement**: steering toward the player with wall sidestep; idle drift converges on the player's neighbourhood and unstick-hops when wedged
- **Types**: 13 species with unique HP, damage, speed, range; a time-gated **elite** variant (4x HP, 1.6x damage, 1.7x size) drops loot on death

### Continuous spawning
No fixed monster/pickup counts — two directors run on game time:
- **Horde** (SP + co-op): spawn interval shrinks from 4.5 s to 0.8 s, the
  concurrent cap grows from 18 with time and player count (up to 60 slots),
  burst size grows every minute; spawns land far from players, out of sight
- **Pickups** (all modes): taken slots rest 6 s then refill, active cap grows
  over time, interval tightens from 6.5 s to 2 s

## 📝 License

Public Domain — do whatever you want.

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
