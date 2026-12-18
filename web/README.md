# Doomcraft — Web Edition

Retro pixel-art FPS built with **TypeScript + Vite**, deployed as a single
self-contained `dist/index.html` to GitHub Pages.

## Features

- **64×64 open world** — brick fortress, lava fields, hedge-maze forest,
  industrial yard and a central plaza, connected by open fields and a ring
  corridor; deterministic generation with a flood-fill connectivity guarantee
- **Rolling terrain & organic scenery** — smoothly interpolated heightfield
  hills away from walls, with damped camera height over bumps; instanced
  low-poly trees, pines, bushes, rocks and flowers plus boulders, mounds, logs
  and brambles collided by shape; **Space hops** low masses
- **Pixel-art world rendering** — PBR surfaces, PMREM environment map, soft PCF
  sun shadows (baked once), fog, ACES tone mapping, day/night cycle, rain
  storms, animated ground lava pools, MSAA world layer at 2× the HUD resolution
- **13 cute critters** (bunny, kitty, puppy, chick, piglet, hamster, panda,
  koala, penguin, fennec, owl, frog, red panda) with sight/alarm propagation;
  **continuous spawn director** — endless horde + endless pickup flow, pace
  ramps with game time; kills pop into blood + fluff; occasional giant
  **elite** critters (4x HP, drop loot)
- **5-chapter story campaign** with named bosses, reach/survive/kill/boss
  goals, radio dialogue, checkpoints, chapter loadouts, persisted progress and
  an ending with an explicit MAIN MENU button
- **7 weapons** with **per-weapon ammo** (bullets/shells/belts/rockets/cells/
  BFG cores), procedural low-poly **3D first-person viewmodels** with recoil
  and muzzle flashes, 3D projectiles with splash, 3D pickups, procedural audio
- **Compact pixel HUD** — HP, armor, ammo, icon counters for coins/diamonds,
  nova readiness, kills, wave/story plates and minimap; no FPS readout;
  desktop and phone layouts stay clear of the touch controls
- **Multiplayer up to 8 players** over WebRTC (room code via public PeerJS
  broker, or manual copy-paste codes for zero-internet LAN):
  - **CO-OP** — shared endless horde run
  - **SURVIVAL** — endless co-op waves; arcade respawn; game over when the
    whole team is down
  - **DEATHMATCH** — players vs players; frags scoreboard; first to 15 wins;
    deaths respawn you at a random safe spot instead of ending the game
- **Menu & settings** — forest-wood pixel-art menu, difficulty picker, best
  records, rebindable keys, sensitivity/FOV/quality, gamepad and touch
  controls; the **EN/PL language switch lives only in the main menu**
- **Android** — Capacitor shell with context-aware hardware Back (closes
  menus first, pauses/resumes, leaves end screens to the menu, exits only on
  the main menu)
- **iOS** — Capacitor shell (WKWebView); touch controls respect safe-area
  insets; the manual **iOS** workflow builds an unsigned Simulator `.app` on a
  macOS runner (sign in Xcode for a device)
- 100% procedural — textures, sprites, weapon viewmodels and sound are
  generated in code

## Controls

| Input | Action |
|-------|--------|
| WASD / ↑↓ | Move / strafe |
| ← / → | Turn left / right |
| Mouse (after click) | Look |
| Left Click / Ctrl | Shoot |
| Space | Jump (hop low masses) |
| Shift | Sprint |
| 1–7 | Weapons |
| X | Nova blast (5 diamonds) |
| F | Fullscreen on/off |
| Tab | Hold: multiplayer scoreboard |
| P / Esc | In-game menu while playing; on main menu: ignored |
| Enter / R | End screens: retry / respawn / play again |
| M / Esc | End screens: MAIN MENU (also clickable/tappable button) |

On phones: left virtual stick, right drag-look, plus FIRE / JUMP / WPN / MENU /
NVA touch buttons. The in-game menu (MENU, `P`, gamepad Start) pauses the run
and offers RESUME, SETTINGS and END GAME — MAIN MENU. On end screens the
explicit MAIN MENU button, `M` or `Esc` returns to the main menu.

## Run Locally

```bash
cd web
npm install
npm run dev        # http://localhost:5173
npm run build      # single-file dist/index.html
```

The build inlines the bundle, so `dist/index.html` also works from `file://`.

## Tests

Always build before E2E suites (they read `dist/index.html`):

```bash
npm run test:unit               # pure-module invariants in Node (esbuild bundle)
node scripts/smoke.mjs          # visual smoke + menu/HUD/control checks
node scripts/mp-test.mjs        # co-op sync E2E (WebRTC)
node scripts/dm-test.mjs        # deathmatch E2E (PvP, frags, respawn, winner)
node scripts/survival-test.mjs  # wave loop E2E
node scripts/mobile-test.mjs    # phone emulation: aspect + touch + HUD layout
```

## Architecture

```
web/
├── src/
│   ├── main.ts        # entry, menus, language switch, input wiring, Android back
│   ├── game.ts        # game loop, combat, modes, MP host/client, end screens
│   ├── types.ts       # constants, stats, render resolution
│   ├── map.ts         # 64x64 world gen, terrain heightfield, blobs, lava, spawns
│   ├── player.ts      # movement physics, collision, jump
│   ├── entities.ts    # enemies, projectiles, pickups, particles
│   ├── combat.ts      # shooting, hitscan/projectiles, explosions, PvP
│   ├── story.ts       # campaign chapters, goals, loadouts, checkpoints, ending
│   ├── directors.ts   # horde/pickup directors, elite + loot rules
│   ├── scene3d.ts     # world renderer: walls, sky, terrain, vegetation, sprites
│   ├── textures.ts    # procedural texture atlas + species palettes
│   ├── models3d.ts    # procedural low-poly 3D rigs + weapon viewmodels
│   ├── renderer.ts    # 2D HUD overlay: pixel font, icons, weapon, minimap
│   ├── screens.ts     # end screens, message feed, roster, scoreboard
│   ├── settings.ts    # persisted settings + keybinds
│   ├── i18n.ts        # EN/PL dictionary + language persistence
│   ├── mp.ts          # multiplayer snapshot and event handlers
│   ├── net.ts         # WebRTC data-channel transport (manual + room modes)
│   ├── sound.ts       # Web Audio API procedural sounds
│   └── touch.ts       # mobile touch controls
├── scripts/           # E2E tests (smoke/mp/dm/survival/mobile/...), unit runner
├── test/unit.ts       # zero-dependency unit checks
├── screenshot.ts      # README screenshot generator
└── index.html         # page shell + menu/menu theme
```

## License

MIT
