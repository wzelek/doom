// Gamification: lifetime XP, levels, ranks and achievements. Pure module —
// no runtime imports except i18n (labels) — so unit tests can drive it
// without a browser. The Game instance owns the in-memory copy, feeds it
// from kill/pickup/wave/frag/story events and persists it under
// PROGRESS_KEY (sanitized on load: a corrupt or hand-edited blob can never
// crash or inflate the menu).

import { t } from './i18n.js';

export const PROGRESS_KEY = 'doomcraft:progress';
export const MAX_LEVEL = 50;

// ---- XP economy (single source of truth; tests + game read these) ----------
export const XP_KILL = 8;        // any critter
export const XP_ELITE = 25;      // elite variant (replaces the kill value)
export const XP_BOSS = 150;      // campaign boss
export const XP_COIN = 2;
export const XP_DIAMOND = 10;
export const XP_CRYSTAL = 15;
export const XP_FRAG = 15;       // deathmatch frag
export const XP_GOAL = 40;       // campaign goal completed
export const XP_CHAPTER = 120;   // campaign chapter cleared
export const XP_CAMPAIGN = 600;  // campaign finished
export const xpWave = (wave: number) => 25 + 5 * Math.max(0, wave | 0);

// ---- weapon mastery (per-weapon damage tiers) --------------------------------
// Every weapon levels independently: landed hits earn points (damage-proportional
// with a floor so cheap shots still count), kills add a bonus. Crossing a tier
// threshold permanently boosts that weapon's damage — lifetime progression that
// persists in ProgressData.mastery (sanitized on load).
export const MASTERY_TIERS = [0, 120, 320, 700]; // points needed for tier 0..3
export const MASTERY_MAX = 99999;                 // sanitize cap per weapon
export const MASTERY_KILL_BONUS = 4;              // extra points per kill
export const MASTERY_ROMAN = ['', 'I', 'II', 'III'];
export function masteryTier(points: number): number {
  const p = Math.max(0, Math.floor(points) || 0);
  let tier = 0;
  for (let i = 1; i < MASTERY_TIERS.length; i++) if (p >= MASTERY_TIERS[i]) tier = i;
  return tier;
}
// +15% damage per tier (max +45% at tier III)
export function masteryMul(tier: number): number {
  return 1 + 0.15 * Math.max(0, Math.min(MASTERY_TIERS.length - 1, tier | 0));
}
// Points for one landed hit: damage-proportional with a floor of 2.
export function masteryHitPoints(dmg: number): number {
  return Math.max(2, Math.round((dmg || 0) / 5));
}

// ---- levels -----------------------------------------------------------------
// XP needed to advance FROM `level` grows linearly; level 1 -> 2 costs 100.
export function levelNeed(level: number): number {
  return 100 + (Math.max(1, level | 0) - 1) * 70;
}

export interface LevelInfo { level: number; into: number; need: number }

export function levelFromXp(xp: number): LevelInfo {
  let level = 1;
  let rest = Math.max(0, Math.floor(xp) || 0);
  while (level < MAX_LEVEL && rest >= levelNeed(level)) {
    rest -= levelNeed(level);
    level++;
  }
  return { level, into: rest, need: levelNeed(level) };
}

// Rank bands: the highest band whose minLevel the current level reaches.
// Keys resolve through i18n so the menu/HUD stay bilingual.
export const RANK_BANDS: [number, string][] = [
  [1, 'rank.recruit'], [3, 'rank.gunner'], [5, 'rank.veteran'], [7, 'rank.warden'],
  [9, 'rank.elite'], [12, 'rank.vanguard'], [15, 'rank.champion'], [20, 'rank.legend'],
];

export function rankKey(level: number): string {
  let key = RANK_BANDS[0][1];
  for (const [min, k] of RANK_BANDS) if (level >= min) key = k;
  return key;
}

// ---- achievements -----------------------------------------------------------
export interface AchievementDef { id: string; nameKey: string; descKey: string }

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'first_blood', nameKey: 'ach.first_blood.name', descKey: 'ach.first_blood.desc' },
  { id: 'exterminator', nameKey: 'ach.exterminator.name', descKey: 'ach.exterminator.desc' },
  { id: 'fluffpocalypse', nameKey: 'ach.fluffpocalypse.name', descKey: 'ach.fluffpocalypse.desc' },
  { id: 'boss_slayer', nameKey: 'ach.boss_slayer.name', descKey: 'ach.boss_slayer.desc' },
  { id: 'guardian', nameKey: 'ach.guardian.name', descKey: 'ach.guardian.desc' },
  { id: 'hoarder', nameKey: 'ach.hoarder.name', descKey: 'ach.hoarder.desc' },
  { id: 'treasure', nameKey: 'ach.treasure.name', descKey: 'ach.treasure.desc' },
  { id: 'nova_awake', nameKey: 'ach.nova_awake.name', descKey: 'ach.nova_awake.desc' },
  { id: 'wave_runner', nameKey: 'ach.wave_runner.name', descKey: 'ach.wave_runner.desc' },
  { id: 'fragger', nameKey: 'ach.fragger.name', descKey: 'ach.fragger.desc' },
  { id: 'flawless', nameKey: 'ach.flawless.name', descKey: 'ach.flawless.desc' },
  { id: 'level_10', nameKey: 'ach.level_10.name', descKey: 'ach.level_10.desc' },
  { id: 'time_veteran', nameKey: 'ach.time_veteran.name', descKey: 'ach.time_veteran.desc' },
  { id: 'collector', nameKey: 'ach.collector.name', descKey: 'ach.collector.desc' },
];

const ACH_IDS = new Set(ACHIEVEMENTS.map(a => a.id));

// Everything a single run can contribute to achievement checks. The Game
// fills this from its run-scoped counters; lifetime fields live in the
// ProgressData itself.
export interface RunContext {
  kills: number;      // this run
  coins: number;      // this run
  diamonds: number;   // this run
  frags: number;      // this run (deathmatch)
  wave: number;       // this run (survival)
  time: number;       // this run, seconds
  bosses: number;     // this run
  novas: number;      // this run
  pickups: number;    // this run
  flawless: boolean;  // chapter cleared without taking damage (campaign)
  campaign: boolean;  // campaign finished in this run
}

export function newRunContext(): RunContext {
  return { kills: 0, coins: 0, diamonds: 0, frags: 0, wave: 0, time: 0,
    bosses: 0, novas: 0, pickups: 0, flawless: false, campaign: false };
}

export interface ProgressData {
  xp: number;          // lifetime
  kills: number;       // lifetime
  bosses: number;      // lifetime
  coins: number;       // lifetime
  diamonds: number;    // lifetime
  novas: number;       // lifetime nova blasts
  runs: number;        // runs started
  playtime: number;    // lifetime seconds
  bestWave: number;    // best survival wave ever
  achievements: Record<string, number>; // id -> unlock timestamp (ms)
  mastery: number[];   // per-weapon mastery points (index = weapon type)
}

export function newProgress(): ProgressData {
  return { xp: 0, kills: 0, bosses: 0, coins: 0, diamonds: 0, novas: 0,
    runs: 0, playtime: 0, bestWave: 0, achievements: {},
    mastery: [0, 0, 0, 0, 0, 0, 0] };
}

const num = (v: unknown, min = 0): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.floor(v)) : min;

// Sanitized load: unknown keys dropped, everything clamped, achievements
// filtered to real ids. A corrupt blob degrades to fresh progress.
export function loadProgress(): ProgressData {
  try {
    if (typeof localStorage === 'undefined') return newProgress();
    const raw = JSON.parse(localStorage.getItem(PROGRESS_KEY) || 'null');
    if (!raw || typeof raw !== 'object') return newProgress();
    const p = newProgress();
    p.xp = num(raw.xp);
    p.kills = num(raw.kills);
    p.bosses = num(raw.bosses);
    p.coins = num(raw.coins);
    p.diamonds = num(raw.diamonds);
    p.novas = num(raw.novas);
    p.runs = num(raw.runs);
    p.playtime = num(raw.playtime);
    p.bestWave = num(raw.bestWave);
    if (raw.achievements && typeof raw.achievements === 'object') {
      for (const [id, ts] of Object.entries(raw.achievements as Record<string, unknown>)) {
        if (ACH_IDS.has(id) && typeof ts === 'number' && Number.isFinite(ts) && ts > 0)
          p.achievements[id] = ts;
      }
    }
    // mastery: fixed 7-slot table, each slot clamped to [0, MASTERY_MAX];
    // missing/garbage entries degrade to zero (old saves simply had no field)
    if (Array.isArray(raw.mastery)) {
      for (let i = 0; i < p.mastery.length; i++)
        p.mastery[i] = Math.min(MASTERY_MAX, num(raw.mastery[i]));
    }
    return p;
  } catch {
    return newProgress();
  }
}

export function saveProgress(p: ProgressData): void {
  try {
    if (typeof localStorage !== 'undefined')
      localStorage.setItem(PROGRESS_KEY, JSON.stringify(p));
  } catch { /* storage unavailable (private mode / file://) */ }
}

// Award XP; returns the new level when the award crossed a level boundary
// (null otherwise) so the caller can fire the level-up feedback exactly once.
export function addXp(p: ProgressData, amount: number): number | null {
  const before = levelFromXp(p.xp).level;
  p.xp = Math.max(0, p.xp + Math.floor(amount || 0));
  const after = levelFromXp(p.xp).level;
  return after > before ? after : null;
}

export function achCount(p: ProgressData): number {
  return Object.keys(p.achievements).length;
}

// Which achievements the given state unlocks right now (already-unlocked ids
// are skipped, so calling this after every event is cheap and idempotent).
export function pendingAchievements(p: ProgressData, run: RunContext): string[] {
  const out: string[] = [];
  const has = (id: string) => p.achievements[id] !== undefined;
  const lvl = levelFromXp(p.xp).level;
  const check = (id: string, cond: boolean) => { if (cond && !has(id)) out.push(id); };
  check('first_blood', p.kills >= 1);
  check('exterminator', p.kills >= 250);
  check('fluffpocalypse', p.kills >= 1000);
  check('boss_slayer', p.bosses >= 1);
  check('guardian', run.campaign);
  check('hoarder', run.coins >= 150);
  check('treasure', p.coins >= 1000);
  check('nova_awake', p.novas >= 1);
  check('wave_runner', Math.max(p.bestWave, run.wave) >= 10);
  check('fragger', run.frags >= 10);
  check('flawless', run.flawless);
  check('level_10', lvl >= 10);
  check('time_veteran', p.playtime >= 3600);
  check('collector', run.pickups >= 75);
  return out;
}

// Unlock a batch (timestamps now); returns the newly unlocked defs so the
// caller can toast them.
export function unlockAchievements(p: ProgressData, ids: string[]): AchievementDef[] {
  const now = Date.now();
  const defs: AchievementDef[] = [];
  for (const id of ids) {
    if (p.achievements[id] === undefined && ACH_IDS.has(id)) {
      p.achievements[id] = now;
      const def = ACHIEVEMENTS.find(a => a.id === id);
      if (def) defs.push(def);
    }
  }
  return defs;
}

// Menu summary line: "LV 7 WARDEN · 3/14 ACHIEVEMENTS · 1234 KILLS".
export function progressSummary(p: ProgressData): string {
  const lv = levelFromXp(p.xp);
  return t('main.levelPre') + lv.level + ' ' + t(rankKey(lv.level)) +
    ' · ' + achCount(p) + '/' + ACHIEVEMENTS.length + ' ' + t('menu.achievements') +
    ' · ' + p.kills + ' ' + t('hud.kills');
}
