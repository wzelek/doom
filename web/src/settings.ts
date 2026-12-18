// Player settings — one persisted store shared by the menu, input and renderer.
// Clamping + storage helpers stay free of DOM APIs so the unit tests can run
// them under node (localStorage is guarded).

export const QUALITY_LOW = 0;
export const QUALITY_MED = 1;
export const QUALITY_HIGH = 2;
export const QUALITY_NAMES = ['LOW', 'MEDIUM', 'HIGH'];

export const KEYBIND_ACTIONS = [
  'forward', 'back', 'left', 'right', 'turnLeft', 'turnRight', 'sprint',
  'fire', 'nova', 'pause', 'scoreboard', 'jump',
] as const;
export type KeybindAction = typeof KEYBIND_ACTIONS[number];
export type Keybinds = Record<KeybindAction, string>;
export const KEYBIND_LABELS: Record<KeybindAction, string> = {
  forward: 'FORWARD', back: 'BACK', left: 'STRAFE LEFT', right: 'STRAFE RIGHT',
  turnLeft: 'TURN LEFT', turnRight: 'TURN RIGHT', sprint: 'SPRINT',
  fire: 'FIRE', nova: 'NOVA BLAST', pause: 'PAUSE',
  scoreboard: 'SCOREBOARD', jump: 'JUMP',
};
export const KEYBINDS_DEFAULT: Keybinds = {
  forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD',
  turnLeft: 'ArrowLeft', turnRight: 'ArrowRight', sprint: 'ShiftLeft',
  // PC defaults: Space jumps, Ctrl fires (mouse click also fires). Keeping
  // them distinct avoids a jump/trigger conflict on the same key.
  fire: 'ControlLeft', nova: 'KeyX', pause: 'KeyP', scoreboard: 'Tab', jump: 'Space',
};

export interface Settings {
  mouseSens: number;   // degrees of yaw per pixel of mouse movement
  touchSens: number;   // multiplier on touch drag-look
  padSens: number;     // multiplier on gamepad stick look speed
  invertY: boolean;    // push mouse up = look up instead of down
  fov: number;         // horizontal FOV in degrees (at the 4:3 design aspect)
  quality: number;     // QUALITY_*
  keybinds: Keybinds;  // KeyboardEvent.code per action
}

export const SETTINGS_DEFAULT: Settings = {
  mouseSens: 0.16, touchSens: 1, padSens: 1, invertY: false, fov: 66,
  quality: QUALITY_HIGH, keybinds: { ...KEYBINDS_DEFAULT },
};

export const MOUSE_SENS_MIN = 0.04, MOUSE_SENS_MAX = 0.6;
export const TOUCH_SENS_MIN = 0.4, TOUCH_SENS_MAX = 2.5;
export const PAD_SENS_MIN = 0.3, PAD_SENS_MAX = 2.5;
export const FOV_MIN = 55, FOV_MAX = 100;

export const SETTINGS_KEY = 'doomcraft:settings';

// Live settings object — importers read fields directly (the menu mutates it
// through setSetting, which clamps and persists).
export const settings: Settings = { ...SETTINGS_DEFAULT, keybinds: { ...KEYBINDS_DEFAULT } };

const clamp = (v: number, lo: number, hi: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;

export function sanitizeKeybinds(raw: any): Keybinds {
  const r = raw && typeof raw === 'object' ? raw : {};
  const out: Keybinds = { ...KEYBINDS_DEFAULT };
  for (const a of KEYBIND_ACTIONS) {
    const v = r[a];
    if (typeof v === 'string' && v.length > 0 && v.length <= 32 && v !== 'Escape')
      out[a] = v;
  }
  return out;
}

// Coerce untrusted storage input field by field: a corrupt or hand-edited
// entry must never lock the player out with NaN sensitivity or a zero FOV.
export function sanitizeSettings(raw: any): Settings {
  const r = raw && typeof raw === 'object' ? raw : {};
  const quality = typeof r.quality === 'number' && Number.isFinite(r.quality)
    ? Math.max(QUALITY_LOW, Math.min(QUALITY_HIGH, Math.round(r.quality)))
    : SETTINGS_DEFAULT.quality;
  return {
    mouseSens: clamp(r.mouseSens, MOUSE_SENS_MIN, MOUSE_SENS_MAX, SETTINGS_DEFAULT.mouseSens),
    touchSens: clamp(r.touchSens, TOUCH_SENS_MIN, TOUCH_SENS_MAX, SETTINGS_DEFAULT.touchSens),
    padSens: clamp(r.padSens, PAD_SENS_MIN, PAD_SENS_MAX, SETTINGS_DEFAULT.padSens),
    invertY: typeof r.invertY === 'boolean' ? r.invertY : SETTINGS_DEFAULT.invertY,
    fov: Math.round(clamp(r.fov, FOV_MIN, FOV_MAX, SETTINGS_DEFAULT.fov)),
    quality,
    keybinds: sanitizeKeybinds(r.keybinds),
  };
}

// Pretty label for a KeyboardEvent.code ("KeyW" -> "W", "ArrowLeft" -> "←").
export function keyLabel(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return 'NUM ' + code.slice(6);
  const map: Record<string, string> = {
    Space: 'SPACE', ShiftLeft: 'L-SHIFT', ShiftRight: 'R-SHIFT',
    ControlLeft: 'L-CTRL', ControlRight: 'R-CTRL', AltLeft: 'L-ALT', AltRight: 'R-ALT',
    ArrowLeft: '◀', ArrowRight: '▶', ArrowUp: '▲', ArrowDown: '▼',
    Tab: 'TAB', Enter: 'ENTER', Backspace: 'BKSP', CapsLock: 'CAPS',
  };
  return map[code] ?? code.toUpperCase();
}

function persist() {
  try {
    if (typeof localStorage !== 'undefined')
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch { /* storage unavailable (private mode / file://) */ }
}

export function loadSettings(): Settings {
  let raw: any = null;
  try {
    if (typeof localStorage !== 'undefined') raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) raw = JSON.parse(raw);
  } catch { raw = null; }
  // Migrate the old untouched defaults (Space = fire, Q = jump) so returning
  // PC players get Space = jump without losing custom rebinds.
  if (raw && raw.keybinds && raw.keybinds.fire === 'Space' && raw.keybinds.jump === 'KeyQ') {
    raw.keybinds = { ...raw.keybinds, fire: 'ControlLeft', jump: 'Space' };
  }
  Object.assign(settings, sanitizeSettings(raw));
  return settings;
}

export function setSetting<K extends keyof Settings>(k: K, v: Settings[K]): void {
  Object.assign(settings, sanitizeSettings({ ...settings, [k]: v }));
  persist();
}

// Rebind one action. If the key is already used by another action, swap the
// two bindings (standard keybind-editor behaviour) so nothing becomes dead.
export function setKeybind(action: KeybindAction, code: string): void {
  if (!code || code === 'Escape' || code.length > 32) return;
  const kb: Keybinds = { ...settings.keybinds };
  const prev = kb[action];
  for (const a of KEYBIND_ACTIONS) {
    if (a !== action && kb[a] === code) kb[a] = prev;
  }
  kb[action] = code;
  setSetting('keybinds', kb);
}

export function resetSettings(): void {
  Object.assign(settings, SETTINGS_DEFAULT, { keybinds: { ...KEYBINDS_DEFAULT } });
  persist();
}
