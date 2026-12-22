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
`longrun`) are local-only; CI runs `tsc --noEmit` + build on every push
(`.github/workflows/build.yml`, job `test`). Workflows: `build.yml`
(typecheck, web zip, debug APK, release), `pages.yml` (deploy on push to
`main`), `android.yml` (manual APK).

## 3. Architecture (web/)

| File | ~LOC | Role |
|---|---|---|
| `src/game.ts` | 1950 | **The god object.** Game loop, SP logic, MP host/client sync (`mpSendSnap`/`mpApplySnap`/`mpClientHandle`), spawn + pickup directors, hitscan/projectile combat, pickups, waves, death/victory screens. Split this first if you touch it heavily. |
| `src/scene3d.ts` | 894 | Three.js layer: PBR walls/floor/props, PMREM env from sky canvas, baked 4096px PCF shadows, instanced vegetation, sprite enemy pool, `relayout()` for aspect changes. |
| `src/textures.ts` | 930 | All procedural pixel art: `genCritter()` + `CRITTERS[13]` (13 cute species, 2 walk frames), walls/floor/sky/weapons. |
| `src/map.ts` | 546 | 64×64 open-world generator (fortress/lava/forest/industrial/plaza + ring corridor), `PROP_SOLID`/`solidAt()`, `rayHit()` bullet-ray queries, spawn tables, flood-fill `validateWorld()`. |
| `src/story.ts` | 560 | 7-chapter campaign state machine: goals (survive/kill/reach/boss), 5 bosses, checkpoints, loadouts. |
| `src/progress.ts` | 230 | Gamification: XP curve, levels, ranks, 14 achievements, sanitized persistence. Pure module. |
| `src/renderer.ts` | 387 | 2D HUD canvas (minimap, bars, kill text) + `relayout()`. |
| `src/entities.ts` | 255 | `Enemy` (critter AI: sight/alarm, drift-toward-player idle, unstick hop), `Projectile`, `Pickup`. |
| `src/net.ts` | 276 | WebRTC wrapper (PeerJS broker for room codes, manual copy-paste fallback). |
| `src/main.ts` | 308 | Menu/mode picker (`?mode=dm\|survival` URL params), input, `applyAspect`. |
| `src/types.ts` | 215 | Constants: `MAP_W/H=64`, `MAX_ENEMIES=60`, weapons/damage, critter stats/fluff, `RENDER_W/H` + `setRenderAspect()`. |
| `src/player.ts`, `sound.ts`, `touch.ts` | — | Player state, WebAudio SFX, touch controls. |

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
- `ps` rows `[id,x,y,ang,hp,alive,name,frags]` (includes deaths for DM),
- `es` rows `[x,y,state,hp,hidden]` for all `MAX_ENEMIES` slots,
- `pr` projectile rows, `wv` wave number,
- `pk` rows `[index, type]` = active pickups **and their rolled type**
  (clients previously applied the table type instead of the host's roll — bug
  fixed, keep this).
Client guards: `pkPending` (locally taken stays hidden until host confirms via
`{t:'pkup', i}`), enemy position lerp via `enTgtX/Y`.
Other messages: `welcome`, `shoot`, `hit`, `pickup`, `pkup`, `dead`, `respawn`,
`newgame`, `mode`, `chat`-style roster updates — see `mpClientHandle`.

## 4. Current feature state (all implemented, tested, deployed)

- 64×64 multi-biome map with solid props, connectivity validation.
- 3 MP modes, up to 8 players, quick-match room codes (PeerJS broker).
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
  stuck on invisible air around thin trunks.
- MP robustness: per-peer message rate limit (45/s), position plausibility
  (sprint + latency window, stamp advances only on accept — no lockout),
  fire-rate caps, shape/bounds checks on every client message; clients get a
  **HOST DISCONNECTED** countdown screen instead of a frozen game; `Tab`
  holds a full-screen scoreboard.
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
- **Bright sky menu**: light glass card over a sky-gradient overlay (sun +
  cloud wisps), light keycaps/buttons; tagline "Chunky pixels. Big guns."
  (superseded in #46 by forest-wood pixel-art board; single language switch).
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
- **Story campaign** (roadmap Faza 4): `src/story.ts` holds 5 chapters
  (`CHAPTERS`: THE LAST WARDEN / ROOT ACCESS / THE FOUNDRY / CALDERA RUN /
  MATKA) with intro/goal/outro phases, radio messages, and 3 bosses
  (PROTOTYPE-9, ASH TYRANT, MATKA — `Enemy.boss`: 2.4x sprite scale, reduced
  knockback, wide HUD bar in `drawStoryHud`); goal kinds survive/kill/reach/
  boss, zone anchors resolved from validated `RESPAWN_POINTS` per district.
  `updateStory` runs after timers in SP `update`, kill hook lives in
  `applyEnemyDamage` (`storyOnEnemyKilled`, ignored in MP); `resetGame`
  clears story state; SP `R` calls `retryChapter` (death resumes the current
  goal checkpoint, victory replays from chapter 1, manual R restarts the
  chapter); progress persisted in `localStorage['doomcraft:story']`, menu
  `#btn-campaign` starts/resumes and `#campaign-line` shows the summary.
  Unit tests cover chapters/bosses, persistence fallback, walkable anchors
  and the full goal/checkpoint/boss flow against a fake game object.
- **Online MP (no LAN)**: room invite links (`?room=CODE` opens join view
  prefilled; `COPY INVITE LINK`), explicit STUN defaults + custom TURN/ICE
  list (`getIceServers` in `net.ts` from `__DOOMCRAFT_ICE__` /
  `localStorage['doomcraft:ice']` / `?ice=`), passed to both PeerJS and manual
  PCs. Manual mode stays host-candidates-only when no custom ICE is set.
  Still open from the roadmap: lobby backend, reconnect tokens, host migration.

## 5. Backlog — what to add / improve / test

Prioritized; P0 = user-facing bugs/asks likely to come next, P3 = nice-to-have.

### P0 — gameplay depth (most likely next user request)
1. **More weapons & enemies variety** — ✅ **partially done**: 3 new critter
   species (owl, frog, red panda → 13 total), the time-gated **elite** elite
   variant (4x HP, 1.6x damage, 1.7x sprite, drops loot via `dropLoot()`),
   and **per-weapon ammo** (bullets/shells/belts/rockets/cells/BFG — no more
   shared pool; new `PICKUP_SHELLS`/`PICKUP_BELTS` crates + HUD labels).
   Still open: weapon damage/upgrade tiers, tuning `pickupType()` weights
   further, more boss variants.
2. **Difficulty settings** — ✅ **done**: EASY/NORMAL/NIGHTMARE picker in the
   menu (persisted in `localStorage`), multipliers `[cap, interval, speed,
   damage]` in `DIFFICULTY_MUL` (`types.ts`), applied by `diffMul()` /
   `applyDifficulty()` in `game.ts`. Remaining idea: expose it in MP (host's
   choice propagates via `welcome` like the mode does).
3. **Feedback when hit from off-screen** — ✅ **done**: red arrow around the
   crosshair (`Player.hitDir/hitDirT`, `Renderer.drawHitDir`); source
   position is threaded through `RemotePlayer.takeHit` → `phit` so MP clients
   see it too. Remaining idea: different color/shape for PvP vs monsters.
4. **Persistence** — ✅ **done**: `localStorage` key `doomcraft:best`
   (`{coop:{k,t}, surv:{w,k}, dm:{f}}`), saved on SP death / team wipe /
   DM win (host + client), shown as `#best-line` on the menu. Remaining
   idea: a full leaderboard screen, or per-difficulty records.

### P1 — multiplayer robustness
5. **Run the E2E suites in CI** — ✅ **done**: the `e2e` job in `build.yml`
   runs mp/dm/survival suites + smoke after the typecheck job on every push.
   (Still worth extending: mobile-viewport and 8-player suites below.)
6. **Host migration / reconnect** — ✅ **done** (detection level): clients get
   a clear **HOST DISCONNECTED** countdown screen (`Game.hostLost`, frozen sim
   + overlay, `onHostLost` → menu) instead of a frozen game. Still open: real
   migration (elect a new host and continue the room).
7. **Snapshot bandwidth** — ✅ **mostly done**: `es` is now sparse
   (`[slot, x, y, state, hp, type, elite]` rows for live slots only; absent
   slots read as dead) — ~⅓ of the old byte count with a full horde. Still
   open: delta-encode unchanged fields (hp/state) and adaptive snapshot rate.
8. **Input validation** — ✅ **done**: host-side `mpAllow()` rate limit
   (45 msgs/s per peer), position plausibility with a self-healing window,
   fire-rate caps on `shot`/`proj`, shape/bounds checks on `pickup`/`respawn`
   and finite-number guards everywhere. Plus **host-authoritative spawn**:
   `welcome` carries the seat x/y and the client seats itself there —
   otherwise a joiner whose local start disagreed with the host's DM placement
   had every `pos` packet rejected as a permanent "teleport" (dm-test flake
   root cause). Still open: walkability checks on the claimed position
   (currently stops teleports, not wall-clipping).
9. **DM polish** — scoreboard overlay on `Tab` ✅ **done** (`drawScoreboard`,
   Tab held); spectate after death ✅ **done** (camera follows the leading
   living opponent + `SPECTATING <name>` line until respawn); round-end
   mode vote ✅ **done**: the DM victory screen hosts the vote (keys 1-3 /
   tap an option, tally shown live); the host applies the majority on
   R/tap, or auto-starts when everybody voted; `'reset'` now carries the
   (possibly switched) mode so clients re-arm. dm-test covers the
   unanimous-vote path.

### P2 — graphics/perf/audio
10. **Performance on low-end phones** — ✅ **dynamic resolution done**:
    `RES_STEPS`/`setRenderScale()` in types.ts + a loop-side controller in
    game.ts (touch devices only; steps down under 28 fps, back up over 58,
    4 s window). Smoke covers the scale/restore round-trip. Skipped: a hard
    FPS assertion (headless swiftshader fps is meaningless in CI). Still
    open: measuring on a real low-end phone.
11. **Post-processing** — ✅ **bloom done**: `EffectComposer` + `RenderPass`
    + `UnrealBloomPass` (strength 0.35, radius 0.5, threshold 0.95 — sun
    disc, lava, plasma, muzzle flash glow; sky stays under threshold) +
    `OutputPass` for the filmic tone mapping/sRGB the direct path used to do;
    multisampled composer target keeps MSAA, half-res bloom keeps the
    multi-pass cost sane. SSAO/GTAO **declined**: the journey look is already
    carried by bloom + baked shadows + IBL, and a depth-prepass SSAO costs
    multiple ms on integrated/swiftshader GPUs — exactly the phones dynRes
    exists to protect. Revisit only with a real-device perf measurement.
12. **Day/night cycle** — ✅ **done** (tint grading): `World3D.setDayNight(phase)`
    lerps sky-dome/cloud tint, fog color, sun intensity+color, hemisphere and
    `environmentIntensity` over a 240 s cycle (`DAY_LENGTH`, hooked in
    `World3D.render` from `gameTime`). No sky re-bake / no shadow re-render —
    the light direction stays fixed so the baked shadows stay coherent; the
    painted sun disc dims into a moon at night. Screenshot `14_night`.
    Lava is animated too (crust texture UV scroll + slow heat pulse).
    ✅ **weather done**: 5-minute cycle with a rain window (70-95%) —
    `World3D` rain streaks wrapping around the camera, storm grading
    (gray fog/sky, dim sun, denser fog), random lightning with delayed
    thunder (`sound.playThunder`). Screenshot `15_storm`.
13. **Audio** — ✅ **positional done**: `SoundManager` keeps a listener
    transform (`setListener` each frame) and one-shots pan/attenuate via
    `StereoPannerNode` — critter deaths (`playEnemyDeathAt`), explosions
    (`playExplosionAt`, host + client `boom`) and remote gunshots (`shotfx` →
    `playShootAt` from the shooter's position). ✅ **ambient + positional
    attack done**: four persistent mix buses (wind / lava rumble / machine
    hum / night drone) crossfaded by district (`zoneAt` quadrant test, 2 Hz
    tick) and night amount (same day curve as scene3d); enemy melee growls
    pan from the attacker (`playEnemyAttackAt` in `damagePlayer`).
    ✅ **music done**: adaptive A-minor-pentatonic arpeggio + bass pulse
    (lookahead scheduler, 120 ms tick) — tempo/level/tension tick scale with
    nearby critters and low HP; silent at intensity 0 so menus and DM lulls
    stay clean.
14. **Vegetation instancing perf audit** — ✅ **audited, no leak**:
    `buildVegetation()` runs only from the `World3D` constructor and
    `World3D` is constructed once per page (`game.init`), so `mpNewGame` /
    respawns / mode switches never rebuild or dispose instanced meshes.
    Still open: measuring draw calls on a real low-end phone.

### P3 — code quality
15. **Split `game.ts`** — ✅ **done (4 modules)**: `screens.ts` (182),
    `directors.ts` (90), `combat.ts` (198), `mp.ts` (545) extracted;
    game.ts 2454→1534. HITSCAN_PARAMS moved to types.ts; mp functions call
    the instance-patched hooks (mpSendSnap/mpApplySnap/mpHostHandle) back
    through `g.*` so the stress/dm test monkey-patches keep working; thin
    Game delegators keep `shoot`/`applyEnemyDamage`/all mp methods callable
    for touch auto-fire and the test suites. Unit tests guard director
    math. Design note that guided modules 3-4 (kept for future refactors):
    they share half the state and every extraction churns a dozen
    `private`s; the right shape is a `GameState` interface that modules take
    as a parameter, introduced module-by-module. Concrete design when
    tackling modules 3-4:

    ```ts
    // modules 3-4 design note (combat.ts / mp.ts)
    interface GameState {
      // world pools (arrays + the scratch arrays snapshots write into)
      enemies: Enemy[]; projectiles: Projectile[]; pickups: Pickup[];
      particles: Particle[]; remotes: RemotePlayer[];
      player: Player;
      enTgtX: number[]; enTgtY: number[]; enSeen: Uint8Array;
      // clocks / modes
      gameTime: number; dt?: number;
      mpActive: boolean; mpHost: boolean; mpMode: number; myId: number;
      difficulty: number; wave: number; waveState: WaveState;
      // screens / feedback
      deathScreen: boolean; victoryScreen: boolean; gameOverScreen: boolean;
      hitMarker: number; shakeTimer: number; shakeMag: number;
      // handles the modules call back through
      addMessage(text: string, color: number): void;
      sound: SoundManager; net: Net | null;
      spawnExplosion(x: number, y: number): void;
      spawnBlood(x: number, y: number, n: number): void;
      pickRespawnPoint(): { x: number; y: number };
      // combat-only
      applyEnemyDamage(i: number, dmg: number, byId: number): void;
      explodeRocket(x: number, y: number, byId: number): void;
      // mp-only
      sendEnemyDmg(i: number, byId: number): void;
      mpSendSnap(): void;
    }
    ```

    combat.ts = `shoot(g)`, `fireWeapon(g, w, id, x, y, a)`,
    `updateProjectiles(g, dt)`, `explodeRocket(g, x, y, byId)`,
    `blastShove(g, x, y)`, `pvpDamage(g, tgt, dmg, byId, fx, fy)`,
    `applyEnemyDamage(g, i, dmg, byId)`; mp.ts = `mpProcess(g, dt)`,
    `mpSendSnap(g)`, `mpApplySnap(g, msg)`, `mpHostHandle(g, id, msg)`,
    `mpClientHandle(g, msg)`, `mpHandleWelcome(g, msg)`, `mpClientReset(g)`,
    `mpTickRemotes(g, dt)`. Game keeps thin delegators so existing call
    sites and the test hooks keep working. Land one module per commit with
    the full suite green after each. Full suite (unit + smoke + mp + dm +
    survival + stress + mobile + longrun) is the safety net for each step.
16. **Unit tests** — ✅ **first layer done** (`web/test/unit.ts`,
    `npm run test:unit` → esbuild bundle → node, zero new deps — vitest hit
    peer conflicts, not worth it): 17 checks covering texture-atlas layout
    contiguity, species/difficulty table coverage + ordering, RES_STEPS
    monotonicity, spawn/respawn/start walkability (incl. trunk circles),
    `PROP_SOLID` == trunk cells, trunk collision radius semantics
    (free at 0.55 / blocked at 0.4 for r=0.3), momentum physics. Wired into
    the CI `test` job. Still open: map-generator connectivity, director
    curves, hitscan cone math, pickup rolls — those need exporting internals.
17. ~~Native C++ build~~ — **removed** (user decision: JS + Android only).
    Keep it that way; no C++ files, no native CI jobs, no SDL references.

### Testing gaps (do these even without new features)
18. **8-player stress test** — ✅ **done** (`web/scripts/stress-test.mjs`,
    manual run, not in CI — 8 swiftshader contexts are heavy): 1 host +
    7 joiners over real WebRTC manual codes; asserts full rosters, unique
    ids 1..8, 20 Hz snapshot throughput + <20% fast-channel loss, no NaN
    positions, host update <15 ms with a full roster, bounded heap growth.
    Found + fixed a real bug on the way: the snapshot/pos cadence reset the
    timer to a flat 0.05 instead of keeping the overshoot, so exact 1/60
    ticks drifted the rate to ~15 Hz (now `mpTimer += 0.05` → true 20 Hz).
19. **Mobile viewport e2e**: puppeteer with a phone viewport + touch events —
   verify the aspect fix (`setRenderAspect`) in portrait AND landscape.
   ✅ **done** (`web/scripts/mobile-test.mjs`): phone emulation
   (390x844 portrait ↔ 844x390 landscape, coarse-pointer matchMedia patch
   before app scripts) — real taps start the game, FIRE shoots, floating
   joystick moves, drag-look turns; render output matches the stage shape in
   both orientations (±3%), rotate hint follows orientation, zero page
   errors across the rotation, and the ammo plate (renderer remembers its
   rect) must clear every touch-button rect in both orientations — which
   caught a real bug: the FIRE button used to cover the ammo plate on
   phones, now centered at the bottom on touch devices.
20. **Long-run stability** — ✅ **done** (`web/scripts/longrun-test.mjs`):
    10-minute co-op soak driven by chunked manual ticks (300 ticks/evaluate,
    ~45 s wall). Harness keeps both players immortal so a simultaneous wipe
    can't freeze the run. Asserts: no NaN positions, horde cap reached but
    never exceeded (slot reuse: 2→40 alive tracking `hordeCap` exactly),
    particles bounded, pickup stash flowing at t=600 (33/48 active),
    snapshots still flowing, host heap growth < 60 MB (measured +9.8).
21. **Visual regression**: **declined for CI** — the game's RNG is unseeded
    (particles, rain drops, elite rolls), so swiftshader frames differ per
    run and pixel-diffs would flake constantly. The manual per-batch regen
    + eyeball is the working alternative: it is exactly what caught the
    batch-4 day-frame `14_night` artifact. If CI diffs are ever wanted,
    seed the RNG per pose first (or snapshot deterministic poses only).

### P4 — quality & feel pass (2026-12-16)
22. **Wall collision model** — ✅ done. `map.bodyFree` now tests the body as
    a circle against each wall cell's square (closest-point distance), so
    convex corners round off smoothly instead of the old box test snagging
    the player on corner "air"; trunks keep their tight bark circles.
    `Player.update` substeps the axis-separated move (≤0.2 world units per
    step — sprint speed on a slow frame can no longer tunnel), keeps the
    tangential slide, and `Player.unstick()` steps an embedded body
    (explosion shove, crowd push, stray MP snapshot) out of geometry.
    Covered by unit checks (corner clearance, face distance 0.29 blocked /
    0.31 free, wall slide, knockback no-embed, unstick) and a smoke E2E
    check. Enemies/projectiles inherit the improved test for free.
23. **Pixel-art quality pass** — ✅ done. Walls and sprites sample with
    nearest magnification + nearest-mipmap min filtering (distant pixel art
    stops shimmering without blurring); cloud bands regenerated as
    three-octave soft-puff value noise (the old 8px quantisation read as
    giant white rectangles); floor tiles get a per-cell 90° rotation +
    wider brightness variation (the lawn no longer reads as one repeating
    stamp); wall emboss 0.35→0.42 and sun/hemi/env rebalanced for more
    contrast. README screenshots regenerated.
24. **Look identity** — the photoreal CC0 asset experiment (`cdef2a6`) was
    **reverted at the user's request**: the chunky procedural pixel-art look
    is the shipped identity. Do not re-add embedded HDRI/PBR payloads
    without asking. Remaining roadmap: online MP phase-1 remainder
    (reconnect tokens, delta/adaptive snapshots, Cloudflare Worker/DO lobby
    + TURN credential scaffold — deployment needs credentials) and
    perf/polish items from P2.
25. **In-game menu replaces the pause button** — ✅ done (user request).
    The touch `❚❚` pause button is gone; the HUD now has a `MENU` button
    (top centre) and `P`/Esc/gamepad Start all open the same DOM overlay
    (`#pause-menu`, dimmed above the running game) with RESUME and
    SETTINGS. `game.onPauseChange` callback drives the UI so every pause
    path (button, key, lock loss, blur, gamepad) shows it. Settings moved
    out of the main menu into a shared `#settings-pop` overlay that both
    the main menu and the pause menu open, so settings can be changed
    mid-run (they apply live). Touch buttons hide while the menu is open;
    the old canvas "PAUSED" text was removed (the overlay owns that
    moment). Portrait HUD stacking: story plates at the top with the HP
    column and message feed stacked below them (the old rotate-banner inset
    was removed with the banner); landscape drops the story plates below
    the HP column when a narrow centred title would collide with it.
    Covered by a smoke E2E check (open → settings → back → resume) and the
    mobile suite (MENU button rects + landscape menu/settings fit check).
26. **Projectile sprite leak fixed** — user report: spent shots hung in the
    air (after a kill hit or a miss). Root cause: `game.update` filters dead
    projectiles out of the sim array every frame, but `World3D.render` only
    hid sprites at indices *inside* the array — sprites past the shrunken
    length kept their last pose forever. The render loop now hides every
    pool slot past `projectiles.length` (same pattern the shadow pool uses).
    Smoke regression check fires a plasma bolt, ticks the sim to its death
    (manual `g.update` ticks — headless rAF is throttled), renders, and
    asserts `visibleProjectiles() === projectiles.length`; verified to fail
    with the fix disabled and pass with it enabled.
27. **PL/EN localization** — ✅ done. `src/i18n.ts` holds one `[en, pl]`
    dictionary + `t(key)`; language persists under `doomcraft:lang` and the
    menu/pause/settings carry EN⇄PL toggles. DOM re-labels via `data-i18n`
    in `main.ts applyLang()`; canvas strings route through `t()` and the
    pixel font folds diacritics per char (renderer `glyph()`), so HUD text
    stays ASCII while the DOM keeps proper Polish. Keybind labels, HUD,
    end screens, story chapters/goals/radio lines and feed messages included.
28. **No more R-reset; quit-to-menu** — ✅ done (user request). The `restart`
    keybind/action is gone (R used to wipe a run mid-game); end screens
    confirm with click / tap / gamepad A (`screenAction`), and the pause
    menu gained **END GAME / MENU** — `game.quitToMenu()` tears the session
    down (net close, flags, loop idle) and `main.ts` shows the main menu
    again for a fresh mode pick; ESC on an end screen takes the same path
    (`onQuitToMenu`). A second single-player start resets the world
    (`startGame` → `resetGame`).
29. **Android v1.1 + new icon** — ✅ done. `scripts/make-icons.sh`
    regenerates every density from a 16×16 pixel-art pistol (square, round
    and adaptive foreground in the 66% safe zone; slate `#1E2634`
    background color). `versionCode 2 / versionName 1.1`; the CI release
    notes describe the new controls + language toggle.
30. **Stable APK signing (v1.2)** — user hit "app doesn't install" when
    upgrading: GitHub runners each generate a fresh debug keystore, so
    every CI APK had a different signature and Android rejected in-place
    updates. `web/android/app/doomcraft.jks` (alias/pass `doomcraft`) is
    now committed and wired into `signingConfigs.doomcraft` for both debug
    and release types; versionCode 3 / versionName 1.2. Consequence:
    installs made before v1.2 must uninstall the old APK once; from then
    on updates install in place. The keystore password is public by
    necessity (repo is public, APK is free, updates ship only through
    this repo's releases).
31. **Android end-screen menu taps (v1.2.1)** — user: "endgame menu doesn't
    work on Android". The window `touchstart` handler treated every tap on
    a death/victory screen as `screenTap` (restart), including taps on the
    in-game menu buttons, and never skipped `#pause-menu`/`#settings-pop`;
    it also ignored `gameOverScreen`. touch.ts now skips menu-overlay
    targets entirely and covers game-over; mobile-test regression checks
    dispatch real `TouchEvent`s (headless tap-click synthesis is flaky
    under swiftshader) asserting menu taps are not hijacked and end-screen
    taps still restart.
32. **MP: recycled enemy slots revive on clients** — user: player 2 never
    saw enemies whose slot player 1's kill freed. The horde director reuses
    dead slots; the client snapshot gate only overwrote states below
    ENTITY_DYING, so a slot reused by a live critter stayed DEAD locally
    and its sprite never rendered. `mpApplySnap` now resets a stale death
    animation when the host row is live (`st < ENTITY_DYING`). Unit
    regression: revive / dying-gate / missing-slot checks.
33. **MP slot-reuse review follow-ups** — code review of #32 found the same
    class of stale-per-occupant state in adjacent fields of the revive path
    in `mpApplySnap`: (a) `killCounted` was not cleared, so a client that
    killed the previous occupant never got kill credit for the recycled
    slot's next critter (the `'dmg'` handler gates `kills++` on
    `!killCounted`); (b) the revived critter glided in from the old corpse
    spot instead of snapping to the host position (> 2 units, same
    threshold as remote players); (c) clients never run `Enemy.reset()`, so
    `maxHealth` stayed at the 100 default and 3D health bars showed
    fractions of a phantom max (a full-HP bunny rendered a 40% bar) — now
    derived from `ENEMY_STATS` per row, elite x4 mirroring `applyElite`
    (difficulty never scales HP). Also: dropped the unreachable
    end-screen tap in touch.ts's look-drag branch and fixed the stale
    enemy row-format comment above `mpSendSnap`. Unit regressions:
    kill-credit reset / reposition / maxHealth derivation.
34. **Finer pixel-art grid (64x64)** — user: the game shouldn't be built from
    chunky blocks; "normal graphics with shapes", pixel style retained at a
    finer grain. `TEX_LOGICAL` 16 → 64 and `TEX_SIZE` 128 → 256 (logical pixel
    = 4x4 real px). `textures.ts` rewritten around shape primitives
    (`rect`/`rrect`/`ellipse`/`disc`/`radial`) instead of stacked blocks:
    rounded bricks, riveted metal panels, round-headed critters, gradient
    projectiles. Gotcha that bit once: the logical-pixel writer must fill the
    whole BxB real-pixel block (`lp`), not a single pixel — a single-pixel
    version leaves 15/16 of every texture transparent (walls render black).
35. **Shaped wall geometry** — walls are no longer stacked 1x1 cubes.
    `World3D.buildWorld` merges each wall type into one mesh with only
    exposed faces, world-space UVs (brick/metal patterns flow continuously
    along a run instead of resetting per cube) and a chamfered top rim with
    mitered convex corners; per-cell brightness moved to vertex colors.
    Face winding is auto-oriented against a hint normal inside the emit
    helper, so vertex orders can't face backwards. Collision stays on the
    64x64 grid — purely a visual change.
36. **Organic solids with shape collision** — the world gains boulders, grass
    mounds, fallen logs and bramble clusters as real shapes instead of grid
    cells: `map.ts` keeps a `BLOBS` registry (circles, logs are one capsule)
    with a per-cell broadphase that `bodyFree` consults after the cell tests
    (circle-vs-circle / circle-vs-capsule via `distToBlob`). Placement reuses
    the trunk-scatter recipe — strict footprint off walls/props, wide footprint
    (player-radius margin) off spawns/gates/start, and a connectivity check
    per blob — and `scene3d` renders matching instanced silhouettes
    (icosahedron boulders, hemisphere mounds, yawed cylinder logs, bramble
    trios); collider radii match the meshes radius-for-radius. Gotchas: the
    broadphase index needs a wide margin (cells within `b.r + 1.2`, not the
    strict footprint) or a small blob near a cell corner goes unlisted and
    `bodyFree` misses it; blobs stay below the eye line so line of sight
    (grid-based) intentionally ignores them.
37. **Verticality: terrain heightfield + hop** — the ground is no longer one
    flat plane. `map.ts` adds `terrainH(x, y)`: two octaves of value noise
    (lattice 10 / 4.5, ±0.55) gated by a BFS mask that ramps 0 → 1 over four
    cells away from walls/trunks and stays flat around the player start, so
    wall bases and baked contact shadows never float. The floor plane is
    displaced per cell segment and everything ground-bound (camera eye, enemy
    billboards, pickups, projectiles, remotes, all vegetation, shadows) adds
    the local height. Hop physics: `Player.tryJump` (keybind `jump`, default
    Q; gamepad B; touch JUMP button; default changed to Space in #40) arcs at ~0.75 apex under wall height —
    `bodyFree` gained a foot-height argument so organic masses (blob `h`
    fields) are hop-able while walls (1) and trunks (1.1) stay solid at any
    point of the arc; projectiles fly at z = 0.4 so shots pass over mounds and
    die on boulders, matching what the eye sees. MP: hop height travels in
    `pos.j` and snapshot row 9 so peers render jumps. Gotchas: the height mask
    must read the build grid, not `solidAt` (WALL_MAP is assigned only after
    buildWorld returns); smoke checks that need simulation must step
    `game.update` synchronously — the rAF loop idles when the player is dead
    or the game was never started.
38. **Ground lava + single-target hitscan** — two user reports. (a) Stacked
    lava cubes read as weird orange blocks: melt is now ground hazard —
    `LAVA_POOLS` (ellipse decals: four district pools + two occasional
    puddles) rendered as terrain-displaced emissive discs sharing the
    animated lava texture and the warm point lights; `lavaAt(x, y)` drives
    burn damage (12 per 0.5 s for the local player, 40/s for enemies on the
    host/SP side; environmental damage is per-peer and not synced). The lava
    district is open country now — walls removed, validation flags named
    points sitting in melt. (b) Hitscan pierced: a shot damaged every enemy
    in the cone, so shooting one critter with another behind it hurt both —
    `hitscanFrom` now picks the nearest enemy in the cone and stops (same
    single-target rule for DM players). Gotcha: named-point validation reads
    cell ints, `lavaAt` wants world coords (+0.5).
39. **Campaign flow, loadouts, beacons and end screens** — single-player
    death/victory now routes through `retryChapter` instead of
    `resetGame`, so campaign deaths retry the current goal from its
    checkpoint (or replay the chapter intro) and final victory restarts the
    campaign. `startChapter(g, idx, resumeGoal = -1, totalKills = 0)` uses
    `-1` for a fresh chapter (fixes goal 0 checkpoint being unreachable) and
    carries `totalKills` across chapters/retries. Later chapters grant
    loadout weapons/ammo/armor via `chapterLoadout`/`applyChapterLoadout`
    (radio feed announces new unlocks). Reach goals now render a 3D beacon
    column/ring/gem (`World3D.buildBeacon`, `goalTarget`) plus minimap marker
    and distance on the story HUD. Boss spawns recycle the farthest
    non-boss critter when the pool is full instead of silently skipping;
    boss goals retry while `bossSlot < 0` and complete if the boss slot is
    missing/recycled/dying. Story outro is a damage-free cutscene beat.
    Death/victory/game-over screens draw an explicit **MAIN MENU** button
    (`g.menuRect`, click/tap hit-tested by `screenTap`), Enter/R remains the
    primary action, M/Esc exits to menu, DM 1/2/3 voting still works; pause
    quit is labelled END GAME — MAIN MENU and `quitToMenu` no longer calls
    back into itself.
40. **Jump/fire defaults + migration** — PC defaults are now **Space = jump**,
    **CtrlLeft = fire** (left click also fires); old untouched bindings
    (Space fire / KeyQ jump) are migrated in `loadSettings`. Jump checks both
    `key` and `code`; menu help text updated.
41. **Crystal invulnerability + melee routing** — `Enemy.update` accepts an
    optional `onMelee` callback; local enemy melee routes through
    `Game.damagePlayer` so the crystal shield (`invulnTimer`) applies exactly
    like ranged damage. Sounds/shake only fire from `damagePlayer`; blocked
    or missed swings still play attack audio.
42. **Authoritative ground-lava burn** — `lavaBurnT` timers (0.5 s cadence)
    on local player, enemies and remote players; host/SP burns enemies at
    20 dmg per tick and remotes at 12 per tick (broadcast via `pendingHits`
    → `phit`), so clients never double-apply melt damage. Burn timers reset on
    respawn/new game/respawn snapshots.
43. **Procedural weapon viewmodels** — new `src/weaponart.ts` paints a 96×64
    pixel-art viewmodel for all 7 weapons (bevelled metal, wood, sleeves,
    glowing cores, two-frame muzzle flashes), rendered at 2× on narrow
    portrait phones and 3× elsewhere with walk bob, recoil kick and tinted
    flash. `renderer.weaponSpriteStats()` exposes pixel/color coverage for
    the smoke check.
44. **Compact HUD redesign** — removed FPS readout. `hudScale()` = 1 on
    desktop (CSS-upscaled), 2 on phones; HP is `u+1`, stat/ammo `u`; 7×7
    pixel icons for coin/diamond/nova with number-only counters; ammo plate
    bottom-centred on touch / right on desktop; kills bottom-left; story HUD
    wraps lines and stacks below the minimap on portrait; feed starts below
    the tallest column/story plate; player list scaled. Mobile test checks
    portrait column order and touch-button clearance; smoke checks icons,
    no FPS, lower column and sprite detail.
45. **Camera smoothing + continuous terrain** — `terrainH` now bilinear-
    interpolates `H_MASK` across cell borders (removes ground pops at grid
    lines), and the start flat zone ramps out from 2.5 cells. `World3D`
    damps ground-follow camera height exponentially (`k = 1 - exp(-rdt*7.5)`)
    while applying `jumpZ` immediately; snaps on first frame, time reset or
    teleport > 2 units. Unit check asserts border continuity; `rdt` is now
    computed at the start of `render`.
46. **Forest-wood menu, single language switch, Escape/pointer-lock guards** —
    `index.html` CSS redone as dark forest backdrop + pixel grid + leaf
    corners + wooden plank board + green/gold pixel buttons and parchment
    keycaps; old pause-title blue override fixed. Only `#btn-lang` remains
    (main menu only; `btn.lang` = `LANGUAGE: POLSKI` / `JĘZYK: ENGLISH`);
    pause/settings no longer duplicate it. `togglePause` no-ops while
    `!started`; `handleKey` handles end screens first (Enter/R action,
    M/Esc menu, DM votes) then returns early on the main menu, so Esc/P are
    inert there. Pointer-lock auto-pause only triggers after a lock was
    actually acquired (and `hadPointerLock` resets on start/quit), so a
    failed initial request or queued unlock event cannot pause a fresh run.
    Polish i18n typos fixed (niekończąca, OSIĄGNIĘTA, checkpoints, itp.).
47. **Android context-aware Back + sync** — `MainActivity.onBackPressed`
    calls `window.__androidBack()` and only exits when it returns `exit`.
    The hook closes settings/pause, backs out of MP subviews, sends end
    screens to the main menu, pauses a running match, and exits only on the
    main menu. `npx cap sync android` + `./gradlew assembleDebug` verified;
    APK version bumped in `android/app/build.gradle`.
48. **README cleanup** — removed the old “3D FPS (Three.js web + Android)” /
    “Three.js 3D rendering” framing from `README.md` and `web/README.md`;
    refreshed features, controls, HUD, campaign/language/Android sections,
    project structure, renderer pipeline, procedural-texture notes and test
    commands to match the current build.
49. **Test coverage added** — unit checks for keybind defaults/sanitizing,
    chapter loadouts/totalKills carry-over/retry, reach-goal beacon,
    boss-slot recovery, terrain border continuity and melee callback routing;
    smoke checks for language toggle + inert menu Escape, weapon sprite
    coverage, HUD icons/no-FPS, end-screen MAIN MENU click/keyboard/pause
    flows and Android back; mobile checks for portrait HUD stacking, touch
    MAIN MENU tap and crystal invulnerability.
50. **Viewmodel rescale + detail pass** — the 96×64 viewmodel grid became
    192×128 blitted 1:1 on the HUD canvas (was 2×/3× blocks, ~56% of the
    screen width) with a 1px detail pass (screws, stitches, sleeve weave,
    stencil serials, glints). Superseded by #51 the same day.
53. ~~iOS (Capacitor)~~ — **removed on purpose** (user decision, 2026-12-22):
    the iOS wrapper (`web/ios`, `@capacitor/ios`, `.github/workflows/ios.yml`)
    is gone and must not be resurrected. Only Android ships as a native wrap.
    The safe-area / `viewport-fit=cover` CSS in `index.html` stays — it serves
    Android notch devices and mobile browsers too.
54. **AAA model pass** — models3d.ts detail uplift, same low-poly identity:
    critters gained rump/hip/neck blocks, chest + spine fluff tufts, muzzle
    bridge, tilted brow ridges, cheek ruffs on fluffy species, 6-segment ear
    cones with base fluff, layered wing feathers, tail tips/rings/pompoms,
    two-segment legs with talons (birds) / claws (felines), and per-species
    marks (puppy tongue, chick tuft, hamster saddle, penguin patches, fennec
    whiskers, owl speckles, frog throat + spots, red panda ear tufts).
    Marine: bedroll, slung rifle, crossed belts, helmet lamp, rivets, knee
    pads, boot soles. Viewmodels: trigger guards, ejection ports, serrations,
    tube mags, action bars, motor housings, clamp plates, ammo-belt stubs,
    scopes + lenses, heat-sink fins, coil emitters, core cages, vents,
    warning stripes. Pickups: trim rails, chevrons + rivets, crate planks +
    corner caps, mini weapon silhouettes, shell crimps, coin star + milled
    rim, crystal bipyramid, diamond brilliant cut. Projectiles: rocket
    stripe + cross fins + exhaust glow, plasma torus ring, fireball licks.
    Gotcha: keep `legGeo`'s hip origin and the spin-cluster origin so the
    walk cycle / barrel rotation keep pivoting correctly.
55. **Obstacle impact FX** — `map.rayHit(ox,oy,dx,dy,maxDist)` marches the
    real collision geometry (wall cells → material code, trunk bark circles,
    organic blobs via the broadphase index; `Blob.mat` tags source prop type)
    and returns the stop point. `Game.spawnImpactFx` bursts material-flavoured
    particles + flash + `sound.playImpact` (positional, material-coded) and
    scatters petals / sheds leaves near the hit. Wiring: hitscan misses raycast
    on the simulating side; MP clients predict their own miss; `shotfx` now
    carries x/y/a so peers replay impacts; `Projectile.impHit/impX/impY` mark
    geometry deaths and the host relays `impfx` (validated bounds, material
    clamp) for plasma/fireball wall hits. Rocks/boulders got subdivided
    polyhedra (detail 1) — same collision radius, richer silhouettes.
    Unit checks: every ray from a respawn anchor lands inside the enclosed
    world; null in clear space; lands at an adjacent solid cell.
56. **Campaign 5 → 7 chapters / 3 → 5 bosses** — ch3 THE BRIAR COURT (forest:
    reach + survive 30 s + BRIAR MAW owl boss 1000 HP) and ch5 SLAG HEART
    (industrial: kill 22 + SLAG COLOSSUS panda boss 1400 HP) inserted;
    Caldera renumbered ch4, MATKA ch6; LOADOUTS extended to 7 tiers (plasma
    arrives at ch3 with 60 cells). i18n re-keyed ch3–ch6 with full EN/PL.
    Unit tests follow the spec (7 chapters / 5 bosses / CHAPTER x/7 strings /
    final loadout on ch6).
57. **Gamification (progress.ts)** — pure module: XP economy constants,
    `levelNeed(level)=100+70*(level-1)` (cap 50), `levelFromXp`, rank bands
    RECRUIT→LEGEND (8 i18n keys), 14 achievements with idempotent
    `pendingAchievements` + `unlockAchievements`, sanitized
    `loadProgress`/`saveProgress` under `doomcraft:progress`. Game hooks:
    `progressKill` (credited kills only — combat.ts), pickup XP (coin/diamond/
    crystal + pickup counter), nova use, DM frags, survival wave clears +
    `bestWave`, story milestones via `onStoryMilestone` (goal/chapter/
    campaign; `chapterFlawless` tracked in damagePlayer). Lifetime banking:
    `bankProgress` with a `bankedTime` watermark (death-then-victory can't
    double-count playtime); banked on saveBest / SP death / quit. HUD: LV
    badge + gold XP bar under the stat column (feed stacks below); menu:
    `#progress-line`. Sounds: `playLevelUp` arpeggio + `playAch` chime.
    23 unit checks cover curve, gates, unlock idempotence, sanitizing.
59. **Geometric sight fix ("invisible walls")** — user report: critters wedged
    beside a trunk were unshootable through gaps the eye sees through, and
    mobs ground against trunk-vs-wall pinches. `map.sightFree()` replaces the
    full-cell sight test: walls still block as full cell squares, trunks only
    inside their bark circle (TRUNK_R), 0.08 steps so grazing rays can't
    tunnel; `Game.lineOfSight` and `Enemy.canSeeTarget` delegate to it (hitscan
    cones, spawn placement and enemy AI all benefit). Enemy unstick hops try a
    six-angle fan instead of one random angle so a wedged mob finds the gap.
    Unit checks: graze free / centre blocked / body-vs-bark semantics.
58. **Combat feel + atmosphere pass** — scene3d gained two recycled additive
    pools: 16 bullet tracers (thin streak muzzle→stop point, 0.08 s fade,
    `spawnTracer`) and 8 ground shockwave rings (`spawnRing`, fast-out ease);
    `updateFxPools` ticks them in render. Wiring: hitscanFrom computes the
    stop point once (critter / rayHit / open air) and fires a
    `TRACER_COLORS`-tinted streak (fist gated by range); MP replays remote
    tracers from relayed `shotfx`; shotgun/chaingun eject brass casings from
    the shooter's view; rocket blasts drop an orange ring, nova a double
    ring. Enemy poses: windup coils the body forward, frogs hop on
    double-time. Atmosphere: footfall dust, muzzle smoke (spawned beyond
    the viewmodel so billboards never balloon over the camera), sunlit
    pollen motes on clear days. The particle point cloud now uses the soft
    round dot sprite (like rain/stars/fireflies) — squares read as blocks,
    motes read as light. Gotcha: unit-test fake games lack the new FX
    delegates, so combat.ts calls them optional-chained (`g.tracerFx?.`…).
52. **Model quality + first-person arms** — critters/marine got layered faces
    (sclera+pupil+catchlight eyes, cheeks, muzzle, brow), feet with toes,
    stubby arms, species markings (whiskers, stripes, pouches, mask) and
    stronger top-light/belly shading; weapons now show the player's arms and
    gloved hands reaching from the bottom corners to each grip
    (`playerArm`), and all tubes/barrels/coins use higher radial segments for
    smoother silhouettes. `weaponModelStats` tris rose accordingly.
51. **3D rebuild (characters + weapons + props)** — new `src/models3d.ts`
    replaces every billboard with real low-poly geometry: 13 critter rigs and
    the marine rig are merged vertex-colored bodies (one draw call) + two
    pendulum-swinging leg meshes, shared per-type geometry with per-instance
    tinted materials (hit flash / windup / death squash kept); pickups and
    projectiles are single merged meshes (glow types unlit for bloom). The
    first-person weapon is a 3D viewmodel (`buildWeapon`, 7 chunky guns +
    additive muzzle flash) rendered in its own scene/camera after a
    depth-cleared world pass (`World3D.renderViewmodel`, pose tuned to a
    low-right FPS hold). `weaponart.ts` (2D pixel viewmodels) deleted;
    `renderer.drawWeapon`/`weaponSpriteStats` gone; `main.ts` exposes
    `window.weaponStats()`; smoke asserts mesh/tri counts per weapon;
    `RemoteSprite` carries `angle` for rig yaw; enemy yaw eases toward the
    movement direction. All suites green; README screenshots regenerated.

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
