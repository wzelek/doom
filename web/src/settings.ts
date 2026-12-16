// Player settings — one persisted store shared by the menu, input and renderer.
// Clamping + storage helpers stay free of DOM APIs so the unit tests can run
// them under node (localStorage is guarded).

export const QUALITY_LOW = 0;
export const QUALITY_MED = 1;
export const QUALITY_HIGH = 2;
export const QUALITY_NAMES = ['LOW', 'MEDIUM', 'HIGH'];

export interface Settings {
  mouseSens: number;   // degrees of yaw per pixel of mouse movement
  touchSens: number;   // multiplier on touch drag-look
  invertY: boolean;    // push mouse up = look up instead of down
  fov: number;         // horizontal FOV in degrees (at the 4:3 design aspect)
  quality: number;     // QUALITY_*
}

export const SETTINGS_DEFAULT: Settings = {
  mouseSens: 0.16, touchSens: 1, invertY: false, fov: 66, quality: QUALITY_HIGH,
};

export const MOUSE_SENS_MIN = 0.04, MOUSE_SENS_MAX = 0.6;
export const TOUCH_SENS_MIN = 0.4, TOUCH_SENS_MAX = 2.5;
export const FOV_MIN = 55, FOV_MAX = 100;

const KEY = 'doomcraft:settings';

// Live settings object — importers read fields directly (the menu mutates it
// through setSetting, which clamps and persists).
export const settings: Settings = { ...SETTINGS_DEFAULT };

const clamp = (v: number, lo: number, hi: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;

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
    invertY: typeof r.invertY === 'boolean' ? r.invertY : SETTINGS_DEFAULT.invertY,
    fov: Math.round(clamp(r.fov, FOV_MIN, FOV_MAX, SETTINGS_DEFAULT.fov)),
    quality,
  };
}

function persist() {
  try {
    if (typeof localStorage !== 'undefined')
      localStorage.setItem(KEY, JSON.stringify(settings));
  } catch { /* storage unavailable (private mode / file://) */ }
}

export function loadSettings(): Settings {
  let raw: any = null;
  try {
    if (typeof localStorage !== 'undefined') raw = localStorage.getItem(KEY);
    if (raw) raw = JSON.parse(raw);
  } catch { raw = null; }
  Object.assign(settings, sanitizeSettings(raw));
  return settings;
}

export function setSetting<K extends keyof Settings>(k: K, v: Settings[K]): void {
  Object.assign(settings, sanitizeSettings({ ...settings, [k]: v }));
  persist();
}

export function resetSettings(): void {
  Object.assign(settings, SETTINGS_DEFAULT);
  persist();
}
