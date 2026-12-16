# Doomcraft — agent handoff

Last updated: 2026-12-16 (after story campaign `4109e60` + photoreal asset
pass). Session summary: settings/keybinds/gamepad, online invite links + ICE
override, 5-chapter story campaign with 3 bosses + checkpoints, embedded CC0
photoreal environment (2K HDRI + ambientCG PBR walls/floor/vegetation) in
the full single-file build with a `LITE=1` procedural fallback, photoreal
smoke assertion, fresh unit + E2E verification. Backlog below tracks what is
done and the remaining roadmap items.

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
npm run build           # full: tsc && vite build (embeds CC0 HDRI/PBR) && inline → ~16 MB dist/index.html
npm run build:lite      # LITE=1: swaps assets-data for empty stub → ~0.8 MB procedural dist/index.html
npm run test:unit       # zero-dep unit checks (esbuild bundle → node)
npm run dev             # vite dev server (not used for verification)
```

Asset regeneration (only when changing the embedded CC0 set):

```bash
cd web
python3 scripts/build-assets.py   # downloads Poly Haven/ambientCG to /tmp cache, rewrites src/assets-data.ts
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

Unit tests (`npm run test:unit`, `web/test/unit.ts`, bundled by esbuild,
zero deps) cover the pure modules: atlas layout, species/difficulty tables,
resolution steps, spawn/respawn/start walkability + trunk collision radius,
momentum physics, settings sanitization/keybind swaps, gamepad mapping, and
the full story campaign state machine (chapters/bosses/goals/checkpoints/
persistence). CI runs `tsc --noEmit` + build on every push
(`.github/workflows/build.yml`, job `test`) but does **not** run the E2E
suites — they are local-only, so run them before pushing. Workflows:
`build.yml` (typecheck, web zip, debug APK, release), `pages.yml` (deploy on
push to `main`), `android.yml` (manual APK).

Smoke (`scripts/smoke.mjs`) waits for and asserts the photoreal assets load
in the full build (`window.PHOTOREAL_BUILD` / `window.isPhotoreal()`); the
lite build reports `PASS photoreal assets: lite` and is also smoke-tested.

## 3. Architecture (web/)

| File | ~LOC | Role |
|---|---|---|
| `src/game.ts` | 1950 | **The god object.** Game loop, SP logic, MP host/client sync (`mpSendSnap`/`mpApplySnap`/`mpClientHandle`), spawn + pickup directors, hitscan/projectile combat, pickups, waves, death/victory screens. Split this first if you touch it heavily. |
| `src/scene3d.ts` | 894 | Three.js layer: PBR walls/floor/props, PMREM env from sky canvas, baked 4096px PCF shadows, instanced vegetation, sprite enemy pool, `relayout()` for aspect changes. |
| `src/textures.ts` | 930 | All procedural pixel art: `genCritter()` + `CRITTERS[13]` (13 cute species, 2 walk frames), walls/floor/sky/weapons. |
| `src/map.ts` | 546 | 64×64 open-world generator (fortress/lava/forest/industrial/plaza + ring corridor), `PROP_SOLID`/`solidAt()`, spawn tables, flood-fill `validateWorld()`. |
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
- **Photoreal CC0 environment (full build) + procedural lite fallback**
  (roadmap Faza 3): `src/assets-data.ts` (generated by
  `scripts/build-assets.py`) embeds base64 Poly Haven 2K HDRI
  `kloofendal_48d_partly_cloudy_puresky` + ambientCG 1K PBR sets `Bricks105`,
  `Grass005`, `WoodFloor051`, `Metal046B`, `PavingStones070`, `Bark016`,
  `Moss002`, `Rock058` (colour/normal 1024px, roughness 512px).
  `src/assets.ts` decodes them via `HDRLoader`/`TextureLoader` data URIs;
  `World3D.loadPhotoreal()` asynchronously swaps the sky dome to the HDRI
  (hides procedural cloud bands), bakes a new PMREM environment from it,
  aligns the sun position/shadow map with the HDRI sun, applies per-wall
  colour/normal/roughness maps (`WALL_PHOTO`), repaints the baked floor canvas
  with tiled photo grass + normal/roughness, and maps bark/moss/rock PBR
  textures onto instanced vegetation (smooth-shaded, near-white per-instance
  tint variation). Before load completes (or on failure) the procedural scene
  renders unchanged. `vite.config.ts` swaps `assets-data.js` for
  `assets-lite-data.ts` when `LITE=1` (`npm run build:lite`), giving a small
  procedural-only single-file build; `PHOTOREAL_BUILD`/`isPhotoreal()` are
  exposed for smoke. Asset budget ~16 MB (limit 60 MB).
- **Online MP (no LAN)**: room invite links (`?room=CODE` opens join view
  prefilled; `COPY INVITE LINK`), explicit STUN defaults + custom TURN/ICE
  list (`getIceServers` in `net.ts` from `__DOOMCRAFT_ICE__` /
  `localStorage['doomcraft:ice']` / `?ice=`), passed to both PeerJS and manual
  PCs. Manual mode stays host-candidates-only when no custom ICE is set.
  Still open from the roadmap: lobby backend + TURN credentials deployment,
  reconnect tokens, host migration.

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

### P4 — remaining roadmap (online completeness + photorealism)
22. **Online MP, phase 1 remainder** — reconnect tokens (host grace period +
    same-seat resume for a returning client), delta/adaptive-rate snapshots,
    and a deployable Cloudflare Worker / Durable Object lobby + TURN
    credential endpoint (`wrangler.toml` + Worker scaffold) wired into the
    client with fallback to PeerJS/manual codes. Host migration still needs
    the lobby/mesh re-pairing path. Deployment itself needs Cloudflare
    credentials (blocked in this environment); client ICE override is ready.
23. **Photorealism, phase 3 next steps** — current pass covers HDRI sky +
    PMREM, PBR walls/floor/vegetation in the full build. Remaining for full
    2B photorealism: CC0 glTF props/props/models compressed with KTX2/Basis +
    Draco/meshopt (import via GLTFLoader / DRACOLoader / KTX2Loader with
    decoder wasm embedded), optionally 4K HDRI / 2K PBR full-quality preset
    bound to `settings.quality`, foliage leaf-card upgrade, weather-reactive
    wet surfaces, and post FX only with a real-device perf measurement
    (SSAO/TAA remain deferred). Keep the lite procedural build working.
24. **Phase 5 polish/CI** — run `npm run test:unit` in workflow CI (verify
    current `build.yml`), refresh README screenshots with photoreal visuals,
    keep `HANDOFF.md` synced after each increment.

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
