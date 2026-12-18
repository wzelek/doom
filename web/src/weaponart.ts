// Procedural pixel-art first-person weapon viewmodels.
//
// Every weapon is painted on a 192x128 art canvas and blitted 1:1 onto the
// 512x384 HUD canvas (the world layer already renders at 2x that grid, so
// the viewmodel now shares its pixel density instead of dominating the
// screen with 3x blocks). The classic 96x64 composition is kept, but every
// primitive is rasterised natively on the 2x grid: polygons and ellipses get
// 1px edges, panels get 1px bevels and a detail pass adds 1px scratches,
// stitches, stencils and glints. Purely procedural (no external assets).

export const WPN_ART_W = 192;
export const WPN_ART_H = 128;

// Shared palette: warm ink outlines + worn steel + wood/brass + olive greens
// for the player's sleeves/gauntlets + bright team-readable energy accents.
const C = {
  ink: '#120b07', ink2: '#1d130c',
  steel0: '#292c33', steel1: '#3c414b', steel2: '#555c69',
  steel3: '#737c8b', steel4: '#98a2b2', steel5: '#c8d1dd', white: '#f3f5ec',
  brass0: '#573712', brass1: '#946222', brass2: '#cf9334', brass3: '#f4cf68',
  wood0: '#32200f', wood1: '#523118', wood2: '#744923',
  wood3: '#996737', wood4: '#c08a53',
  glove0: '#231c12', glove1: '#3b3120', glove2: '#58492f', glove3: '#7b6741',
  sleeve0: '#122317', sleeve1: '#1e3924', sleeve2: '#2e5730', sleeve3: '#49803f', sleeve4: '#77b257',
  red0: '#53120e', red1: '#952019', red2: '#d43c29', red3: '#ff7850',
  blue0: '#0e2954', blue1: '#1b4a98', blue2: '#2e7cd9', blue3: '#62c2ff', blue4: '#cbf2ff',
  green0: '#0c3218', green1: '#19602c', green2: '#2ea547', green3: '#64df6e', green4: '#c0ffb6',
  purple0: '#231855', purple1: '#4936ae', purple2: '#7c61fc', purple3: '#bfaeff',
  olive0: '#2a3017', olive1: '#444e23', olive2: '#667432', olive3: '#8d9e46',
  hazard: '#dfae37', hazardHi: '#ffd65e', hazardDark: '#201a10',
} as const;

type ColorFn = (x: number, y: number, nx: number, ny: number) => string | null;

// Pixel rasteriser with crisp, non-antialiased primitives.
//
// `s` is the authoring scale: the weapon painters are written on the classic
// 96x64 grid and drawn with s=2 onto the 192x128 art canvas, so every old
// coordinate keeps its footprint while curves, polygons and bevels gain a
// whole extra resolution. Detail overlays reuse the same class with s=1 and
// author directly in art pixels (1px lines, stitches, stencils).
class Pen {
  constructor(readonly ctx: CanvasRenderingContext2D, readonly s = 1) {}

  // Raw 1px physical pixel (used by the scaled primitives below).
  private put(c: string, x: number, y: number) {
    this.ctx.fillStyle = c;
    this.ctx.fillRect(x, y, 1, 1);
  }

  p(x: number, y: number, c: string) {
    if (this.s === 1) {
      this.put(c, Math.round(x), Math.round(y));
      return;
    }
    // A logical pixel covers the s x s physical block it stands for.
    this.ctx.fillStyle = c;
    this.ctx.fillRect(Math.round(x * this.s), Math.round(y * this.s), this.s, this.s);
  }

  rect(x: number, y: number, w: number, h: number, c: string) {
    this.ctx.fillStyle = c;
    this.ctx.fillRect(Math.round(x * this.s), Math.round(y * this.s),
      Math.max(1, Math.round(w * this.s)), Math.max(1, Math.round(h * this.s)));
  }

  // Bresenham line. Thin (thick=1) lines stay 1px on the art grid even at
  // s=2 — that is where the extra surface detail lives; chunky lines scale.
  line(x0: number, y0: number, x1: number, y1: number, c: string, thick = 1) {
    const s = this.s;
    x0 = Math.round(x0 * s); y0 = Math.round(y0 * s);
    x1 = Math.round(x1 * s); y1 = Math.round(y1 * s);
    const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;
    const t = thick <= 1 ? 1 : Math.max(1, Math.round(thick * s));
    for (;;) {
      if (t <= 1) this.put(c, x0, y0);
      else this.ctx.fillStyle = c, this.ctx.fillRect(x0 - ((t - 1) >> 1), y0 - ((t - 1) >> 1), t, t);
      if (x0 === x1 && y0 === y1) break;
      const e2 = err * 2;
      if (e2 > -dy) { err -= dy; x0 += sx; }
      if (e2 < dx) { err += dx; y0 += sy; }
    }
  }

  // Scanline-filled polygon. Vertices are scaled, but the fill is rasterised
  // per art pixel, so slanted edges get crisp 1px stair-steps instead of a
  // blocky s-times upscale.
  poly(pts: number[][], c: string) {
    const n = pts.length;
    if (n < 3) return;
    const s = this.s;
    const q = pts.map((v) => [v[0] * s, v[1] * s]);
    let minY = Infinity, maxY = -Infinity;
    for (const v of q) { minY = Math.min(minY, v[1]); maxY = Math.max(maxY, v[1]); }
    const ctx = this.ctx;
    ctx.fillStyle = c;
    for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
      const sy = y + 0.5;
      const xs: number[] = [];
      for (let i = 0; i < n; i++) {
        const a = q[i], b = q[(i + 1) % n];
        if ((a[1] <= sy && b[1] > sy) || (b[1] <= sy && a[1] > sy))
          xs.push(a[0] + (sy - a[1]) / (b[1] - a[1]) * (b[0] - a[0]));
      }
      xs.sort((p2, q2) => p2 - q2);
      for (let i = 0; i + 1 < xs.length; i += 2) {
        const xa = Math.round(xs[i]), xb = Math.round(xs[i + 1]);
        if (xb > xa) ctx.fillRect(xa, y, xb - xa, 1);
      }
    }
  }

  // Filled ellipse (physical coordinates via the internal helper); accepts a
  // flat colour or a shading callback (nx,ny in -1..1).
  private ellipsePx(CX: number, CY: number, RX: number, RY: number,
                    fill: string | ColorFn) {
    if (RX < 0 || RY < 0) return;
    for (let y = Math.floor(CY - RY); y <= Math.ceil(CY + RY); y++) {
      for (let x = Math.floor(CX - RX); x <= Math.ceil(CX + RX); x++) {
        const dx = RX <= 0 ? (x === Math.round(CX) ? 0 : 2) : (x - CX) / RX;
        const dy = RY <= 0 ? (y === Math.round(CY) ? 0 : 2) : (y - CY) / RY;
        if (dx * dx + dy * dy > 1.03) continue;
        if (typeof fill === 'string') this.put(fill, x, y);
        else {
          const col = fill(x, y, dx, dy);
          if (col) this.put(col, x, y);
        }
      }
    }
  }

  ellipse(cx: number, cy: number, rx: number, ry: number, fill: string | ColorFn) {
    this.ellipsePx(cx * this.s, cy * this.s, rx * this.s, ry * this.s, fill);
  }

  // Lit elliptical ring (muzzle rims, barrel hoops, armor collars).
  ring(cx: number, cy: number, rx: number, ry: number, thick: number,
       base: string, hi: string, lo: string, outline = true) {
    const s = this.s;
    const CX = cx * s, CY = cy * s, RX = rx * s, RY = ry * s, TH = thick * s;
    if (outline) this.ellipsePx(CX, CY, RX + 1, RY + 1, C.ink);
    const irx = RX - TH, iry = RY - TH;
    this.ellipsePx(CX, CY, RX, RY, (x, y, nx, ny) => {
      if (irx > 0 && iry > 0) {
        const dx = x - CX, dy = y - CY;
        if ((dx * dx) / (irx * irx) + (dy * dy) / (iry * iry) < 0.94) return null;
      }
      const l = -nx * 0.55 - ny * 0.85;
      return l > 0.25 ? hi : l < -0.38 ? lo : base;
    });
  }

  // Beveled rectangular panel with a 1px ink border and 1px bevel highlight /
  // shadow (old panels had a 2px blocky border; at the new grid it stays at
  // 1px so panels read as machined plates).
  panel(x0: number, y0: number, x1: number, y1: number,
        base: string, hi: string, lo: string, ink = C.ink) {
    const s = this.s;
    const X0 = Math.round(x0 * s), Y0 = Math.round(y0 * s);
    const X1 = Math.round((x1 + 1) * s) - 1, Y1 = Math.round((y1 + 1) * s) - 1;
    const w = X1 - X0 + 1, h = Y1 - Y0 + 1;
    this.ctx.fillStyle = ink;
    this.ctx.fillRect(X0 - 1, Y0 - 1, w + 2, h + 2);
    this.ctx.fillStyle = base;
    this.ctx.fillRect(X0, Y0, w, h);
    this.ctx.fillStyle = hi;
    this.ctx.fillRect(X0 + 1, Y0, Math.max(0, w - 2), 1);
    this.ctx.fillRect(X0, Y0 + 1, 1, Math.max(0, h - 2));
    this.ctx.fillStyle = lo;
    this.ctx.fillRect(X0 + 1, Y1, Math.max(0, w - 2), 1);
    this.ctx.fillRect(X1, Y0 + 1, 1, Math.max(0, h - 2));
  }

  // 2x2 rivet with highlight dot (4x4 machined bolt at the 2x authoring
  // scale — dark rim, lit head, shaded underside).
  rivet(x: number, y: number, base: string = C.steel3, hi: string = C.steel5) {
    if (this.s === 1) {
      this.rect(x, y, 2, 2, C.ink);
      this.p(x, y, hi);
      this.p(x + 1, y + 1, base);
      this.p(x + 1, y, base);
      this.p(x, y + 1, C.steel1);
      return;
    }
    const X = Math.round(x * this.s), Y = Math.round(y * this.s), S = this.s;
    this.ctx.fillStyle = C.ink;
    this.ctx.fillRect(X, Y, S * 2, S * 2);
    this.ctx.fillStyle = base;
    this.ctx.fillRect(X + 1, Y + 1, S * 2 - 2, S * 2 - 2);
    this.put(hi, X + 1, Y + 1);
    this.put(base, X + S * 2 - 2, Y + S * 2 - 2);
    this.put(C.steel1, X + S * 2 - 2, Y + 1);
    this.put(C.steel1, X + 1, Y + S * 2 - 2);
  }
}

// Exterior 1px dark outline around the finished sprite (classic pixel-art
// readability over bright world backdrops).
function addOutline(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const img = ctx.getImageData(0, 0, w, h);
  const src = img.data;
  const out = new Uint8ClampedArray(src);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (src[i + 3] !== 0) continue;
      const hit =
        (x > 0 && src[i - 4 + 3] > 0) ||
        (x < w - 1 && src[i + 4 + 3] > 0) ||
        (y > 0 && src[i - w * 4 + 3] > 0) ||
        (y < h - 1 && src[i + w * 4 + 3] > 0);
      if (hit) {
        out[i] = 0x12; out[i + 1] = 0x0b; out[i + 2] = 0x07; out[i + 3] = 255;
      }
    }
  }
  img.data.set(out);
  ctx.putImageData(img, 0, 0);
}

// Green armored sleeve/forearm from a base anchor (bx,by) to the wrist (wx,wy).
// darkSign controls which side gets the shade band (matches the light from
// the upper-left). The hand itself is painted later by the weapon routine.
function limb(p: Pen, bx: number, by: number, wx: number, wy: number,
              halfB: number, halfW: number, darkSign: 1 | -1) {
  const dx = wx - bx, dy = wy - by;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len, ny = dx / len;
  const hw = (t: number) => halfB + (halfW - halfB) * t;
  const P = (t: number, side: number): [number, number] =>
    [bx + dx * t + nx * side, by + dy * t + ny * side];

  // main fabric
  p.poly([P(-0.05, halfB), P(-0.05, -halfB), P(1, -halfW), P(1, halfW)], C.sleeve2);
  // dark side band
  p.poly([P(-0.05, darkSign * halfB), P(-0.05, darkSign * (halfB - 4)),
    P(1, darkSign * (halfW - 4)), P(1, darkSign * halfW)], C.sleeve1);
  // outer dark rim
  p.poly([P(-0.05, darkSign * halfB), P(-0.05, darkSign * (halfB - 1.4)),
    P(1, darkSign * (halfW - 1.4)), P(1, darkSign * halfW)], C.sleeve0);
  // lit side stripe
  p.poly([P(-0.05, -darkSign * (halfB - 0.5)), P(-0.05, -darkSign * (halfB - 3.5)),
    P(1, -darkSign * (halfW - 3.5)), P(1, -darkSign * (halfW - 0.5))], C.sleeve3);
  p.poly([P(-0.05, -darkSign * (halfB - 0.5)), P(-0.05, -darkSign * (halfB - 1.8)),
    P(1, -darkSign * (halfW - 1.8)), P(1, -darkSign * (halfW - 0.5))], C.sleeve4);

  // cloth creases across the forearm
  for (const t of [0.28, 0.48]) {
    const a = P(t, -darkSign * (hw(t) - 1));
    const b = P(t, darkSign * (hw(t) - 1));
    p.line(a[0], a[1], b[0], b[1], C.sleeve0);
    const a2 = P(t + 0.035, -darkSign * (hw(t + 0.035) - 2));
    const b2 = P(t + 0.035, darkSign * (hw(t + 0.035) - 2));
    p.line(a2[0], a2[1], b2[0], b2[1], C.sleeve3);
  }

  // armored wrist cuff
  const t0 = 0.78, t1 = 0.98;
  p.poly([P(t0, darkSign * (hw(t0) + 1.5)), P(t0, -darkSign * (hw(t0) + 1.5)),
    P(t1, -darkSign * (hw(t1) + 1.2)), P(t1, darkSign * (hw(t1) + 1.2))], C.ink);
  const c0 = t0 + 0.03, c1 = t1 - 0.015;
  p.poly([P(c0, darkSign * hw(c0)), P(c0, -darkSign * hw(c0)),
    P(c1, -darkSign * hw(c1)), P(c1, darkSign * hw(c1))], C.steel1);
  p.poly([P(c0, -darkSign * hw(c0)), P(c0, -darkSign * (hw(c0) - 3.2)),
    P(c1, -darkSign * (hw(c1) - 3.2)), P(c1, -darkSign * hw(c1))], C.steel3);
  p.poly([P(c0, darkSign * hw(c0)), P(c0, darkSign * (hw(c0) - 2)),
    P(c1, darkSign * (hw(c1) - 2)), P(c1, darkSign * hw(c1))], C.steel0);
  p.poly([P(c0 + 0.02, -darkSign * (hw(c0 + 0.02) - 1)),
    P(c0 + 0.02, -darkSign * (hw(c0 + 0.02) - 2.2)),
    P(c1 - 0.02, -darkSign * (hw(c1 - 0.02) - 2.2)),
    P(c1 - 0.02, -darkSign * (hw(c1 - 0.02) - 1))], C.steel5);
  // cuff rivets
  for (const s of [-0.5, 0.42]) {
    const r = P((c0 + c1) / 2, s * hw((c0 + c1) / 2));
    p.rivet(Math.round(r[0]) - 1, Math.round(r[1]) - 1);
  }
  // small green armor trim at the cuff edge
  const trim = P(t0, 0);
  p.line(P(t0, -hw(t0))[0], P(t0, -hw(t0))[1],
    P(t0, hw(t0))[0], P(t0, hw(t0))[1], C.sleeve4);
  void trim;
}

// ---- native-scale detail helpers (art pixels, used with Pen s=1) ----------

// 3x5 stencil font for serials / model marks on the larger art grid.
const TINY: Record<string, string> = {
  '0': '111/101/101/101/111', '1': '010/110/010/010/111',
  '2': '111/001/111/100/111', '3': '111/001/011/001/111',
  '4': '101/101/111/001/001', '5': '111/100/111/001/111',
  '6': '111/100/111/101/111', '7': '111/001/010/010/010',
  '8': '111/101/111/101/111', '9': '111/101/111/001/111',
  'A': '010/101/111/101/101', 'B': '110/101/110/101/110',
  'C': '011/100/100/100/011', 'D': '110/101/101/101/110',
  'E': '111/100/110/100/111', 'F': '111/100/110/100/100',
  'G': '011/100/101/101/011', 'H': '101/101/111/101/101',
  'I': '111/010/010/010/111', 'J': '001/001/001/101/010',
  'K': '101/101/110/101/101', 'L': '100/100/100/100/111',
  'M': '101/111/111/101/101', 'N': '101/111/111/111/101',
  'O': '010/101/101/101/010', 'P': '110/101/110/100/100',
  'R': '110/101/110/101/101', 'S': '011/100/010/001/110',
  'T': '111/010/010/010/010', 'U': '101/101/101/101/011',
  'V': '101/101/101/010/010', 'W': '101/101/111/111/101',
  'X': '101/101/010/101/101', 'Y': '101/101/010/010/010',
  'Z': '111/001/010/100/111',
  '-': '000/000/111/000/000', '.': '000/000/000/000/010',
  '/': '001/001/010/100/100', ' ': '000/000/000/000/000',
};

// Stencil text with an optional 1px engraved shadow.
function tiny(p: Pen, x: number, y: number, text: string, main: string,
              shade?: string) {
  let cx = x;
  for (const ch of text) {
    const g = TINY[ch] ?? TINY[ch.toUpperCase()] ?? TINY[' '];
    const rows = g.split('/');
    if (shade)
      for (let r = 0; r < 5; r++)
        for (let c = 0; c < 3; c++)
          if (rows[r][c] === '1') p.p(cx + c + 1, y + r + 1, shade);
    for (let r = 0; r < 5; r++)
      for (let c = 0; c < 3; c++)
        if (rows[r][c] === '1') p.p(cx + c, y + r, main);
    cx += 4;
  }
}

// 3x3 machine screw (dark rim, lit head, shaded underside).
function screw(p: Pen, x: number, y: number) {
  p.rect(x, y, 3, 3, C.ink);
  p.p(x + 1, y + 1, C.steel4);
  p.p(x + 1, y + 2, C.steel1);
  p.p(x + 2, y + 1, C.steel2);
}

// Dash row for glove / sleeve stitching.
function stitch(p: Pen, x: number, y: number, w: number, c: string, gap = 3) {
  for (let i = 0; i < w; i += gap) p.p(x + i, y, c);
}

// Fabric weave + center seam along a forearm (same quad math as limb(),
// coordinates already in art pixels). Keeps sleeves from reading flat.
function sleeveWeave(p: Pen, bx: number, by: number, wx: number, wy: number,
                     halfB: number, halfW: number, darkSign: 1 | -1) {
  const dx = wx - bx, dy = wy - by;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len, ny = dx / len;
  const hw = (t: number) => halfB + (halfW - halfB) * t;
  const P = (t: number, side: number): [number, number] =>
    [bx + dx * t + nx * side, by + dy * t + ny * side];
  // center seam (dark stitch + faint lit thread beside it)
  for (let t = 0.10; t < 0.70; t += 0.09) {
    const a = P(t, 0), b = P(t + 0.045, 0);
    p.line(a[0], a[1], b[0], b[1], C.sleeve1);
    const c2 = P(t + 0.02, -darkSign * 1.5);
    p.p(c2[0], c2[1], C.sleeve3);
  }
  // weave dots on both fabric halves
  for (let t = 0.12; t < 0.68; t += 0.10) {
    for (const s of [-1, 1]) {
      const a = P(t, s * hw(t) * 0.55);
      p.p(a[0], a[1], s === darkSign ? C.sleeve1 : C.sleeve3);
      const b = P(t + 0.05, s * hw(t + 0.05) * 0.35);
      p.p(b[0], b[1], s === darkSign ? C.sleeve0 : C.sleeve2);
    }
  }
}

// Per-weapon 1px surface detail drawn over the scaled base art. Coordinates
// are art pixels (the base composition is the old 96x64 grid doubled).
function paintDetails(p: Pen, w: number) {
  if (w === 0) {
    sleeveWeave(p, 132, 128, 104, 90, 34, 22, -1);
    // knuckle seams + stitching on the four curled fingers
    for (let i = 0; i < 4; i++) {
      const cx = 73 + i * 16.4;
      stitch(p, cx - 7, 50, 14, C.glove3);
      stitch(p, cx - 6, 62, 12, C.glove0);
      p.p(cx - 8, 38, C.glove3);
    }
    // thumb wrap seam + back-plate screws
    p.line(60, 62, 74, 50, C.glove0);
    p.line(61, 63, 75, 51, C.glove3);
    screw(p, 70, 56); screw(p, 118, 56);
    screw(p, 72, 90); screw(p, 116, 90);
    // power-cell bezel ticks
    p.p(96, 62, C.green4); p.p(96, 90, C.green1);
    p.p(82, 76, C.green3); p.p(110, 76, C.green3);
    p.p(88, 68, C.green4); p.p(104, 84, C.green2);
    tiny(p, 72, 89, 'G-1', C.olive0);
  } else if (w === 1) {
    sleeveWeave(p, 28, 128, 70, 92, 28, 16, 1);
    sleeveWeave(p, 164, 128, 122, 92, 28, 16, -1);
    // slide: crisp top highlight + extra serration grooves
    p.line(76, 31, 116, 31, C.steel4);
    for (const x of [74, 78, 82, 86, 114, 118, 122])
      p.line(x, 46, x, 56, C.steel0);
    for (const x of [75, 79, 83, 115, 119])
      p.line(x, 46, x, 55, C.steel3);
    // ejection port inner edge + chambered brass glint
    p.line(100, 44, 116, 44, C.steel4);
    p.rect(112, 50, 4, 3, C.brass2);
    p.p(112, 50, C.brass3);
    // muzzle glint + sight notches
    p.p(93, 16, C.steel5);
    p.line(82, 30, 86, 30, C.ink);
    p.line(106, 30, 110, 30, C.ink);
    // frame: serial stencil + takedown pins
    tiny(p, 102, 66, 'P-9', C.steel0, C.steel3);
    screw(p, 70, 70); screw(p, 120, 70);
    // grip: cross-hatched checkering + edge wear
    for (let y = 80; y < 112; y += 3) {
      p.line(80, y, 84, y + 2, C.wood0);
      p.line(108, y, 104, y + 2, C.wood0);
    }
    p.line(78, 76, 110, 76, C.wood3);
    p.line(77, 114, 111, 114, C.wood0);
    // medallion slot + glove stitching
    p.line(91, 94, 97, 94, C.brass0);
    for (const y of [90, 98, 106]) stitch(p, 74, y + 2, 12, C.glove3);
    for (const y of [92, 100, 108]) stitch(p, 108, y + 2, 12, C.glove3);
  } else if (w === 2) {
    sleeveWeave(p, 28, 128, 62, 90, 28, 20, 1);
    sleeveWeave(p, 164, 128, 124, 102, 30, 20, -1);
    // barrel streaks (kept above the pump) + heat bluing near the muzzles
    p.line(79, 26, 79, 44, C.steel4);
    p.line(107, 26, 107, 44, C.steel3);
    p.p(84, 26, C.blue1); p.p(85, 28, C.blue1);
    p.p(112, 26, C.blue1); p.p(113, 28, C.purple1);
    // rib texture + band screws
    for (let y = 28; y <= 62; y += 4) p.p(97, y, C.steel3);
    screw(p, 66, 34); screw(p, 124, 34);
    screw(p, 66, 44); screw(p, 124, 44);
    // pump vertical grain (right of the pump hand only)
    for (const x of [98, 106, 114, 122, 130])
      p.line(x, 50, x - 2, 64, C.wood0);
    // pump stencil + receiver screws
    tiny(p, 110, 54, '12 GA', C.wood0, C.wood3);
    screw(p, 62, 68); screw(p, 128, 68);
    screw(p, 62, 88); screw(p, 128, 88);
    // spare shell brass glints
    p.p(128, 66, C.brass3); p.p(130, 78, C.red3);
    p.p(62, 74, C.red3);
    // glove stitching on pump hand + stock hand
    for (const y of [52, 60, 68]) stitch(p, 50, y, 16, C.glove3);
    for (const y of [92, 100, 108]) stitch(p, 100, y, 16, C.glove3);
  } else if (w === 3) {
    sleeveWeave(p, 28, 128, 62, 100, 28, 20, 1);
    sleeveWeave(p, 164, 128, 128, 100, 28, 20, -1);
    // rotor rim screws + bore glints
    for (const [bx, by] of [[96, 8], [122, 20], [122, 44], [96, 56],
      [70, 44], [70, 20]]) screw(p, bx - 1, by - 1);
    for (const [bx, by] of [[96, 20], [112, 26], [112, 38], [96, 44],
      [80, 38], [80, 26]]) {
      p.p(bx - 2, by - 2, C.steel5);
      p.p(bx + 2, by + 1, C.steel0);
    }
    // shroud vent highlights + housing screws
    for (const y of [54, 60, 66]) p.line(68, y - 1, 116, y - 1, C.steel3);
    screw(p, 60, 18); screw(p, 130, 18);
    // hazard band edge light
    p.line(68, 69, 124, 69, C.hazardHi ?? C.hazard);
    // motor screws
    screw(p, 50, 82); screw(p, 140, 82);
    // belt bullet glints
    for (let i = 0; i < 4; i++) p.p(36 + i * 8, 84 - i * 4, C.brass3);
    // glove stitching
    for (const y of [96, 104, 112]) stitch(p, 40, y, 16, C.glove3);
    for (const y of [98, 106, 114]) stitch(p, 132, y, 16, C.glove3);
  } else if (w === 4) {
    sleeveWeave(p, 28, 128, 66, 92, 28, 20, 1);
    sleeveWeave(p, 164, 128, 120, 104, 32, 20, -1);
    // tube light streak + wear scratches (kept on the tube body, clear of
    // the muzzle ring and hazard band)
    p.line(70, 61, 70, 67, '#a1b456');
    p.line(70, 85, 70, 93, '#a1b456');
    p.line(126, 61, 126, 67, C.olive0);
    p.line(126, 85, 126, 93, C.olive0);
    p.line(84, 61, 88, 67, C.olive1);
    p.line(108, 61, 104, 67, C.olive3);
    // band + muzzle screws
    screw(p, 62, 52); screw(p, 128, 52);
    screw(p, 62, 68); screw(p, 128, 68);
    screw(p, 60, 30); screw(p, 130, 30);
    // warhead: band ticks + nose glint + fin shadow
    p.line(88, 26, 104, 26, C.steel4);
    p.p(96, 10, C.white);
    p.line(100, 16, 102, 24, C.red0);
    // sight pod: lens glint, screws, stencil
    p.p(142, 44, C.white);
    p.p(143, 45, C.blue4);
    screw(p, 136, 38); screw(p, 152, 38);
    screw(p, 136, 64); screw(p, 152, 64);
    tiny(p, 137, 56, '04', C.steel0, C.steel3);
    // tube stencil
    tiny(p, 62, 61, 'R-4', '#c9d98a', C.olive0);
    // glove stitching
    for (const y of [76, 84, 92]) stitch(p, 46, y, 14, C.glove3);
    for (const y of [98, 106, 114]) stitch(p, 100, y, 16, C.glove3);
  } else if (w === 5) {
    sleeveWeave(p, 28, 128, 68, 94, 28, 18, 1);
    sleeveWeave(p, 164, 128, 122, 102, 30, 20, -1);
    // containment glass highlights (between the clamps) + plasma filaments
    p.line(86, 16, 86, 22, C.blue4);
    p.line(86, 28, 86, 34, C.blue4);
    p.line(86, 40, 86, 46, C.blue4);
    p.p(90, 24, C.blue4); p.p(100, 30, C.blue4); p.p(94, 40, C.blue3);
    p.p(98, 44, C.blue4); p.p(92, 34, C.white);
    // prong edge glints
    p.line(68, 12, 70, 40, C.steel4);
    p.line(124, 12, 122, 40, C.steel4);
    // clamp screws
    screw(p, 78, 22); screw(p, 110, 22);
    screw(p, 78, 46); screw(p, 110, 46);
    // receiver stencil + vents inner glow
    tiny(p, 58, 44, 'PL-5', C.blue0, C.blue3);
    p.line(62, 66, 86, 66, C.blue3);
    p.line(114, 62, 130, 62, C.steel3);
    // battery gauge ticks + brass ring light
    for (let y = 50; y <= 68; y += 4) p.p(140, y, C.blue4);
    p.line(138, 44, 150, 44, C.brass3);
    p.p(146, 74, C.green3);
    // hose ribbing
    for (let i = 0; i < 4; i++) {
      p.p(46 + i * 2, 68 - i * 2, C.blue3);
      p.p(48 + i * 2, 72 - i * 2, C.steel2);
    }
    // glove stitching + energy glints
    for (const y of [82, 90, 98]) stitch(p, 50, y, 14, C.glove3);
    for (const y of [96, 104, 112]) stitch(p, 100, y, 16, C.glove3);
    p.p(58, 84, C.blue3); p.p(104, 100, C.blue3);
  } else {
    sleeveWeave(p, 28, 128, 66, 96, 28, 20, 1);
    sleeveWeave(p, 164, 128, 124, 106, 32, 22, -1);
    // core: radial filaments + rim glints
    for (const [sx, sy] of [[96, 22], [86, 28], [106, 28], [80, 38],
      [112, 38], [88, 50], [104, 50]]) p.p(sx, sy, C.green4);
    p.p(96, 30, C.white); p.p(90, 38, C.green4); p.p(102, 38, C.green3);
    p.line(96, 24, 96, 28, C.green4);
    p.line(84, 38, 88, 38, C.green4);
    p.line(104, 38, 108, 38, C.green4);
    // frame plate screws
    for (const [sx, sy] of [[40, 18], [64, 18], [124, 18], [148, 18],
      [40, 76], [64, 76], [124, 76], [148, 76]]) screw(p, sx, sy);
    // vent inner highlights
    for (const y of [44, 50, 56]) {
      p.line(44, y - 1, 56, y - 1, C.steel2);
      p.line(136, y - 1, 148, y - 1, C.steel2);
    }
    // lower receiver stencil + hazard edge light
    tiny(p, 86, 91, 'BFG', C.green4, C.green0);
    p.line(60, 71, 132, 71, C.hazardHi ?? C.hazard);
    // capacitor glass highlights + coil ticks
    for (const cx of [54, 138]) {
      p.line(cx - 4, 30, cx - 4, 52, C.green4);
      for (let y = 34; y <= 50; y += 4) p.p(cx + 2, y, C.green3);
    }
    // cable braid dashes
    for (let i = 0; i < 4; i++) {
      p.p(152 + (i % 2), 72 + i * 3, C.green3);
      p.p(150 - (i % 2), 88 + i * 2, C.steel2);
    }
    // glove stitching + core reflections
    for (const y of [86, 94, 102]) stitch(p, 44, y, 16, C.glove3);
    for (const y of [96, 104, 112]) stitch(p, 96, y, 16, C.glove3);
    p.p(48, 84, C.green3); p.p(50, 86, C.green4);
    p.p(98, 100, C.green3);
  }
}

const spriteCache: Record<number, HTMLCanvasElement> = {};
const flashCache: Record<string, HTMLCanvasElement> = {};

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  return [cv, ctx];
}

// --- weapon painters ---------------------------------------------------------
// Each function draws into a 96x64 art canvas (muzzle around top-centre,
// receiver in the middle, hands/arms anchored at the bottom corners).
function paintWeapon(p: Pen, w: number) {
  if (w === 0) paintFist(p);
  else if (w === 1) paintPistol(p);
  else if (w === 2) paintShotgun(p);
  else if (w === 3) paintChaingun(p);
  else if (w === 4) paintRocket(p);
  else if (w === 5) paintPlasma(p);
  else paintBfg(p);
}

// --- FIST: armored gauntlet, four curled fingers + thumb ---
function paintFist(p: Pen) {
  // Right forearm leading to the punching gauntlet
  limb(p, 66, 64, 52, 45, 17, 11, -1);

  // gauntlet shadow silhouette
  p.poly([[32,46],[29,37],[30,28],[34,18],[39,11],[47,8],[57,8],[64,12],
    [68,20],[68,32],[65,42],[60,48],[52,53],[38,52]], C.ink);

  // four curled armoured fingers (rounded knuckle capsules)
  for (let i = 0; i < 4; i++) {
    const cx = 36.5 + i * 8.2;
    p.ellipse(cx, 18.5, 4.8, 6.4, C.ink);
    p.rect(cx - 4.8, 18.5, 9.6, 15, C.ink);
    p.ellipse(cx, 18.5, 3.7, 5.3, C.glove1);
    p.rect(cx - 3.7, 18.5, 7.4, 13, C.glove1);
    // knuckle plate / highlight
    p.ellipse(cx - 0.4, 17.2, 2.9, 3.8, C.glove2);
    p.ellipse(cx - 1.1, 16.0, 1.6, 2.0, C.glove3);
    p.p(cx - 1.6, 14.8, C.glove3);
    p.rect(cx - 3.6, 19, 2.0, 11, C.glove2);
    p.rect(cx + 2.0, 19, 1.8, 12, C.glove0);
    // greave seams + steel knuckle stud
    p.line(cx - 3.2, 24, cx + 3.2, 24, C.glove0);
    p.line(cx - 3.0, 25, cx + 2.8, 25, C.glove2);
    p.rivet(Math.round(cx - 1), 20, C.steel2, C.steel4);
  }

  // thumb wrapping across the left/lower side of the fist
  p.poly([[27,35],[27,28],[30,23],[36,21],[41,23],[43,29],[41,36],[35,41],
    [29,40]], C.ink);
  p.poly([[29,34],[29,28],[31,25],[36,23],[39,25],[41,29],[39,34],[34,38],
    [30,37]], C.glove1);
  p.poly([[29,30],[31,25],[36,23],[38,24],[35,26],[32,30],[31,34],[29,34]], C.glove2);
  p.poly([[30,30],[31,27],[34,26],[33,29],[32,32],[31,33]], C.glove3);
  p.line(34, 34, 39, 31, C.glove0);
  p.line(35, 35, 40, 32, C.glove2);
  // thumb armor plate
  p.panel(29, 27, 35, 32, C.olive1, C.olive2, C.olive0);
  p.rivet(31, 29, C.brass2, C.brass3);

  // heavy gauntlet back plate (olive/green armor with steel trim)
  p.poly([[34,36],[32,31],[35,26],[61,26],[64,31],[62,36],[61,45],[56,49],
    [40,49],[36,45]], C.ink);
  p.poly([[35,36],[34,31],[36,28],[60,28],[62,31],[61,36],[60,44],[55,47],
    [41,47],[37,44]], C.olive2);
  // bevel highlight / shade
  p.poly([[36,30],[38,29],[58,29],[59,31],[38,31]], C.olive3);
  p.poly([[38,31],[39,31],[39,43],[41,45],[56,45],[57,44],[58,32],[59,32],
    [58,44],[55,47],[41,47],[37,44],[37,35]], C.olive0);
  p.rect(38, 30, 20, 1, '#a6b85a');
  // central power cell with brass bezel + green core
  p.ring(48, 38, 6, 6, 2, C.steel1, C.steel3, C.steel0);
  p.ellipse(48, 38, 4, 4, C.brass1);
  p.ellipse(48, 38, 3, 3, C.green1);
  p.ellipse(47, 37, 2, 2, C.green2);
  p.rect(46, 36, 2, 2, C.green4);
  p.p(49, 40, C.green3);
  // side vents + bolts
  p.rect(38, 36, 2, 5, C.olive0);
  p.rect(41, 35, 2, 5, C.olive0);
  p.rect(53, 35, 2, 5, C.olive0);
  p.rect(56, 36, 2, 5, C.olive0);
  p.rivet(36, 32, C.brass2, C.brass3);
  p.rivet(58, 32, C.brass2, C.brass3);
  p.rivet(39, 44, C.steel2, C.steel4);
  p.rivet(56, 44, C.steel2, C.steel4);
  // wrist seam under gauntlet
  p.rect(40, 47, 16, 2, C.ink);
  p.rect(41, 47, 14, 1, C.steel1);

  // highlight ridge along the top of the gauntlet
  p.line(36, 28, 60, 28, C.olive3);
  p.line(39, 27, 57, 27, C.sleeve4);
}

// --- PISTOL: wooden grips, serrated slide, tritium sights ---
function paintPistol(p: Pen) {
  limb(p, 14, 64, 35, 46, 14, 8, 1);
  limb(p, 82, 64, 61, 46, 14, 8, -1);

  // --- pistol frame / slide ---
  // muzzle block + bore
  p.poly([[42,5],[54,5],[56,9],[55,18],[41,18],[40,9]], C.ink);
  p.poly([[43,6],[53,6],[54,9],[53,17],[43,17],[42,9]], C.steel2);
  p.rect(43, 7, 3, 8, C.steel3);
  p.rect(44, 6, 5, 1, C.steel4);
  p.rect(52, 9, 2, 8, C.steel1);
  // bore
  p.ellipse(48, 10, 4.2, 3.0, C.ink);
  p.ellipse(48, 10, 3.2, 2.1, C.steel4);
  p.ellipse(48, 10, 2.4, 1.5, C.steel0);
  p.ellipse(48, 10, 1.4, 0.9, C.ink2);
  p.p(46, 8, C.steel5);
  // front sight blade
  p.rect(47, 3, 2, 2, C.ink);
  p.p(47, 3, C.steel4);
  p.p(48, 4, C.green4);

  // main slide
  p.poly([[36,15],[60,15],[63,20],[62,32],[34,32],[33,20]], C.ink);
  p.poly([[37,16],[59,16],[61,20],[60,31],[36,31],[35,20]], C.steel1);
  p.poly([[38,17],[58,17],[59,20],[37,20]], C.steel3);
  p.rect(38, 17, 20, 1, C.steel4);
  p.rect(36, 20, 2, 10, C.steel2);
  p.rect(59, 20, 2, 11, C.steel0);
  p.rect(37, 29, 23, 2, C.steel0);
  // rear sight notch with glowing dots
  p.rect(40, 14, 5, 3, C.ink);
  p.rect(51, 14, 5, 3, C.ink);
  p.rect(40, 15, 4, 1, C.steel2);
  p.rect(52, 15, 4, 1, C.steel2);
  p.p(41, 15, C.green3);
  p.p(55, 15, C.green3);
  p.p(48, 16, C.steel0);

  // slide serrations (front + rear)
  for (const x of [36, 38, 40, 43]) {
    p.line(x, 22, x, 29, C.steel0);
    p.line(x + 1, 22, x + 1, 28, C.steel2);
  }
  for (const x of [57, 59, 61]) {
    p.line(x, 21, x, 29, C.steel0);
    p.line(x - 1, 21, x - 1, 28, C.steel2);
  }
  // ejection port + brass glint
  p.rect(49, 21, 10, 8, C.ink);
  p.rect(50, 22, 8, 6, C.steel0);
  p.rect(51, 23, 6, 2, C.steel3);
  p.p(56, 27, C.brass2);
  p.p(55, 27, C.brass1);
  // engraved slide marking / emblem
  p.rect(45, 24, 3, 3, C.ink);
  p.p(46, 24, C.brass2);
  p.p(45, 25, C.brass2);
  p.p(47, 25, C.steel2);
  p.p(46, 26, C.steel3);

  // frame + accessory rail
  p.panel(32, 31, 64, 38, C.steel1, C.steel3, C.steel0);
  p.rect(34, 34, 4, 2, C.ink);
  p.rect(39, 34, 4, 2, C.ink);
  p.rect(44, 34, 4, 2, C.ink);
  // slide stop lever
  p.rect(34, 36, 12, 2, C.steel3);
  p.rect(34, 36, 12, 1, C.steel4);
  p.rivet(36, 33, C.steel2, C.steel4);
  p.rivet(58, 33, C.steel2, C.steel4);

  // trigger guard
  p.rect(42, 38, 17, 2, C.ink);
  p.rect(42, 38, 2, 9, C.ink);
  p.rect(57, 38, 2, 9, C.ink);
  p.rect(43, 46, 15, 2, C.ink);
  p.rect(43, 39, 1, 7, C.steel2);
  p.rect(57, 39, 1, 7, C.steel1);
  p.rect(43, 46, 15, 1, C.steel1);
  p.rect(45, 40, 12, 6, C.ink2);
  // trigger
  p.line(49, 40, 50, 43, C.steel3);
  p.line(50, 43, 49, 45, C.steel2);
  p.line(51, 41, 51, 43, C.steel1);

  // wooden grip with checkering + brass medallion
  p.poly([[40,37],[57,37],[55,58],[38,58]], C.ink);
  p.poly([[41,38],[56,38],[54,56],[39,56]], C.wood1);
  p.poly([[42,39],[45,39],[43,55],[40,55]], C.wood2);
  p.rect(41, 38, 15, 1, C.wood3);
  p.poly([[52,40],[55,40],[54,55],[51,55]], C.wood0);
  // diamond checkering
  for (let y = 41; y <= 53; y += 3) {
    for (let x = 42; x <= 52; x += 3) {
      const ox = Math.round((y - 41) * 0.12);
      p.p(x + ox, y, C.wood0);
      p.p(x + ox + 1, y + 1, C.wood2);
      p.p(x + ox, y + 1, C.wood1);
    }
  }
  // medallion + grip screws
  p.ellipse(47, 47, 3, 3, C.ink);
  p.ellipse(47, 47, 2, 2, C.brass2);
  p.p(46, 46, C.brass3);
  p.p(47, 47, C.brass1);
  p.p(44, 41, C.brass2); p.p(52, 41, C.brass2);
  // magazine base plate
  p.panel(38, 56, 55, 59, C.steel1, C.steel3, C.steel0);
  p.rect(41, 57, 11, 1, C.steel2);

  // --- hands ---
  // left support hand cradling the grip from the left
  p.poly([[27,44],[34,42],[42,44],[45,49],[44,57],[37,60],[28,59],[24,52]], C.ink);
  p.poly([[28,45],[34,43],[41,45],[43,49],[42,56],[36,58],[29,57],[26,52]], C.glove1);
  p.poly([[29,46],[34,44],[39,46],[35,48],[29,48]], C.glove2);
  p.line(32, 45, 36, 44, C.glove3);
  p.poly([[28,52],[31,50],[33,55],[31,57]], C.glove2);
  // left fingers curled over the grip edge
  for (let i = 0; i < 3; i++) {
    const y = 45 + i * 4;
    p.rect(36, y, 9, 3, C.ink);
    p.rect(37, y, 7, 2, C.glove2);
    p.rect(38, y, 4, 1, C.glove3);
  }

  // right hand wrapped around the grip from the right
  p.poly([[55,42],[63,41],[69,45],[72,52],[69,59],[61,62],[52,60],[48,56],
    [55,53],[57,47]], C.ink);
  p.poly([[56,43],[63,42],[68,46],[70,52],[67,58],[60,60],[53,59],[50,56],
    [56,53],[58,47]], C.glove1);
  p.poly([[57,44],[62,43],[66,46],[63,47],[58,47]], C.glove2);
  p.line(58, 44, 63, 43, C.glove3);
  p.poly([[62,49],[69,48],[70,53],[66,57],[60,58],[58,55]], C.glove2);
  p.poly([[66,50],[69,52],[67,57],[63,58]], C.glove0);
  // finger ridges wrapping across the grip
  for (let i = 0; i < 3; i++) {
    const y = 47 + i * 4;
    p.rect(53, y, 12, 3, C.ink);
    p.rect(54, y, 10, 2, C.glove2);
    p.rect(55, y, 5, 1, C.glove3);
    p.p(63, y + 1, C.glove0);
  }
  // thumb along the right-side grip
  p.poly([[60,41],[65,40],[68,44],[65,49],[61,47]], C.ink);
  p.poly([[61,42],[64,41],[66,44],[64,47],[61,46]], C.glove2);
  p.line(62, 42, 65, 44, C.glove3);
  // knuckle armor bits
  p.rivet(59, 45, C.steel2, C.steel4);
  p.rivet(65, 47, C.steel2, C.steel4);
  // left wrist sleeve peeking out with green trim
  p.rect(25, 58, 12, 2, C.ink);
  p.rect(26, 58, 10, 1, C.sleeve4);
}

// --- SHOTGUN: twin barrels, ribbed wooden pump, spare shells ---
function paintShotgun(p: Pen) {
  limb(p, 14, 64, 31, 45, 14, 10, 1);
  limb(p, 82, 64, 62, 51, 15, 10, -1);

  // wooden stock behind the receiver
  p.poly([[42,40],[54,40],[59,63],[36,63]], C.ink);
  p.poly([[43,41],[53,41],[57,62],[38,62]], C.wood1);
  p.poly([[43,41],[47,41],[43,62],[38,62]], C.wood2);
  p.poly([[51,44],[54,44],[57,62],[52,62]], C.wood0);
  p.rect(43, 42, 10, 1, C.wood3);
  // wood grain
  p.line(46, 45, 44, 61, C.wood0);
  p.line(47, 46, 46, 58, C.wood2);
  p.line(50, 47, 49, 60, C.wood0);
  p.line(52, 48, 53, 59, C.wood2);
  p.line(41, 50, 40, 60, C.wood3);
  p.p(47, 52, C.wood0); p.p(46, 55, C.wood0);

  // twin barrels (vertical steel cylinders with heat bluing)
  for (const side of [0, 1]) {
    const cx = side === 0 ? 41 : 55;
    const top = 10;
    p.ellipse(cx, top, 8, 4.6, C.ink);
    p.rect(cx - 8, top, 16, 23, C.ink);
    p.ellipse(cx, top, 7, 3.8, C.steel1);
    p.rect(cx - 7, top, 14, 23, C.steel1);
    // cylindrical shading
    p.rect(cx - 7, top, 2, 23, C.steel0);
    p.rect(cx - 5, top, 3, 23, C.steel3);
    p.rect(cx - 4, top + 1, 2, 21, C.steel2);
    p.rect(cx + 4, top, 3, 23, C.steel0);
    p.rect(cx + 2, top, 2, 23, C.steel1);
    // muzzle rim + dark bore
    p.ellipse(cx, top, 7, 3.8, (x, y, nx, ny) => {
      if (nx * nx * 0.52 + ny * ny > 0.5) return null;
      return -nx * 0.5 - ny * 0.8 > 0.3 ? C.steel5 :
        -nx * 0.5 - ny * 0.8 < -0.35 ? C.steel0 : C.steel3;
    });
    p.ellipse(cx, top, 4.8, 2.7, C.ink);
    p.ellipse(cx, top, 4.0, 2.1, C.steel0);
    p.ellipse(cx, top + 0.3, 2.8, 1.3, C.ink2);
    p.rect(cx - 5, top - 3, 3, 1, C.steel4);
    // blued ring + wear at the muzzle
    p.rect(cx - 5, top + 3, 10, 1, C.steel2);
    p.rect(cx - 4, top + 4, 7, 1, C.steel0);
  }
  // centre rib + gold bead sight
  p.rect(47, 12, 3, 22, C.ink);
  p.rect(48, 12, 2, 21, C.steel1);
  p.rect(48, 13, 1, 17, C.steel3);
  p.panel(46, 4, 50, 8, C.steel1, C.steel3, C.steel0);
  p.rect(47, 5, 2, 2, C.brass2);
  p.p(47, 5, C.brass3);

  // barrel bands / clamps
  for (const y of [17, 22]) {
    p.rect(32, y, 32, 2, C.ink);
    p.rect(33, y, 30, 1, C.steel2);
    p.rect(34, y, 10, 1, C.steel3);
    p.rivet(34, y - 1, C.steel2, C.steel4);
    p.rivet(60, y - 1, C.steel2, C.steel4);
  }

  // ribbed wooden pump fore-end
  p.poly([[29,23],[67,23],[69,27],[68,34],[28,34],[27,27]], C.ink);
  p.poly([[30,24],[66,24],[67,27],[66,33],[30,33],[29,27]], C.wood1);
  p.rect(30, 24, 37, 1, C.wood3);
  p.rect(29, 26, 40, 1, C.wood2);
  for (const y of [27, 29, 31]) {
    p.rect(30, y, 37, 1, C.wood0);
    p.rect(30, y + 1, 37, 1, C.wood2);
  }
  p.rect(31, 28, 34, 1, C.wood3);
  p.rect(31, 30, 20, 1, C.wood3);
  p.rect(61, 26, 5, 7, C.wood0);
  p.rect(28, 26, 2, 7, C.wood3);
  p.rivet(33, 26, C.brass2, C.brass3);
  p.rivet(62, 26, C.brass2, C.brass3);

  // steel receiver
  p.panel(30, 33, 66, 46, C.steel1, C.steel3, C.steel0);
  p.rect(32, 35, 32, 1, C.steel3);
  p.rect(32, 44, 32, 1, C.steel0);
  // ejection port + bolt
  p.rect(51, 36, 11, 8, C.ink);
  p.rect(52, 37, 9, 6, C.steel0);
  p.rect(53, 39, 7, 2, C.steel4);
  p.rect(54, 39, 4, 1, C.steel5);
  p.rect(57, 41, 2, 1, C.brass2);
  // engraved receiver detail + pins
  p.line(35, 39, 47, 39, C.steel0);
  p.line(35, 40, 44, 40, C.steel2);
  p.p(37, 42, C.brass2); p.p(38, 42, C.brass3);
  p.rivet(34, 42, C.steel2, C.steel4);
  p.rivet(47, 43, C.steel2, C.steel4);
  // trigger guard + trigger
  p.rect(42, 45, 14, 5, C.ink);
  p.rect(43, 46, 12, 3, C.steel0);
  p.line(49, 46, 50, 49, C.steel3);
  p.line(50, 49, 52, 48, C.steel2);
  // spare red shotgun shells clipped to the right side of the receiver
  for (const sx of [63, 66]) {
    p.rect(sx, 32, 3, 11, C.ink);
    p.rect(sx + 1, 33, 1, 6, C.red2);
    p.p(sx + 1, 34, C.red3);
    p.rect(sx + 1, 39, 1, 3, C.brass2);
    p.p(sx + 1, 39, C.brass3);
  }
  // left-side shell band
  p.rect(30, 36, 3, 10, C.ink);
  p.rect(31, 37, 1, 5, C.red1);
  p.p(31, 38, C.red3);
  p.rect(31, 42, 1, 2, C.brass2);

  // --- left hand gripping the pump ---
  p.poly([[22,41],[27,34],[33,27],[41,25],[45,28],[44,33],[38,37],[32,41],
    [27,44]], C.ink);
  p.poly([[24,40],[28,34],[34,28],[41,27],[43,29],[42,32],[37,36],[31,40],
    [27,42]], C.glove1);
  p.poly([[25,39],[29,34],[34,29],[39,28],[36,31],[31,35],[27,39]], C.glove2);
  // fingers wrapping over the pump top
  for (let i = 0; i < 3; i++) {
    const fx = 31 + i * 5;
    p.rect(fx, 25 - i, 5, 4, C.ink);
    p.rect(fx + 1, 25 - i, 3, 3, C.glove2);
    p.rect(fx + 1, 25 - i, 2, 1, C.glove3);
    p.p(fx + 3, 27 - i, C.glove0);
  }
  // thumb across the pump side
  p.poly([[26,35],[30,32],[34,33],[33,37],[29,40],[25,39]], C.ink);
  p.poly([[27,35],[30,33],[32,34],[31,37],[28,38],[26,38]], C.glove2);
  p.line(27, 35, 31, 34, C.glove3);
  p.rivet(35, 30, C.steel2, C.steel4);
  p.rivet(30, 37, C.steel2, C.steel4);

  // --- right hand on the stock wrist ---
  p.poly([[51,44],[58,42],[66,43],[72,48],[73,56],[68,62],[57,63],[49,60],
    [47,54],[51,50]], C.ink);
  p.poly([[52,45],[58,44],[65,45],[70,49],[71,55],[66,60],[57,61],[51,58],
    [49,54],[52,50]], C.glove1);
  p.poly([[53,46],[59,45],[64,46],[61,48],[53,48]], C.glove2);
  p.poly([[67,50],[71,52],[69,57],[64,60],[60,58],[63,55]], C.glove2);
  p.poly([[68,54],[70,55],[67,59],[63,60]], C.glove0);
  // fingers curling around the stock
  for (let i = 0; i < 4; i++) {
    const y = 46 + i * 4;
    p.rect(47, y, 14, 3, C.ink);
    p.rect(48, y, 12, 2, C.glove2);
    p.rect(49, y, 6, 1, C.glove3);
    p.p(59, y + 1, C.glove0);
  }
  p.poly([[56,43],[62,41],[66,44],[64,49],[59,48]], C.ink);
  p.poly([[57,43],[61,42],[64,44],[62,47],[59,47]], C.glove2);
  p.line(58, 43, 62, 44, C.glove3);
  p.rivet(60, 47, C.steel2, C.steel4);
  p.rivet(54, 56, C.steel2, C.steel4);
  p.rect(56, 61, 12, 1, C.sleeve4);
}

// --- CHAINGUN: six rotating barrels, ammo belt, spade grips ---
function paintChaingun(p: Pen) {
  limb(p, 14, 64, 31, 50, 14, 10, 1);
  limb(p, 82, 64, 64, 50, 14, 10, -1);

  // brass ammo belt feeding in from the left
  for (let i = 0; i < 4; i++) {
    const bx = 17 + i * 4, by = 41 - i * 2;
    p.rect(bx, by, 4, 6, C.ink);
    p.rect(bx + 1, by + 1, 2, 4, C.brass2);
    p.p(bx + 1, by + 1, C.brass3);
    p.p(bx + 2, by + 4, C.brass0);
    p.rect(bx + 3, by + 1, 1, 4, C.steel0);
  }
  p.rect(15, 38, 3, 9, C.ink);
  p.rect(16, 39, 1, 7, C.steel2);
  p.line(24, 37, 30, 34, C.steel1, 2);

  // main shroud / rotor housing
  p.poly([[32,7],[64,7],[68,13],[68,34],[65,40],[31,40],[28,34],[28,13]], C.ink);
  p.poly([[33,8],[63,8],[67,13],[66,33],[63,38],[33,38],[30,33],[30,13]], C.steel1);
  p.poly([[31,14],[34,9],[36,9],[33,16],[32,32],[30,34],[30,20]], C.steel3);
  p.poly([[64,10],[67,14],[66,33],[63,37],[62,34],[64,31],[64,16]], C.steel0);
  p.rect(34, 9, 26, 1, C.steel3);
  // lower shroud vents
  for (const y of [27, 30, 33]) {
    p.rect(33, y, 30, 2, C.ink);
    p.rect(34, y, 4, 1, C.steel2);
    p.rect(39, y, 18, 1, C.steel0);
    p.rect(58, y, 4, 1, C.steel2);
  }
  p.rivet(32, 19, C.steel2, C.steel4);
  p.rivet(62, 19, C.steel2, C.steel4);
  // hazard strip
  for (let x = 34; x < 62; x += 6) {
    p.rect(x, 35, 3, 2, C.hazard);
    p.rect(x + 3, 35, 3, 2, C.hazardDark);
  }

  // rotary barrel face (6 bores around a central hub)
  p.ellipse(48, 16, 17, 12, C.ink);
  p.ring(48, 16, 16, 11, 4, C.steel1, C.steel3, C.steel0, false);
  p.ellipse(48, 16, 12, 8, C.ink);
  p.ellipse(48, 16, 11, 7, C.steel0);
  const bores: [number, number][] = [
    [48, 10], [56, 13], [56, 19], [48, 22], [40, 19], [40, 13],
  ];
  for (const [bx, by] of bores) {
    p.ellipse(bx, by, 3.7, 3.2, C.ink);
    p.ellipse(bx, by, 2.9, 2.4, C.steel2);
    p.ellipse(bx, by, 2.0, 1.6, C.steel3);
    p.ellipse(bx, by, 1.3, 1.0, C.ink2);
    p.p(bx - 1, by - 2, C.steel4);
    p.p(bx + 1, by + 1, C.steel0);
  }
  // centre hub + brass bolt
  p.ellipse(48, 16, 4.2, 3.2, C.ink);
  p.ellipse(48, 16, 3.2, 2.3, C.steel2);
  p.rect(47, 15, 2, 2, C.brass2);
  p.p(47, 15, C.brass3);
  p.p(48, 17, C.brass0);

  // motor / receiver block
  p.poly([[25,39],[71,39],[73,42],[71,49],[68,51],[28,51],[25,48],[23,43]],
    C.ink);
  p.poly([[26,40],[70,40],[72,43],[70,48],[67,50],[29,50],[26,47],[24,43]],
    C.steel1);
  p.rect(27, 40, 42, 1, C.steel3);
  p.rect(27, 48, 40, 1, C.steel0);
  // motor vents + warning lamps + shell chute
  for (let x = 34; x < 58; x += 4) p.rect(x, 42, 2, 5, C.ink);
  p.rect(60, 42, 8, 6, C.ink);
  p.rect(61, 43, 6, 4, C.steel0);
  p.rect(62, 44, 2, 2, C.red2);
  p.p(62, 44, C.red3);
  p.rect(66, 44, 1, 2, C.green3);
  p.rect(28, 42, 6, 6, C.ink);
  p.rect(29, 43, 4, 4, C.brass1);
  p.p(30, 43, C.brass3);
  p.rivet(30, 45, C.steel2, C.steel4);
  p.rivet(66, 48, C.steel2, C.steel4);

  // spade grips (ribbed rubber handles)
  for (const gx of [25, 63]) {
    p.rect(gx, 45, 8, 15, C.ink);
    p.rect(gx + 1, 46, 6, 13, C.steel0);
    p.rect(gx + 2, 47, 4, 11, '#1d1a17');
    for (let y = 48; y < 58; y += 2) p.rect(gx + 2, y, 4, 1, C.steel1);
    p.rect(gx + 1, 45, 6, 2, C.steel2);
    p.rect(gx + 1, 58, 6, 2, C.steel2);
  }
  // central trigger guard
  p.rect(43, 49, 10, 4, C.ink);
  p.rect(44, 50, 8, 2, C.steel0);
  p.line(47, 50, 48, 52, C.steel3);

  // --- left hand on the left spade grip ---
  p.poly([[17,53],[19,47],[24,44],[32,44],[36,47],[35,53],[30,58],[22,60],
    [17,58]], C.ink);
  p.poly([[19,52],[21,47],[25,45],[31,45],[34,48],[33,52],[29,56],[22,58],
    [19,56]], C.glove1);
  p.poly([[20,51],[22,47],[26,45],[30,46],[27,48],[22,51]], C.glove2);
  // fingers wrapping the grip
  for (let i = 0; i < 4; i++) {
    const y = 46 + i * 3;
    p.rect(21, y, 10, 3, C.ink);
    p.rect(22, y, 8, 2, C.glove2);
    p.rect(23, y, 4, 1, C.glove3);
    p.p(29, y + 1, C.glove0);
  }
  p.poly([[25,54],[30,52],[33,54],[31,58],[25,59]], C.glove1);
  p.line(26, 55, 30, 53, C.glove3);
  p.rivet(20, 54, C.steel2, C.steel4);

  // --- right hand on the right spade grip ---
  p.poly([[63,44],[70,43],[76,46],[79,52],[77,58],[70,61],[63,59],[60,54],
    [62,49]], C.ink);
  p.poly([[64,45],[70,44],[75,47],[77,52],[75,57],[69,59],[64,58],[62,54],
    [63,49]], C.glove1);
  p.poly([[65,46],[70,45],[74,48],[71,49],[65,48]], C.glove2);
  p.poly([[73,50],[76,52],[74,56],[69,58],[66,56],[70,53]], C.glove2);
  p.poly([[74,54],[76,55],[73,58],[69,59]], C.glove0);
  for (let i = 0; i < 4; i++) {
    const y = 45 + i * 3;
    p.rect(65, y, 10, 3, C.ink);
    p.rect(66, y, 8, 2, C.glove2);
    p.rect(67, y, 4, 1, C.glove3);
  }
  p.rivet(73, 47, C.steel2, C.steel4);
  p.rivet(67, 57, C.steel2, C.steel4);
  p.rect(64, 59, 10, 1, C.sleeve4);
}

// --- ROCKET LAUNCHER: big tube, loaded warhead, hazard stripe, sight pod ---
function paintRocket(p: Pen) {
  limb(p, 14, 64, 33, 46, 14, 10, 1);
  limb(p, 82, 64, 60, 52, 16, 10, -1);

  // main tube silhouette / body
  p.poly([[27,18],[31,8],[65,8],[69,18],[68,41],[64,47],[32,47],[28,41]], C.ink);
  p.poly([[29,18],[32,10],[64,10],[67,18],[66,40],[63,45],[33,45],[30,40]],
    C.olive2);
  // cylindrical lighting
  p.poly([[32,12],[38,11],[37,45],[33,45],[30,40],[30,19]], C.olive1);
  p.rect(35, 13, 4, 29, C.olive3);
  p.rect(36, 14, 2, 26, '#a1b456');
  p.poly([[62,12],[65,13],[66,39],[63,43],[60,44],[61,32]], C.olive0);
  p.rect(60, 15, 4, 27, C.olive0);
  // wear scratches
  p.line(41, 19, 41, 27, '#a1b456');
  p.line(55, 20, 56, 29, C.olive1);
  p.p(44, 24, C.olive3);
  p.p(52, 33, C.olive1);

  // reinforcing bands + rivets
  for (const y of [26, 34]) {
    p.rect(30, y, 36, 4, C.ink);
    p.rect(31, y + 1, 34, 2, C.steel1);
    p.rect(32, y + 1, 12, 1, C.steel3);
    p.rect(58, y + 2, 7, 1, C.steel0);
    p.rivet(33, y, C.steel2, C.steel4);
    p.rivet(58, y, C.steel2, C.steel4);
  }
  // hazard stripe band near the lower tube
  for (let x = 31; x < 66; x += 4) {
    p.rect(x, 38, 2, 4, C.hazard);
    p.rect(x + 2, 38, 2, 4, C.hazardDark);
  }
  p.rect(31, 38, 35, 1, C.ink);
  p.rect(31, 41, 35, 1, C.ink);

  // huge muzzle rim
  p.ring(48, 16, 21, 12, 5, C.steel2, C.steel4, C.steel0);
  // inner darkness + warm glow inside the bore
  p.ellipse(48, 16, 16, 8.5, C.ink);
  p.ellipse(48, 17, 14, 7, (x, y, nx, ny) =>
    nx * nx * 0.6 + ny * ny > 0.6 ? C.steel0 :
      ny > 0.25 ? '#3a2412' : '#191412');
  p.ellipse(48, 18, 11, 4.5, '#2d1a0e');
  // bolted muzzle bracket
  p.rivet(29, 15, C.steel2, C.steel4);
  p.rivet(66, 15, C.steel2, C.steel4);
  p.rivet(36, 7, C.steel2, C.steel4);
  p.rivet(58, 7, C.steel2, C.steel4);

  // loaded rocket warhead poking out of the tube
  p.poly([[42,18],[43,10],[47,3],[49,3],[53,10],[54,18],[52,23],[44,23]], C.ink);
  p.poly([[43,17],[44,10],[48,4],[52,10],[53,17],[51,21],[45,21]], C.red2);
  p.poly([[44,16],[45,10],[47,6],[48,6],[46,11],[46,18],[44,21],[43,18]], C.red3);
  p.poly([[50,7],[52,11],[53,17],[51,21],[49,21],[51,17],[51,12]], C.red0);
  // white band + gold fuse nose
  p.rect(44, 12, 8, 2, C.white);
  p.rect(44, 14, 8, 1, C.steel4);
  p.rect(46, 3, 4, 3, C.ink);
  p.rect(47, 3, 2, 2, C.brass3);
  p.p(47, 5, C.brass1);
  // nose highlight
  p.line(46, 8, 46, 11, C.red3);
  p.p(48, 7, C.white);

  // side sight / guidance pod on the right
  p.panel(67, 18, 78, 34, C.steel1, C.steel3, C.steel0);
  p.rect(69, 20, 7, 6, C.ink);
  p.ellipse(72, 23, 3, 2.5, C.steel2);
  p.ellipse(72, 23, 2, 1.6, C.blue1);
  p.ellipse(71, 22, 1.4, 1.1, C.blue3);
  p.p(71, 22, C.blue4);
  p.rect(70, 28, 2, 2, C.green3);
  p.p(70, 28, C.green4);
  p.rect(74, 28, 2, 2, C.red2);
  p.rivet(76, 19, C.steel2, C.steel4);
  p.rivet(76, 32, C.steel2, C.steel4);
  p.rect(66, 25, 2, 4, C.steel2);

  // stencil / warning plate on the left side
  p.panel(30, 20, 36, 25, C.olive1, C.olive3, C.olive0);
  p.rect(32, 22, 3, 2, C.hazard);
  p.p(32, 22, C.ink);

  // left foregrip handle
  p.rect(25, 32, 7, 14, C.ink);
  p.rect(26, 33, 5, 12, C.steel0);
  for (let y = 34; y < 44; y += 2) p.rect(27, y, 3, 1, C.steel2);
  p.rect(26, 33, 5, 1, C.steel3);

  // central trigger grip + guard under the tube
  p.poly([[43,45],[55,45],[56,62],[42,62]], C.ink);
  p.poly([[44,46],[54,46],[55,61],[43,61]], '#1e1a16');
  for (let y = 48; y < 60; y += 2) {
    p.rect(46, y, 7, 1, C.steel1);
    p.rect(47, y, 4, 1, C.steel2);
  }
  p.rect(48, 44, 12, 4, C.ink);
  p.rect(49, 45, 10, 2, C.steel1);
  p.line(51, 45, 52, 49, C.steel3);

  // --- left hand on the foregrip ---
  p.poly([[20,51],[21,43],[25,37],[32,34],[37,37],[37,43],[33,49],[29,54],
    [23,56]], C.ink);
  p.poly([[22,50],[23,43],[26,38],[32,36],[35,38],[35,43],[32,48],[28,52],
    [23,54]], C.glove1);
  p.poly([[23,49],[24,43],[27,38],[32,37],[30,40],[26,44],[24,50]], C.glove2);
  for (let i = 0; i < 4; i++) {
    const y = 38 + i * 3;
    p.rect(25, y, 10, 3, C.ink);
    p.rect(26, y, 8, 2, C.glove2);
    p.rect(27, y, 4, 1, C.glove3);
    p.p(33, y + 1, C.glove0);
  }
  p.poly([[24,48],[28,46],[31,47],[29,51],[24,52]], C.glove1);
  p.line(25, 48, 29, 47, C.glove3);
  p.rivet(24, 45, C.steel2, C.steel4);

  // --- right hand on the trigger grip ---
  p.poly([[54,50],[60,47],[67,48],[73,53],[73,60],[67,63],[55,63],[48,60],
    [47,55],[51,52]], C.ink);
  p.poly([[55,51],[60,48],[66,49],[71,54],[71,59],[66,62],[56,62],[50,59],
    [49,55],[52,52]], C.glove1);
  p.poly([[56,52],[61,49],[65,50],[61,52],[55,53]], C.glove2);
  p.poly([[67,52],[71,55],[69,59],[63,61],[58,59],[62,56]], C.glove2);
  p.poly([[68,56],[71,57],[67,61],[62,61]], C.glove0);
  for (let i = 0; i < 4; i++) {
    const y = 51 + i * 3;
    p.rect(47, y, 13, 3, C.ink);
    p.rect(48, y, 11, 2, C.glove2);
    p.rect(49, y, 5, 1, C.glove3);
    p.p(58, y + 1, C.glove0);
  }
  p.poly([[59,48],[64,46],[68,49],[66,54],[61,53]], C.ink);
  p.poly([[60,48],[63,47],[66,49],[64,52],[61,52]], C.glove2);
  p.line(61, 48, 64, 49, C.glove3);
  p.rivet(62, 51, C.steel2, C.steel4);
  p.rivet(55, 59, C.steel2, C.steel4);
  p.rect(56, 62, 11, 1, C.sleeve4);
}

// --- PLASMA RIFLE: containment chamber, twin prongs, battery cell ---
function paintPlasma(p: Pen) {
  limb(p, 14, 64, 34, 47, 14, 9, 1);
  limb(p, 82, 64, 61, 51, 15, 10, -1);

  // energy glow halo behind the emitter
  p.ellipse(48, 12, 9, 9, C.blue0);
  p.ellipse(48, 12, 7, 8, C.blue1);

  // twin emitter prongs (claw-like rails)
  p.poly([[33,7],[37,4],[40,6],[42,13],[42,22],[38,23],[35,18],[33,13]], C.ink);
  p.poly([[34,8],[37,5],[39,7],[41,13],[41,21],[38,21],[36,17],[34,13]],
    C.steel1);
  p.poly([[34,9],[36,6],[38,8],[40,13],[40,19],[38,19],[36,15],[35,12]],
    C.steel3);
  p.rect(41, 10, 1, 11, C.blue3);
  p.p(40, 9, C.blue4);
  p.rivet(38, 11, C.steel2, C.steel4);

  p.poly([[63,7],[59,4],[56,6],[54,13],[54,22],[58,23],[61,18],[63,13]], C.ink);
  p.poly([[62,8],[59,5],[57,7],[55,13],[55,21],[58,21],[60,17],[62,13]],
    C.steel1);
  p.poly([[61,9],[59,6],[58,8],[56,13],[56,19],[58,19],[60,15],[61,12]],
    C.steel2);
  p.rect(54, 10, 1, 11, C.blue3);
  p.p(55, 9, C.blue4);
  p.rivet(58, 11, C.steel2, C.steel4);

  // central plasma containment tube
  p.rect(41, 7, 14, 22, C.ink);
  p.rect(42, 8, 12, 20, C.blue0);
  p.ellipse(48, 17, 8, 12, C.blue0);
  p.ellipse(48, 17, 6.5, 10.5, C.blue1);
  p.ellipse(48, 17, 5.2, 9, C.blue2);
  p.ellipse(48, 17, 3.4, 7.5, C.blue3);
  p.ellipse(48, 16, 1.9, 5.5, C.blue4);
  p.ellipse(48, 15, 0.9, 3.2, C.white);
  // plasma swirls / bubbles
  p.p(46, 11, C.blue4); p.p(50, 14, C.blue4); p.p(46, 20, C.blue4);
  p.p(49, 23, C.blue3); p.p(45, 16, C.blue3); p.p(50, 19, C.blue3);
  // containment clamps
  for (const y of [11, 17, 23]) {
    p.rect(39, y, 18, 3, C.ink);
    p.rect(40, y + 1, 16, 1, C.steel1);
    p.rect(41, y + 1, 5, 1, C.steel3);
    p.rect(56, y + 1, 4, 1, C.steel0);
    p.rivet(38, y, C.steel2, C.steel4);
    p.rivet(56, y, C.steel2, C.steel4);
  }
  // top emitter collar
  p.panel(42, 4, 54, 8, C.steel1, C.steel3, C.steel0);
  p.rect(46, 5, 4, 2, C.blue2);
  p.p(47, 5, C.blue4);
  p.p(46, 6, C.blue3);

  // main receiver / chassis
  p.poly([[26,20],[33,18],[63,18],[70,20],[72,28],[69,40],[62,43],[34,43],
    [27,40],[24,28]], C.ink);
  p.poly([[28,21],[34,19],[62,19],[68,21],[70,28],[67,39],[61,41],[35,41],
    [29,39],[26,28]], C.steel1);
  // blue enamel armor panels
  p.poly([[29,22],[34,20],[46,20],[45,30],[30,30],[27,27]], C.blue1);
  p.poly([[30,22],[34,21],[44,21],[43,24],[30,24],[29,27],[28,27]], C.blue2);
  p.poly([[51,20],[62,20],[67,22],[69,28],[66,38],[52,38],[50,30]], C.blue0);
  p.poly([[52,21],[61,21],[65,23],[66,28],[64,35],[54,35],[52,29]], C.steel1);
  p.line(53, 22, 63, 22, C.steel3);
  // cyan accent strips + vent slits
  p.rect(30, 27, 14, 2, C.ink);
  p.rect(31, 27, 12, 1, C.blue3);
  p.rect(31, 28, 12, 1, C.blue1);
  p.rect(31, 32, 12, 3, C.ink);
  for (let x = 32; x < 43; x += 3) p.rect(x, 33, 2, 1, C.blue2);
  p.rect(57, 26, 8, 2, C.ink);
  p.rect(58, 26, 6, 1, C.steel3);
  p.rect(57, 30, 8, 4, C.ink);
  for (let y = 31; y < 34; y += 2) p.rect(58, y, 6, 1, C.steel0);
  // top rail + targeting sight
  p.panel(37, 16, 59, 19, C.steel1, C.steel3, C.steel0);
  p.panel(55, 12, 63, 17, C.steel0, C.steel2, C.ink);
  p.rect(57, 13, 4, 3, C.blue2);
  p.p(57, 13, C.blue4);
  p.p(60, 15, C.blue3);
  p.rivet(33, 21, C.steel2, C.steel4);
  p.rivet(65, 22, C.steel2, C.steel4);
  p.rivet(33, 38, C.steel2, C.steel4);
  p.rivet(63, 39, C.steel2, C.steel4);

  // side battery cell on the right
  p.panel(67, 21, 77, 38, C.steel1, C.steel3, C.steel0);
  p.rect(69, 23, 6, 13, C.ink);
  p.rect(70, 24, 4, 11, C.blue1);
  p.rect(71, 25, 2, 9, C.blue2);
  p.rect(71, 26, 2, 4, C.blue3);
  p.p(71, 27, C.blue4);
  p.rect(70, 34, 4, 1, C.blue0);
  p.rect(69, 22, 6, 2, C.brass2);
  p.p(70, 22, C.brass3);
  p.rect(69, 36, 6, 2, C.steel2);
  p.p(71, 38, C.green3);

  // left coolant hose curling into the body
  p.line(23, 34, 26, 31, C.ink, 3);
  p.line(23, 34, 27, 31, C.steel1, 1);
  p.line(23, 38, 29, 35, C.ink, 3);
  p.line(24, 38, 29, 35, C.steel2, 1);
  p.p(24, 34, C.blue3);
  p.p(26, 35, C.blue2);

  // foregrip and pistol grip
  p.poly([[34,39],[42,39],[41,54],[36,56],[31,53],[31,43]], C.ink);
  p.poly([[35,40],[41,40],[40,53],[36,54],[33,52],[33,43]], '#1f1d22');
  p.rect(35, 43, 4, 9, C.steel0);
  p.rect(35, 47, 4, 1, C.blue3);
  p.rect(35, 48, 4, 1, C.blue1);
  p.rect(35, 52, 5, 1, C.steel2);

  p.poly([[50,40],[60,40],[61,57],[55,61],[49,58],[48,44]], C.ink);
  p.poly([[51,41],[59,41],[60,56],[55,59],[51,57],[50,44]], '#1f1d22');
  for (let y = 45; y < 56; y += 2) p.rect(53, y, 5, 1, C.steel1);
  p.rect(51, 44, 7, 2, C.steel2);
  // trigger guard
  p.rect(44, 41, 9, 4, C.ink);
  p.rect(45, 42, 7, 2, C.steel0);
  p.line(48, 42, 49, 45, C.blue3);

  // --- left hand on the foregrip ---
  p.poly([[22,50],[23,43],[28,39],[35,38],[41,40],[42,45],[38,50],[32,55],
    [25,55]], C.ink);
  p.poly([[24,49],[25,43],[29,40],[35,39],[39,41],[40,45],[36,49],[31,53],
    [26,53]], C.glove1);
  p.poly([[25,48],[26,43],[29,40],[34,40],[31,43],[27,47],[26,51]], C.glove2);
  for (let i = 0; i < 4; i++) {
    const y = 40 + i * 3;
    p.rect(28, y, 11, 3, C.ink);
    p.rect(29, y, 9, 2, C.glove2);
    p.rect(30, y, 4, 1, C.glove3);
    p.p(37, y + 1, C.glove0);
  }
  // blue glow reflection on the glove
  p.p(30, 41, C.blue3); p.p(31, 41, C.blue4);
  p.poly([[25,48],[29,46],[32,48],[30,52],[25,53]], C.glove1);
  p.line(26, 48, 30, 47, C.glove3);
  p.rivet(32, 43, C.steel2, C.steel4);

  // --- right hand on the pistol grip ---
  p.poly([[54,48],[60,46],[67,47],[73,52],[73,59],[67,62],[55,62],[48,59],
    [47,54],[51,51]], C.ink);
  p.poly([[55,49],[60,47],[66,48],[71,53],[71,58],[66,61],[56,61],[50,58],
    [49,54],[52,51]], C.glove1);
  p.poly([[56,50],[61,48],[65,49],[61,51],[55,52]], C.glove2);
  p.poly([[67,52],[71,55],[69,59],[63,60],[58,58],[62,55]], C.glove2);
  p.poly([[68,56],[71,57],[67,60],[62,61]], C.glove0);
  for (let i = 0; i < 4; i++) {
    const y = 51 + i * 3;
    p.rect(48, y, 13, 3, C.ink);
    p.rect(49, y, 11, 2, C.glove2);
    p.rect(50, y, 5, 1, C.glove3);
    p.p(59, y + 1, C.glove0);
  }
  // blue energy glint on the right knuckles
  p.p(51, 52, C.blue3); p.p(52, 55, C.blue3);
  p.poly([[59,47],[64,45],[68,48],[66,53],[61,52]], C.ink);
  p.poly([[60,47],[63,46],[66,48],[64,51],[61,51]], C.glove2);
  p.line(61, 47, 64, 48, C.glove3);
  p.rivet(62, 50, C.steel2, C.steel4);
  p.rivet(55, 58, C.steel2, C.steel4);
  p.rect(56, 61, 11, 1, C.sleeve4);
}

// --- BFG: massive green cannon with a glowing plasma core ---
function paintBfg(p: Pen) {
  limb(p, 14, 64, 33, 48, 14, 10, 1);
  limb(p, 82, 64, 62, 53, 16, 11, -1);

  // green halo behind the cannon
  p.ellipse(48, 19, 23, 14, C.green0);

  // heavy outer frame with top fins
  p.poly([[19,9],[24,4],[37,4],[40,7],[56,7],[59,4],[72,4],[77,9],[80,22],
    [78,39],[72,45],[64,48],[32,48],[24,45],[18,39],[16,22]], C.ink);
  p.poly([[20,10],[25,5],[36,5],[39,8],[57,8],[60,5],[71,5],[76,10],[78,22],
    [76,38],[71,43],[63,46],[33,46],[25,43],[19,38],[18,22]], C.steel1);
  // side armor plates
  p.poly([[20,11],[25,7],[33,7],[35,12],[34,35],[29,41],[23,39],[19,33],
    [18,22]], C.olive2);
  p.poly([[21,12],[25,8],[31,8],[33,12],[31,15],[22,16],[20,21]], C.olive3);
  p.poly([[23,17],[30,16],[29,33],[25,36],[22,33],[21,24]], C.olive1);
  p.poly([[76,11],[71,7],[63,7],[61,12],[62,35],[67,41],[73,39],[77,33],
    [78,22]], C.olive1);
  p.poly([[75,12],[71,8],[65,8],[63,12],[65,15],[74,16],[76,21]], C.olive2);
  p.poly([[73,17],[66,16],[67,33],[71,36],[74,33],[75,24]], C.olive0);
  // armor rivets and vents
  for (const [x, y] of [[23, 12], [27, 12], [22, 28], [26, 37],
    [73, 12], [69, 12], [74, 28], [70, 37]]) p.rivet(x, y, C.steel2, C.steel4);
  for (const y of [21, 24, 27]) {
    p.rect(22, y, 6, 2, C.ink);
    p.rect(23, y, 4, 1, C.steel0);
    p.rect(68, y, 6, 2, C.ink);
    p.rect(69, y, 4, 1, C.steel0);
  }

  // giant central green plasma bore
  p.ellipse(48, 19, 22, 15, C.ink);
  p.ring(48, 19, 21, 14, 5, C.steel1, C.steel3, C.steel0, false);
  // ring segment bolts
  for (const [bx, by] of [[31, 12], [65, 12], [29, 24], [67, 24], [48, 5], [48, 33]])
    p.rivet(bx, by, C.steel2, C.steel4);
  p.ellipse(48, 19, 16, 10.5, C.ink);
  // glowing green core with concentric rings
  p.ellipse(48, 19, 14.5, 9.2, C.green0);
  p.ring(48, 19, 13.5, 8.5, 2.5, C.green1, C.green3, C.green0, false);
  p.ellipse(48, 19, 10.5, 6.2, C.green1);
  p.ellipse(48, 19, 8.2, 4.7, C.green2);
  p.ellipse(48, 19, 5.5, 3.2, C.green3);
  p.ellipse(48, 18, 3.2, 2.0, C.green4);
  p.ellipse(47, 17.5, 1.5, 1.1, C.white);
  // energy spokes / arc pixels
  for (const [sx, sy] of [[48, 10], [41, 14], [55, 14], [39, 21], [57, 21],
    [43, 25], [53, 25]]) p.p(sx, sy, C.green4);
  p.p(36, 19, C.green3); p.p(60, 18, C.green3);
  p.p(44, 16, C.white); p.p(51, 22, C.green4);
  p.line(48, 13, 48, 15, C.green4);
  p.line(42, 19, 45, 19, C.green4);
  p.line(51, 19, 54, 19, C.green4);

  // side green capacitor cells
  for (const cx of [27, 69]) {
    p.ellipse(cx, 21, 6, 8, C.ink);
    p.ellipse(cx, 21, 5, 7, C.steel1);
    p.ellipse(cx, 21, 3.5, 5.5, C.green1);
    p.ellipse(cx, 21, 2.2, 4, C.green2);
    p.rect(cx - 5, 16, 10, 2, C.steel2);
    p.rect(cx - 5, 25, 10, 2, C.steel2);
    p.rect(cx - 4, 16, 4, 1, C.steel4);
    p.rect(cx - 1, 19, 2, 4, C.green4);
    p.rect(cx - 1, 25, 2, 2, C.green2);
  }

  // lower receiver block + hazard trim
  p.panel(28, 35, 68, 48, C.steel1, C.steel3, C.steel0);
  for (let x = 30; x < 67; x += 4) {
    p.rect(x, 36, 2, 2, C.hazard);
    p.rect(x + 2, 36, 2, 2, C.hazardDark);
  }
  p.rect(30, 39, 36, 1, C.steel2);
  for (let x = 34; x < 64; x += 4) p.rect(x, 41, 2, 4, C.ink);
  p.rect(33, 44, 30, 1, C.steel2);
  p.rect(58, 40, 8, 6, C.ink);
  p.rect(59, 41, 6, 4, C.green1);
  p.rect(60, 42, 3, 2, C.green3);
  p.p(60, 42, C.green4);
  p.rivet(31, 40, C.steel2, C.steel4);
  p.rivet(65, 40, C.steel2, C.steel4);
  // power cable looping from the right side
  p.line(76, 35, 79, 42, C.ink, 3);
  p.line(76, 35, 79, 42, C.steel1, 1);
  p.line(79, 42, 74, 49, C.ink, 3);
  p.line(79, 42, 74, 49, C.green1, 1);
  p.p(77, 38, C.green3);
  p.p(78, 44, C.green2);

  // left foregrip handle
  p.rect(26, 38, 10, 18, C.ink);
  p.rect(27, 39, 8, 16, '#1d1c17');
  for (let y = 41; y < 54; y += 2) p.rect(29, y, 4, 1, C.steel1);
  p.rect(27, 39, 8, 2, C.steel2);
  p.rect(27, 53, 8, 2, C.steel2);

  // central heavy grip
  p.poly([[42,46],[55,46],[56,63],[41,63]], C.ink);
  p.poly([[43,47],[54,47],[55,62],[42,62]], '#1c1b18');
  for (let y = 49; y < 61; y += 2) {
    p.rect(45, y, 8, 1, C.steel1);
    p.rect(46, y, 4, 1, C.steel2);
  }
  p.rect(45, 47, 8, 1, C.green2);
  p.rect(46, 47, 3, 1, C.green4);
  // trigger guard
  p.rect(46, 46, 13, 3, C.ink);
  p.rect(47, 47, 11, 1, C.steel1);

  // --- left hand on the foregrip ---
  p.poly([[19,53],[20,45],[25,40],[33,39],[40,42],[41,48],[36,53],[30,57],
    [23,57]], C.ink);
  p.poly([[21,52],[22,45],[26,41],[33,40],[38,43],[39,48],[35,52],[29,55],
    [24,55]], C.glove1);
  p.poly([[22,51],[23,45],[27,41],[32,41],[29,44],[25,48],[24,52]], C.glove2);
  for (let i = 0; i < 4; i++) {
    const y = 41 + i * 3;
    p.rect(27, y, 11, 3, C.ink);
    p.rect(28, y, 9, 2, C.glove2);
    p.rect(29, y, 4, 1, C.glove3);
    p.p(36, y + 1, C.glove0);
  }
  // green core reflection on the knuckles
  p.p(29, 42, C.green3); p.p(30, 42, C.green4);
  p.p(31, 48, C.green3);
  p.poly([[23,49],[27,47],[31,49],[29,53],[24,54]], C.glove1);
  p.line(24, 49, 28, 48, C.glove3);
  p.rivet(33, 44, C.steel2, C.steel4);
  p.rivet(25, 52, C.steel2, C.steel4);

  // --- right hand on the central grip ---
  p.poly([[51,51],[58,48],[65,48],[72,52],[75,59],[69,63],[55,63],[47,61],
    [44,56],[48,53]], C.ink);
  p.poly([[52,52],[58,49],[64,49],[70,53],[73,58],[68,62],[56,62],[49,60],
    [46,56],[50,53]], C.glove1);
  p.poly([[53,53],[58,50],[63,50],[60,53],[53,54]], C.glove2);
  p.poly([[66,53],[70,55],[70,59],[64,62],[59,61],[61,57]], C.glove2);
  p.poly([[68,57],[72,58],[68,62],[62,62]], C.glove0);
  for (let i = 0; i < 4; i++) {
    const y = 53 + i * 2.8;
    p.rect(45, y, 14, 3, C.ink);
    p.rect(46, y, 12, 2, C.glove2);
    p.rect(47, y, 5, 1, C.glove3);
    p.p(57, y + 1, C.glove0);
  }
  p.p(47, 54, C.green3); p.p(48, 55, C.green4);
  p.p(47, 57, C.green3);
  p.poly([[57,48],[62,45],[67,47],[66,53],[61,53]], C.ink);
  p.poly([[58,48],[62,46],[65,48],[63,52],[59,52]], C.glove2);
  p.line(59, 48, 63, 47, C.glove3);
  p.rivet(61, 51, C.steel2, C.steel4);
  p.rivet(53, 60, C.steel2, C.steel4);
  p.rect(54, 62, 12, 1, C.sleeve4);
}

// --- muzzle flash sprites (2-frame flicker, one per weapon) ------------------
const FLASH_KINDS: Record<number, { cx: number; cy: number; size: number;
  outer: string; mid: string; inner: string; core: string }[]> = {
  1: [{ cx: 48, cy: 8, size: 7, outer: '#ff7a1e', mid: '#ffc23a', inner: '#fff0a8', core: '#ffffff' }],
  2: [
    { cx: 41, cy: 9, size: 6, outer: '#ff7a1e', mid: '#ffc23a', inner: '#fff0a8', core: '#ffffff' },
    { cx: 55, cy: 9, size: 6, outer: '#ff7a1e', mid: '#ffc23a', inner: '#fff0a8', core: '#ffffff' },
  ],
  3: [{ cx: 48, cy: 9, size: 13, outer: '#ff7a1e', mid: '#ffc23a', inner: '#fff0a8', core: '#ffffff' }],
  4: [{ cx: 48, cy: 6, size: 12, outer: '#ff521a', mid: '#ff9a2a', inner: '#ffe066', core: '#fffce0' }],
  5: [{ cx: 48, cy: 8, size: 9, outer: '#1e5fd0', mid: '#35a2ff', inner: '#a8e8ff', core: '#ffffff' }],
  6: [{ cx: 48, cy: 12, size: 15, outer: '#17953a', mid: '#35d958', inner: '#9cffa0', core: '#f0fff0' }],
};

function paintFlash(p: Pen, w: number, frame: number) {
  const list = FLASH_KINDS[w];
  if (!list) return;
  for (const f of list) {
    const S = f.size + (frame === 1 ? 1 : 0);
    const sw = Math.max(2, Math.round(S * 0.34));
    // outer cross-shaped burst
    p.poly([[f.cx, f.cy - S], [f.cx + sw, f.cy], [f.cx, f.cy + Math.round(S * 0.7)],
      [f.cx - sw, f.cy]], f.outer);
    p.poly([[f.cx - S, f.cy], [f.cx, f.cy - sw], [f.cx + S, f.cy],
      [f.cx, f.cy + sw]], f.outer);
    // diagonal short rays vary by frame for flicker
    const d = Math.max(2, Math.round(S * 0.55));
    if (frame === 0) {
      p.poly([[f.cx, f.cy - d], [f.cx + sw - 1, f.cy], [f.cx, f.cy + d],
        [f.cx - sw + 1, f.cy]], f.mid);
      p.poly([[f.cx - d, f.cy], [f.cx, f.cy - sw + 1], [f.cx + d, f.cy],
        [f.cx, f.cy + sw - 1]], f.mid);
      p.poly([[f.cx, f.cy - Math.round(S * 0.5)], [f.cx + 1, f.cy],
        [f.cx, f.cy + Math.round(S * 0.4)], [f.cx - 1, f.cy]], f.inner);
      p.poly([[f.cx - Math.round(S * 0.5), f.cy], [f.cx, f.cy - 1],
        [f.cx + Math.round(S * 0.5), f.cy], [f.cx, f.cy + 1]], f.inner);
      p.rect(f.cx - 1, f.cy - 1, 3, 3, f.core);
      p.p(f.cx + S + 1, f.cy - 3, f.mid);
      p.p(f.cx - S, f.cy + 4, f.mid);
      p.p(f.cx + 3, f.cy - S - 1, f.inner);
    } else {
      p.poly([[f.cx, f.cy - d - 1], [f.cx + sw, f.cy], [f.cx, f.cy + d + 1],
        [f.cx - sw, f.cy]], f.mid);
      p.poly([[f.cx - d - 1, f.cy], [f.cx, f.cy - sw], [f.cx + d + 1, f.cy],
        [f.cx, f.cy + sw]], f.mid);
      p.rect(f.cx - 1, f.cy - Math.round(S * 0.35), 3, Math.round(S * 0.7) + 1, f.inner);
      p.rect(f.cx - Math.round(S * 0.35), f.cy - 1, Math.round(S * 0.7) + 1, 3, f.inner);
      p.rect(f.cx - 1, f.cy - 1, 3, 3, f.core);
      p.p(f.cx - 2, f.cy - 2, f.core);
      p.p(f.cx + 2, f.cy + 2, f.core);
      p.p(f.cx - S, f.cy - 4, f.outer);
      p.p(f.cx + S, f.cy + 3, f.mid);
      p.p(f.cx + 4, f.cy - S, f.mid);
      p.p(f.cx - 4, f.cy + S, f.inner);
    }
    // tiny embers
    for (let i = 0; i < 5; i++) {
      const ang = (i * 1.7 + frame * 0.9 + w) % 6.28;
      const rr = S * (0.75 + (i % 3) * 0.22);
      p.p(f.cx + Math.cos(ang) * rr, f.cy + Math.sin(ang) * rr * 0.8,
        i % 2 ? f.inner : f.mid);
    }
  }
}

export function getWeaponFlash(weapon: number, frame: number): HTMLCanvasElement | null {
  const w = Math.max(0, Math.min(6, weapon | 0));
  if (!FLASH_KINDS[w]) return null;
  const f = frame ? 1 : 0;
  const key = w + ':' + f;
  let cv = flashCache[key];
  if (cv) return cv;
  const [canvas, ctx] = makeCanvas(WPN_ART_W, WPN_ART_H);
  const p = new Pen(ctx, 2);
  paintFlash(p, w, f);
  addOutline(ctx, WPN_ART_W, WPN_ART_H);
  flashCache[key] = canvas;
  return canvas;
}

export function getWeaponSprite(weapon: number): HTMLCanvasElement {
  const w = Math.max(0, Math.min(6, weapon | 0));
  let cv = spriteCache[w];
  if (cv) return cv;
  const [canvas, ctx] = makeCanvas(WPN_ART_W, WPN_ART_H);
  const p = new Pen(ctx, 2);
  paintWeapon(p, w);
  // 1px surface-detail pass on the native art grid (stencils, screws,
  // stitching, weave, glints) before the silhouette outline.
  paintDetails(new Pen(ctx, 1), w);
  addOutline(ctx, WPN_ART_W, WPN_ART_H);
  spriteCache[w] = canvas;
  return canvas;
}

// Debug/test hook: opaque pixel count, distinct colour count and the opaque
// bounding box of each cached weapon sprite (used by the smoke test to guard
// detail / footprint regressions).
export function weaponArtStats(weapon: number):
    { opaque: number; colors: number; minX: number; minY: number;
      maxX: number; maxY: number; w: number; h: number } {
  const cv = getWeaponSprite(weapon);
  const ctx = cv.getContext('2d')!;
  const d = ctx.getImageData(0, 0, cv.width, cv.height).data;
  const colors = new Set<number>();
  let opaque = 0;
  let minX = cv.width, minY = cv.height, maxX = -1, maxY = -1;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] > 0) {
      opaque++;
      colors.add((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]);
      const p = i / 4, x = p % cv.width, y = (p - x) / cv.width;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return { opaque, colors: colors.size, minX, minY, maxX, maxY,
    w: maxX - minX + 1, h: maxY - minY + 1 };
}
