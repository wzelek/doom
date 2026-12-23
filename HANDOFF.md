# Doomcraft — agent handoff

Last updated: 2026-12-22 (AAA model pass + obstacle impact FX + 7-chapter
campaign + gamification layer + iOS wrapper removed).
Session summary: iOS Capacitor layer deleted on user request; models3d
detail uplift across critters/marine/viewmodels/pickups/projectiles;
rayHit-based material impact FX for every shot that dies on geometry
(plus MP relays); campaign grown to 7 chapters / 5 bosses with new
Briar Court + Slag Heart arcs; progress.ts gamification (XP/levels/
ranks/14 achievements, HUD bar, menu line, persistence); README
screenshots regenerated; suites green.

This document is a starting point for another agent continuing development.
Read it before touching the code.

---

## 1. What this is

One project in this repo:

- **`web/`** — "Doomcraft", a 3D FPS in TypeScript (Three.js + WebRTC
  multiplayer), built to a **single self-contained `dist/index.html`** and
  deployed to GitHub Pages (<https://wzelek.github.io/doom/>). The same build
  ships as an Android app via Capacitor (`web/android/`, APK built by CI).
- The former native C++/SDL2 build (`src/`, `include/`, `CMakeLists.txt`,
  native CI jobs) was **deleted on purpose** — the user only wants JS + the
  Android port. Do not resurrect it; Releases now carry only `doom-web.zip`
  and `doom-android.apk`.

User communicates in short Polish messages and expects autonomous completion:
implement → verify → commit → push to `main` (that auto-deploys Pages) without
check-ins.

## 2. Build, run, test

```bash
cd web
npm ci                  # once
npm run build           # tsc && vite build && inline → dist/index.html
npm run dev             # vite dev server (not used for verification)
```

E2E suites (all need a fresh `npm run build` first; headless Chromium via
puppeteer, each spins its own HTTP server):

```bash
node scripts/mp-test.mjs         # port 8933 — co-op MP: sync, pickups, director  (~40 s)
node scripts/dm-test.mjs         # port 8934 — deathmatch: frags, respawn, win
node scripts/survival-test.mjs   # port 8935 — waves, wave sync
node scripts/mobile-test.mjs     # port 8935 (same as survival — run serially) —
                                 #   phone emulation: portrait/landscape, touch
node scripts/smoke.mjs /tmp/out  # port 8940 — single-player smoke + biome screenshots
npx tsc --noEmit                 # typecheck (also runs inside npm run build)
```

Screenshots for READMEs:

```bash
npx esbuild screenshot.ts --bundle --platform=node --format=esm \
  --external:puppeteer --outfile=screenshot.bundle.mjs
node screenshot.bundle.mjs && rm screenshot.bundle.mjs
# → web/screenshots/*.png (regenerate whenever visuals change)
```

Unit tests cover the pure modules without a browser:

```bash
npm run test:unit                # test/unit.ts bundled by esbuild, runs in Node
```

Puppeteer E2E suites (`smoke`, `mp`, `dm`, `survival`, `mobile`, `stress`,
`longrun`). CI (`.github/workflows/build.yml`) runs per push: job `test`
(typecheck + unit + build), then job `e2e` (build; mp/dm/survival/mobile
suites with up to 3 attempts each; smoke likewise). `stress` (8 contexts)
and `longrun` (10-minute soak) stay manual — too heavy for a shared
runner. Workflows: `build.yml` (typecheck, web zip, debug APK, release),
`pages.yml` (deploy on push to `main`), `android.yml` (manual APK).

## 3. Architecture (web/)

| File | ~LOC | Role |
|---|---|---|
| `src/game.ts` | 2150 | **The god object.** Game loop, SP logic, MP host/client glue, spawn + pickup directors, waves, death/victory screens, progress banking, FX delegates. |
| `src/scene3d.ts` | 1800 | Three.js layer: PBR walls/floor/props, PMREM env, baked shadows, instanced vegetation, 3D enemy/pickup/projectile pools, tracer/ring FX pools, day/night + weather. |
| `src/models3d.ts` | 1060 | Procedural low-poly rigs: 13 critters + marine (merged vertex-colored bodies), 7 viewmodel weapons, pickups, projectiles. |
| `src/textures.ts` | 990 | All procedural pixel art: critter sprites, walls/floor/sky, pickup/projectile tiles. |
| `src/map.ts` | 950 | 64×64 open-world generator (fortress/lava/forest/industrial/plaza + ring corridor), `PROP_SOLID`/`solidAt()`, `bodyFree()` shape collision, `rayHit()` bullet rays, `sightFree()` geometric LOS, terrain heightfield, spawn tables, flood-fill `validateWorld()`. |
| `src/mp.ts` | 630 | MP module: message drain, snapshot send/apply, host/client handlers, welcome, remote glide, host validation (rate limit, plausibility window, walkability). |
| `src/main.ts` | 730 | Menu/mode picker (`?mode=dm\|survival` URL params), input, `applyAspect`, DOM overlays. |
| `src/renderer.ts` | 550 | 2D HUD canvas (minimap, bars, hit-direction indicator, kill text) + `relayout()`. |
| `src/story.ts` | 550 | 7-chapter campaign state machine: goals (survive/kill/reach/boss), 5 bosses, checkpoints, loadouts. |
| `src/sound.ts` | 440 | WebAudio SFX: positional one-shots, ambient mix buses, adaptive music scheduler. |
| `src/i18n.ts` | 350 | PL/EN dictionary + `t(key)`; canvas strings fold diacritics via the pixel font. |
| `src/screens.ts` | 330 | Death/victory/game-over screen drawing. |
| `src/net.ts` | 330 | WebRTC wrapper (PeerJS broker for room codes, manual copy-paste fallback). |
| `src/rooms.ts` | 300 | Public room directory: hand-rolled minimal MQTT 3.1.1 client over WebSocket (QoS 0 + retained), heartbeat/stale-filter, broker override. Codec is pure + unit-tested. |
| `src/themes.ts` | 300 | Nine map identities: palette/sky/veg/hazard(+kind)/grade/tex-weathering + layout seeds (scatter, props, organic, pillars, pools, landmarks, terrain amp). Pure data + `?theme=` boot; map.ts reads it at generation time. |
| `src/entities.ts` | 320 | `Enemy` (critter AI: sight/alarm, drift-toward-player idle, unstick fan), `RemotePlayer` glue, `Projectile`, `Pickup`, `Particle`. |
| `src/types.ts` | 280 | Constants: `MAP_W/H=64`, `MAX_ENEMIES=60`, weapons/damage, critter stats, `TRACER_COLORS`, `RENDER_W/H` + `setRenderAspect()`. |
| `src/combat.ts` | 260 | Hitscan/projectile combat: `hitscanFrom`, `fireWeapon`, `explodeRocket`, `applyEnemyDamage`, blast shove. |
| `src/progress.ts` | 220 | Gamification: XP curve, levels, ranks, 14 achievements, sanitized persistence. Pure module. |
| `src/player.ts` | 190 | Player state, hop physics, hit feedback fields (`hitDir`/`hitPvp`). |
| `src/settings.ts`, `touch.ts`, `gamepad.ts`, `directors.ts`, `screens` | — | Settings + keybinds, touch controls, gamepad mapping, horde/pickup directors. |

### Game modes (`mpMode`, set by host, propagated in `welcome`)

- `MODE_COOP=0` — endless horde co-op; run ends only on team wipe.
- `MODE_SURVIVAL=1` — wave attacks (`spawnWave`, `wv` in snapshots).
- `MODE_DM=2` — PvP, `FRAG_LIMIT=15`, auto-respawn 2.5 s at
  `pickRespawnPoint()`; no monsters.

### Continuous spawning (no fixed counts)

- **Horde director** (SP + co-op): `updateSpawnDirector` /
  `spawnInterval()` = `max(0.8, 4.5 − gameTime·0.035)` /
  `hordeCap()` = `min(60, 18 + 3·(players−1) + gameTime/30)` /
  `hordeType()`. Bursts `2 + gameTime/75`. Spawns must be ≥12 cells from
  players and out of sight (`pickSpawnPoints`).
- **Pickup director** (all modes): `updatePickupDirector` /
  `pickupInterval()` = `max(2.0, 6.5 − gameTime·0.02)`, cap
  `14 + gameTime/30`; taken slots rest 6 s (`pkCooldown[i]`) before refill.
- **Survival** keeps waves; **DM** has neither director.

### MP sync model (host-authoritative, 20 Hz)

Snapshot `{t:'snap', ps, es, pr, wv, pk}`:
- `ps` rows `[id,x,y,ang,hp,alive,name,frags,jumpZ]` (includes deaths for DM),
- `es` rows `[slot,x,y,state,hp,type,elite]` — sparse: only live slots,
  absent slots read as dead (the old all-60-rows format was ~3x the bytes),
- `pr` projectile rows, `wv` wave number,
- `pk` rows `[index, type]` = active pickups **and their rolled type**
  (clients previously applied the table type instead of the host's roll — bug
  fixed, keep this).
Client guards: `pkPending` (locally taken stays hidden until host confirms via
`{t:'pkup', i}`), enemy position lerp via `enTgtX/Y`.
Other messages: `welcome` (seat + mode + difficulty), `pos`, `shot` (+`shotfx`
relay with x/y/a for tracers/impacts), `proj`, `boom`, `dmg`, `phit`,
`pickup`, `pkup`, `dead`, `respawn`, `newgame`, `reset` (carries the voted
mode), `vote`, `nova`/`novafx`, `dmkill`, `dmwin`, `gameover`, `full`,
`victory`, `left` — see `mpClientHandle`.

### Map identities and world regeneration

`regenerateWorld(id)` rebuilds the topology in place (WALL_MAP / PROPS /
PROP_SOLID / LAVA_POOLS / BLOBS keep their references; rows are pushed into
the same array — clearing BEFORE buildWorld, because buildBlobIndex indexes
into BLOBS while it runs), then `game.setTheme` reloads the grid facade,
regenerates the weathered texture canvases and rebuilds World3D on the
*same canvas element* (dispose() does not lose the context; swapping the
canvas element orphans the captured mouse/pointer-lock refs in main.ts).
Per-theme layout knobs (seeds, scatter target, pool set,
landmark count, terrain amplitude) make every identity a genuinely different
map; briar keeps the shipped seeds so its world stays byte-identical and the
suites keep their reference look. Beyond layout each identity carries a
`tex` weathering block (snowCap/cracks/strata/moss/wet/grain painted over
the generated wall+floor canvases by textures.ts, plus `floor`: a hue push
of the grass canvas toward theme.ground — material tints can only darken a
hue, so desert sand over a green canvas needs the remap), a hazard `kind` that
picks the pool surface canvas (lava/ice/tar/acid/rift/water) and a precip
mode (rain/snow/embers/none) — the pool decals and the particle cloud are
rebuilt per theme in scene3d.

Connectivity is defended in layers: per-writer guards (scatter cut-vertex
check, trunk ring rule, organic footprint tolerance, landmark snapshot +
reach compare), then `repairReachability` as a final net — BFS with
validateWorld's own solid test (g + PROP_SOLID); any spawn left unreachable
gets a straight carve toward the start (trunks first, then non-door walls).
Without the net, tropical's seeded organic scatter once sealed the bunker
gate pocket and unit tests caught it; keep both layers.

### Public room directory (MQTT, `src/rooms.ts`)

Discovery for the PUBLIC ROOMS list: the PeerJS cloud broker only pairs two
peers by id and has no listing API, and the game has no backend, so hosts
publish a retained heartbeat `{m,p,t}` to `doomcraft/v1/rooms/<CODE>` every
3 s while a room is open; list clients subscribe to `doomcraft/v1/rooms/+`
and receive all retained rooms on subscribe. Clean leave publishes an empty
retained payload (delete); a crashed host vanishes via the stale filter
(>12 s old heartbeats dropped). Brokers: EMQX → HiveMQ → Mosquitto public
WS endpoints, two attempts per broker and two passes before giving up —
public brokers flap (the same CONNECT packet can be accepted or refused a
second apart, observed live), hence the retry policy. Override with
`?rooms=<url>` / `localStorage['doomcraft:rooms']` (same pattern as the ICE
override). The directory is best effort: join-by-code / invite links never
depend on it.

## 4. Current feature state (all implemented, tested, deployed)

- 64×64 multi-biome map with solid props, connectivity validation.
- 3 MP modes, up to 8 players, quick-match room codes (PeerJS broker),
  public room list (MQTT directory), per-player avatar hues + nametags
  above remote players, hold-to-fire on mouse (touch/gamepad had it).
- 9 map identities (layout + palette + grade + tex weathering per theme), per-chapter world
  themes, MP map picker propagated via `welcome`.
- 13 cute critter species (incl. owl/frog/red panda) that pop into blood +
  species-colored fluff on death; time-gated **elite** variant (4x HP, 1.7x
  size, drops loot) — type + elite flag ride in snapshot `es` rows.
- Continuous escalating spawn directors for monsters AND pickups.
- Idle monsters always converge on the player (drift + unstick hop — no more
  "standing doing nothing").
- Long-range hitscan rebalanced for the 64×64 world (pistol 36, chaingun 32,
  shotgun 14, BFG 48 cells; projectile lifetimes raised).
- PBR/PMREM graphics, baked soft shadows, fog, instanced vegetation
  (pmndrs threejs-journey look).
- **Animation & atmosphere pass**: wind sway on instanced foliage (vertex
  shader, per-instance phase via `instanceMatrix`, shared `uWindTime`);
  critter body language (stride bob + waddle roll + lean, idle breathing,
  backward death topple); weapon action parts (pistol slide racks, shotgun
  forend pumps, chaingun barrel cluster spins, glow pulses), switch dip and
  eased sprint tilt, bigger additive muzzle flash; night sky gets a star dome
  + drifting fireflies (both faded by weather). Death-state fix: `takeDamage`
  used to zero `deathTimer`, collapsing ENTITY_DYING to one frame so no death
  animation ever played (host + MP client now use the species' dying
  duration); hitscan/splash skip DYING corpses so ammo isn't wasted on them.
- Phone fullscreen aspect fix (stage fills viewport, internal resolution
  follows device aspect — no 4:3 letterbox, no stretch).
- **Browser fullscreen mode**: `#btn-fs` menu button + `F` key (phones
  auto-enter on game start); `fullscreenchange` re-runs `applyAspect`.
- Tree-trunk collision hugs the visible bark (`map.bodyFree`: walls by cell,
  trunks by a `TRUNK_R=0.2` circle around the cell centre) — no more getting
  stuck on invisible air around thin trunks. Solid trunks also keep a
  wall-free Chebyshev-1 ring at placement: a trunk touching a hedge/crate
  (even diagonally) used to pinch the corridor to ~0.3 — visible to the eye
  but too narrow for the body; `validateWorld` now asserts the invariant.
- MP robustness: per-peer message rate limit (45/s), position plausibility
  (sprint + latency window, stamp advances only on accept — no lockout),
  wall-clip rejection on claimed positions (token-radius `bodyFree` at the
  claimed foot height; joiner seats are walkability-guarded), fire-rate caps,
  shape/bounds checks on every client message; clients get a **HOST
  DISCONNECTED** countdown screen instead of a frozen game; `Tab` holds a
  full-screen scoreboard.
- **Hit feedback**: directional damage indicator around the crosshair — red
  triangle for critters, orange diamond for other players (PvP tell).
- Menu cleaned of Three.js/procedural-marketing text.
- **Collectibles & special weapon**: coins flow as pickups (HUD counter);
  pink **crystals** grant full heal + 20 s invulnerability (`damagePlayer`
  no-ops while the timer runs; banner + pink border glow); every 5 blue
  **diamonds** earns a **nova blast** charge — kills everything within 10 m
  (enemies + DM players; host-authoritative via `nova`/`novafx` messages),
  fired with the X key or the NVA touch button in the right corner (visible
  only while a charge is held). Crystals are excluded from the DM pickup
  pool: invulnerability would break the frag race. Collectibles pop a
  sparkle burst in their color; the richest coin run ever persists in
  `localStorage` and shows on the menu best line.
- **Auto-fullscreen on rotation**: touch devices request fullscreen +
  `screen.orientation.lock('landscape')` when rotated to landscape.
- **Object physics**: crowd separation (`separateEnemies` — overlapping mob
  bodies push apart, wall-checked), directional hit knockback on enemies
  (elites resist, the killing blow skips the shove), pickup spawn pop.
  Atlas re-laid out for 14 pickup slots (coin/crystal/diamond had been
  overlapping the projectile tiles).

- **Settings panel**: `src/settings.ts` (localStorage `doomcraft:settings`,
  sanitized/clamped; unit-tested) drives mouse sensitivity + invert Y
  (`game.onMouseMove`), touch look multiplier, FOV (`World3D.setFov`) and
  quality presets (`World3D.applyQuality` — LOW drops the composer for a
  direct render + 1024 shadow map, MED 2048 + lighter bloom, HIGH 4096 full).
  Menu button opens `#view-settings` (in `inMpUi` so sliders don't start SP).
- **Gamepad + keybinds + pad sensitivity** (roadmap Faza 2): `src/gamepad.ts`
  maps the standard layout through a pure `mapGamepad` (unit-tested deadzone);
  Game polls it each `update` (edge-triggered Start pause / A confirm / LB-RB
  cycle / X nova, additive sticks, RT fire, LT sprint). `settings.keybinds`
  covers movement/turn/sprint/fire/nova/pause/restart/scoreboard; menu
  SETTINGS lists bindings, capture is a capture-phase keydown listener so it
  never leaks into gameplay; `setKeybind` swaps colliding actions (Escape
  rejected). `padSens` slider wired to `addLook`.
- **Story campaign**: `src/story.ts` holds 7 chapters (THE LAST WARDEN /
  ROOT ACCESS / THE FOUNDRY / THE BRIAR COURT / CALDERA RUN / SLAG HEART /
  MATKA) with intro/goal/outro phases, radio messages and 5 bosses
  (PROTOTYPE-9, BRIAR MAW, ASH TYRANT, SLAG COLOSSUS, MATKA — `Enemy.boss`:
  2.4x sprite scale, reduced knockback, wide HUD bar in `drawStoryHud`);
  goal kinds survive/kill/reach/boss, zone anchors resolved from validated
  `RESPAWN_POINTS` per district. `updateStory` runs after timers in SP
  `update`, kill hook lives in `applyEnemyDamage` (`storyOnEnemyKilled`,
  ignored in MP); death retries the current goal checkpoint via
  `retryChapter`, victory replays from chapter 1 (end-screen confirm action —
  the old R-reset is gone); progress persisted in
  `localStorage['doomcraft:story']`, menu `#btn-campaign` starts/resumes and
  `#campaign-line` shows the summary. Unit tests cover chapters/bosses,
  persistence fallback, walkable anchors and the full goal/checkpoint/boss
  flow against a fake game object.
- **Online MP (no LAN)**: room invite links (`?room=CODE` opens join view
  prefilled; `COPY INVITE LINK`), explicit STUN defaults + custom TURN/ICE
  list (`getIceServers` in `net.ts` from `__DOOMCRAFT_ICE__` /
  `localStorage['doomcraft:ice']` / `?ice=`), passed to both PeerJS and manual
  PCs. Manual mode stays host-candidates-only when no custom ICE is set.
  Still open from the roadmap: lobby backend, reconnect tokens, host migration.

## 5. Backlog — open items

Done items are removed on purpose (user request, 2026-12-22): the full
history lives in the git log — every commit message is a detailed
multi-paragraph summary. What is actually left:

### Gameplay depth
1. **Weapon mods / alternate fire** — the damage-tier half shipped as
   **weapon mastery** (per-weapon points → 3 damage tiers, +15% each,
   progress.ts + HUD badge + feed toast; unit-checked). Remaining depth
   ideas: mods, alternate fire modes, tuning the mastery economy with
   playtest data.
2. **Pickup weight tuning** — the table is now pure + exported
   (`rollPickupType` in game.ts; unit-checked: ids in range, DM never drops
   the crystal, SP crystal rare but reachable); actual rebalancing still
   wants playtest data before touching the weights.
3. **Leaderboard screen** — per-difficulty records now persist (`best.per`
   table + a difficulty tag on every menu best record); a dedicated records
   screen on top of that data is still open.

### Multiplayer
4. **Real host migration** — clients already get a clear HOST DISCONNECTED
   countdown; electing a new host and continuing the room is still open.
5. **Snapshot bandwidth** — `es` rows are sparse; remaining wins are
   delta-encoding unchanged hp/state fields and an adaptive snapshot rate.
6. **Online MP phase-1 remainder** — reconnect tokens, Cloudflare Worker/DO
   lobby + TURN credential scaffold; deployment needs credentials the repo
   does not carry.

### Performance / testing
7. **Real-device perf numbers** — dynamic resolution is only exercised
   headless; draw calls + fps on a real low-end phone are the missing
   measurement (also the gate for ever revisiting SSAO).

### Decisions — do not revisit
- **stress/longrun stay out of CI** — 8 swiftshader contexts and a
  10-minute soak are too heavy for a shared runner; run them manually
  before MP-heavy releases.
- **No iOS.** The Capacitor layer (`web/ios`, `@capacitor/ios`, ios.yml) was
  removed on purpose (2026-12-22); only Android ships as a native wrap. The
  safe-area / `viewport-fit=cover` CSS stays — it serves Android notch
  devices and mobile browsers too.
- **No C++/native build.** JS + Android only: no C++ files, no native CI
  jobs, no SDL references.
- **Look identity.** The chunky procedural pixel-art look is the shipped
  identity; the photoreal CC0 asset experiment was reverted at the user's
  request. Do not re-add embedded HDRI/PBR payloads without asking.
- **SSAO/GTAO declined** — bloom + baked shadows + IBL carry the look, and a
  depth-prepass SSAO costs multiple ms on integrated/swiftshader GPUs.
- **Visual regression declined for CI** — the RNG is unseeded, so pixel
  diffs flake; manual per-batch screenshot regen + eyeball is the working
  alternative (seed the RNG per pose first if CI diffs are ever wanted).

### Gotchas from finished work (kept alive)
- `textures.ts` `lp()` must fill the whole BxB real-pixel block — a
  single-pixel writer leaves 15/16 of every texture transparent (walls
  render black).
- The terrain height mask reads the build grid, not `solidAt` (WALL_MAP is
  assigned only after `buildWorld` returns).
- The blob broadphase index needs a wide margin (cells within `b.r + 1.2`),
  or a small blob near a cell corner goes unlisted and `bodyFree` misses it.
- Unit-test fake games lack the FX delegates — combat.ts calls them
  optional-chained (`g.tracerFx?.`…); keep new FX hooks optional too.
- Snapshot/pos cadence keeps the overshoot (`mpTimer += 0.05`), never
  resets to a flat interval (a flat reset drifted the rate to ~15 Hz).
- MP test walks follow a BFS path over walkable cells: the host now rejects
  wall-clipping positions, so a straight-line walk gets dropped packet by
  packet. Keep test walks on walkable ground.
- The host `pos` walkability check uses a token radius (0.1) at the claimed
  foot height, and joiner seats are walkability-guarded (`bodyFree` at seat
  time, fallback `pickRespawnPoint`) — a bad seat would freeze a remote
  forever because every packet gets rejected.
- Boss traits/enrage are **SP-only** (the story never runs in MP): snapshot
  `es` rows carry no boss/trait flags, so never render boss-only state from
  snapshot data.
- Weapon mastery credits only the **simulating side's own shots**
  (`byId/shooterId === g.myId`): in MP the host never learns a peer's
  lifetime table, so remote shots land at base damage — by design, not a
  sync bug.

## 6. Conventions & gotchas

- **Push to `main` = deploy.** Verify live with
  `curl -s https://wzelek.github.io/doom/ | grep <marker>` (the `gh` CLI is not
  authenticated). Note: minification mangles most markers — grep for numeric
  literals (e.g. `[4,36,`) or byte size (`wc -c` vs local `dist/index.html`).
- **`Map` is shadowed**: `src/game.ts` imports the grid facade `Map` from
  `./map.js` — the global `Map`/`Set` builtins are unusable there (use plain
  arrays). This caused a real build break before.
- **Build before every test run** — suites read `dist/index.html`, stale dist
  gives confusing failures (a failed `tsc` silently leaves old dist in place;
  check the build exit code).
- **Enemy pool = 60 slots** with an `inPlay` flag; snapshots iterate all of
  them. New spawn logic must reuse slots (`!inPlay || state === ENTITY_DEAD`).
- **`pkPending` + `pkCooldown`**: pickup sync has three actors (host roll,
  client take, director refill) — touch `checkPickups`/`activatePickup`/
  `mpApplySnap` together or the flaky "pickup sync" check in mp-test will
  return.
- **dm-test walk-#2 stall — resolved test-side** (`cc5a2a0`): the long
  post-respawn walk can stall on loaded runners because the host's
  plausibility window caps at ~31 units (5 s x sprint) while the
  manual-tick walk covers 36 units at ~40 u/s in client terms — once rp
  falls behind the window can never re-close. Test artifact, not a game
  bug (real clients move in tiny steps). The test now re-seats rp beside
  the client and pushes one hop on relined-poll failure; CI green on the
  fix commit. Earlier mitigations kept: flood-guard control types, 20 s
  poll windows, 25 ms walk pacing.
- **`map.bodyFree(x, y, r)` takes a REQUIRED radius** — a two-arg call passes
  `undefined` and the wall test silently misbehaves (the physics unit test
  caught exactly that). Always pass 0.3 for mob-sized bodies.
- **The host flood guard never drops control messages**: `mpHandle` rate-
  limits only the chatty types (pos/shot/proj) — join/respawn/vote/newgame/
  pickup/dead always pass. Dropping a one-shot control message breaks the
  game (a dropped `respawn` leaves the client dead forever); a pos burst
  during manual-tick tests used to eat it and flake dm-test.
- Style: TypeScript strict, no frameworks, comments explain *why*, commit
  messages are detailed multi-paragraph summaries (follow that style).
