import { RENDER_W, RENDER_H, PI, MAP_W, MAP_H, MAX_ENEMIES, MAX_PLAYERS, MOUSE_SENS,
  RES_STEPS, setRenderScale,
  ENTITY_IDLE, ENTITY_DEAD, ENTITY_DYING, ENTITY_WALKING, ENTITY_ATTACKING,
  WEAPON_FIST, WEAPON_PISTOL, WEAPON_SHOTGUN, WEAPON_CHAINGUN,
  WEAPON_ROCKET_LAUNCHER, WEAPON_PLASMA, WEAPON_BFG,
  WEAPON_DAMAGE, WEAPON_FIRE_RATE, ENEMY_STATS,
  PICKUP_HEALTH, PICKUP_ARMOR, PICKUP_AMMO, PICKUP_ROCKET_GUN,
  PICKUP_PLASMA_GUN, PICKUP_BFG, PICKUP_ROCKET_AMMO, PICKUP_PLASMA_AMMO,
  PICKUP_BFG_AMMO, PICKUP_SHELLS, PICKUP_BELTS,
  PICKUP_COIN, PICKUP_CRYSTAL, PICKUP_DIAMOND,
  INVULN_TIME, DIAMONDS_PER_NOVA, NOVA_RADIUS,
  MODE_COOP, MODE_SURVIVAL, MODE_DM, MODE_NAMES, FRAG_LIMIT,
  DM_RESPAWN_DELAY, COOP_RESPAWN_DELAY, ENEMY_FLUFF, DAY_LENGTH,
  DIFF_NORMAL, DIFFICULTY_MUL, BOSS_TRAIT_QUAKER } from './types.js';
import { Player } from './player.js';
import { Enemy, Projectile, Pickup, Particle, separateEnemies } from './entities.js';
import { Map, WALL_MAP, PLAYER_START, ENEMY_SPAWNS,
  PICKUP_SPAWNS, RESPAWN_POINTS, solidAt, zoneAt, lavaAt, PROPS, sightFree,
  regenerateWorld } from './map.js';
import { World3D, RemoteSprite } from './scene3d.js';
import { Renderer, WPN_KEY } from './renderer.js';
import { SoundManager } from './sound.js';
import { drawEndScreens, drawMessages, drawPlayerList, drawScoreboard,
  drawStoryHud } from './screens.js';
import { updateSpawnDirector, dropLoot, applyDifficulty, applyElite } from './directors.js';
import { shoot, fireWeapon, explodeRocket, applyEnemyDamage, pvpDamage, pvpTargets, blastShove } from './combat.js';
import {
  mpProcess, mpHandleWelcome, mpTickRemotes, mpSendSnap, mpHandle, mpAllow,
  mpHostHandle, mpClientHandle, mpApplySnap, mpClientReset,
} from './mp.js';
import { generateAllTextures } from './textures.js';
import { t } from './i18n.js';
import { touch } from './touch.js';
import { Net } from './net.js';
import { settings } from './settings.js';
import { readGamepad } from './gamepad.js';
import type { PadInput } from './gamepad.js';
import {
  newStoryState, startCampaign, updateStory, retryChapter, goalTarget,
} from './story.js';
import type { StoryState } from './story.js';
import { THEME_IDS, setThemeId, activeTheme, activeThemeId,
  type ThemeId } from './themes.js';
import {
  loadProgress, saveProgress, newRunContext, addXp, levelFromXp, rankKey,
  pendingAchievements, unlockAchievements,
  XP_KILL, XP_ELITE, XP_BOSS, XP_COIN, XP_DIAMOND, XP_CRYSTAL, XP_FRAG,
  XP_GOAL, XP_CHAPTER, XP_CAMPAIGN, xpWave,
  masteryTier, masteryMul, MASTERY_ROMAN,
} from './progress.js';
import type { ProgressData, RunContext } from './progress.js';

interface Message { text: string; timer: number; color: number; }

// Pickup roll table (pure + exported so unit tests can pin the weights):
// meds, armor, ammo and guns in roughly equal measure; coins flow often and
// crystals/diamonds are rare treats. Each weapon's own ammo keeps flowing:
// bullets, shells and belts for the starting guns, cells/rockets for the
// heavy stuff. Deathmatch drops no crystal: its invulnerability would break
// the frag race (PvP must always land).
export function rollPickupType(dm: boolean): number {
  const pool = [1, 1, 2, 2, 3, 3, 3, 10, 10, 11, 11, 4, 5, 6, 7, 8, 9, 12, 12, 12, 14, 14];
  return dm ? pool[(Math.random() * pool.length) | 0]
    : pool.concat(13)[(Math.random() * (pool.length + 1)) | 0];
}

// Another human in a multiplayer session. On the host it is a simulation
// target (enemies chase/attack it, other players frag it); on clients it is
// an interpolated sprite.
export class RemotePlayer {
  id: number; name: string;
  x = PLAYER_START.x; y = PLAYER_START.y; angle = 0;
  jz = 0;                     // hop height (client-reported, rendered by peers)
  lavaBurnT = 0;              // host-side melt burn cadence for this peer
  hp = 100; alive = true; weapon = WEAPON_PISTOL;
  frags = 0; deaths = 0;       // deathmatch scoreboard
  lastHitBy = 0;               // id of the last player that hurt this one
  // snapshot interpolation (client side)
  px = PLAYER_START.x; py = PLAYER_START.y;   // previous snapshot position
  tx = PLAYER_START.x; ty = PLAYER_START.y;   // latest position
  rx = PLAYER_START.x; ry = PLAYER_START.y;   // render position (lerped px->tx)
  snapT = 1;            // interp progress 0..1
  animT = 0; frame = 0;
  pendingHits: { amt: number; by: number; x?: number; y?: number }[] = []; // host: queued for broadcast

  constructor(id: number, name: string) { this.id = id; this.name = name; }

  // Damage lands here on the host (enemy melee, other players' shots); the
  // host is authoritative, so it also applies the damage locally and queues
  // a phit event; clients only ever subtract from rm.hp via phit.
  // byId: which player dealt it (0 = environment/enemies) — drives frag
  // attribution in deathmatch. (fromX, fromY) = damage source position,
  // forwarded so the victim's client can show the hit-direction arrow.
  takeHit(dmg: number, fromX?: number, fromY?: number, byId = 0) {
    const d = Math.round(dmg);
    this.pendingHits.push({ amt: d, by: byId, x: fromX, y: fromY });
    if (byId) this.lastHitBy = byId;
    this.hp = Math.max(0, this.hp - d);
  }
}

export class Game {
  player = new Player();
  private map = new Map();
  enemies: Enemy[] = [];
  projectiles: Projectile[] = [];
  pickups: Pickup[] = [];
  coins = 0; diamonds = 0; novaCharges = 0; invulnTimer = 0;
  private particles: Particle[] = [];
  messages: Message[] = [];
  private world: World3D | null = null;
  private renderer!: Renderer;
  soundManager = new SoundManager();
  gameTime = 0;
  hitMarker = 0;     // crosshair flashes when an enemy is hit
  shakeTimer = 0;    // screen shake
  // Held mouse button (PC): the update loop keeps calling shoot() at the
  // weapon's fire rate, so the chaingun sings instead of clicking once per
  // shot. Same rule touch.firing / pad.fire already follow.
  mouseFiring = false;
  ambientTimer = 0;  // ambient audio mix tick (2 Hz)
  private moteTimer = 0; // sunlit dust-mote spawner
  weatherWanted = -1; // last weather target pushed to the 3D world (-1 = none yet)
  weatherForced = -1; // test/screenshot override (-1 = follow the cycle)
  shakeMag = 0;
  private lastStepBucket = 0; // footstep trigger (bobPhase / PI)

  private frameTime = 0;
  private frameCount = 0;
  private fps = 0;
  private fpsTimer = 0;
  // dynamic resolution (phones): step down when fps sags, back up with headroom
  private dynResTimer = 0;
  private resScaleIdx = 0;
  paused = false;
  public gameActive = true;
  public deathScreen = false;
  public victoryScreen = false;
  public gameOverScreen = false;   // survival: every player is down
  public lavaBurnT = 0;            // burn cadence while standing in melt
  public started = false;
  public touchDevice = false; // touch UI: swap "PRESS R" hints for taps
  private _loopRunning = false;

  // ---- multiplayer state (host-authoritative over WebRTC data channels) ----
  net: Net | null = null;
  mpActive = false;
  mpHost = false;
  myId = 1;                 // host is always 1; clients get ids from welcome
  myName = 'YOU';
  mpMode: number = MODE_COOP;   // CO-OP / SURVIVAL / DEATHMATCH (host picks)
  remotes: RemotePlayer[] = [];
  onClientReady: (() => void) | null = null;   // fired after welcome applied
  onHostStatus: ((s: string) => void) | null = null;
  mpQueue: any[] = [];
  mpTimer = 0;      // snapshot / transform send timer (20 Hz)
  // client-side enemy interpolation targets (parallel to this.enemies)
  enTgtX: number[] = [];
  enTgtY: number[] = [];
  enSeen = new Uint8Array(MAX_ENEMIES); // scratch: slots in this snapshot
  // Host-side anti-abuse: per-peer message budget, position plausibility and
  // fire-rate caps (cheap sanity checks against cheats / malformed data)
  mpRateN: number[] = [];   // messages in the current 1s window, by peer id
  mpRateT: number[] = [];   // window start (performance.now)
  mpLastShot: number[] = []; // last accepted shot/proj, by peer id
  mpLastPosT: number[] = []; // last accepted 'pos', by peer id
  // Client: the host dropped — freeze with an explanation, then bail out
  hostLost = false;
  private hostLostT = 0;

  // ---- mode state ----
  story: StoryState = newStoryState();        // single-player campaign flow
  // ---- gamification (progress.ts): lifetime XP/level/rank/achievements ----
  progress: ProgressData = loadProgress();
  run: RunContext = newRunContext();          // this-run counters for checks
  chapterFlawless = true;                     // campaign: no damage since chapter start
  private bankedTime = 0;                     // gameTime already added to playtime
  wave = 0;                                  // survival wave number
  waveState: 'intermission' | 'active' = 'intermission';
  waveTimer = 0;
  spawnTimer = 0;                    // continuous-horde director timer
  private pickupTimer = 0;                   // continuous pickup director timer
  pkCooldown: number[] = [];          // slot: gameTime until it may respawn
  pkPending = new Set<number>();     // client: locally taken, awaiting sync
  difficulty = DIFF_NORMAL;                 // menu-selected, persisted in localStorage
  respawnTimer = 0;                  // own respawn countdown (MP)
  winnerName = '';                   // deathmatch winner
  killerName = '';                   // who fragged me (death screen)
  private lastHitBy = 0;                     // who last hurt the host player
  // DM round-end vote (P1 #9): while the victory screen is up, players pick
  // the next round's mode (1..3); the host tallies and applies the majority
  // on start (R/tap) or auto-starts when everybody has voted.
  votes: number[] = [];              // by player id: 1..3 pick
  myVote = 0;                        // 0 = no pick yet
  voteRects: { x: number; y: number; w: number; h: number; m: number }[] = [];
  // End-screen "MAIN MENU" button rect in render space (drawn by screens.ts,
  // hit-tested by screenTap / mouse click).
  menuRect: { x: number; y: number; w: number; h: number } | null = null;
  private canvasEl: HTMLCanvasElement | null = null; // HUD canvas (tap mapping)
  private glCanvasEl: HTMLCanvasElement | null = null; // 3D canvas (world rebuild)

  togglePause() {
    // Escape / P / menu button on the main menu must never open the in-game
    // pause overlay — there is no run to pause yet.
    if (!this.started) return;
    this.paused = !this.paused;
    this.onPauseChange?.(this.paused);
  }
  get isPaused() { return this.paused; }
  // UI hook: main.ts shows the in-game menu (resume / settings) when the
  // game pauses and hides it on resume, whatever paused the game
  // (P key, gamepad Start, touch MENU button, pointer-lock loss, blur).
  onPauseChange: ((paused: boolean) => void) | null = null;
  // UI hook: end the run and show the main menu again (mode re-pick).
  onQuitToMenu: (() => void) | null = null;

  // End the current run (quit button / ESC on an end screen): tear the
  // session down and idle the loop until the next start.
  quitToMenu() {
    this.bankProgress(false); // bank whatever playtime the run reached
    if (this.mpActive) { try { this.net?.close(); } catch { /* already closed */ } }
    this.mpActive = false;
    this.mpHost = false;
    this.net = null;
    this.remotes.length = 0;
    this.paused = false;
    this.hostLost = false;
    this.deathScreen = false;
    this.victoryScreen = false;
    this.gameOverScreen = false;
    this.gameActive = false;
    this.started = false; // the loop idles until the next start
    this.messages.length = 0;
    this.menuRect = null;
    // NOTE: the UI shell that shows the main menu is wired via
    // onQuitToMenu and calls this method; do not callback from here or the
    // two handlers recurse forever.
  }

  unlockAudio() { this.soundManager.resume(); }

  // Touch UI: cycle through owned weapons (fist and pistol always owned)
  cycleWeapon(dir = 1) {
    const order = [WEAPON_PISTOL, WEAPON_SHOTGUN, WEAPON_CHAINGUN,
      WEAPON_ROCKET_LAUNCHER, WEAPON_PLASMA, WEAPON_BFG];
    const p = this.player;
    const owned = (w: number) => w === WEAPON_PISTOL || w === WEAPON_CHAINGUN ||
      (w === WEAPON_SHOTGUN && p.ownsShotgun) || (w === WEAPON_ROCKET_LAUNCHER && p.ownsRocket) ||
      (w === WEAPON_PLASMA && p.ownsPlasma) || (w === WEAPON_BFG && p.ownsBfg);
    const ownedList = order.filter(owned);
    if (ownedList.length <= 1) return;
    const i = ownedList.indexOf(p.currentWeapon);
    const n = ownedList.length;
    this.selectWeapon(ownedList[((i + dir) % n + n) % n]);
  }

  // Mouse look: direct rotation in degrees, applied immediately. Sensitivity
  // and invert-Y come from the persisted settings (menu -> SETTINGS).
  onMouseMove(dx: number, dy = 0) {
    if (this.paused || !this.gameActive || this.deathScreen) return;
    const pitchScale = 0.25 * (settings.mouseSens / MOUSE_SENS);
    // Vertical look (pixels of horizon shift), clamped. The pitch factor
    // scales with the same setting so changing sensitivity keeps the look
    // ratio consistent; invert Y flips only the vertical axis.
    this.addLook(dx * settings.mouseSens, dy * pitchScale);
  }

  // Apply an already-scaled look delta: yaw in degrees, pitch in the same
  // units the mouse path uses (positive = look down, flip by invert Y).
  addLook(yawDeg: number, pitchUnits: number) {
    if (this.paused || !this.gameActive || this.deathScreen) return;
    this.player.angle += yawDeg;
    while (this.player.angle < 0) this.player.angle += 360;
    while (this.player.angle >= 360) this.player.angle -= 360;
    this.player.pitch -= pitchUnits * (settings.invertY ? -1 : 1);
    const pitchLimit = RENDER_H / 3;
    if (this.player.pitch > pitchLimit) this.player.pitch = pitchLimit;
    if (this.player.pitch < -pitchLimit) this.player.pitch = -pitchLimit;
  }

  // Gamepad state snapshot + edge-triggered buttons (polled every frame).
  private pad: PadInput = {
    active: false, fwd: 0, strafe: 0, lookX: 0, lookY: 0,
    fire: false, sprint: false, buttons: [],
  };
  private padPrev: boolean[] = [];
  private pollGamepad(dt: number) {
    const pad = readGamepad();
    this.pad = pad;
    if (!pad.active) { this.padPrev = []; return; }
    const edge = (i: number) => !!pad.buttons[i] && !this.padPrev[i];
    // Menu/start: Start toggles pause while a game is running.
    if (edge(9) && this.started) this.togglePause();
    // A: confirm on end screens (respawn / restart / next round).
    if (edge(0) && (this.deathScreen || this.victoryScreen || this.gameOverScreen))
      this.screenAction();
    if (!this.paused && this.gameActive) {
      if (edge(5)) this.cycleWeapon(1);
      if (edge(4)) this.cycleWeapon(-1);
      if (edge(2)) this.useNova();
      // B: hop (same action as the jump keybind)
      if (edge(1) && !this.deathScreen && !this.victoryScreen)
        this.player.tryJump();
      if (!this.deathScreen && !this.victoryScreen) {
        if (pad.fire) this.shoot();
        if (pad.lookX !== 0 || pad.lookY !== 0) {
          const s = settings.padSens * dt;
          this.addLook(pad.lookX * 210 * s, pad.lookY * 120 * s);
        }
      }
    }
    this.padPrev = pad.buttons.slice();
  }

  // Push render-side settings into the 3D world (called at init and whenever
  // the settings panel changes FOV or quality).
  applySettings() {
    this.world?.setFov(settings.fov);
    this.world?.applyQuality(settings.quality);
  }

  init(glCanvas: HTMLCanvasElement, hudCanvas: HTMLCanvasElement) {
    generateAllTextures();
    this.map.load(WALL_MAP);
    this.resetGame(); // fills enemies/pickups -> sprite pool sizes for the 3D world
    this.canvasEl = hudCanvas;
    this.glCanvasEl = glCanvas;
    this.renderer = new Renderer(hudCanvas);
    this.soundManager.init();
    this.soundManager.startAmbient(); // buses built now; audible after first gesture
    this.soundManager.startMusic();   // adaptive arpeggio, silent at intensity 0
    this.world = new World3D(glCanvas, this.enemies.length, this.pickups.length,
      MAX_PLAYERS);
    // lightning flash -> thunder boom a moment later (distance feel)
    this.world.onThunder = () => {
      setTimeout(() => this.soundManager.playThunder(), 400 + Math.random() * 1200);
    };
    this.applySettings();
  }

  // Enemy pool: MAX_ENEMIES slots; which ones are occupied depends on the mode
  // (fixed roster in CO-OP, recycled waves in SURVIVAL, none in DEATHMATCH).
  resetGame() {
    this.story = newStoryState();
    this.player.reset(PLAYER_START.x, PLAYER_START.y, PLAYER_START.angle);
    this.enemies.length = 0;
    for (let i = 0; i < MAX_ENEMIES; i++) this.enemies.push(new Enemy());
    for (const e of this.enemies) { e.inPlay = false; e.state = ENTITY_DEAD; e.health = 0; }
    this.applyModeToWorld();
    this.projectiles.length = 0;
    this.particles.length = 0;
    this.messages.length = 0;
    this.pickups.length = 0;
    this.pkPending.clear();
    this.pkCooldown.length = 0;
    for (let i = 0; i < PICKUP_SPAWNS.length; i++) {
      const p = new Pickup();
      p.reset(PICKUP_SPAWNS[i][0] + 0.5, PICKUP_SPAWNS[i][1] + 0.5, PICKUP_SPAWNS[i][2]);
      p.active = false; // the director seeds/trickles the stash in over time
      this.pickups.push(p);
      this.pkCooldown.push(0);
    }
    // opening stash: seeded by the authoritative side (host / single player);
    // clients receive the active set through the 20 Hz snapshots
    if (!this.mpActive || this.mpHost) this.seedPickups(14);
    this.pickupTimer = 4;
    this.deathScreen = false;
    this.victoryScreen = false;
    this.gameOverScreen = false;
    this.winnerName = '';
    this.killerName = '';
    this.lastHitBy = 0;
    this.votes.length = 0;
    this.myVote = 0;
    this.voteRects.length = 0;
    this.hitMarker = 0;
    this.shakeTimer = 0;
    this.coins = 0; this.diamonds = 0; this.novaCharges = 0; this.invulnTimer = 0;
    this.paused = false;
    this.gameActive = true;
    this.gameTime = 0;
    this.lavaBurnT = 0;
    this.lastStepBucket = 0;
    this.wave = 0;
    this.waveState = 'intermission';
    this.waveTimer = 4;
    this.respawnTimer = 0;
    this.remotes.length = 0;
    this.enTgtX.length = this.enTgtY.length = 0;
    // gamification: fresh run segment (playtime banking restarts from zero)
    this.run = newRunContext();
    this.chapterFlawless = true;
    this.bankedTime = 0;
  }

  // (Re)build the enemy roster for the current mode:
  //  CO-OP / single player — endless horde: the spawn director trickles
  //    monsters in over time (no fixed roster to clear)
  //  SURVIVAL — pool idle; waves spawn progressively (host drives)
  //  DEATHMATCH — no monsters at all, pure PvP
  private applyModeToWorld() {
    for (const e of this.enemies) e.release();
    this.player.totalEnemies = 0;
    this.spawnTimer = 2.0; // opening grace before the horde arrives
    if (this.mpMode === MODE_SURVIVAL) {
      this.waveState = 'intermission';
      this.waveTimer = 4;
    }
  }


  // Persist the run's record for its mode (menu shows the bests).
  saveBest() {
    try {
      const key = 'doomcraft:best';
      const best: Record<string, any> = JSON.parse(localStorage.getItem(key) || '{}');
      // coins are a cross-mode souvenir: the richest run ever shows on the menu
      if (this.coins > (best.coins?.k ?? -1)) best.coins = { k: this.coins };
      // every record carries the difficulty it was set on (tagged on the menu
      // best line); a per-difficulty table feeds future records screens. DM is
      // excluded from the table: no horde there, difficulty never applies.
      const d = this.difficulty;
      const better = (mode: string, a: any, b: any) =>
        mode === 'surv' ? (a.w > b.w || (a.w === b.w && a.k > b.k))
          : mode === 'dm' ? a.f > b.f
            : a.k > b.k; // coop: kills
      const mode = this.mpMode === MODE_SURVIVAL ? 'surv'
        : this.mpMode === MODE_DM ? 'dm' : 'coop';
      let rec: any = null;
      if (this.mpMode === MODE_DM) {
        rec = { f: this.player.frags, d };
        if (!best.dm || better('dm', rec, best.dm)) best.dm = rec;
      } else if (this.mpMode === MODE_SURVIVAL) {
        rec = { w: this.wave, k: this.player.kills, d };
        if (!best.surv || better('surv', rec, best.surv)) best.surv = rec;
      } else {
        rec = { k: this.player.kills, t: Math.floor(this.gameTime), d };
        if (!best.coop || better('coop', rec, best.coop)) best.coop = rec;
      }
      if (mode !== 'dm' && rec) {
        if (!best.per || typeof best.per !== 'object') best.per = {};
        if (!Array.isArray(best.per[mode])) best.per[mode] = [null, null, null];
        const old = best.per[mode][d];
        if (!old || better(mode, rec, old)) best.per[mode][d] = rec;
      }
      localStorage.setItem(key, JSON.stringify(best));
    } catch { /* storage unavailable (private mode / file://) */ }
    this.bankProgress(true); // the run is over: bank playtime + count it
  }

  // ---- gamification (progress.ts) -------------------------------------------
  // Bank the elapsed gameTime into lifetime playtime. bankedTime guards
  // against double-counting when several hooks fire for one run segment
  // (death banks the remainder, a later victory banks only what is left).
  bankProgress(countRun: boolean) {
    const p = this.progress;
    const t = Math.max(0, Math.floor(this.gameTime));
    if (t > this.bankedTime) { p.playtime += t - this.bankedTime; this.bankedTime = t; }
    if (countRun) p.runs++;
    saveProgress(p);
  }

  // Award XP; a level crossing fires the toast + arpeggio exactly once.
  private awardXp(amount: number) {
    const newLevel = addXp(this.progress, amount);
    if (newLevel !== null) {
      this.addMessage(t('feed.levelup') + ' ' + newLevel + ' - ' + t(rankKey(newLevel)), 0xffffd050);
      this.soundManager.playLevelUp();
      saveProgress(this.progress);
      this.checkAchievements();
    }
  }

  // Achievement sweep: idempotent, cheap; unlocks toast + persist.
  private checkAchievements() {
    const r = this.run;
    // sync the run-scoped fields the game already tracks
    r.kills = this.player.kills; r.coins = this.coins; r.diamonds = this.diamonds;
    r.frags = this.player.frags; r.wave = this.wave;
    r.time = Math.floor(this.gameTime);
    const ids = pendingAchievements(this.progress, r);
    if (!ids.length) return;
    const defs = unlockAchievements(this.progress, ids);
    for (const d of defs)
      this.addMessage(t('feed.ach') + ' ' + t(d.nameKey), 0xff60ff90);
    if (defs.length) {
      this.soundManager.playAch();
      saveProgress(this.progress);
    }
  }

  // Kill credit (own kills only — MP attribution rides byId === myId).
  progressKill(_type: number, elite: boolean, boss: boolean) {
    this.progress.kills++;
    if (boss) { this.progress.bosses++; this.run.bosses++; }
    this.awardXp(boss ? XP_BOSS : elite ? XP_ELITE : XP_KILL);
    this.checkAchievements();
  }

  // ---- weapon mastery (progress.ts mastery table) ----------------------------
  // Damage multiplier for the local player's own shots: SP + the host's own
  // fire. Remote MP shots keep base damage (the host never learns a peer's
  // lifetime mastery) — mastery is a personal progression, documented as such.
  weaponDamageMul(wp: number): number {
    return masteryMul(masteryTier(this.progress.mastery[wp] ?? 0));
  }

  // Bank mastery points for one weapon; a tier crossing fires the feed beat
  // + chime and persists immediately (a rage-quit mid-run keeps the tier).
  addMastery(wp: number, pts: number) {
    if (wp < 0 || wp >= this.progress.mastery.length) return;
    const before = masteryTier(this.progress.mastery[wp]);
    this.progress.mastery[wp] += Math.max(0, Math.floor(pts) || 0);
    const after = masteryTier(this.progress.mastery[wp]);
    if (after > before) {
      const pct = Math.round((masteryMul(after) - 1) * 100);
      this.addMessage(t(WPN_KEY[wp] ?? 'wpn.pistol') + ' ' + t('feed.mastery') +
        ' ' + (MASTERY_ROMAN[after] ?? '') + ' - ' + t('feed.masteryDmg') + pct + '%',
        0xff60c8f0);
      this.soundManager.playAch();
      saveProgress(this.progress);
    }
  }

  // Campaign milestones (story.ts calls these; absent on test fakes).
  onStoryMilestone(kind: 'goal' | 'chapter' | 'campaign') {
    if (this.mpActive) return;
    if (kind === 'goal') this.awardXp(XP_GOAL);
    else if (kind === 'chapter') {
      this.awardXp(XP_CHAPTER);
      if (this.chapterFlawless) this.run.flawless = true;
    } else {
      this.run.campaign = true;
      this.awardXp(XP_CAMPAIGN);
    }
    this.checkAchievements();
  }

  // Critter mix ramps with elapsed time (same curve as the survival waves).
  hordeType(): number {
    const d = Math.floor(this.gameTime / 45);
    const pool =
      d <= 1 ? [0, 0, 2, 2, 6] :
      d <= 3 ? [0, 1, 2, 2, 3, 5, 6, 6] :
      d <= 5 ? [0, 1, 2, 3, 3, 5, 6, 8, 8, 11] :
               [1, 2, 3, 4, 5, 6, 8, 9, 9, 7, 10, 11, 12, 12];
    return pool[(Math.random() * pool.length) | 0];
  }

  // Defensive: never let a spawn overlap geometry — slide it to the nearest
  // body-free cell so a mob can never be trapped in a wall or a tree trunk.
  nudgeSpawn(e: Enemy, sx: number, sy: number): [number, number] {
    if (e.bodyFree(sx, sy, 0.3)) return [sx, sy];
    for (let r = 1; r <= 3; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          if (e.bodyFree(sx + dx, sy + dy, 0.3)) return [sx + dx, sy + dy];
        }
      }
    }
    return [sx, sy];
  }

  // MP: get back up after death — keeps weapons/ammo, resets the kill count
  // for the new life (arcade respawn) at a random safe point of the world.
  respawn() {
    if (!this.mpActive) { this.resetGame(); return; }
    const p = this.player;
    const pt = this.pickRespawnPoint();
    p.x = pt.x; p.y = pt.y;
    p.vx = 0; p.vy = 0;
    p.jumpZ = 0; p.jumpVZ = 0; p.grounded = true;
    p.health = p.maxHealth;
    p.hurtTimer = 0;
    p.kills = 0;
    this.lavaBurnT = 0;
    this.lastHitBy = 0;
    this.killerName = '';
    this.deathScreen = false;
    this.respawnTimer = 0;
    if (this.mpHost)
      this.net!.send({ t: 'respawn', p: this.myId, x: +p.x.toFixed(2), y: +p.y.toFixed(2) }, -1);
    else
      this.net!.send({ t: 'respawn', x: +p.x.toFixed(2), y: +p.y.toFixed(2) });
  }

  // Random respawn point: sample a few curated spots, keep the one farthest
  // from living monsters and (mostly) from other living players.
  pickRespawnPoint(): { x: number; y: number } {
    const others: { x: number; y: number }[] = [];
    if (!this.deathScreen && this.player.health > 0) others.push(this.player);
    for (const r of this.remotes)
      if (r.alive && r.id !== this.myId) others.push(r);
    let best = { x: RESPAWN_POINTS[0][0] + 0.5, y: RESPAWN_POINTS[0][1] + 0.5 };
    let bestScore = -Infinity;
    for (let i = 0; i < 10; i++) {
      const [sx, sy] = RESPAWN_POINTS[(Math.random() * RESPAWN_POINTS.length) | 0];
      const x = sx + 0.5, y = sy + 0.5;
      let dEnemy = 30;
      for (const e of this.enemies) {
        if (!e.inPlay || e.state >= ENTITY_DYING) continue;
        const d = Math.hypot(e.x - x, e.y - y);
        if (d < dEnemy) dEnemy = d;
      }
      let dPlayer = 30;
      for (const o of others) {
        const d = Math.hypot(o.x - x, o.y - y);
        if (d < dPlayer) dPlayer = d;
      }
      const score = Math.min(dEnemy, 24) + Math.min(dPlayer, 10) * 0.35 + Math.random();
      if (score > bestScore) { bestScore = score; best = { x, y }; }
    }
    return best;
  }

  // Tap / R on the death, victory or game-over screen
  screenAction() {
    if (this.gameOverScreen) {
      if (this.mpActive) this.mpNewGame(); else this.resetGame();
      return;
    }
    if (!this.mpActive) {
      // Campaign death / final victory resume through the chapter state
      // machine (checkpoint retry or fresh campaign), not a blank horde run.
      if (this.story.active) retryChapter(this);
      else this.resetGame();
      return;
    }
    if (this.victoryScreen) this.mpNewGame();
    else if (this.deathScreen) this.respawn();
  }

  // MP: start a fresh round (new enemies/pickups) keeping all connections.
  // resetGame() empties this.remotes in place, so copy the roster first.
  mpNewGame() {
    if (!this.mpHost) { this.net!.send({ t: 'newgame' }); return; } // ask host
    // DM round end: the vote decides the next mode before the world rebuilds
    if (this.victoryScreen && this.mpMode === MODE_DM) {
      const m = this.voteMajority();
      if (m > 0) this.mpMode = m - 1; // pick 1..3 -> mode index 0..2
    }
    const remotes = this.remotes.slice();
    this.resetGame();
    this.remotes = remotes; // players stay connected
    // fresh scoreboard for everyone; deathmatch also re-spreads the players
    for (const r of this.remotes) {
      r.frags = 0; r.deaths = 0; r.hp = 100; r.alive = true; r.lastHitBy = 0;
      r.lavaBurnT = 0; r.pendingHits.length = 0;
    }
    this.player.frags = 0; this.player.deaths = 0;
    if (this.mpMode === MODE_DM) {
      const pt = this.pickRespawnPoint();
      this.player.x = pt.x; this.player.y = pt.y;
    }
    // 'reset' carries the (possibly vote-changed) mode so clients re-arm
    this.net!.send({ t: 'reset', mode: this.mpMode });
  }

  setRunning(running: boolean) {
    this.started = running;
  }

  // Screenshot/test hook: force the weather (-1 restores the time-based cycle)
  forceWeather(w: number, instant = false) {
    this.weatherForced = w;
    if (w >= 0) {
      this.weatherWanted = w;
      this.world?.setWeather(w > 0.5 ? 1 : 0, instant);
    }
  }

  // Live map-identity switch (MP picker, chapter flow, screenshot harness):
  // regenerate the topology in place, reload the grid facade, then rebuild
  // the 3D world on the same canvas (the old context is force-lost first).
  // Unknown ids are ignored so a garbage welcome packet can't crash the run.
  setTheme(id: ThemeId) {
    if (!THEME_IDS.includes(id) || id === activeThemeId()) return;
    regenerateWorld(id);
    // per-theme weathering canvases: stone must read as snowed basalt /
    // sandstone strata, not tinted stone — regenerate before the rebuild
    generateAllTextures();
    this.map.load(WALL_MAP);
    this.world?.dispose();
    // Rebuild on the SAME canvas element: dispose() frees GPU resources but
    // does not lose the context, so the new renderer re-initialises on it.
    // Swapping the element instead orphaned every captured canvas reference
    // (mouse look, mousedown, pointer lock in main.ts/touch.ts) and dropped
    // the lock mid-run — the run felt frozen after a chapter change.
    if (this.glCanvasEl) {
      this.world = new World3D(this.glCanvasEl, this.enemies.length,
        this.pickups.length, MAX_PLAYERS);
      this.world.onThunder = () => {
        setTimeout(() => this.soundManager.playThunder(),
          400 + Math.random() * 1200);
      };
    }
  }

  // Internal resolution changed (phone rotation / window resize): rebuild the
  // HUD backing store and the 3D render buffers + camera aspect.
  resizeRender() {
    this.renderer.relayout();
    this.world?.relayout();
  }

  handleKey(key: string, down: boolean, code?: string) {
    if (!down) return;
    // End screens: Enter/R triggers the primary action (retry/respawn/play
    // again), M/Esc exits to the main menu. DM victory keeps 1/2/3 voting.
    if (this.deathScreen || this.victoryScreen || this.gameOverScreen) {
      if (key === 'Escape' || key === 'm' || key === 'M') {
        this.onQuitToMenu?.();
      } else if (this.victoryScreen && this.mpActive && this.mpMode === MODE_DM &&
          (key === '1' || key === '2' || key === '3')) {
        this.castVote(+key);
      } else if (key === 'Enter' || key === 'r' || key === 'R') {
        this.screenAction();
      }
      return;
    }
    // Main menu: no gameplay hotkeys (Escape must not toggle pause/quit).
    if (!this.started) return;
    if (key === 'Escape') {
      this.togglePause();
      return;
    }
    if ((key === settings.keybinds.jump || code === settings.keybinds.jump) &&
        this.gameActive && !this.paused &&
        !this.deathScreen && !this.victoryScreen) {
      this.player.tryJump();
      return;
    }
    if (key === 'p' || key === 'P') {
      this.togglePause();
      return;
    }
    if (!this.paused && this.gameActive && !this.deathScreen && !this.victoryScreen) {
      switch (key) {
        case '1': this.selectWeapon(0); break;
        case '2': this.selectWeapon(1); break;
        case '3': this.selectWeapon(2); break;
        case '4': this.selectWeapon(3); break;
        case '5': this.selectWeapon(4); break;
        case '6': this.selectWeapon(5); break;
        case '7': this.selectWeapon(6); break;
      }
    }
  }

  private selectWeapon(w: number) {
    if (this.player.currentWeapon === w) return;
    const p = this.player;
    const owned = w === 0 || w === 1 || w === 3 ||
      (w === 2 && p.ownsShotgun) || (w === 4 && p.ownsRocket) ||
      (w === 5 && p.ownsPlasma) || (w === 6 && p.ownsBfg);
    if (owned) p.currentWeapon = w;
  }

  addMessage(text: string, color: number) {
    this.messages.push({ text, timer: 3.0, color });
    if (this.messages.length > 5) this.messages.shift();
  }

  lineOfSight(x0: number, y0: number, x1: number, y1: number): boolean {
    // geometric sight (bark-circle trunks, full-cell walls) — see map.sightFree
    return sightFree(x0, y0, x1, y1);
  }

  spawnBlood(x: number, y: number, count: number) {
    for (let i = 0; i < count; i++) {
      const p = new Particle();
      const a = Math.random() * 2 * PI;
      const sp = 0.8 + Math.random() * 1.6;
      p.x = x; p.y = y; p.z = 0.35 + Math.random() * 0.5;
      p.dx = Math.cos(a) * sp; p.dy = Math.sin(a) * sp;
      p.dz = 0.6 + Math.random() * 1.4;
      p.life = p.maxLife = 0.45 + Math.random() * 0.4;
      p.size = 0.05 + Math.random() * 0.06;
      p.r = 150 + Math.floor(Math.random() * 80);
      p.g = 10 + Math.floor(Math.random() * 20);
      p.b = 10 + Math.floor(Math.random() * 15);
      this.particles.push(p);
    }
  }

  // Collectible pickup sparkle: a little upward burst in the item's color.
  spawnCollectFx(x: number, y: number, r: number, g: number, b: number) {
    for (let i = 0; i < 10; i++) {
      const p = new Particle();
      const a = Math.random() * 2 * PI;
      const sp = 0.5 + Math.random() * 1.2;
      p.x = x; p.y = y; p.z = 0.25 + Math.random() * 0.4;
      p.dx = Math.cos(a) * sp; p.dy = Math.sin(a) * sp;
      p.dz = 1.2 + Math.random() * 1.6;
      p.life = p.maxLife = 0.4 + Math.random() * 0.35;
      p.size = 0.04 + Math.random() * 0.05;
      p.r = r; p.g = g; p.b = b;
      this.particles.push(p);
    }
  }

  // Bullet impact on an obstacle (walls / trunks / boulders / logs / mounds /
  // brambles): a material-flavoured burst — sparks for metal, chips for stone
  // and wood, embers for lava, leaves for hedges — plus a bright flash and a
  // positional tick. (dirX, dirY) is the incoming ray direction; debris flies
  // back along it. Nearby flowers scatter petals and trees shed leaves. Pure
  // local FX (no sim state), so every peer runs its own copy.
  spawnImpactFx(x: number, y: number, z: number, mat: number,
                dirX: number, dirY: number) {
    const cl = (v: number) => Math.min(255, v);
    const burst = (n: number, col: () => [number, number, number],
                   spd: number, life: number, size: number) => {
      for (let i = 0; i < n; i++) {
        const p = new Particle();
        const a = Math.random() * 2 * PI;
        const sp = spd * (0.5 + Math.random());
        p.x = x; p.y = y; p.z = z;
        p.dx = -dirX * sp * 0.7 + Math.cos(a) * sp * 0.55;
        p.dy = -dirY * sp * 0.7 + Math.sin(a) * sp * 0.55;
        p.dz = 0.5 + Math.random() * 1.3;
        p.life = p.maxLife = life * (0.7 + Math.random() * 0.6);
        p.size = size * (0.7 + Math.random() * 0.6);
        const c = col();
        p.r = cl(c[0]); p.g = cl(c[1]); p.b = cl(c[2]);
        this.particles.push(p);
      }
    };
    switch (mat) {
      case 2: // metal: bright fast sparks (bloom picks them up) + chips
        burst(8, () => [255, 170 + Math.random() * 70, 60 + Math.random() * 80], 2.6, 0.28, 0.03);
        burst(3, () => [150, 155, 165], 1.4, 0.4, 0.04);
        break;
      case 7: // plasma energy: blue-white sparks
        burst(8, () => [120 + Math.random() * 90, 200 + Math.random() * 55, 255], 2.4, 0.3, 0.032);
        break;
      case 4: // lava: sizzling embers
        burst(8, () => [255, 110 + Math.random() * 100, 30 + Math.random() * 50], 1.8, 0.45, 0.035);
        break;
      case 1: // brick: red-brown chips + dust
        burst(6, () => [150 + Math.random() * 45, 80 + Math.random() * 30, 55 + Math.random() * 20], 1.7, 0.45, 0.04);
        burst(4, () => [145, 122, 100], 0.9, 0.5, 0.05);
        break;
      case 3: // wood: splinters
        burst(6, () => [130 + Math.random() * 55, 90 + Math.random() * 30, 45 + Math.random() * 20], 1.8, 0.45, 0.04);
        burst(3, () => [110, 85, 55], 0.9, 0.5, 0.05);
        break;
      case 5: // foliage: leaf bits
        burst(7, () => [80 + Math.random() * 60, 150 + Math.random() * 60, 50 + Math.random() * 30], 1.3, 0.55, 0.04);
        break;
      case 6: // dirt: soil + grass bits
        burst(5, () => [110 + Math.random() * 30, 85 + Math.random() * 25, 55 + Math.random() * 20], 1.4, 0.45, 0.04);
        burst(3, () => [90, 130, 60], 1.1, 0.5, 0.035);
        break;
      default: // stone: grey chips + dust
        burst(6, () => [140 + Math.random() * 50, 140 + Math.random() * 50, 145 + Math.random() * 50], 1.7, 0.45, 0.04);
        burst(4, () => [120, 120, 125], 0.9, 0.5, 0.05);
        break;
    }
    // impact flash: one bright, very short-lived particle at the hit point
    const f = new Particle();
    f.x = x; f.y = y; f.z = z;
    f.dx = f.dy = f.dz = 0;
    f.life = f.maxLife = 0.07;
    f.size = 0.14;
    if (mat === 2 || mat === 7) { f.r = 255; f.g = 240; f.b = 170; }
    else if (mat === 4) { f.r = 255; f.g = 170; f.b = 60; }
    else { f.r = 255; f.g = 225; f.b = 180; }
    this.particles.push(f);
    // nearby flowers scatter petals; nearby trees shed a few leaves
    const PETALS: [number, number, number][] = [
      [235, 90, 77], [242, 209, 77], [235, 235, 242], [179, 115, 230],
    ];
    let petals = 0, leaves = 0;
    for (const pr of PROPS) {
      const dd = (pr.x - x) * (pr.x - x) + (pr.y - y) * (pr.y - y);
      if (pr.type === 4 && dd < 1.4 && petals < 5) {
        petals++;
        const p = new Particle();
        const c = PETALS[(Math.random() * PETALS.length) | 0];
        const a = Math.random() * 2 * PI;
        p.x = pr.x; p.y = pr.y; p.z = 0.22;
        p.dx = Math.cos(a) * 0.7; p.dy = Math.sin(a) * 0.7;
        p.dz = 0.7 + Math.random() * 0.5;
        p.life = p.maxLife = 0.5 + Math.random() * 0.3;
        p.size = 0.03;
        p.r = c[0]; p.g = c[1]; p.b = c[2];
        this.particles.push(p);
      } else if ((pr.type === 0 || pr.type === 1) && dd < 1.6 && leaves < 4) {
        leaves++;
        const p = new Particle();
        const a = Math.random() * 2 * PI;
        p.x = pr.x + Math.cos(a) * 0.2; p.y = pr.y + Math.sin(a) * 0.2;
        p.z = 0.9 + Math.random() * 0.4;
        p.dx = Math.cos(a) * 0.25; p.dy = Math.sin(a) * 0.25;
        p.dz = 0.1;
        p.life = p.maxLife = 0.7 + Math.random() * 0.4;
        p.size = 0.035;
        p.r = 90 + Math.random() * 50; p.g = 150 + Math.random() * 50; p.b = 55;
        this.particles.push(p);
      }
      if (petals >= 5 && leaves >= 4) break;
    }
    this.soundManager.playImpact(mat, x, y);
  }

  // Cute critters do not just fall over: they POP — a fountain of blood plus
  // a cloud of fur/feathers in the species color and a couple of grey puffs.
  spawnCritterPop(e: Enemy) {
    this.spawnBlood(e.x, e.y, 34);
    const fluff = ENEMY_FLUFF[e.type] ?? [240, 240, 240];
    for (let i = 0; i < 16; i++) {
      const p = new Particle();
      const a = Math.random() * 2 * PI;
      const sp = 0.9 + Math.random() * 2.0;
      p.x = e.x; p.y = e.y; p.z = 0.3 + Math.random() * 0.5;
      p.dx = Math.cos(a) * sp; p.dy = Math.sin(a) * sp;
      p.dz = 0.8 + Math.random() * 1.8;
      p.life = p.maxLife = 0.5 + Math.random() * 0.5;
      p.size = 0.05 + Math.random() * 0.07;
      const j = 0.85 + Math.random() * 0.3;
      p.r = fluff[0] * j; p.g = fluff[1] * j; p.b = fluff[2] * j;
      this.particles.push(p);
    }
    for (let i = 0; i < 6; i++) {
      const p = new Particle();
      const a = Math.random() * 2 * PI;
      const sp = 0.5 + Math.random() * 1.2;
      p.x = e.x; p.y = e.y; p.z = 0.3 + Math.random() * 0.4;
      p.dx = Math.cos(a) * sp; p.dy = Math.sin(a) * sp;
      p.dz = 1.0 + Math.random() * 1.6;
      p.life = p.maxLife = 0.3 + Math.random() * 0.3;
      p.size = 0.06 + Math.random() * 0.06;
      const g = 90 + Math.floor(Math.random() * 40);
      p.r = g; p.g = g; p.b = g + 5;
      this.particles.push(p);
    }
    this.shakeTimer = 0.12; this.shakeMag = 1.6;
  }

  spawnExplosion(x: number, y: number) {
    for (let i = 0; i < 18; i++) {
      const p = new Particle();
      const a = Math.random() * 2 * PI;
      const sp = 1.0 + Math.random() * 2.4;
      p.x = x; p.y = y; p.z = 0.3 + Math.random() * 0.4;
      p.dx = Math.cos(a) * sp; p.dy = Math.sin(a) * sp;
      p.dz = 1.0 + Math.random() * 2.0;
      p.life = p.maxLife = 0.35 + Math.random() * 0.45;
      p.size = 0.07 + Math.random() * 0.08;
      const t = Math.random();
      if (t < 0.33) { p.r = 255; p.g = 220; p.b = 110; }       // yellow core
      else if (t < 0.66) { p.r = 250; p.g = 120; p.b = 30; }   // orange flame
      else { p.r = 90; p.g = 90; p.b = 95; }                   // grey smoke
      this.particles.push(p);
    }
  }

  // All living targets monsters can chase/attack (host: local + remote players)
  aliveTargets(): (Player | RemotePlayer)[] {
    const list: (Player | RemotePlayer)[] = [];
    if (this.player.health > 0 && !this.deathScreen) list.push(this.player);
    for (const r of this.remotes) if (r.alive) list.push(r);
    return list;
  }

  // Every living player EXCEPT the shooter (deathmatch PvP targets).
  // The host simulates itself + remotes; clients never run this.


  // Apply damage to enemy `idx` from shooter `byId`, with kill bookkeeping
  // (attribution: only the actual killer's client counts the kill) and, in
  // multiplayer, a damage event broadcast so every peer sees the same HP.

  damagePlayer(dmg: number, fromX?: number, fromY?: number, byId = 0) {
    // Story outro is a cutscene beat: the chapter is already cleared, so
    // stray fire / melt must never kill the player and force a replay.
    if (!this.mpActive && this.story.active && this.story.phase === 'outro') return;
    if (this.invulnTimer > 0) return; // pink crystal shield: nothing lands
    if (byId) this.lastHitBy = byId;
    const before = this.player.health;
    this.player.takeHit(dmg, fromX, fromY); // (fromX, fromY) drives knockback
    // the hit arrow doubles as a source tell: orange diamond = another player
    this.player.hitPvp = byId !== 0;
    if (this.player.health < before) {
      this.soundManager.playHurt();
      // enemy melee: also a growl from the attacker's position (PvP hits stay
      // silent here — the victim's own groan is enough)
      if (!byId && fromX !== undefined && fromY !== undefined)
        this.soundManager.playEnemyAttackAt(fromX, fromY);
      this.shakeTimer = 0.2; this.shakeMag = 2.5;
      // a landed hit ends any flawless-chapter streak (campaign only)
      if (!this.mpActive) this.chapterFlawless = false;
    }
  }

  // Nova blast: every DIAMONDS_PER_NOVA diamonds collected earns one charge;
  // the touch button (right corner) or the X key detonates it, killing
  // everything within NOVA_RADIUS of the player. Host-authoritative in MP:
  // clients ask the host, who applies the damage and rebroadcasts the FX.
  useNova() {
    if (this.novaCharges <= 0 || this.deathScreen || !this.gameActive) return;
    this.novaCharges--;
    this.run.novas++;
    this.progress.novas++;
    this.checkAchievements();
    const x = this.player.x, y = this.player.y;
    if (this.mpActive && !this.mpHost) {
      this.net!.send({ t: 'nova', x, y });
    } else {
      this.applyNova(x, y, this.myId);
      if (this.mpActive) this.net!.send({ t: 'novafx', x, y }, -1);
    }
    this.novaFx(x, y);
    this.shakeTimer = 0.35; this.shakeMag = 3.0;
  }

  // Host/SP side: kill everything (enemies + DM players) inside the radius.
  applyNova(x: number, y: number, byId: number) {
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (!e.inPlay || e.state === ENTITY_DEAD) continue;
      if (Math.hypot(e.x - x, e.y - y) <= NOVA_RADIUS) applyEnemyDamage(this, i, 999, byId, x, y);
    }
    if (this.mpActive && this.mpMode === MODE_DM) {
      for (const tgt of pvpTargets(this, byId)) {
        if (Math.hypot(tgt.x - x, tgt.y - y) <= NOVA_RADIUS)
          pvpDamage(this, tgt, 999, byId, x, y);
      }
    }
  }

  // Visual + audio burst, seen by everyone who witnesses a nova.
  novaFx(x: number, y: number) {
    this.spawnExplosion(x, y);
    // double shockwave: a tight white core ring + the wide nova front
    this.ringFx(x, y, 0xffffff, 0.4, NOVA_RADIUS * 0.5, 0.35);
    this.ringFx(x, y, 0x9fe8ff, 0.6, NOVA_RADIUS * 1.05, 0.55);
    this.soundManager.playNova();
  }

  // Cosmetic 3D-world FX delegates (tracers / shockwave rings). The world is
  // private; combat.ts and the MP handlers talk to it through these.
  tracerFx(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number,
           color: number) {
    this.world?.spawnTracer(x0, y0, z0, x1, y1, z1, color);
  }
  ringFx(x: number, y: number, color: number, r0: number, r1: number, life: number) {
    this.world?.spawnRing(x, y, color, r0, r1, life);
  }

  // Brass casings ejecting sideways from shotgun / chaingun fire (pure local
  // FX: gravity arcs them onto the ground where they settle and fade).
  spawnCasings(x: number, y: number, angleDeg: number) {
    const rad = angleDeg * PI / 180;
    const rx = -Math.sin(rad), ry = Math.cos(rad); // right of facing
    for (let i = 0; i < 3; i++) {
      const p = new Particle();
      const sp = 1.2 + Math.random() * 1.2;
      p.x = x + Math.cos(rad) * 0.25;
      p.y = y + Math.sin(rad) * 0.25;
      p.z = 0.55;
      p.dx = rx * sp + (Math.random() - 0.5) * 0.5;
      p.dy = ry * sp + (Math.random() - 0.5) * 0.5;
      p.dz = 1.4 + Math.random() * 1.0;
      p.life = p.maxLife = 0.55 + Math.random() * 0.3;
      p.size = 0.028;
      p.r = 214; p.g = 168; p.b = 62;
      this.particles.push(p);
    }
  }

  // Two dust specks kicked up at the heels on each grounded footfall.
  private spawnStepDust() {
    for (let i = 0; i < 2; i++) {
      const p = new Particle();
      const a = Math.random() * 2 * PI;
      p.x = this.player.x + Math.cos(a) * 0.12;
      p.y = this.player.y + Math.sin(a) * 0.12;
      p.z = 0.06;
      p.dx = Math.cos(a) * 0.35;
      p.dy = Math.sin(a) * 0.35;
      p.dz = 0.35 + Math.random() * 0.3;
      p.life = p.maxLife = 0.3 + Math.random() * 0.2;
      p.size = 0.035;
      const g = 120 + Math.floor(Math.random() * 40);
      p.r = g; p.g = g - 15; p.b = g - 35;
      this.particles.push(p);
    }
  }

  // Muzzle smoke: two soft puffs drifting up-forward from the barrel after a
  // shot (the flash already sells the light; smoke sells the gas). Spawned
  // beyond the viewmodel so the billboards never balloon over the camera.
  spawnMuzzleSmoke(x: number, y: number, angleDeg: number) {
    const rad = angleDeg * PI / 180;
    for (let i = 0; i < 2; i++) {
      const p = new Particle();
      const off = 0.75 + Math.random() * 0.25;
      p.x = x + Math.cos(rad) * off + (Math.random() - 0.5) * 0.1;
      p.y = y + Math.sin(rad) * off + (Math.random() - 0.5) * 0.1;
      p.z = 0.45 + Math.random() * 0.1;
      p.dx = Math.cos(rad) * (0.3 + Math.random() * 0.3);
      p.dy = Math.sin(rad) * (0.3 + Math.random() * 0.3);
      p.dz = 0.3 + Math.random() * 0.25;
      p.life = p.maxLife = 0.35 + Math.random() * 0.25;
      p.size = 0.028 + Math.random() * 0.028;
      const g = 95 + Math.floor(Math.random() * 35);
      p.r = g; p.g = g; p.b = g + 5;
      this.particles.push(p);
    }
  }

  // Blast shove: push the local player away from an explosion (physics only,
  // rockets stay friendly-fire-free). Shared by local blasts and MP 'boom'.

  // Player <-> enemy body collision: both are solid, so overlapping bodies
  // push each other apart (the player's half is wall-checked, so a shove can
  // never embed them into geometry). Runs for single player, host and client.
  private collideWithEnemies() {
    if (this.deathScreen) return;
    const p = this.player;
    for (const e of this.enemies) {
      if (!e.inPlay || e.state === ENTITY_DEAD || e.state === 3 /* DYING */) continue;
      const dx = p.x - e.x, dy = p.y - e.y;
      const d2 = dx * dx + dy * dy;
      const minD = 0.65; // player radius 0.30 + enemy radius 0.35
      if (d2 < minD * minD && d2 > 0.0001) {
        const d = Math.sqrt(d2);
        const px = dx / d * (minD - d), py = dy / d * (minD - d);
        const nx = p.x + px * 0.6, ny = p.y + py * 0.6;
        if (p.canMoveTo(nx, ny)) { p.x = nx; p.y = ny; }
        const ex = e.x - px * 0.4, ey = e.y - py * 0.4;
        if (e.bodyFree(ex, ey)) { e.x = ex; e.y = ey; }
      }
    }
  }

  // Weapon ownership + ammo check; decrements the weapon's OWN stash.
  // False = cannot fire (empty magazine for that specific weapon).
  consumeAmmo(wp: number): boolean {
    const p = this.player;
    switch (wp) {
      case WEAPON_FIST: return true;
      case WEAPON_PISTOL:
        if (p.bullets <= 0) return false; p.bullets--; return true;
      case WEAPON_CHAINGUN:
        if (p.belts <= 0) return false; p.belts--; return true;
      case WEAPON_SHOTGUN:
        if (!p.ownsShotgun || p.shells < 2) return false; p.shells -= 2; return true;
      case WEAPON_ROCKET_LAUNCHER:
        if (!p.ownsRocket || p.rocketAmmo <= 0) return false; p.rocketAmmo--; return true;
      case WEAPON_PLASMA:
        if (!p.ownsPlasma || p.plasmaAmmo <= 0) return false; p.plasmaAmmo--; return true;
      case WEAPON_BFG:
        if (!p.ownsBfg || p.bfgAmmo <= 0) return false; p.bfgAmmo--; return true;
    }
    return false;
  }


  // Tell the host about a shot (MP client). Hitscan weapons send origin+angle,
  // projectile weapons send spawn direction; the host validates and simulates.

  // Fire a weapon from (ox, oy) along angleDeg. shooterId: 1 = host/self,
  // 2+ = remote player (host applies their shots authoritatively).

  // Hitscan: damage all alive enemies within a cone (half-angle deg) and range,
  // with wall occlusion check. In deathmatch the same cone also shreds other
  // players. Broadcasts damage events in multiplayer.


  // ---- survival waves (host-authoritative) ----------------------------------

  private updateSurvival(dt: number) {
    if (this.waveState === 'intermission') {
      this.waveTimer -= dt;
      if (this.waveTimer <= 0) {
        this.wave++;
        this.spawnWave(this.wave);
        this.waveState = 'active';
        this.addMessage(t('hud.wave') + ' ' + this.wave + ' ' + t('msg.wavein'), 0xff60e060);
      }
    } else {
      let alive = 0;
      for (const e of this.enemies)
        if (e.inPlay && e.state < ENTITY_DYING) alive++;
      if (alive === 0) {
        this.waveState = 'intermission';
        this.waveTimer = 5;
        this.addMessage(t('hud.wave') + ' ' + this.wave + ' ' + t('msg.waveclear'), 0xff60e060);
        if (this.wave > this.progress.bestWave) this.progress.bestWave = this.wave;
        this.awardXp(xpWave(this.wave));
        this.checkAchievements();
      }
    }
  }

  // Spawn wave `n`: bigger with every wave and every extra player, placed at
  // spawn points FAR from living players (and preferably out of their sight).
  private spawnWave(n: number) {
    const players = Math.max(1, this.aliveTargets().length);
    const count = Math.min(MAX_ENEMIES, 8 + 2 * n + 3 * (players - 1));
    const pts = this.pickSpawnPoints(count, 12);
    const spawned: Enemy[] = [];
    for (const [x, y] of pts) {
      // free slot = never used OR a settled corpse from an earlier wave
      const slot = this.enemies.find(e => !e.inPlay || e.state === ENTITY_DEAD);
      if (!slot) break;
      const [sx, sy] = this.nudgeSpawn(slot, x, y);
      slot.reset(sx, sy, this.waveType(n));
      applyDifficulty(this, slot);
      spawned.push(slot);
    }
    // from wave 3 on, a fat elite joins most waves (more often as they climb)
    if (n >= 3 && spawned.length > 0 && Math.random() < Math.min(0.7, 0.2 + n * 0.06)) {
      applyElite(spawned[(Math.random() * spawned.length) | 0]);
    }
  }

  // Monster mix ramps up with the wave: starter critters first, the heavier
  // and ranged ones (panda, penguin, fennec, hamster) late.
  private waveType(n: number): number {
    const pool =
      n <= 2 ? [0, 0, 2, 2, 6] :
      n <= 4 ? [0, 1, 2, 2, 3, 5, 6, 6, 11] :
      n <= 6 ? [0, 1, 2, 3, 3, 5, 6, 8, 8, 10, 12] :
               [1, 2, 3, 4, 5, 6, 8, 9, 9, 7, 10, 11, 12, 12];
    return pool[(Math.random() * pool.length) | 0];
  }

  // Smarter spawn placement: prefer points far from every living player and
  // without line of sight (monsters should march in, not pop into view).
  // Relaxes the distance requirement until enough points are found.
  pickSpawnPoints(n: number, minDist: number): [number, number][] {
    const targets = this.aliveTargets();
    const out: [number, number][] = [];
    for (const minD of [minDist, 8, 4, 0]) {
      const candidates: { x: number; y: number; score: number }[] = [];
      for (const [sx, sy] of ENEMY_SPAWNS) {
        const x = sx + 0.5, y = sy + 0.5;
        let dMin = Infinity, los = 0;
        for (const t of targets) {
          const d = Math.hypot(t.x - x, t.y - y);
          if (d < dMin) dMin = d;
          if (d < 18 && this.lineOfSight(x, y, t.x, t.y)) los++;
        }
        if (dMin >= minD) candidates.push({ x, y, score: los * 100 + Math.random() });
      }
      candidates.sort((a, b) => a.score - b.score);
      for (const c of candidates) {
        if (out.length >= n) break;
        if (out.some(o => Math.hypot(o[0] - c.x, o[1] - c.y) < 3)) continue; // spread out
        out.push([c.x, c.y]);
      }
      if (out.length >= n) break;
    }
    while (out.length < n) {
      const [sx, sy] = ENEMY_SPAWNS[(Math.random() * ENEMY_SPAWNS.length) | 0];
      out.push([sx + 0.5, sy + 0.5]);
    }
    return out;
  }

  // Pickup director: the stash (weapons, meds, ammo) is not a fixed set
  // either — taken items are replaced over time and the pace ramps with the
  // game clock. The authoritative side (host / single player) seeds and
  // refills; clients learn the active set from the snapshots.
  private updatePickupDirector(dt: number) {
    this.pickupTimer -= dt;
    if (this.pickupTimer > 0) return;
    this.pickupTimer = this.pickupInterval();
    const active = this.pickups.filter(p => p.active).length;
    const cap = Math.min(this.pickups.length, 14 + Math.floor(this.gameTime / 30));
    if (active >= cap) return;
    const free: number[] = [];
    this.pickups.forEach((p, i) => {
      if (!p.active && this.pkCooldown[i] <= this.gameTime) free.push(i);
    });
    if (free.length === 0) return;
    const i = free[(Math.random() * free.length) | 0];
    this.activatePickup(i);
  }

  private pickupInterval(): number {
    return Math.max(2.0, 6.5 - this.gameTime * 0.02);
  }

  // Meds, armor, ammo and guns in roughly equal measure (table + weights
  // live in rollPickupType so unit tests can pin them)
  private pickupType(): number {
    return rollPickupType(this.mpActive && this.mpMode === MODE_DM);
  }

  activatePickup(i: number) {
    const p = this.pickups[i];
    p.reset(PICKUP_SPAWNS[i][0] + 0.5, PICKUP_SPAWNS[i][1] + 0.5, this.pickupType());
    p.bobPhase = 0;
  }

  private seedPickups(n: number) {
    const free: number[] = [];
    this.pickups.forEach((p, i) => { if (!p.active) free.push(i); });
    for (let k = 0; k < n && free.length > 0; k++) {
      const j = (Math.random() * free.length) | 0;
      this.activatePickup(free[j]);
      free.splice(j, 1);
    }
  }

  // Survival / co-op: everyone down at the same time = game over (host decides).
  private checkGameOver() {
    let anyAlive = this.player.health > 0 && !this.deathScreen;
    if (!anyAlive)
      for (const r of this.remotes) if (r.alive) { anyAlive = true; break; }
    if (anyAlive) return;
    this.gameOverScreen = true;
    this.saveBest(); // whole team down: the run is over, keep the record
    this.soundManager.playEnemyDeath();
    this.net!.send({ t: 'gameover', wv: this.wave }, -1);
  }

  // When a monster spots a player, nearby idle monsters wake up too (the
  // alarm spreads — no more lone wolves wandering while a horde chews the
  // rest of the team).
  private propagateAlert(src: Enemy) {
    const queue: Enemy[] = [src];
    while (queue.length > 0) {
      const e = queue.shift()!;
      for (const o of this.enemies) {
        if (o === e || !o.inPlay || o.alertNotified || o.state !== ENTITY_IDLE) continue;
        if (Math.hypot(o.x - e.x, o.y - e.y) > 8) continue;
        o.alerted = true;
        o.alertNotified = true;
        o.state = ENTITY_WALKING;
        queue.push(o);
      }
    }
  }

  // Summoner boss brood: wake up to two free pool slots right next to the
  // boss (never inside geometry, never on top of the player). Minions use
  // the normal horde species table + difficulty scaling, so the call stays
  // relevant as the run ramps up.
  private bossBrood(src: Enemy) {
    let spawned = 0;
    for (const slot of this.enemies) {
      if (spawned >= 2) break;
      // free slot = never played or a finished corpse (the director recycles
      // both); never the summoner itself
      if (slot === src || (slot.inPlay && slot.state !== ENTITY_DEAD)) continue;
      // ring of candidate spots around the boss, biased away from the player
      let bx = src.x, by = src.y;
      for (let a = 0; a < 10; a++) {
        const ang = Math.random() * 2 * PI;
        const r = 1.3 + Math.random() * 1.4;
        const cx = src.x + Math.cos(ang) * r, cy = src.y + Math.sin(ang) * r;
        const pd = Math.hypot(cx - this.player.x, cy - this.player.y);
        if (slot.bodyFree(cx, cy) && pd > 2.5) { bx = cx; by = cy; break; }
        if (a === 9 && slot.bodyFree(cx, cy)) { bx = cx; by = cy; } // last resort
      }
      const [sx, sy] = this.nudgeSpawn(slot, bx, by);
      slot.reset(sx, sy, this.hordeType());
      applyDifficulty(this, slot);
      spawned++;
    }
    if (spawned > 0) this.addMessage('BROOD SUMMONED!', 0xffe070ff);
  }

  update(dt: number) {
    // Gamepad is polled first: it drives movement below and its own edge
    // buttons (pause/respawn/nova/weapon cycle) even on end screens.
    this.pollGamepad(dt);
    // Touch look is consumed even while paused so deltas never accumulate
    if (touch.enabled && (touch.lookDX !== 0 || touch.lookDY !== 0)) {
      const k = settings.touchSens;
      this.onMouseMove(touch.lookDX * k, touch.lookDY * k);
      touch.lookDX = 0; touch.lookDY = 0;
    }
    // Net messages/snapshots flow even while paused (the world must not stall)
    this.mpProcess(dt);
    // Host gone: freeze everything behind an explanatory screen, then leave
    if (this.hostLost) {
      this.updateParticles(dt);
      this.updateTimers(dt);
      this.hostLostT -= dt;
      if (this.hostLostT <= 0) this.onHostLost?.();
      return;
    }
    if (!this.gameActive || this.paused) return;
    if (this.victoryScreen) {
      this.updateParticles(dt);
      // host: the DM vote auto-starts the new round once everybody voted
      if (this.mpHost && this.mpMode === MODE_DM && this.allVoted()) this.mpNewGame();
      return;
    }
    if (this.gameOverScreen) { this.updateParticles(dt); this.updateTimers(dt); return; }
    // A dead client stops simulating; the dead HOST must NOT freeze the
    // authoritative world — it keeps running until it respawns.
    if (this.deathScreen && !(this.mpActive && this.mpHost)) {
      this.tickRespawn(dt);
      this.updateParticles(dt);
      this.updateTimers(dt);
      return;
    }
    this.gameTime += dt;

    // Movement input: rebindable keys (settings.keybinds), engine arrows as
    // always-on fallback for turning, Shift sprint, gamepad sticks additive.
    let fwd = 0, strafe = 0, turn = 0;
    let sprint = false;
    if (!this.deathScreen) {
      const kb = settings.keybinds;
      if (keys.current[kb.forward] || keys.current['ArrowUp']) fwd = 1;
      if (keys.current[kb.back] || keys.current['ArrowDown']) fwd = -1;
      if (keys.current[kb.left]) strafe = -1;
      if (keys.current[kb.right]) strafe = 1;
      if (keys.current[kb.turnLeft] || keys.current['ArrowLeft']) turn = -1;
      if (keys.current[kb.turnRight] || keys.current['ArrowRight']) turn = 1;
      sprint = keys.current[kb.sprint] || keys.current['ShiftLeft'] || keys.current['ShiftRight'];
      if (touch.enabled) {
        fwd = Math.max(-1, Math.min(1, fwd + touch.fwd));
        strafe = Math.max(-1, Math.min(1, strafe + touch.strafe));
      }
      if (this.pad.active) {
        fwd = Math.max(-1, Math.min(1, fwd + this.pad.fwd));
        strafe = Math.max(-1, Math.min(1, strafe + this.pad.strafe));
        sprint = sprint || this.pad.sprint;
      }
    }

    this.player.update(dt, fwd, strafe, turn, sprint);
    // positional audio listener: world sounds pan/attenuate from here
    this.soundManager.setListener(this.player.x, this.player.y, this.player.angle);

    // Ground lava burns whoever stands in it. Local-player burn is
    // authoritative on the host/SP (host also burns remotes below and sends
    // phit); enemies burn on the host/SP only, in discrete 20 dmg / 0.5 s
    // chunks so MP doesn't broadcast a damage event every single frame.
    if ((!this.mpActive || this.mpHost) && !this.deathScreen && !this.victoryScreen &&
        lavaAt(this.player.x, this.player.y)) {
      this.lavaBurnT -= dt;
      if (this.lavaBurnT <= 0) {
        this.lavaBurnT = 0.5;
        this.damagePlayer(12);
      }
    } else {
      this.lavaBurnT = 0;
    }
    if (!this.mpActive || this.mpHost) {
      for (let i = 0; i < this.enemies.length; i++) {
        const e = this.enemies[i];
        if (e.inPlay && e.state < ENTITY_DYING && lavaAt(e.x, e.y)) {
          e.lavaBurnT -= dt;
          if (e.lavaBurnT <= 0) {
            e.lavaBurnT = 0.5;
            applyEnemyDamage(this, i, 20, 0, e.x, e.y);
          }
        } else {
          e.lavaBurnT = 0;
        }
      }
    }

    // ambient mix (P2 #13): district crossfade + night drone, 2 Hz is plenty
    this.ambientTimer -= dt;
    if (this.ambientTimer <= 0) {
      this.ambientTimer = 0.5;
      this.soundManager.setAmbientZone(zoneAt(this.player.x, this.player.y));
      const phase = (this.gameTime / DAY_LENGTH) % 1;
      const day = 0.5 + 0.5 * Math.cos(phase * PI * 2); // same curve as scene3d
      this.soundManager.setNightAmount(1 - day);
      // music intensity: critters closing in + your own fragile state
      let near = 0;
      for (const e of this.enemies) {
        if (!e.inPlay || e.state >= 3) continue;
        if (Math.hypot(e.x - this.player.x, e.y - this.player.y) < 14) near++;
      }
      const hpLow = this.player.health < 35 ? 0.4 : 0;
      this.soundManager.setMusicIntensity(Math.min(1, near / 8 + hpLow));
    }

    // ambient motes: sunlit dust drifting around the player on clear days —
    // a slow particle rain of pollen that makes open ground feel inhabited
    this.moteTimer -= dt;
    if (this.moteTimer <= 0) {
      this.moteTimer = 0.5;
      const phase = (this.gameTime / DAY_LENGTH) % 1;
      const day = 0.5 + 0.5 * Math.cos(phase * PI * 2);
      if (day > 0.35 && this.weatherWanted === 0 && !this.deathScreen) {
        const p = new Particle();
        const a = Math.random() * 2 * PI;
        const r = 2 + Math.random() * 5;
        p.x = this.player.x + Math.cos(a) * r;
        p.y = this.player.y + Math.sin(a) * r;
        p.z = 0.4 + Math.random() * 0.9;
        p.dx = (Math.random() - 0.5) * 0.15;
        p.dy = (Math.random() - 0.5) * 0.15;
        p.dz = -0.05;
        p.life = p.maxLife = 2.2;
        p.size = 0.02;
        p.r = 255; p.g = 244; p.b = 200;
        this.particles.push(p);
      }
    }

    // Weather cycle (P2 #12): a 5-minute day with a rain window at 70-95%.
    // Cosmetic only — every peer runs its own schedule, no sync needed.
    const wTarget = this.weatherForced >= 0 ? this.weatherForced
      : ((this.gameTime / 300) % 1 >= 0.7 && (this.gameTime / 300) % 1 < 0.95 ? 1 : 0);
    if (wTarget !== this.weatherWanted) {
      this.weatherWanted = wTarget;
      this.world?.setWeather(wTarget);
    }

    // Footsteps: one step per half cycle of the head-bob
    if (this.player.moving && !this.deathScreen) {
      const bucket = Math.floor(this.player.bobPhase / PI);
      if (bucket !== this.lastStepBucket) {
        this.lastStepBucket = bucket;
        this.soundManager.playStep();
        if (this.player.grounded) this.spawnStepDust();
      }
    }

    // Solid bodies: the player can't walk through (or let enemies walk
    // through) living mobs — push overlapping pairs apart
    this.collideWithEnemies();

    // Held trigger auto-fires at the weapon's fire rate: touch FIRE button,
    // gamepad RT and the held mouse button all feed shoot() every frame and
    // the shootTimer gate spaces the shots.
    if ((touch.enabled && touch.firing) || this.mouseFiring) this.shoot();

    if (this.mpActive && !this.mpHost) {
      // MP client: the host owns enemies, projectiles and pickup state.
      // We simulate only our own player, send transforms, run local FX.
      this.checkPickups(dt);
      this.updateParticles(dt);
      this.updateTimers(dt);
      if (this.player.health <= 0 && !this.deathScreen) {
        this.player.health = 0;
        this.player.deaths++;
        this.deathScreen = true;
        this.respawnTimer = this.mpMode === MODE_DM ? DM_RESPAWN_DELAY : COOP_RESPAWN_DELAY;
        if (!this.mpActive) this.saveBest(); // SP: endless run ends here
        this.net!.send({ t: 'dead' });
      }
      return;
    }

    // Monsters chase the nearest living player (host: including remote players)
    for (const e of this.enemies) {
      if (!e.inPlay) continue;
      let best: Player | RemotePlayer = this.player;
      if (this.mpActive) {
        let bd = (e.x - this.player.x) ** 2 + (e.y - this.player.y) ** 2;
        for (const r of this.remotes) {
          if (!r.alive) continue;
          const d = (e.x - r.x) ** 2 + (e.y - r.y) ** 2;
          if (d < bd) { bd = d; best = r; }
        }
      }
      const hp0 = this.player.health;
      if (best === this.player) {
        // Route local melee through damagePlayer so crystal invulnerability
        // (invulnTimer) and hurt feedback apply exactly like ranged damage.
        // Quaker bosses slam the ground with every landed hit: shockwave ring
        // + a shove that breaks the player's follow-up spacing.
        e.update(dt, best, (dmg, fx, fy) => {
          this.damagePlayer(dmg, fx, fy);
          if (e.bossTrait === BOSS_TRAIT_QUAKER) {
            this.ringFx(e.x, e.y, 0xffa050, 0.4, 2.6, 0.35);
            const kdx = this.player.x - e.x, kdy = this.player.y - e.y;
            const kd = Math.hypot(kdx, kdy) || 1;
            this.player.kick(kdx / kd * 4.5, kdy / kd * 4.5);
            this.shakeTimer = 0.25; this.shakeMag = 2.0;
          }
        });
      } else {
        e.update(dt, best as unknown as Player);
      }
      // Boss enrage announcement: one-shot feed beat when the phase flips
      if (e.enragePending) {
        e.enragePending = false;
        this.addMessage((e.bossName || 'BOSS') + ' IS ENRAGED!', 0xffff4040);
        this.soundManager.playEnemyAttackAt(e.x, e.y);
        this.shakeTimer = 0.3; this.shakeMag = 2.0;
      }
      // Summoner bosses call brood: wake free pool slots near the boss
      if (e.summonRequest) {
        e.summonRequest = false;
        this.bossBrood(e);
      }
      // Melee swing release (entities.ts stamps damageDealt): consume it here —
      // growl from the attacker's position, plus the pain response when it
      // actually hurt us (i-frames/invuln can absorb the hit; the swing stays
      // audible). Local hits that landed already played their sounds/shake
      // inside damagePlayer, so only add the whiff sound when nothing landed.
      if (e.damageDealt > 0) {
        e.damageDealt = 0;
        if (!(best === this.player && this.player.health < hp0))
          this.soundManager.playEnemyAttackAt(e.x, e.y);
      }
      if (e.state === ENTITY_WALKING || e.state === ENTITY_ATTACKING) {
        // Remember the last known target position (fireball aim, pursuit)
        e.targetX = best.x; e.targetY = best.y;
      }
      // first sighting -> wake the neighbourhood
      if (e.alerted && !e.alertNotified) {
        e.alertNotified = true;
        this.propagateAlert(e);
      }
    }
    // crowd physics: push overlapping mob bodies apart (one pass per frame)
    separateEnemies(this.enemies);

    // Ranged monsters release fireballs toward their last known target
    for (const e of this.enemies) {
      if (!e.inPlay || !e.fireRequest) continue;
      e.fireRequest = false;
      const dx = e.targetX - e.x, dy = e.targetY - e.y;
      const d = Math.hypot(dx, dy);
      if (d > 0.01) {
        const p = new Projectile();
        p.x = e.x; p.y = e.y;
        p.dx = dx / d; p.dy = dy / d;
        p.speed = 4.5;
        p.damage = Math.min(25, e.damage) * e.dmgMul; // fireballs hurt a bit less
        p.lifetime = 4;
        p.active = true; p.owner = 0; p.type = 2;
        this.projectiles.push(p);
      }
    }

    // Survival waves (host only; clients learn the wave from snapshots)
    if (this.mpActive && this.mpHost && this.mpMode === MODE_SURVIVAL
      && !this.gameOverScreen) {
      this.updateSurvival(dt);
    }

    // Continuous horde director (single player + co-op): monsters trickle in
    // forever, faster the longer the game runs. No fixed roster to clear.
    if ((!this.mpActive || this.mpMode === MODE_COOP) && !this.gameOverScreen) {
      updateSpawnDirector(this, dt);
    }
    // Pickup director: weapons/meds/ammo keep flowing in, pace ramps with time
    if (!this.gameOverScreen) this.updatePickupDirector(dt);

    // Host: authoritative melt burn for remote players + broadcast melee/PvP/
    // lava damage landed on them; the host owns their HP and detects death.
    if (this.mpActive && this.mpHost) {
      for (const r of this.remotes) {
        if (r.alive && lavaAt(r.x, r.y)) {
          r.lavaBurnT -= dt;
          if (r.lavaBurnT <= 0) {
            r.lavaBurnT = 0.5;
            r.takeHit(12);
          }
        } else {
          r.lavaBurnT = 0;
        }
        for (const h of r.pendingHits)
          this.net!.send({ t: 'phit', p: r.id, amt: h.amt, by: h.by, x: h.x, y: h.y });
        r.pendingHits.length = 0;
        if (r.alive && r.hp <= 0) this.hostKillRemote(r, r.lastHitBy);
      }
    }

    // Separation: push overlapping monsters apart
    for (let i = 0; i < this.enemies.length; i++) {
      const a = this.enemies[i];
      if (!a.inPlay || a.state === ENTITY_DEAD || a.state === 3 /* DYING */) continue;
      for (let j = i + 1; j < this.enemies.length; j++) {
        const b = this.enemies[j];
        if (!b.inPlay || b.state === ENTITY_DEAD || b.state === 3) continue;
        const dx = b.x - a.x, dy = b.y - a.y;
        const d2 = dx * dx + dy * dy;
        const minD = 0.7;
        if (d2 < minD * minD && d2 > 0.0001) {
          const d = Math.sqrt(d2);
          const push = (minD - d) * 0.5;
          const px = dx / d * push, py = dy / d * push;
          // never shove a mob into wall geometry
          if (a.bodyFree(a.x - px, a.y - py)) { a.x -= px; a.y -= py; }
          if (b.bodyFree(b.x + px, b.y + py)) { b.x += px; b.y += py; }
        }
      }
    }

    for (const p of this.projectiles) {
      const wasActive = p.active;
      p.update(dt);
      // Rocket that vanished (wall/lifetime) explodes with splash
      if (wasActive && !p.active && p.type === 0 && p.owner > 0)
        explodeRocket(this, p.x, p.y, p.owner);
      else if (wasActive && !p.active && p.impHit) {
        // Plasma bolt / enemy fireball died on geometry: impact sparks at the
        // blocked point. Only the simulating side (SP / host) spawns; the host
        // relays 'impfx' so every peer sees the shot stick to the wall.
        const m = p.type === 1 ? 7 : 4;
        this.spawnImpactFx(p.impX, p.impY, 0.4, m, p.dx, p.dy);
        if (this.mpActive && this.mpHost)
          this.net!.send({ t: 'impfx', x: +p.impX.toFixed(2), y: +p.impY.toFixed(2), m }, -1);
      }
      // Enemy fireballs hit any living player (host: local + remote)
      if (p.active && p.owner === 0) {
        for (const tgt of this.aliveTargets()) {
          const dx = tgt.x - p.x, dy = tgt.y - p.y;
          if (dx * dx + dy * dy < 0.25) {
            p.active = false;
            this.spawnExplosion(p.x, p.y);
            if (tgt instanceof Player)
              this.damagePlayer(p.damage, p.x - p.dx, p.y - p.dy); // shove along the bolt's flight
            else tgt.takeHit(p.damage, p.x - p.dx, p.y - p.dy); // queued, broadcast as phit
            break;
          }
        }
      }
      // Player projectiles hit enemies...
      if (p.active && p.owner > 0) {
        for (let i = 0; i < this.enemies.length; i++) {
          const e = this.enemies[i];
          if (!e.inPlay || e.state === ENTITY_DEAD) continue;
          const dx = e.x - p.x, dy = e.y - p.y;
          if (dx * dx + dy * dy < 0.6) {
            if (p.type === 0) { // rocket: splash
              p.active = false;
              explodeRocket(this, p.x, p.y, p.owner);
            } else {
              // plasma bolt: wp credits the plasma mastery table
              applyEnemyDamage(this, i, p.damage, p.owner, p.x - p.dx, p.y - p.dy,
                WEAPON_PLASMA);
              this.spawnBlood(e.x, e.y, 4);
              if (p.owner === this.myId) {
                this.player.shotsHit++;
                this.hitMarker = 0.18;
                this.soundManager.playHit();
              }
              p.active = false;
            }
            break;
          }
        }
        // ...and in deathmatch, other players
        if (p.active && this.mpActive && this.mpMode === MODE_DM) {
          for (const tgt of pvpTargets(this, p.owner)) {
            const dx = tgt.x - p.x, dy = tgt.y - p.y;
            if (dx * dx + dy * dy < 0.5) {
              if (p.type === 0) {
                p.active = false;
                explodeRocket(this, p.x, p.y, p.owner);
              } else {
                pvpDamage(this, tgt, p.damage, p.owner, p.x - p.dx, p.y - p.dy);
                this.spawnBlood(tgt.x, tgt.y, 4);
                if (p.owner === this.myId) {
                  this.player.shotsHit++;
                  this.hitMarker = 0.18;
                  this.soundManager.playHit();
                }
                p.active = false;
              }
              break;
            }
          }
        }
      }
    }
    this.projectiles = this.projectiles.filter(p => p.active);

    this.checkPickups(dt);

    this.updateParticles(dt);
    this.updateTimers(dt);
    // Single-player campaign goals / chapter progression / boss checks
    if (!this.mpActive) updateStory(this, dt);

    // own death / respawn countdown
    if (this.deathScreen) this.tickRespawn(dt);

    // win / lose conditions (endless modes: no victory screen — the horde
    // never runs out; the match ends on team wipe or the DM frag limit)
    if (this.mpActive && this.mpHost) {
      if (this.mpMode !== MODE_DM && !this.gameOverScreen) this.checkGameOver();
    }
    if (!this.deathScreen && this.player.health <= 0) {
      this.ownDeath();
    }
  }

  // Own death: MP players respawn automatically after a short countdown
  // (deathmatch picks a random safe spot — a kill never ends the game).
  private ownDeath() {
    this.player.health = 0;
    this.player.deaths++;
    this.deathScreen = true;
    if (!this.mpActive) {
      // single player: R restarts the level; bank lifetime stats first
      // (bankedTime keeps a later victory from double-counting this time)
      this.bankProgress(false);
      return;
    }
    this.respawnTimer = this.mpMode === MODE_DM ? DM_RESPAWN_DELAY : COOP_RESPAWN_DELAY;
    if (this.mpHost) {
      const killer = this.lastHitBy;
      this.lastHitBy = 0;
      if (this.mpMode === MODE_DM) {
        const kn = killer > 0 ? this.playerName(killer) : '';
        if (killer > 0 && killer !== this.myId) {
          const f = this.addFrag(killer);
          this.net!.send({ t: 'dmkill', k: killer, v: this.myId, kn, vn: this.myName }, -1);
          if (f && f.frags >= FRAG_LIMIT) { this.dmWin(killer, f.name); return; }
        } else {
          this.net!.send({ t: 'dmkill', k: killer, v: this.myId, kn, vn: this.myName }, -1);
        }
      } else {
        this.net!.send({ t: 'dead', p: this.myId }, -1);
      }
    } else {
      this.net!.send({ t: 'dead' });
    }
  }

  // Host: a remote player's HP hit zero. Deathmatch credits the killer and
  // checks the frag limit; other modes just announce the death.
  hostKillRemote(r: RemotePlayer, killerId: number) {
    r.alive = false;
    r.hp = 0;
    r.deaths++;
    r.lavaBurnT = 0;
    if (this.mpMode === MODE_DM) {
      const kn = killerId > 0 ? this.playerName(killerId) : '';
      if (killerId > 0 && killerId !== r.id) {
        const f = this.addFrag(killerId);
        this.addMessage(kn + ' FRAGGED ' + r.name, 0xffff8040);
        this.net!.send({ t: 'dmkill', k: killerId, v: r.id, kn, vn: r.name }, -1);
        if (f && f.frags >= FRAG_LIMIT) { this.dmWin(killerId, f.name); return; }
      } else {
        this.addMessage(r.name + ' DIED', 0xffe06060);
        this.net!.send({ t: 'dmkill', k: killerId, v: r.id, kn, vn: r.name }, -1);
      }
    } else {
      this.addMessage(r.name + ' DIED', 0xffe06060);
      this.net!.send({ t: 'dead', p: r.id }, -1);
    }
  }

  // Deathmatch victory: first to the frag limit. The victory screen doubles
  // as the next-round vote (P1 #9): R/tap starts with the majority, and
  // everyone voting auto-starts the new round right away.
  private dmWin(id: number, name: string) {
    this.winnerName = name;
    this.victoryScreen = true;
    this.deathScreen = false;
    this.saveBest();
    this.soundManager.playVictory();
    this.votes.length = 0;
    this.myVote = 0;
    this.net!.send({ t: 'dmwin', p: id, name }, -1);
  }

  // Cast/replace my vote for the next DM round mode (1..3 -> CO-OP/SURVIVAL/DM)
  private castVote(m: number) {
    if (!this.victoryScreen || !this.mpActive || this.mpMode !== MODE_DM) return;
    if (m < 1 || m > 3) return;
    this.myVote = m;
    if (this.mpHost) this.votes[this.myId] = m;
    else this.net!.send({ t: 'vote', m });
    this.soundManager.playPickup(); // small confirmation blip
  }

  // Majority pick among all connected players; 0 = tie or nobody voted
  private voteMajority(): number {
    const cnt = [0, 0, 0];
    for (const pid of this.voteIds()) {
      const v = pid === this.myId ? this.myVote : (this.votes[pid] | 0);
      if (v >= 1 && v <= 3) cnt[v - 1]++;
    }
    let best = -1, bestN = 0, tie = false;
    for (let i = 0; i < 3; i++) {
      if (cnt[i] > bestN) { bestN = cnt[i]; best = i; tie = false; }
      else if (cnt[i] === bestN && bestN > 0) tie = true;
    }
    return tie || best < 0 ? 0 : best + 1;
  }

  voteIds(): number[] {
    return [this.myId, ...this.remotes.map(r => r.id)];
  }

  // Every connected player has cast a vote (auto-start condition)
  private allVoted(): boolean {
    return this.voteIds().every(pid => {
      const v = pid === this.myId ? this.myVote : (this.votes[pid] | 0);
      return v >= 1 && v <= 3;
    });
  }

  // Tap routing on end screens: the MAIN MENU button exits to the menu,
  // inside a DM vote option casts a vote, else = the classic screen action
  // (new round / respawn / retry). Maps CSS px -> render px.
  screenTap(cx: number, cy: number) {
    let rx = 0, ry = 0;
    if (this.canvasEl) {
      const rect = this.canvasEl.getBoundingClientRect();
      rx = (cx - rect.left) / rect.width * RENDER_W;
      ry = (cy - rect.top) / rect.height * RENDER_H;
    }
    if (this.menuRect &&
        rx >= this.menuRect.x && rx <= this.menuRect.x + this.menuRect.w &&
        ry >= this.menuRect.y && ry <= this.menuRect.y + this.menuRect.h) {
      this.onQuitToMenu?.();
      return;
    }
    if (this.victoryScreen && this.mpActive && this.mpMode === MODE_DM && this.canvasEl) {
      for (const vr of this.voteRects) {
        if (rx >= vr.x && rx <= vr.x + vr.w && ry >= vr.y && ry <= vr.y + vr.h) {
          this.castVote(vr.m);
          return;
        }
      }
    }
    this.screenAction();
  }

  // Host-side frag bookkeeping (the host is the scoreboard authority)
  private addFrag(id: number): { name: string; frags: number } | null {
    if (id === this.myId) {
      this.player.frags++;
      this.awardXp(XP_FRAG);
      this.checkAchievements();
      return { name: this.myName, frags: this.player.frags };
    }
    const r = this.remotes.find(r => r.id === id);
    if (r) { r.frags++; return { name: r.name, frags: r.frags }; }
    return null;
  }

  playerName(id: number): string {
    if (id === this.myId) return this.myName;
    return this.remotes.find(r => r.id === id)?.name ?? ('P' + id);
  }

  // Respawn countdown tick (runs on death screens in MP)
  private tickRespawn(dt: number) {
    if (!this.mpActive || !this.deathScreen) return;
    this.respawnTimer -= dt;
    if (this.respawnTimer <= 0) this.respawn();
  }
  // Pickup proximity + effects. Everyone applies effects locally; MP clients
  // also notify the host, which keeps the authoritative "taken" set.
  // Inactive pickups stay in the array so indices remain stable for the net.
  private checkPickups(dt: number) {
    if (this.deathScreen) return; // a dead player picks nothing up
    for (const p of this.pickups) p.update(dt);
    for (let pi = 0; pi < this.pickups.length; pi++) {
      const p = this.pickups[pi];
      if (!p.active) continue;
      const dx = p.x - this.player.x, dy = p.y - this.player.y;
      if (dx * dx + dy * dy < 0.5) {
        const pl = this.player;
        let took = false, newGun = false;
        switch (p.type) {
          case PICKUP_HEALTH:
            if (pl.health < 100) { pl.health = Math.min(100, pl.health + 25); this.addMessage(t('msg.health'), 0xff50e050); took = true; }
            break;
          case PICKUP_ARMOR:
            if (pl.armor < 100) { pl.armor = Math.min(100, pl.armor + 50); this.addMessage(t('msg.armor'), 0xff40c0e0); took = true; }
            break;
          case PICKUP_AMMO:
            pl.bullets += 10; this.addMessage(t('msg.bullets'), 0xffe8d060); took = true;
            break;
          case PICKUP_SHELLS:
            pl.shells += 6; this.addMessage(t('msg.shells'), 0xffe8a060); took = true;
            break;
          case PICKUP_BELTS:
            pl.belts += 30; this.addMessage(t('msg.belts'), 0xffa0e060); took = true;
            break;
          case PICKUP_ROCKET_GUN:
            if (!pl.ownsRocket) {
              pl.ownsRocket = true; pl.rocketAmmo += 5;
              this.addMessage(t('msg.rocketgun'), 0xfff09040);
              if (pl.currentWeapon !== WEAPON_SHOTGUN && pl.currentWeapon !== WEAPON_CHAINGUN)
                pl.currentWeapon = WEAPON_ROCKET_LAUNCHER;
              took = true; newGun = true;
            } else { pl.rocketAmmo += 5; this.addMessage(t('msg.rockets5'), 0xfff09040); took = true; }
            break;
          case PICKUP_PLASMA_GUN:
            if (!pl.ownsPlasma) {
              pl.ownsPlasma = true; pl.plasmaAmmo += 20;
              this.addMessage(t('msg.plasmagun'), 0xff60c8f0);
              if (pl.currentWeapon !== WEAPON_SHOTGUN && pl.currentWeapon !== WEAPON_CHAINGUN)
                pl.currentWeapon = WEAPON_PLASMA;
              took = true; newGun = true;
            } else { pl.plasmaAmmo += 20; this.addMessage(t('msg.cells20'), 0xff60c8f0); took = true; }
            break;
          case PICKUP_BFG:
            if (!pl.ownsBfg) {
              pl.ownsBfg = true; pl.bfgAmmo += 3;
              this.addMessage(t('msg.bfggun'), 0xff70f070);
              pl.currentWeapon = WEAPON_BFG;
              took = true; newGun = true;
            } else { pl.bfgAmmo += 3; this.addMessage(t('msg.bfgcells3'), 0xff70f070); took = true; }
            break;
          case PICKUP_ROCKET_AMMO:
            pl.rocketAmmo += 4; this.addMessage(t('msg.rockets4'), 0xfff09040); took = true;
            break;
          case PICKUP_PLASMA_AMMO:
            pl.plasmaAmmo += 15; this.addMessage(t('msg.cells15'), 0xff60c8f0); took = true;
            break;
          case PICKUP_BFG_AMMO:
            pl.bfgAmmo += 2; this.addMessage(t('msg.bfgcells2'), 0xff70f070); took = true;
            break;
          case PICKUP_COIN:
            this.coins++; this.soundManager.playCoin(); took = true;
            this.spawnCollectFx(p.x, p.y, 255, 200, 60);
            this.awardXp(XP_COIN);
            break;
          case PICKUP_CRYSTAL:
            pl.health = 100; this.invulnTimer = INVULN_TIME;
            this.soundManager.playCrystal(); took = true;
            this.spawnCollectFx(p.x, p.y, 255, 120, 200);
            this.addMessage(t('msg.crystalPre') + INVULN_TIME + 's ' + t('msg.invuln'), 0xffff6cd0);
            this.awardXp(XP_CRYSTAL);
            break;
          case PICKUP_DIAMOND:
            this.diamonds++; took = true;
            this.spawnCollectFx(p.x, p.y, 120, 190, 255);
            this.awardXp(XP_DIAMOND);
            if (this.diamonds % DIAMONDS_PER_NOVA === 0) {
              this.novaCharges++;
              this.addMessage(t('msg.novaready'), 0xff58b0ff);
            } else {
              this.addMessage(t('msg.diamondPre') + (this.diamonds % DIAMONDS_PER_NOVA) +
                '/' + DIAMONDS_PER_NOVA + ')', 0xff58b0ff);
            }
            break;
        }
        if (took) {
          p.active = false;
          this.pkPending.add(pi); // stay hidden until the host confirms
          this.run.pickups++;
          this.checkAchievements();
          if (newGun) this.soundManager.playWeaponPickup();
          else if (p.type !== PICKUP_COIN && p.type !== PICKUP_CRYSTAL)
            this.soundManager.playPickup(); // coin/crystal chime inside their case
          if (this.mpActive && !this.mpHost) this.net!.send({ t: 'pickup', i: pi });
        }
      }
    }
  }

  private updateTimers(dt: number) {
    if (this.hitMarker > 0) this.hitMarker -= dt;
    if (this.invulnTimer > 0) this.invulnTimer -= dt;
    // the nova button only exists on touch devices that hold a charge
    document.body.classList.toggle('has-nova', this.novaCharges > 0 && this.touchDevice);
    if (this.shakeTimer > 0) this.shakeTimer -= dt;
    for (const m of this.messages) m.timer -= dt;
    this.messages = this.messages.filter(m => m.timer > 0);
  }

  private updateParticles(dt: number) {
    for (const p of this.particles) p.update(dt);
    this.particles = this.particles.filter(p => p.life > 0);
    if (this.particles.length > 300) this.particles.splice(0, this.particles.length - 300);
  }

  render() {
    const r = this.renderer;

    // Screen shake: jitter the camera while shakeTimer > 0
    // DM death spectate target: the leading living opponent — the camera
    // follows them until respawn instead of staring at the static death spot
    let spec: RemotePlayer | null = null;
    if (this.deathScreen && this.mpActive && this.mpMode === MODE_DM) {
      for (const r of this.remotes) {
        if (r.alive && (!spec || r.frags > spec.frags)) spec = r;
      }
    }
    const cam: Player = Object.assign(Object.create(Object.getPrototypeOf(this.player)), this.player);
    if (spec) { cam.x = spec.rx; cam.y = spec.ry; cam.angle = spec.angle; }
    if (this.shakeTimer > 0 && this.shakeMag > 0) {
      const m = this.shakeMag * Math.min(1, this.shakeTimer / 0.2);
      cam.x += (Math.random() * 2 - 1) * m * 0.06;
      cam.y += (Math.random() * 2 - 1) * m * 0.06;
      cam.angle += (Math.random() * 2 - 1) * m * 0.4;
    }

    // Remote players render as interpolated 3D rigs (multiplayer)
    const remoteSprites: RemoteSprite[] = [];
    if (this.mpActive) {
      for (const rm of this.remotes) {
        if (!rm.alive) continue;
        remoteSprites.push({ x: rm.rx, y: rm.ry, hp: rm.hp, frame: rm.frame,
          jz: rm.jz, angle: rm.angle,
          // Nickname above the head: green for allies (co-op/survival),
          // orange for rivals in DM. The DM spectate target gets no tag —
          // it sits at the camera and would fill the screen.
          name: (spec && rm === spec) ? undefined : rm.name,
          nc: this.mpMode === MODE_DM ? 0xff40b0ff : 0xff90f090 });
      }
    }

    // 3D world -> WebGL canvas (three.js scene)
    const goalTgt = goalTarget(this);
    this.world!.render(cam, this.enemies, this.projectiles, this.pickups,
      this.particles, this.gameTime, remoteSprites, goalTgt);

    // 2D HUD overlay (transparent canvas layered above the world canvas)
    r.beginFrame();
    // Portrait phones: the DOM rotate banner owns the top strip — push the
    // canvas HUD below it and stack the columns so nothing overlaps.
    const hudPort = this.touchDevice && RENDER_W < 480;
    const hudStory = this.story.active && !this.mpActive;
    // Story plates first: the left column stacks below them (portrait) or
    // keeps the classic top-left spot (landscape).
    if (hudStory) drawStoryHud(this, r);
    const hudColY = hudPort && hudStory ? r.storyBottom + 6 : 18;
    if (this.player.weaponTimer > 0.08) {
      r.drawMuzzleFlash(Math.min(1, (this.player.weaponTimer - 0.08) / 0.07) * 0.16,
        this.player.currentWeapon);
    }
    // (the weapon viewmodel is a 3D model now — drawn by World3D's overlay
    // pass inside world.render(), not on the 2D HUD canvas)
    if (this.player.hurtTimer > 0) {
      r.drawDamageFlash(Math.min(1, this.player.hurtTimer / 0.45) * 0.4);
    }
    r.drawHUD(this.player, this.hitMarker,
      this.mpActive ? { mode: this.mpMode, wave: this.wave } : undefined,
      this.touchDevice,
      { coins: this.coins, diamonds: this.diamonds, nova: this.novaCharges,
        invuln: this.invulnTimer, xp: levelFromXp(this.progress.xp),
        mastery: masteryTier(this.progress.mastery[this.player.currentWeapon] ?? 0) },
      { colY: hudColY });
    if (this.mpActive) drawPlayerList(this, r);
    drawMessages(this, r);

    drawEndScreens(this, r, spec);
    // Full-screen scoreboard while Tab is held (DM polish)
    if (this.mpActive &&
        (keys.current[settings.keybinds.scoreboard] || this.pad.buttons[8]))
      drawScoreboard(this, r);

    // (The paused state shows the DOM in-game menu instead — see main.ts;
    // no canvas pause text any more, the overlay owns that moment.)

    // Minimap drawn last, so screen tints never dim it
    r.drawMinimap(this.player, this.map,
      this.enemies.filter(e => e.inPlay)
        .map(e => ({ x: e.x, y: e.y, isDead: e.state === ENTITY_DEAD })),
      goalTgt);
  }


  // thin delegators: the test suites call these game methods directly
  shoot() { shoot(this); }
  beginCampaign() { startCampaign(this); }
  retryChapter() { retryChapter(this); }
  applyEnemyDamage(idx: number, dmg: number, byId: number, fx?: number, fy?: number,
                   wp = -1) {
    applyEnemyDamage(this, idx, dmg, byId, fx, fy, wp);
  }

  // ---- multiplayer -----------------------------------------------------------
  // Host-authoritative: the host simulates monsters, projectiles, pickups and
  // the deathmatch scoreboard; clients send transforms + shot requests and
  // render snapshots with smoothing. Event traffic rides the reliable channel,
  // 20 Hz snapshots the fast (unordered) one. Up to MAX_PLAYERS in a room.

  onHostLost: (() => void) | null = null;

  attachNet(net: Net, asHost: boolean, name: string, mode: number = MODE_COOP) {
    this.net = net;
    this.mpActive = true;
    this.mpHost = asHost;
    this.myName = name;
    this.mpMode = mode;
    net.myName = name;
    if (asHost) this.applyModeToWorld(); // DM: no monsters; SURVIVAL: waves
    net.onMessage = (fromId, msg) => {
      // welcome must apply immediately (it carries our id); rest is queued
      if (msg && msg.t === 'welcome') this.mpHandleWelcome(msg);
      else this.mpQueue.push({ id: fromId, msg });
    };
    net.onPeerOpen = () => {
      if (!asHost) net.send({ t: 'join', name });
      else this.onHostStatus?.('PLAYER CONNECTED');
    };
    net.onPeerClose = (id) => {
      // Client lost the host: freeze with a clear "host disconnected" screen
      // instead of a silently frozen game (update() bails out to the menu
      // once the countdown runs out — main.ts wires onHostLost to reload).
      if (!asHost) {
        if (!this.hostLost) {
          this.hostLost = true;
          this.hostLostT = 4;
          this.paused = false;
          this.addMessage(t('scr.hostlost'), 0xffff5040);
        }
        return;
      }
      this.mpPeerLeft(id);
    };
  }

  // Host: a peer went away — drop it from the roster and tell the others
  private mpPeerLeft(id: number) {
    const i = this.remotes.findIndex(r => r.id === id);
    if (i >= 0) {
      this.addMessage(this.remotes[i].name + ' LEFT', 0xff6060e0);
      this.remotes.splice(i, 1);
      this.net?.send({ t: 'left', p: id });
    }
  }

  // Drain queued net messages + host snapshot cadence. Runs even while paused.
  // ---- mp module delegators (logic lives in mp.ts; the test suites patch
  // some of these on the instance, so the module calls back through g.*) ----
  mpProcess(dt: number) { mpProcess(this, dt); }
  mpHandleWelcome(msg: any) { mpHandleWelcome(this, msg); }
  mpTickRemotes(dt: number) { mpTickRemotes(this, dt); }
  mpSendSnap() { mpSendSnap(this); }
  mpHandle(fromId: number, msg: any) { mpHandle(this, fromId, msg); }
  mpAllow(id: number): boolean { return mpAllow(this, id); }
  mpHostHandle(id: number, msg: any) { mpHostHandle(this, id, msg); }
  mpClientHandle(msg: any) { mpClientHandle(this, msg); }
  mpApplySnap(msg: any) { mpApplySnap(this, msg); }
  mpClientReset() { mpClientReset(this); }

  startGameLoop() {
    if (this._loopRunning) return;
    this._loopRunning = true;
    this.started = true;
    let lastTime = performance.now();
    const loop = (now: number) => {
      if (!this.started) { requestAnimationFrame(loop); return; }

      this.frameTime = (now - lastTime) / 1000;
      lastTime = now;
      if (this.frameTime > 0.1) this.frameTime = 0.016;

      this.update(this.frameTime);
      this.render();

      this.frameCount++;
      this.fpsTimer += this.frameTime;
      if (this.fpsTimer >= 1) {
        this.fps = this.frameCount / this.fpsTimer;
        this.frameCount = 0;
        this.fpsTimer = 0;
      }
      // Dynamic resolution: on struggling phones trade pixels for smoothness
      // (the 28/58 fps gap keeps it from oscillating). Desktop and CI stay at
      // full resolution — the retro look is the point there.
      if (this.touchDevice) {
        this.dynResTimer += this.frameTime;
        if (this.dynResTimer >= 4 && this.fps > 0) {
          this.dynResTimer = 0;
          const prev = this.resScaleIdx;
          if (this.fps < 28 && this.resScaleIdx < RES_STEPS.length - 1) this.resScaleIdx++;
          else if (this.fps > 58 && this.resScaleIdx > 0) this.resScaleIdx--;
          if (this.resScaleIdx !== prev && setRenderScale(RES_STEPS[this.resScaleIdx])) {
            this.resizeRender();
          }
        }
      }

      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
}

// Global key state
export const keys = {
  current: {} as Record<string, boolean>,
  clear() { for (const k in this.current) this.current[k] = false; },
  init() {
    window.addEventListener('keydown', (e) => {
      keys.current[e.code] = true;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) {
        e.preventDefault();
      }
    });
    window.addEventListener('keyup', (e) => {
      keys.current[e.code] = false;
    });
  }
};