// Single-player campaign: seven chapters across the existing districts, short
// radio dialogue, sequential goals (hold out / reach beacons / kill quotas /
// bosses), chapter checkpoints and a final boss. Pure state machine: reads and
// mutates Game through the instance, never imports game.ts at runtime (type
// only) so combat.ts -> story.ts stays cycle-free.

import type { Game } from './game.js';
import {
  ENTITY_DYING, ENTITY_DEAD, ENTITY_WALKING, ENEMY_FENNEC, ENEMY_REDPANDA,
  ENEMY_OWL, ENEMY_PANDA, ENEMY_BUNNY, ENEMY_FROG, MAX_ENEMIES,
  BOSS_TRAIT_CHARGER, BOSS_TRAIT_SUMMONER, BOSS_TRAIT_QUAKER,
} from './types.js';
import {
  ZONE_FORTRESS, ZONE_FOREST, ZONE_INDUSTRIAL, ZONE_LAVA, ZONE_PLAZA,
  RESPAWN_POINTS, zoneAt,
} from './map.js';
import { t } from './i18n.js';

export const STORY_KEY = 'doomcraft:story';

export type GoalKind = 'survive' | 'kill' | 'reach' | 'boss';

export interface StoryGoal {
  kind: GoalKind;
  amount?: number;  // survive seconds / kill count
  point?: number;   // reach: index among the zone's respawn points (resolved)
  r?: number;       // reach radius
  label: string;
  bossName?: string;
  bossType?: number;
  bossHp?: number;
  bossDmg?: number;
  bossSpeed?: number;
  bossTrait?: number;    // BOSS_TRAIT_* — variant gimmick (charge/brood/slam)
  bossEnrageAt?: number; // HP fraction that triggers the enrage phase (default 0.35)
}

import type { ThemeId } from './themes.js';

export interface StoryChapter {
  id: number;
  title: string;
  // per-chapter map identity: every campaign level gets its own world skin
  theme: ThemeId;
  zone: number;
  intro: string[];
  goals: StoryGoal[];
  outro: string[];
}

export const CHAPTERS: StoryChapter[] = [
  {
    id: 0,
    title: 'THE LAST WARDEN',
    theme: 'winter',
    zone: ZONE_FORTRESS,
    intro: [
      'WARDEN ONLINE.',
      'THE FLUFF HAS BREACHED THE OUTER WALL.',
      'HOLD THE COURTYARD UNTIL THE GATE SEALS.',
    ],
    goals: [
      { kind: 'survive', amount: 45, label: 'HOLD THE FORTRESS' },
      {
        kind: 'boss', label: 'SLAY THE FROST HERALD', bossName: 'FROST HERALD',
        bossType: ENEMY_BUNNY, bossHp: 800, bossDmg: 22, bossSpeed: 2.1,
        bossTrait: BOSS_TRAIT_CHARGER,
      },
    ],
    outro: [
      'GATE SEALED.',
      'THE FOREST RELAY IS STILL BROADCASTING.',
    ],
  },
  {
    id: 1,
    title: 'ROOT ACCESS',
    theme: 'ice',
    zone: ZONE_FOREST,
    intro: [
      'MATKA REWROTE THE FOREST RELAYS.',
      'FIND THE THREE BEACONS AND PULL THEIR LOGS.',
    ],
    goals: [
      { kind: 'reach', point: 1, label: 'REACH BEACON ALPHA' },
      { kind: 'reach', point: 2, label: 'REACH BEACON BETA' },
      { kind: 'reach', point: 3, label: 'REACH BEACON GAMMA' },
      {
        kind: 'boss', label: 'BREAK THE PERMAFROST HEART', bossName: 'PERMAFROST',
        bossType: ENEMY_FROG, bossHp: 850, bossDmg: 24, bossSpeed: 1.9,
        bossTrait: BOSS_TRAIT_QUAKER,
      },
    ],
    outro: [
      'LOGS DECRYPTED.',
      'THE BROOD NESTS IN THE FOUNDRY.',
    ],
  },
  {
    id: 2,
    title: 'THE FOUNDRY',
    theme: 'volcanic',
    zone: ZONE_INDUSTRIAL,
    intro: [
      'SOMETHING BIG IS PRINTING IN THE FOUNDRY.',
      'CLEAR THE YARD, THEN SHUT DOWN PROTOTYPE-9.',
    ],
    goals: [
      { kind: 'kill', amount: 15, label: 'CLEAR THE FOUNDRY YARD' },
      {
        kind: 'boss', label: 'DESTROY PROTOTYPE-9', bossName: 'PROTOTYPE-9',
        bossType: ENEMY_FENNEC, bossHp: 900, bossDmg: 26, bossSpeed: 2.0,
        bossTrait: BOSS_TRAIT_CHARGER,
      },
    ],
    outro: [
      'PROTOTYPE-9 OFFLINE.',
      'ITS CORE POINTS TO THE CALDERA.',
    ],
  },
  {
    id: 3,
    title: 'THE BRIAR COURT',
    theme: 'briar',
    zone: ZONE_FOREST,
    intro: [
      'THE BROOD FLEES THROUGH THE OVERGROWN RELAY FOREST.',
      'SOMETHING BIG IS WEAVING A NEST IN THE CANOPY.',
      'CUT THROUGH THE BRIARS AND PUT IT DOWN.',
    ],
    goals: [
      { kind: 'reach', point: 1, label: 'REACH THE CANOPY BEACON' },
      { kind: 'survive', amount: 30, label: 'HOLD THE BRIAR COURT' },
      {
        kind: 'boss', label: 'SLAY THE BRIAR MAW', bossName: 'BRIAR MAW',
        bossType: ENEMY_OWL, bossHp: 1000, bossDmg: 28, bossSpeed: 2.05,
        bossTrait: BOSS_TRAIT_SUMMONER,
      },
    ],
    outro: [
      'BRIAR MAW FELLED.',
      'THE CANOPY OPENS — THE CALDERA BURNS BEYOND.',
    ],
  },
  {
    id: 4,
    title: 'CALDERA RUN',
    theme: 'desert',
    zone: ZONE_LAVA,
    intro: [
      'THE CALDERA IS VENTING.',
      'THE BROOD IS FLEEING TO THE PLAZA.',
      'CROSS THE LAVA FIELDS AND HOLD THE GATE.',
    ],
    goals: [
      { kind: 'reach', point: 1, label: 'REACH THE LAVA BEACON' },
      { kind: 'reach', point: 2, label: 'CROSS THE LAVA FIELD' },
      { kind: 'survive', amount: 30, label: 'HOLD THE CALDERA GATE' },
      {
        kind: 'boss', label: 'SLAY THE ASH TYRANT', bossName: 'ASH TYRANT',
        bossType: ENEMY_FENNEC, bossHp: 1200, bossDmg: 32, bossSpeed: 2.1,
        bossTrait: BOSS_TRAIT_QUAKER,
      },
    ],
    outro: [
      'ASH TYRANT SLAIN.',
      'THE CALDERA QUIETS.',
      'SOMETHING HUGE WALKS THE SLAG RIVERS BEYOND.',
    ],
  },
  {
    id: 5,
    title: 'SLAG HEART',
    theme: 'industrial',
    zone: ZONE_INDUSTRIAL,
    intro: [
      'THE FOUNDRY\'S DEEP FORGE NEVER COOLED.',
      'SOMETHING HUGE WALKS THE SLAG RIVERS.',
      'CLEAR THE FLOOR AND BREAK ITS CORE.',
    ],
    goals: [
      { kind: 'kill', amount: 22, label: 'CLEAR THE SLAG FLOOR' },
      {
        kind: 'boss', label: 'DESTROY THE SLAG COLOSSUS', bossName: 'SLAG COLOSSUS',
        bossType: ENEMY_PANDA, bossHp: 1400, bossDmg: 34, bossSpeed: 1.9,
        bossTrait: BOSS_TRAIT_CHARGER,
      },
    ],
    outro: [
      'SLAG COLOSSUS BROKEN.',
      'THE FORGE DARKS. ONLY THE PLAZA REMAINS.',
    ],
  },
  {
    id: 6,
    title: 'MATKA',
    theme: 'tropical',
    zone: ZONE_PLAZA,
    intro: [
      'MATKA: YOU ARE A GUEST IN MY GARDEN.',
      'END IT.',
    ],
    goals: [
      {
        kind: 'boss', label: 'DESTROY MATKA', bossName: 'MATKA',
        bossType: ENEMY_REDPANDA, bossHp: 1600, bossDmg: 38, bossSpeed: 2.2,
        bossTrait: BOSS_TRAIT_SUMMONER, bossEnrageAt: 0.5,
      },
    ],
    outro: [
      'MATKA OFFLINE.',
      'THE FLUFF FALLS QUIET.',
      'THE WARDEN RESTS.',
    ],
  },
];

export type StoryPhase = 'intro' | 'goal' | 'outro' | 'done';

// i18n keys for chapter content: titles / goal labels / radio lines live in
// the dictionary (i18n.ts), CHAPTERS keeps the canonical EN strings for
// logic-side comparisons and fallbacks.
export const chTitleKey = (id: number) => 'ch' + id + '.title';
export const chGoalKey = (id: number, gi: number) => 'ch' + id + '.goal' + gi;
const chLineKey = (id: number, kind: 'intro' | 'outro', i: number) =>
  'ch' + id + '.' + kind + i;

// Campaign loadout progression: later chapters start with heavier hardware
// so the boss fights stay fair without waiting for random weapon pickups.
export interface ChapterLoadout {
  rockets: number;
  plasma: number;
  bfg: number;
  shells: number;
  belts: number;
  bullets: number;
  armor: number;
}

export interface LoadoutPlayer {
  ownsRocket?: boolean; ownsPlasma?: boolean; ownsBfg?: boolean;
  rocketAmmo?: number; plasmaAmmo?: number; bfgAmmo?: number;
  shells?: number; belts?: number; bullets?: number; armor?: number;
}

const LOADOUTS: ChapterLoadout[] = [
  { rockets: 0, plasma: 0, bfg: 0, shells: 0, belts: 0, bullets: 0, armor: 0 },
  { rockets: 8, plasma: 0, bfg: 0, shells: 16, belts: 60, bullets: 0, armor: 0 },
  { rockets: 10, plasma: 0, bfg: 0, shells: 24, belts: 100, bullets: 0, armor: 50 },
  { rockets: 12, plasma: 60, bfg: 0, shells: 24, belts: 110, bullets: 0, armor: 60 },
  { rockets: 12, plasma: 80, bfg: 0, shells: 24, belts: 120, bullets: 0, armor: 75 },
  { rockets: 14, plasma: 100, bfg: 2, shells: 28, belts: 140, bullets: 0, armor: 90 },
  { rockets: 16, plasma: 120, bfg: 4, shells: 32, belts: 160, bullets: 0, armor: 100 },
];

export function chapterLoadout(ch: number): ChapterLoadout {
  return LOADOUTS[Math.max(0, Math.min(LOADOUTS.length - 1, ch | 0))];
}

// Grant the chapter's weapon tier (never takes anything away). Returns the
// display names of newly unlocked weapons so the caller can radio them in.
export function applyChapterLoadout(p: LoadoutPlayer, ch: number): string[] {
  const l = chapterLoadout(ch);
  const names: string[] = [];
  if (l.rockets > 0) {
    if (!p.ownsRocket) names.push(t('wpn.rocket'));
    p.ownsRocket = true;
    p.rocketAmmo = Math.max(p.rocketAmmo || 0, l.rockets);
  }
  if (l.plasma > 0) {
    if (!p.ownsPlasma) names.push(t('wpn.plasma'));
    p.ownsPlasma = true;
    p.plasmaAmmo = Math.max(p.plasmaAmmo || 0, l.plasma);
  }
  if (l.bfg > 0) {
    if (!p.ownsBfg) names.push(t('wpn.bfg'));
    p.ownsBfg = true;
    p.bfgAmmo = Math.max(p.bfgAmmo || 0, l.bfg);
  }
  if (l.shells > 0) p.shells = Math.max(p.shells || 0, l.shells);
  if (l.belts > 0) p.belts = Math.max(p.belts || 0, l.belts);
  if (l.bullets > 0) p.bullets = Math.max(p.bullets || 0, l.bullets);
  if (l.armor > 0) p.armor = Math.max(p.armor || 0, l.armor);
  return names;
}

export interface StoryState {
  active: boolean;
  chapter: number;
  goal: number;
  phase: StoryPhase;
  phaseT: number;   // countdown for intro / outro beats
  progress: number; // goal-dependent counter (seconds / kills)
  bossSlot: number; // pool index of the active boss, -1 when none
  completed: boolean;
  totalKills: number;
}

export function newStoryState(): StoryState {
  return {
    active: false, chapter: 0, goal: 0, phase: 'intro', phaseT: 0,
    progress: 0, bossSlot: -1, completed: false, totalKills: 0,
  };
}

// ---- persistence ------------------------------------------------------------

export function loadStoryProgress(): { chapter: number; completed: boolean } {
  try {
    if (typeof localStorage === 'undefined') return { chapter: 0, completed: false };
    const raw = JSON.parse(localStorage.getItem(STORY_KEY) || 'null');
    if (!raw || typeof raw !== 'object') return { chapter: 0, completed: false };
    const chapter = typeof raw.chapter === 'number' && Number.isFinite(raw.chapter)
      ? Math.max(0, Math.min(CHAPTERS.length - 1, Math.floor(raw.chapter))) : 0;
    return { chapter, completed: raw.completed === true };
  } catch {
    return { chapter: 0, completed: false };
  }
}

export function saveStoryProgress(chapter: number, completed: boolean): void {
  try {
    if (typeof localStorage !== 'undefined')
      localStorage.setItem(STORY_KEY, JSON.stringify({ chapter, completed }));
  } catch { /* storage unavailable */ }
}

// Menu summary line: "CAMPAIGN: CHAPTER 2/5 — ROOT ACCESS" or complete.
export function campaignSummary(): string {
  const p = loadStoryProgress();
  if (p.completed) return t('main.campcomplete');
  return t('main.campaignPre') + (p.chapter + 1) + '/' + CHAPTERS.length +
    ' — ' + t(chTitleKey(p.chapter));
}

// ---- world helpers ----------------------------------------------------------

const zonePoints = (zone: number): { x: number; y: number }[] => {
  const out: { x: number; y: number }[] = [];
  for (const [gx, gy] of RESPAWN_POINTS) {
    if (zoneAt(gx, gy) === zone) out.push({ x: gx + 0.5, y: gy + 0.5 });
  }
  return out;
};

// Deterministic, guaranteed-walkable anchor inside a district (these are the
// same cells validated by the unit tests as respawn points).
export function zonePoint(zone: number, idx: number): { x: number; y: number } {
  const pts = zonePoints(zone);
  if (pts.length === 0) return { x: 31.5, y: 58.5 };
  return pts[((idx % pts.length) + pts.length) % pts.length];
}

// Active campaign objective marker: only reach goals have a fixed world spot
// (the 3D beacon + minimap/HUD waypoint). Returns null for other goal kinds.
export function goalTarget(g: Game): { x: number; y: number; r: number } | null {
  const s = g.story;
  if (!s.active || g.mpActive || s.phase !== 'goal') return null;
  const ch = CHAPTERS[s.chapter];
  const goal = ch?.goals[s.goal];
  if (!goal || goal.kind !== 'reach') return null;
  const pt = zonePoint(ch.zone, goal.point ?? 1);
  return { x: pt.x, y: pt.y, r: goal.r ?? 1.8 };
}

// ---- campaign flow ----------------------------------------------------------

export function startCampaign(g: Game) {
  const p = loadStoryProgress();
  startChapter(g, p.completed ? 0 : p.chapter);
}

// resumeGoal >= 0 skips the intro and drops straight into that goal (death-retry
// checkpoint, including the chapter's first goal 0) instead of replaying the
// chapter from the top. totalKills carries the campaign kill count across
// chapters / retries. The default -1 starts a fresh chapter at its intro.
export function startChapter(g: Game, idx: number, resumeGoal = -1, totalKills = 0) {
  const chapter = Math.max(0, Math.min(CHAPTERS.length - 1, idx | 0));
  g.resetGame(); // fresh world, player, pickups (also clears story.active)
  const s = g.story;
  const ch = CHAPTERS[chapter];
  // every chapter is its own map identity (pure recolour pass, world regen
  // never runs — topology stays the validated skeleton)
  g.setTheme(ch.theme);
  s.active = true;
  s.chapter = chapter;
  s.goal = 0;
  s.phase = resumeGoal >= 0 ? 'goal' : 'intro';
  s.phaseT = 1.6;
  s.progress = 0;
  s.bossSlot = -1;
  s.completed = false;
  s.totalKills = Math.max(0, totalKills | 0);
  const sp = zonePoint(ch.zone, 0);
  g.player.x = sp.x;
  g.player.y = sp.y;
  g.player.vx = 0;
  g.player.vy = 0;
  const grants = applyChapterLoadout(g.player, chapter);
  saveStoryProgress(chapter, false);
  if (grants.length)
    g.addMessage(t('feed.loadout') + ' ' + grants.join(', '), 0xffffb040);
  if (resumeGoal >= 0) {
    const goal = Math.min(resumeGoal, ch.goals.length - 1);
    s.goal = goal;
    g.addMessage(t('feed.checkpoint') + ' ' + t(chTitleKey(chapter)) + ' — ' +
      t(chGoalKey(chapter, goal)), 0xffffe060);
    beginGoal(g);
    return;
  }
  g.addMessage(t('feed.chapter') + ' ' + (chapter + 1) + '/' + CHAPTERS.length +
    ': ' + t(chTitleKey(chapter)), 0xffffe060);
  for (let i = 0; i < ch.intro.length; i++)
    g.addMessage(t(chLineKey(chapter, 'intro', i)), 0xffb0e8ff);
}

// R in single-player: on death resume from the current goal checkpoint; on a
// cleared campaign replay from chapter 1; otherwise restart the chapter.
export function retryChapter(g: Game) {
  const s = g.story;
  if (!s.active) return;
  if (s.completed || s.phase === 'done' || g.victoryScreen) {
    startCampaign(g);
    return;
  }
  startChapter(g, s.chapter,
    g.deathScreen && s.phase === 'goal' ? s.goal : -1, s.totalKills);
}

// Restart the active chapter (manually); after the epilogue, replay from 1.
export function restartChapter(g: Game) {
  const s = g.story;
  if (!s.active) return;
  startChapter(g, s.completed ? 0 : s.chapter, -1, s.completed ? 0 : s.totalKills);
}

function beginGoal(g: Game) {
  const s = g.story;
  const ch = CHAPTERS[s.chapter];
  const goal = ch.goals[s.goal];
  s.progress = 0;
  s.bossSlot = -1;
  if (goal.kind === 'boss') {
    spawnBoss(g, goal, ch.zone);
  }
  g.addMessage(t('feed.objective') + ' ' + t(chGoalKey(s.chapter, s.goal)), 0xffffe060);
}

function spawnBoss(g: Game, goal: StoryGoal, zone: number) {
  const pts = zonePoints(zone);
  // farthest anchor from the player so the boss never materialises in their lap
  let best: { x: number; y: number } | null = null, bd = -1;
  for (const pt of pts) {
    const d = Math.hypot(pt.x - g.player.x, pt.y - g.player.y);
    if (d > bd) { bd = d; best = pt; }
  }
  if (!best) best = zonePoint(zone, 0);
  // Prefer an idle/dead slot; with the pool full (late horde) recycle the
  // non-boss critter farthest from the player instead of silently skipping
  // the boss spawn (which used to leave the boss goal stuck forever).
  let slot = g.enemies.find(e => !e.inPlay || e.state >= ENTITY_DYING);
  if (!slot) {
    let worst = -1, worstD = -1;
    for (let i = 0; i < g.enemies.length; i++) {
      const e = g.enemies[i];
      if (e.boss) continue;
      const d = Math.hypot(e.x - g.player.x, e.y - g.player.y);
      if (d > worstD) { worstD = d; worst = i; }
    }
    if (worst >= 0) slot = g.enemies[worst];
  }
  if (!slot) return;
  const [nx, ny] = g.nudgeSpawn(slot, best.x, best.y);
  slot.reset(nx, ny, goal.bossType ?? ENEMY_REDPANDA);
  slot.maxHealth = slot.health = goal.bossHp ?? 800;
  slot.damage = goal.bossDmg ?? 30;
  slot.moveSpeed = goal.bossSpeed ?? 2.0;
  slot.elite = true;      // loot on death + knockback resistance
  slot.boss = true;       // giant scale + boss bar
  slot.bossTrait = goal.bossTrait ?? 0;   // variant gimmick (charge/brood/slam)
  slot.bossName = goal.bossName ?? '';    // enrage feed message
  slot.enrageAt = goal.bossEnrageAt ?? 0.35;
  slot.sightRange = 99;   // the boss always knows where its guest is
  slot.alerted = true;
  slot.state = ENTITY_WALKING;
  g.story.bossSlot = g.enemies.indexOf(slot);
  // entrance beat: red shockwave + a ground shake so the AWAKENS line lands
  g.ringFx?.(nx, ny, 0xff5040, 0.5, 4.0, 0.7);
  g.shakeTimer = 0.4; g.shakeMag = 2.5;
  g.addMessage((goal.bossName ?? 'BOSS') + ' AWAKENS!', 0xffff5040);
}

function completeGoal(g: Game) {
  const s = g.story;
  const ch = CHAPTERS[s.chapter];
  s.goal++;
  g.onStoryMilestone?.('goal'); // gamification XP (absent on test fakes)
  if (s.goal < ch.goals.length) {
    beginGoal(g);
    return;
  }
  g.onStoryMilestone?.('chapter');
  s.phase = 'outro';
  s.phaseT = 4.2;
  s.bossSlot = -1;
  for (let i = 0; i < ch.outro.length; i++)
    g.addMessage(t(chLineKey(s.chapter, 'outro', i)), 0xff80f090);
  g.soundManager.playPickup();
}

// Combat hook: called once per kill (SP only).
export function storyOnEnemyKilled(g: Game, e: any) {
  const s = g.story;
  if (!s.active || g.mpActive) return;
  s.totalKills++;
  if (g.deathScreen || g.victoryScreen) return;
  if (s.phase === 'goal') {
    const goal = CHAPTERS[s.chapter].goals[s.goal];
    if (goal && goal.kind === 'kill' && !e.boss) s.progress++;
    else if (goal && goal.kind === 'boss' && s.bossSlot >= 0 &&
             g.enemies[s.bossSlot] === e) completeGoal(g);
  }
}

export function updateStory(g: Game, dt: number) {
  const s = g.story;
  if (!s.active || g.mpActive || g.deathScreen || g.victoryScreen || !g.gameActive) return;
  const ch = CHAPTERS[s.chapter];
  if (s.phase === 'intro') {
    s.phaseT -= dt;
    if (s.phaseT <= 0) {
      s.phase = 'goal';
      s.goal = 0;
      beginGoal(g);
    }
    return;
  }
  if (s.phase === 'outro') {
    s.phaseT -= dt;
    if (s.phaseT <= 0) {
      if (s.chapter >= CHAPTERS.length - 1) {
        s.phase = 'done';
        s.completed = true;
        saveStoryProgress(s.chapter, true);
        g.victoryScreen = true;
        g.onStoryMilestone?.('campaign'); // XP before the bank/save hooks
        g.saveBest();
        g.soundManager.playVictory();
        g.addMessage('CAMPAIGN COMPLETE — THE FLUFF FALLS QUIET', 0xff60ff90);
      } else {
        startChapter(g, s.chapter + 1, -1, s.totalKills);
      }
    }
    return;
  }
  if (s.phase !== 'goal') return;
  const goal = ch.goals[s.goal];
  if (!goal) return;
  switch (goal.kind) {
    case 'survive':
      s.progress += dt;
      if (s.progress >= (goal.amount ?? 30)) completeGoal(g);
      break;
    case 'kill':
      if (s.progress >= (goal.amount ?? 10)) completeGoal(g);
      break;
    case 'reach': {
      const pt = zonePoint(ch.zone, goal.point ?? 1);
      if (Math.hypot(g.player.x - pt.x, g.player.y - pt.y) <= (goal.r ?? 1.8))
        completeGoal(g);
      break;
    }
    case 'boss': {
      if (s.bossSlot < 0) {
        // Spawn failed (pool full at goal start): retry until it materialises.
        spawnBoss(g, goal, ch.zone);
        break;
      }
      const boss = g.enemies[s.bossSlot];
      // Missing/recycled/hp-zero without the kill hook (e.g. pool reset):
      // credit the goal rather than softlocking the chapter.
      if (!boss || !boss.boss || !boss.inPlay || boss.state >= ENTITY_DYING)
        completeGoal(g);
      break;
    }
  }
}
