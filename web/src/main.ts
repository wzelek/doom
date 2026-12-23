import { Game, keys } from './game.js';
import { isTouchDevice, initTouchControls, touch } from './touch.js';
import { hordeCap, spawnInterval } from './directors.js';
import { StatusBar, Style } from '@capacitor/status-bar';
import { Net } from './net.js';
import { PROPS, PROP_SOLID, BLOBS, LAVA_POOLS } from './map.js';
import { weaponModelStats } from './models3d.js';
import { MODE_COOP, MODE_SURVIVAL, MODE_DM, MODE_NAMES, setRenderAspect,
  setRenderScale, getRenderSize,
  DIFF_EASY, DIFF_NORMAL, DIFF_NIGHTMARE } from './types.js';
import {
  settings, loadSettings, setSetting, resetSettings, sanitizeSettings, setKeybind,
  keyLabel, KEYBIND_ACTIONS,
  QUALITY_LOW, QUALITY_MED, QUALITY_HIGH,
  MOUSE_SENS_MIN, MOUSE_SENS_MAX, TOUCH_SENS_MIN, TOUCH_SENS_MAX,
  PAD_SENS_MIN, PAD_SENS_MAX, FOV_MIN, FOV_MAX,
} from './settings.js';
import type { KeybindAction } from './settings.js';
import { campaignSummary } from './story.js';
import { loadProgress, progressSummary } from './progress.js';
import { t, getLang, setLang } from './i18n.js';
import { THEME_IDS, activeThemeId, type ThemeId } from './themes.js';
import { RoomDirectory, type RoomListing } from './rooms.js';

// Two layered canvases in #stage: the 3D world (WebGL/three.js) below and the
// transparent 2D HUD canvas on top. Both are 512x384 internally and upscaled
// with nearest-neighbour by CSS (chunky retro look). The HUD canvas stays the
// pointer-lock / click target.
const glCanvas = document.getElementById('gl-canvas') as HTMLCanvasElement;
const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;

const overlay = document.getElementById('overlay') as HTMLElement;

keys.init();
loadSettings();

export const game = new Game();
game.init(glCanvas, canvas);

// Expose on window for Puppeteer / external access
(window as any).game = game;
// world props for the smoke test's tree-collision check (stride = MAP_W)
(window as any).PROPS = PROPS;
(window as any).PROP_SOLID = PROP_SOLID;
(window as any).BLOBS = BLOBS;
(window as any).LAVA_POOLS = LAVA_POOLS;
// resolution helpers for the smoke test's dynamic-resolution check
(window as any).setRenderScale = setRenderScale;
(window as any).getRenderSize = getRenderSize;
// 3D weapon viewmodel stats for the smoke test's detail check
(window as any).weaponStats = () => {
  const out = [];
  for (let w = 0; w < 7; w++) out.push(weaponModelStats(w));
  return out;
};
// touch state for the mobile-test's joystick/look assertions
(window as any).touch = touch;
// director math for the smoke test's difficulty-scaling check
(window as any).hordeCap = () => hordeCap(game);
(window as any).spawnInterval = () => spawnInterval(game);
// HUD ammo plate rect (render space) for the mobile test's overlap check
(window as any).getHudAmmoRect = () => (game as any).renderer?.lastAmmoRect;
(window as any).visibleProjectiles = () => (game as any).world?.visibleProjectiles() ?? -1;

// Smartphones: virtual joystick + drag look + buttons instead of mouse/keys
const isTouch = isTouchDevice();
if (isTouch) {
  document.body.classList.add('touch');
  game.touchDevice = true;
  initTouchControls(game);
}

// Native Android shell (Capacitor): immersive fullscreen game
if ((window as any).Capacitor?.isNativePlatform?.()) {
  StatusBar.hide().catch(() => {});
  StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
}

// Full-screen aspect: on phones the stage fills the viewport (body.touch CSS)
// and the internal resolution follows its shape, so there are no 4:3
// letterbox bars and no stretched image. Desktop keeps the retro letterbox.
const applyAspect = () => {
  const stage = document.getElementById('stage')!;
  if (setRenderAspect(stage.clientWidth, stage.clientHeight)) game.resizeRender();
};
window.addEventListener('resize', applyAspect);
window.addEventListener('orientationchange', () => setTimeout(applyAspect, 150));
applyAspect();

// Phones: rotating to landscape also drops the browser chrome automatically.
// The rotation usually follows the start tap (which already asked for
// fullscreen once); a rejected request never breaks the flow.
const autoFullscreen = () => {
  if (!isTouch || !document.body.classList.contains('playing')) return;
  if (window.innerWidth <= window.innerHeight) return; // portrait: leave it be
  if (!document.fullscreenElement && document.documentElement.requestFullscreen)
    document.documentElement.requestFullscreen().catch(() => {});
  const so = (screen.orientation as unknown) as
    { lock?: (o: string) => Promise<void> };
  so?.lock?.('landscape')?.catch?.(() => {});
};
window.addEventListener('orientationchange', () => setTimeout(autoFullscreen, 250));
window.addEventListener('resize', () => setTimeout(autoFullscreen, 300));

// Pointer lock is unavailable in some contexts (headless, iframe); never let
// it break game start
const grabPointerLock = () => {
  if (isTouch) return;
  try {
    const r = canvas.requestPointerLock() as unknown;
    if (r && typeof (r as Promise<void>).catch === 'function')
      (r as Promise<void>).catch(() => { /* not lockable here */ });
  } catch { /* not lockable here */ }
};

let startedFromOverlay = false;
const startGame = (campaign = false) => {
  if (startedFromOverlay) return;
  startedFromOverlay = true;
  if (campaign) game.beginCampaign(); // chapter 1 or persisted progress
  else game.resetGame();              // fresh world for a second single-player run
  overlay.style.display = 'none';
  document.body.classList.add('playing');
  game.unlockAudio(); // mobile: AudioContext needs a user gesture
  hadPointerLock = false;
  grabPointerLock();
  // phones: drop the browser bar for the whole run (this click is a user
  // gesture, so the request is allowed); desktop toggles via menu button / F
  if (isTouch && !document.fullscreenElement && document.documentElement.requestFullscreen) {
    document.documentElement.requestFullscreen().catch(() => {});
  }
  game.setRunning(true);
  game.startGameLoop();
};
// Taps/clicks on the menu background or the main view start single player;
// the multiplayer UI has its own handlers and must not be swallowed here.
const inMpUi = (t: EventTarget | null) =>
  !!(t as HTMLElement | null)?.closest(
    '.mpbtn, textarea, input, .roomcode, #view-mp, #view-host, #view-join, #view-room-host, #view-room-join, #view-room-list, #view-settings');
overlay.addEventListener('click', (e) => {
  if (inMpUi(e.target)) return;
  startGame();
});
// Touch: tap directly (touch-action on the page suppresses the compat click)
overlay.addEventListener('touchstart', (e) => {
  if (inMpUi(e.target)) return;
  e.preventDefault(); // don't also fire the click below
  startGame();
}, { passive: false });

// ---- multiplayer menu wiring (WebRTC, manual copy-paste signalling) ----
const $ = (id: string) => document.getElementById(id) as HTMLElement;
const views: Record<string, HTMLElement> = {
  main: $('view-main'), mp: $('view-mp'), host: $('view-host'), join: $('view-join'),
  'room-host': $('view-room-host'), 'room-join': $('view-room-join'),
  'room-list': $('view-room-list'),
};
const showView = (name: string) => {
  for (const k of Object.keys(views)) views[k].style.display = k === name ? 'block' : 'none';
};
const mpName = () => (($('mp-name') as HTMLInputElement).value.trim() || 'PLAYER').slice(0, 8);
const setStatus = (id: string, s: string) => { $(id).textContent = s; };
const copyTa = async (id: string) => {
  const ta = $(id) as HTMLTextAreaElement;
  ta.select();
  try { await navigator.clipboard.writeText(ta.value); }
  catch { document.execCommand('copy'); } // file:// fallback
};

let net: Net | null = null;

// ---- game mode picker (the HOST chooses; joiners inherit it via welcome) ----
let mpModeSel = MODE_COOP;
const modeButtons: Record<number, HTMLElement> = {
  [MODE_COOP]: $('mode-coop'), [MODE_SURVIVAL]: $('mode-survival'), [MODE_DM]: $('mode-dm'),
};
const setMode = (m: number) => {
  mpModeSel = m;
  for (const k of Object.keys(modeButtons))
    modeButtons[+k].classList.toggle('sel', +k === m);
};
modeButtons[MODE_COOP].addEventListener('click', () => setMode(MODE_COOP));
modeButtons[MODE_SURVIVAL].addEventListener('click', () => setMode(MODE_SURVIVAL));
modeButtons[MODE_DM].addEventListener('click', () => setMode(MODE_DM));
// ?mode=dm / ?mode=survival preselect (handy for testing / direct links)
const urlMode = new URLSearchParams(window.location.search).get('mode');
if (urlMode === 'dm') setMode(MODE_DM);
else if (urlMode === 'survival') setMode(MODE_SURVIVAL);
setMode(mpModeSel);

// ---- map identity picker (host side) ---------------------------------------
// Each button rebuilds the world live (setTheme regenerates topology + 3D
// scene); the pick rides the welcome message, so joiners boot into the same
// map instead of the joiner's own default.
const themePick = $('theme-pick');
for (const id of THEME_IDS) {
  const b = document.createElement('button');
  b.className = 'mpbtn mode' + (id === activeThemeId() ? ' sel' : '');
  b.setAttribute('data-i18n', 'theme.' + id);
  b.textContent = t('theme.' + id);
  b.addEventListener('click', () => {
    themePick.querySelectorAll('.sel').forEach((el) => el.classList.remove('sel'));
    b.classList.add('sel');
    game.setTheme(id as ThemeId);
  });
  themePick.appendChild(b);
}

// ---- difficulty picker (persisted; scales horde cap, spawn pace, enemy
// speed and enemy damage — NORMAL keeps the classic tuning, mul = 1) ----
let diffSel = DIFF_NORMAL;
try {
  const v = parseInt(localStorage.getItem('doomcraft:diff') ?? '', 10);
  if (v === DIFF_EASY || v === DIFF_NORMAL || v === DIFF_NIGHTMARE) diffSel = v;
} catch { /* storage unavailable */ }
const diffButtons: Record<number, HTMLElement> = {
  [DIFF_EASY]: $('diff-easy'), [DIFF_NORMAL]: $('diff-normal'),
  [DIFF_NIGHTMARE]: $('diff-nightmare'),
};
const setDiff = (d: number) => {
  diffSel = d;
  for (const k of Object.keys(diffButtons))
    diffButtons[+k].classList.toggle('sel', +k === d);
  game.difficulty = d;
  try { localStorage.setItem('doomcraft:diff', String(d)); } catch { /* ignore */ }
};
diffButtons[DIFF_EASY].addEventListener('click', () => setDiff(DIFF_EASY));
diffButtons[DIFF_NORMAL].addEventListener('click', () => setDiff(DIFF_NORMAL));
diffButtons[DIFF_NIGHTMARE].addEventListener('click', () => setDiff(DIFF_NIGHTMARE));
setDiff(diffSel);

// ---- settings panel (persisted: sensitivity, invert Y, FOV, quality, keys) ----
const setMouse = $('set-mouse') as HTMLInputElement;
const setTouch = $('set-touch') as HTMLInputElement;
const setPad = $('set-pad') as HTMLInputElement;
const setFov = $('set-fov') as HTMLInputElement;
const invertBtn = $('set-invert') as HTMLButtonElement;
const qualityButtons: Record<number, HTMLElement> = {
  [QUALITY_LOW]: $('q-low'), [QUALITY_MED]: $('q-med'), [QUALITY_HIGH]: $('q-high'),
};
let captureAction: KeybindAction | null = null;
const kbButtons = new Map<KeybindAction, HTMLButtonElement>();
const kbLabels = new Map<KeybindAction, HTMLSpanElement>();
{
  const list = $('keybind-list');
  for (const a of KEYBIND_ACTIONS) {
    const row = document.createElement('div');
    row.className = 'kbrow';
    const label = document.createElement('span');
    label.textContent = t('kb.' + a);
    const btn = document.createElement('button');
    btn.className = 'mpbtn small kbbtn';
    btn.addEventListener('click', () => { captureAction = a; syncSettingsUi(); });
    row.append(label, btn);
    list.append(row);
    kbButtons.set(a, btn);
    kbLabels.set(a, label);
  }
}
const syncSettingsUi = () => {
  setMouse.value = String(settings.mouseSens);
  setTouch.value = String(settings.touchSens);
  setPad.value = String(settings.padSens);
  setFov.value = String(settings.fov);
  $('set-mouse-val').textContent = settings.mouseSens.toFixed(2);
  $('set-touch-val').textContent = settings.touchSens.toFixed(2) + 'x';
  $('set-pad-val').textContent = settings.padSens.toFixed(2) + 'x';
  $('set-fov-val').textContent = settings.fov + '\u00b0';
  invertBtn.textContent = t('set.invert') + ': ' + t(settings.invertY ? 'set.on' : 'set.off');
  invertBtn.classList.toggle('sel', settings.invertY);
  for (const k of Object.keys(qualityButtons))
    qualityButtons[+k].classList.toggle('sel', +k === settings.quality);
  for (const a of KEYBIND_ACTIONS) {
    const b = kbButtons.get(a)!;
    b.textContent = captureAction === a ? t('set.presskey') : keyLabel(settings.keybinds[a]);
    kbLabels.get(a)!.textContent = t('kb.' + a);
  }
};
const applyAndSync = () => {
  syncSettingsUi();
  game.applySettings();
};
setMouse.min = String(MOUSE_SENS_MIN); setMouse.max = String(MOUSE_SENS_MAX);
setMouse.step = '0.01';
setTouch.min = String(TOUCH_SENS_MIN); setTouch.max = String(TOUCH_SENS_MAX);
setTouch.step = '0.05';
setPad.min = String(PAD_SENS_MIN); setPad.max = String(PAD_SENS_MAX);
setPad.step = '0.05';
setFov.min = String(FOV_MIN); setFov.max = String(FOV_MAX); setFov.step = '1';
setMouse.addEventListener('input', () => {
  setSetting('mouseSens', parseFloat(setMouse.value)); applyAndSync();
});
setTouch.addEventListener('input', () => {
  setSetting('touchSens', parseFloat(setTouch.value)); applyAndSync();
});
setPad.addEventListener('input', () => {
  setSetting('padSens', parseFloat(setPad.value)); applyAndSync();
});
setFov.addEventListener('input', () => {
  setSetting('fov', parseInt(setFov.value, 10)); applyAndSync();
});
invertBtn.addEventListener('click', () => {
  setSetting('invertY', !settings.invertY); applyAndSync();
});
for (const k of Object.keys(qualityButtons))
  qualityButtons[+k].addEventListener('click', () => {
    setSetting('quality', +k); applyAndSync();
  });
// Settings live in their own pop overlay so both the main menu and the
// in-game pause menu can open them on the current run.
const settingsPop = $('settings-pop');
const pauseMenu = $('pause-menu');
const touchUi = $('touch-ui');
let settingsFrom: 'main' | 'pause' = 'main';
const openSettings = (from: 'main' | 'pause') => {
  settingsFrom = from;
  captureAction = null;
  syncSettingsUi();
  settingsPop.style.display = 'flex';
};
const closeSettings = () => {
  captureAction = null;
  settingsPop.style.display = 'none';
  if (settingsFrom === 'pause' && game.isPaused) pauseMenu.style.display = 'flex';
};
$('btn-settings').addEventListener('click', () => openSettings('main'));
$('btn-settings-back').addEventListener('click', closeSettings);
$('btn-settings-reset').addEventListener('click', () => {
  captureAction = null; resetSettings(); applyAndSync();
});
syncSettingsUi();

// ---- in-game menu (MENU button / P / gamepad Start / lock loss / blur) ----
// Pausing shows this dimmed overlay; RESUME (or P/Esc) puts the run back,
// SETTINGS opens the shared settings pop on top of the live game.
const openPauseMenu = () => {
  pauseMenu.style.display = 'flex';
  settingsPop.style.display = 'none';
  keys.clear();
  // Touch buttons live under the overlay — hide them so taps never land on
  // FIRE/WPN behind the menu.
  touchUi.style.display = 'none';
  try { document.exitPointerLock?.(); } catch { /* not locked */ }
};
const closePauseMenu = () => {
  pauseMenu.style.display = 'none';
  settingsPop.style.display = 'none';
  touchUi.style.display = '';
  if (!isTouch) grabPointerLock();
};
game.onPauseChange = (paused) => { if (paused) openPauseMenu(); else closePauseMenu(); };
$('btn-resume').addEventListener('click', () => game.togglePause());
$('btn-pause-settings').addEventListener('click', () => {
  pauseMenu.style.display = 'none';
  openSettings('pause');
});
// End the run and fall back to the main menu (mode re-pick). ESC on the end
// screens takes the same path via game.onQuitToMenu.
const quitToMenu = () => {
  game.quitToMenu();
  pauseMenu.style.display = 'none';
  settingsPop.style.display = 'none';
  touchUi.style.display = '';
  document.body.classList.remove('playing');
  overlay.style.display = 'flex';
  showView('main');
  startedFromOverlay = false;
  hadPointerLock = false;
  keys.clear();
  try { document.exitPointerLock?.(); } catch { /* not locked */ }
  applyLang(); // campaign / best lines for the menu
};
$('btn-quit-menu').addEventListener('click', quitToMenu);
game.onQuitToMenu = quitToMenu;
// Keyboard capture for rebinding: runs in the capture phase and swallows the
// event so the bound key never leaks into gameplay while the menu is open.
window.addEventListener('keydown', (e) => {
  if (!captureAction) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  const action = captureAction;
  captureAction = null;
  if (e.code && e.code !== 'Escape') setKeybind(action, e.code);
  syncSettingsUi();
}, true);
// test hooks (unit-testable sanitizer + live values)
(window as any).sanitizeSettings = sanitizeSettings;
(window as any).settings = settings;
(window as any).setKeybind = setKeybind;

// ---- best records from previous runs (written by the game on run end) ----
const DIFF_TAGS = ['diff.easy', 'diff.normal', 'diff.nightmare'];
const refreshBestLine = () => {
  const mmss = (x: number) => Math.floor(x / 60) + ':' + String(Math.floor(x % 60)).padStart(2, '0');
  // difficulty tag for a record (old records predate the field: no tag)
  const tag = (r: any) => typeof r?.d === 'number' && r.d >= 0 && r.d <= 2
    ? ' (' + t(DIFF_TAGS[r.d]) + ')' : '';
  let text = '';
  try {
    const best = JSON.parse(localStorage.getItem('doomcraft:best') || '{}');
    const parts: string[] = [];
    if (best.coop) parts.push(t('mode.coop') + ' ' + best.coop.k + ' ' + t('hud.kills') + ' ' + mmss(best.coop.t || 0) + tag(best.coop));
    if (best.surv) parts.push(t('mode.survival') + ' ' + t('hud.wave') + ' ' + best.surv.w + ' (' + best.surv.k + ' ' + t('hud.kills') + ')' + tag(best.surv));
    if (best.dm) parts.push(t('mode.dm') + ' ' + best.dm.f + ' ' + t('hud.frags') + tag(best.dm));
    if (best.coins) parts.push(t('hud.coins') + ' ' + best.coins.k);
    if (parts.length) text = t('main.best') + ' ' + parts.join('  ·  ');
  } catch { /* no records yet */ }
  $('best-line').textContent = text;
};

// ---- gamification line: level/rank · achievements · lifetime kills --------
const refreshProgressLine = () => {
  let text = '';
  try { text = progressSummary(loadProgress()); } catch { /* storage unavailable */ }
  $('progress-line').textContent = text;
};

// ---- language (PL/EN): re-label every data-i18n node + dynamic UI ----
const applyLang = () => {
  document.querySelectorAll<HTMLElement>('[data-i18n]').forEach(el => {
    el.textContent = t(el.getAttribute('data-i18n')!);
  });
  document.querySelectorAll<HTMLElement>('.lang-btn').forEach(b => {
    b.textContent = t('btn.lang');
  });
  syncSettingsUi();
  refreshBestLine();
  refreshProgressLine();
  $('campaign-line').textContent = campaignSummary();
};
// Language switch lives in the main menu (PL/EN toggle updates every
// data-i18n node, the canvas HUD strings and the campaign/best lines).
$('btn-lang').addEventListener('click', () => {
  setLang(getLang() === 'en' ? 'pl' : 'en');
  applyLang();
});
applyLang();
(window as any).campaignSummary = campaignSummary;

// ---- fullscreen: drop the browser chrome (address bar / controls) ----------
// Button in the menu + F key in game. iOS Safari has no element-fullscreen
// API for divs, so the button hides itself there.
const fsBtn = $('btn-fs') as HTMLButtonElement;
const toggleFullscreen = () => {
  if (document.fullscreenElement) {
    document.exitFullscreen?.().catch(() => {});
  } else if (document.documentElement.requestFullscreen) {
    document.documentElement.requestFullscreen().catch(() => {});
  }
};
if (!document.documentElement.requestFullscreen) fsBtn.style.display = 'none';
fsBtn.addEventListener('click', toggleFullscreen);
document.addEventListener('fullscreenchange', () => {
  // keep the icon span, swap only the label text node
  if (fsBtn.lastChild) fsBtn.lastChild.textContent =
    document.fullscreenElement ? 'EXIT FULLSCREEN' : 'FULLSCREEN';
  applyAspect(); // viewport shape changed with the browser bar gone
  window.dispatchEvent(new Event('resize'));
});

$('btn-campaign').addEventListener('click', () => startGame(true));
$('btn-sp').addEventListener('click', () => startGame());
$('btn-mp').addEventListener('click', () => showView('mp'));
$('btn-mp-back').addEventListener('click', () => showView('main'));
$('btn-host-back').addEventListener('click', () => showView('mp'));
$('btn-join').addEventListener('click', () => showView('join'));
$('btn-join-back').addEventListener('click', () => showView('mp'));

// HOST: generate an offer code per player; paste each reply back in order
$('btn-host').addEventListener('click', async () => {
  showView('host');
  net = new Net();
  game.attachNet(net, true, mpName(), mpModeSel);
  game.onHostStatus = (s) => {
    setStatus('host-status', s);
    if (s === 'PLAYER CONNECTED') startGame(); // auto-start on first player
  };
  try {
    ($('host-code') as HTMLTextAreaElement).value = await net.hostOffer();
    setStatus('host-status', 'CODE READY — SEND IT, THEN PASTE THE REPLY');
  } catch (e) {
    setStatus('host-status', 'ERROR: ' + e);
  }
});
$('btn-host-copy').addEventListener('click', () => { copyTa('host-code'); });
$('btn-host-connect').addEventListener('click', async () => {
  const ta = $('host-answer') as HTMLTextAreaElement;
  try {
    await net!.acceptAnswer(ta.value);
    setStatus('host-status', 'CONNECTING…');
  } catch (e) {
    setStatus('host-status', 'BAD REPLY CODE: ' + e);
  }
});
$('btn-host-next').addEventListener('click', async () => {
  try {
    ($('host-code') as HTMLTextAreaElement).value = await net!.hostOffer();
    setStatus('host-status', 'NEW CODE — SEND IT TO THE NEXT PLAYER');
  } catch { /* ignore */ }
});

// JOIN: paste the host code, get a reply to send back; auto-start on welcome
$('btn-join-gen').addEventListener('click', async () => {
  const code = ($('join-code') as HTMLTextAreaElement).value;
  if (!code.trim()) { setStatus('join-status', 'PASTE THE HOST CODE FIRST'); return; }
  try {
    net = new Net();
    game.attachNet(net, false, mpName());
    game.onClientReady = () => startGame();
    game.onHostLost = () => window.location.reload(); // host gone: back to a clean state
    ($('join-answer') as HTMLTextAreaElement).value = await net.joinOffer(code);
    setStatus('join-status', 'SEND THE REPLY BACK — WAITING FOR HOST…');
  } catch (e) {
    setStatus('join-status', 'BAD HOST CODE: ' + e);
  }
});
$('btn-join-copy').addEventListener('click', () => { copyTa('join-answer'); });

// ---- quick match: short room code via the public PeerJS broker --------------
// The broker only pairs peers; gameplay runs peer-to-peer. The manual
// copy-paste flow above stays available for zero-internet LAN play.
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I lookalikes
const genRoomCode = () => {
  let s = '';
  for (let i = 0; i < 6; i++) s += ROOM_ALPHABET[(Math.random() * ROOM_ALPHABET.length) | 0];
  return s;
};

$('btn-create-room').addEventListener('click', async () => {
  showView('room-host');
  // A re-host must not leave the previous code listed in the public directory.
  roomsDir?.unhost();
  setStatus('room-host-status', 'CONNECTING TO BROKER…');
  ($('room-code') as HTMLElement).textContent = '······';
  ($('room-mode') as HTMLElement).textContent =
    'MODE: ' + (MODE_NAMES[mpModeSel] ?? 'CO-OP') + ' — UP TO 8 PLAYERS';
  // A taken room code is the only expected failure: retry with a fresh code
  for (let attempt = 0; attempt < 4; attempt++) {
    const code = genRoomCode();
    const n = new Net();
    net = n;
    game.attachNet(n, true, mpName(), mpModeSel);
    game.onHostStatus = (s) => {
      setStatus('room-host-status', s);
      if (s === 'PLAYER CONNECTED') startGame(); // auto-start on first player
    };
    try {
      await n.hostRoom(code);
      ($('room-code') as HTMLElement).textContent = code;
      setStatus('room-host-status', 'ROOM OPEN — SHARE THE CODE');
      // List the room in the public directory (best effort: join-by-code and
      // invite links keep working when the directory broker is unreachable).
      const d = ensureDir();
      d.connect().then(() => d.host(code, () => ({
        mode: mpModeSel,
        players: Math.min(8, (net?.peers.length ?? 0) + 1),
      }))).catch(() => { /* directory is optional */ });
      return;
    } catch (e) {
      if (!String((e as Error)?.message ?? e).includes('ROOM-TAKEN')) {
        setStatus('room-host-status', 'BROKER ERROR: ' + e);
        return;
      }
    }
  }
  setStatus('room-host-status', 'COULD NOT RENT A ROOM CODE — TRY AGAIN');
});
$('btn-room-host-back').addEventListener('click', () => {
  roomsDir?.unhost();
  net?.close(); net = null;
  showView('mp');
});
// Best effort: pull our room from the public directory when the tab goes
// away. A hard crash leaves the retained message behind, but list-side
// readers drop entries whose heartbeat goes stale within FRESH_MS.
window.addEventListener('pagehide', () => {
  roomsDir?.unhost();
  roomsDir?.close();
});
$('btn-room-copy').addEventListener('click', async () => {
  const code = ($('room-code') as HTMLElement).textContent ?? '';
  try { await navigator.clipboard.writeText(code); } catch { /* file:// */ }
});
// Invite link: opens JOIN BY CODE with the room prefilled — no typing the
// code back and forth, works over any internet connection (no LAN needed).
const inviteUrl = (code: string) => {
  const base = location.origin && location.origin !== 'null'
    ? location.origin + location.pathname
    : '';
  return base ? base + '?room=' + encodeURIComponent(code) : code;
};
$('btn-room-invite').addEventListener('click', async () => {
  const code = ($('room-code') as HTMLElement).textContent ?? '';
  try { await navigator.clipboard.writeText(inviteUrl(code)); } catch { /* file:// */ }
  setStatus('room-host-status', 'INVITE LINK COPIED — SEND IT TO FRIENDS');
});

$('btn-join-code').addEventListener('click', () => {
  showView('room-join');
  setStatus('room-join-status', '');
  (($('room-code-in') as HTMLInputElement).value = '');
});
$('btn-room-join-back').addEventListener('click', () => {
  net?.close(); net = null;
  showView('mp');
});
// Shared join path: the code-entry view and the public room list both funnel
// through here (same Net setup, same status target per caller).
const startJoin = async (code: string, statusId: string) => {
  if (!/^[A-Z0-9]{4,8}$/.test(code)) {
    setStatus(statusId, 'CODE LOOKS WRONG (4-8 LETTERS/DIGITS)');
    return;
  }
  setStatus(statusId, 'CONNECTING…');
  const n = new Net();
  net = n;
  game.attachNet(n, false, mpName());
  game.onClientReady = () => startGame();
  game.onHostLost = () => window.location.reload(); // host gone: back to a clean state
  try {
    await n.joinRoom(code);
    setStatus(statusId, 'CONNECTED — WAITING FOR HOST…');
  } catch (e) {
    setStatus(statusId, 'JOIN FAILED: ' + e);
  }
};
$('btn-room-join-go').addEventListener('click', () => {
  const code = (($('room-code-in') as HTMLInputElement).value.trim()).toUpperCase();
  void startJoin(code, 'room-join-status');
});

// ---- public room directory (MQTT over public brokers; see rooms.ts) --------
// Lazy: nothing connects until someone opens the list or hosts a room, so
// single-player sessions never touch the network.
let roomsDir: RoomDirectory | null = null;
const ensureDir = (): RoomDirectory => {
  if (!roomsDir) {
    roomsDir = new RoomDirectory();
    roomsDir.onStatus = (s) => {
      // Only the list view surfaces directory state; other views ignore it.
      if (views['room-list'].style.display === 'none') return;
      setStatus('room-list-status',
        s === 'connecting' ? 'CONNECTING TO DIRECTORY…'
        : s === 'error' ? 'DIRECTORY UNAVAILABLE — USE JOIN BY CODE'
        : '');
    };
  }
  return roomsDir;
};
const renderRooms = (list: RoomListing[]) => {
  const box = $('room-list');
  box.innerHTML = '';
  if (!list.length) {
    const p = document.createElement('p');
    p.className = 'mplabel';
    p.style.textAlign = 'center';
    p.textContent = t('rl.empty');
    box.appendChild(p);
    return;
  }
  list.sort((a, b) => b.t - a.t); // freshest heartbeats first
  for (const r of list) {
    const row = document.createElement('div');
    row.className = 'rl-row';
    const code = document.createElement('span');
    code.className = 'rl-code'; code.textContent = r.code;
    const mode = document.createElement('span');
    mode.className = 'rl-mode'; mode.textContent = MODE_NAMES[r.mode] ?? 'CO-OP';
    const pl = document.createElement('span');
    pl.className = 'rl-players'; pl.textContent = r.players + '/8';
    const btn = document.createElement('button');
    btn.className = 'mpbtn small'; btn.textContent = t('mp.joinbtn');
    btn.addEventListener('click', () => { void startJoin(r.code, 'room-list-status'); });
    row.append(code, mode, pl, btn);
    box.appendChild(row);
  }
};
$('btn-public').addEventListener('click', () => {
  showView('room-list');
  const d = ensureDir();
  d.list(renderRooms);
  if (d.status === 'idle' || d.status === 'error') {
    setStatus('room-list-status', 'CONNECTING TO DIRECTORY…');
    d.connect().catch(() => { /* onStatus already shows DIRECTORY UNAVAILABLE */ });
  } else if (d.status === 'open') setStatus('room-list-status', '');
});
$('btn-room-list-back').addEventListener('click', () => showView('mp'));

// Mouse look
document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== canvas) return;
  game.onMouseMove(e.movementX, e.movementY);
});

// Shoot: left mouse button or the fire key (Ctrl by default). Held mouse =
// held trigger: the update loop auto-fires at the weapon's rate while the
// button stays down (mouseFiring), like touch / gamepad already do.
document.addEventListener('mousedown', (e) => {
  if (document.pointerLockElement !== canvas) return;
  if (e.button === 0) { game.mouseFiring = true; game.shoot(); }
});
// Clear on release even without pointer lock: a lock drop mid-hold must not
// leave the trigger stuck (pointerlockchange / blur clear it as a backstop).
document.addEventListener('mouseup', (e) => {
  if (e.button === 0) game.mouseFiring = false;
});

window.addEventListener('keydown', (e) => {
  // While the in-game menu (or its settings pop) is open it owns the
  // keyboard: only Escape / the pause key pass through, everything else
  // must not leak into the frozen run.
  if (pauseMenu.style.display !== 'none' || settingsPop.style.display !== 'none') {
    const tag0 = (e.target as HTMLElement | null)?.tagName;
    if (tag0 === 'INPUT' || tag0 === 'TEXTAREA') return;
    const kbm = settings.keybinds;
    if (e.code === 'Escape') {
      e.preventDefault();
      if (settingsPop.style.display !== 'none') closeSettings();
      else game.togglePause();
    } else if (e.code === kbm.pause && settingsPop.style.display === 'none') {
      e.preventDefault();
      game.togglePause();
    }
    return;
  }
  const tag = (e.target as HTMLElement | null)?.tagName;
  const typing = tag === 'INPUT' || tag === 'TEXTAREA';
  // F: toggle fullscreen (unless typing a name/code into an input)
  if (e.code === 'KeyF' && !typing) {
    e.preventDefault();
    toggleFullscreen();
    return;
  }
  const kb = settings.keybinds;
  if (e.code === kb.nova && !typing) {
    e.preventDefault();
    game.useNova();
    return;
  }
  if (e.code === kb.fire && !typing) {
    e.preventDefault();
    if (document.pointerLockElement === canvas) game.shoot();
    return;
  }
  if (e.code === kb.pause && !typing) {
    e.preventDefault();
    if (game.started) game.togglePause();
    return;
  }
  game.handleKey(e.key, true, e.code);
});

// Invite link landing (?room=CODE): jump straight to the join screen with
// the code filled in — the guest only presses JOIN (click is still required
// so audio/fullscreen unlock on a real user gesture).
{
  const invite = (new URLSearchParams(location.search).get('room') || '')
    .trim().toUpperCase();
  if (/^[A-Z0-9]{4,8}$/.test(invite)) {
    showView('room-join');
    ($('room-code-in') as HTMLInputElement).value = invite;
    setStatus('room-join-status', 'INVITE LOADED — PRESS JOIN');
  }
}

// Click to (re)acquire pointer lock (desktop only); on end screens a click
// confirms the screen action (restart / new round / MAIN MENU button) like a
// touch tap does.
canvas.addEventListener('click', (e) => {
  if (game.deathScreen || game.victoryScreen || game.gameOverScreen) {
    game.screenTap(e.clientX, e.clientY);
    return;
  }
  if (game.started && document.pointerLockElement !== canvas) grabPointerLock();
});

canvas.addEventListener('contextmenu', (e) => e.preventDefault());

// Esc releases the pointer lock (browser behaviour): treat losing an
// acquired lock as a pause so the game never runs "headless", and re-locking
// resumes it. A failed initial request also emits a null pointerlockchange
// in some browsers/headless runs — that must not pause a just-started game,
// so only a lock we actually held counts as "lost".
let hadPointerLock = false;
document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === canvas;
  if (isTouch || !game.started || game.deathScreen || game.victoryScreen) {
    hadPointerLock = locked;
    return;
  }
  if (locked) {
    hadPointerLock = true;
    if (game.isPaused) game.togglePause();
  } else {
    const lost = hadPointerLock;
    hadPointerLock = false;
    game.mouseFiring = false; // lock lost mid-hold: never leave the trigger stuck
    if (lost && !game.isPaused) game.togglePause();
  }
});

// Auto-pause and drop stuck keys when the tab/window loses focus
const autoPause = () => {
  keys.clear();
  game.mouseFiring = false; // tab switch mid-hold: drop the trigger too
  if (game.started && !game.isPaused && !game.deathScreen && !game.victoryScreen) {
    game.togglePause();
  }
};
window.addEventListener('blur', autoPause);
document.addEventListener('visibilitychange', () => { if (document.hidden) autoPause(); });

// Android hardware/gesture Back: context-aware navigation instead of killing
// the app mid-run. MainActivity calls this through evaluateJavascript and
// closes the app only when it returns 'exit' (on the main menu).
(window as any).__androidBack = (): string => {
  if (settingsPop.style.display !== 'none') {
    closeSettings();
    return 'handled';
  }
  if (pauseMenu.style.display !== 'none') {
    if (game.isPaused) game.togglePause();
    return 'handled';
  }
  if (overlay.style.display !== 'none') {
    const visible = Object.keys(views).find(k => views[k].style.display !== 'none');
    if (visible && visible !== 'main') {
      if (visible === 'room-host' || visible === 'room-join' || visible === 'host' || visible === 'join') {
        if (visible === 'room-host' || visible === 'room-join') { net?.close(); net = null; }
      }
      showView('mp');
      if (visible === 'mp') showView('main');
      return 'handled';
    }
    return 'exit';
  }
  if (game.deathScreen || game.victoryScreen || game.gameOverScreen) {
    quitToMenu();
    return 'handled';
  }
  if (game.started) {
    game.togglePause();
    return 'handled';
  }
  return 'exit';
};
