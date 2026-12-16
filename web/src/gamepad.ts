// Gamepad input (standard mapping): left stick move/strafe, right stick look,
// RT fire, LT sprint, LB/RB cycle weapon, X nova blast, A confirm/respawn,
// Start pause, Back scoreboard. Pure mapping helper so unit tests can drive it
// with a fake pad; readGamepad() guards the browser API.

export interface PadInput {
  active: boolean;
  fwd: number;        // -1..1
  strafe: number;     // -1..1
  lookX: number;      // -1..1 (right positive)
  lookY: number;      // -1..1 (down positive)
  fire: boolean;
  sprint: boolean;
  buttons: boolean[]; // raw pressed flags (edge-detected by the caller)
}

const DEAD = 0.18;

// Radial deadzone with rescale so the usable range stays 0..1 past the edge.
export function deadzone(v: number): number {
  if (!Number.isFinite(v)) return 0;
  const a = Math.abs(v);
  if (a <= DEAD) return 0;
  const n = (a - DEAD) / (1 - DEAD);
  return Math.min(1, n) * Math.sign(v);
}

const EMPTY: PadInput = {
  active: false, fwd: 0, strafe: 0, lookX: 0, lookY: 0,
  fire: false, sprint: false, buttons: [],
};

interface PadLike {
  axes?: ArrayLike<number>;
  buttons?: ArrayLike<{ pressed?: boolean; value?: number }>;
}

export function mapGamepad(pad: PadLike | null | undefined): PadInput {
  if (!pad) return EMPTY;
  const axes = pad.axes ?? [];
  const btns = pad.buttons ?? [];
  const pressed = (i: number) => !!btns[i]?.pressed;
  const trigger = (i: number) => pressed(i) || (btns[i]?.value ?? 0) > 0.3;
  const buttons: boolean[] = [];
  for (let i = 0; i < btns.length; i++) buttons.push(pressed(i));
  return {
    active: true,
    fwd: -deadzone(axes[1] ?? 0),
    strafe: deadzone(axes[0] ?? 0),
    lookX: deadzone(axes[2] ?? 0),
    lookY: deadzone(axes[3] ?? 0),
    fire: trigger(7),
    sprint: trigger(6),
    buttons,
  };
}

export function readGamepad(): PadInput {
  try {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function')
      return EMPTY;
    const pads = navigator.getGamepads();
    for (const p of pads) {
      if (p && p.connected) return mapGamepad(p as unknown as PadLike);
    }
  } catch { /* API unavailable / denied */ }
  return EMPTY;
}
