# Doomcraft — Web Edition

Real-time 3D FPS built with **TypeScript + Three.js** (Vite), deployed as a
single self-contained `dist/index.html` to GitHub Pages.

## Features

- **64×64 open world** — brick fortress, lava fields, hedge-maze forest,
  industrial yard and a central plaza, connected by open fields and a ring
  corridor; deterministic generation with a flood-fill connectivity guarantee
- **Organic vegetation** — instanced low-poly 3D trees, pines, bushes, rocks
  and flowers (flat-shaded, solid trunks, connectivity-checked)
- **Realistic world rendering** — PBR materials, PMREM sky environment map,
  soft PCF sun shadows (baked once), fog, ACES tone mapping, MSAA at 1024×768
  under a chunky 512×384 pixel HUD
- **10 cute critters** (bunny, kitty, puppy, chick, piglet, hamster, panda,
  koala, penguin, fennec, owl, frog, red panda) with sight/alarm propagation;
  **continuous spawn director** — endless horde + endless pickup flow, pace
  ramps with game time; kills pop into blood + fluff; occasional giant
  **elite** critters (4x HP, drop loot)
- **7 weapons** with **per-weapon ammo** (bullets/shells/belts/rockets/cells/
  BFG cores), projectiles with splash, pickups, procedural audio
- **Multiplayer up to 8 players** over WebRTC (room code via public PeerJS
  broker, or manual copy-paste codes for zero-internet LAN):
  - **CO-OP** — clear the level together
  - **SURVIVAL** — endless co-op waves; arcade respawn; game over when the
    whole team is down
  - **DEATHMATCH** — players vs players; frags scoreboard; first to 15 wins;
    deaths respawn you at a random safe spot instead of ending the game
- **Touch controls** — virtual joystick, drag-look, FIRE/WPN/PAUSE buttons
- 100% procedural — textures, sprites and sound are generated in code

## Controls

| Input | Action |
|-------|--------|
| WASD / arrows | Move / turn |
| Mouse (after click) | Look |
| Click / Space | Shoot |
| 1–7 | Weapons |
| Shift | Sprint |
| F | Fullscreen on/off |
| Tab | Hold: multiplayer scoreboard |
| P / Esc | Pause |
| R | Restart / respawn / new round |

## Run Locally

```bash
cd web
npm install
npm run dev        # http://localhost:5173
npm run build      # single-file dist/index.html
```

The build inlines the bundle, so `dist/index.html` also works from `file://`.

## Tests (headless Chrome + real WebRTC)

```bash
npm run build
node scripts/mp-test.mjs        # co-op sync E2E
node scripts/dm-test.mjs        # deathmatch E2E (PvP, frags, respawn, winner)
node scripts/survival-test.mjs  # wave loop E2E
node scripts/smoke.mjs          # visual smoke screenshots
```

## Architecture

```
web/
├── src/
│   ├── main.ts        # entry, menus, mode picker, input wiring
│   ├── game.ts        # game loop, combat, modes, MP host/client
│   ├── types.ts       # constants, atlas layout, mode/limit definitions
│   ├── map.ts         # 64x64 world generation, props, spawns, validation
│   ├── player.ts      # movement physics, collision
│   ├── entities.ts    # enemies, projectiles, pickups, particles
│   ├── scene3d.ts     # three.js world: PBR walls, sky, floor, vegetation
│   ├── textures.ts    # procedural texture atlas
│   ├── renderer.ts    # 2D HUD overlay: pixel font, weapon, minimap
│   ├── net.ts         # WebRTC data-channel transport (manual + room modes)
│   ├── sound.ts       # Web Audio API procedural sounds
│   └── touch.ts       # mobile touch controls
├── scripts/           # E2E tests (mp/dm/survival), smoke
├── screenshot.ts      # README screenshot generator
└── index.html         # page shell + menus
```

## License

MIT