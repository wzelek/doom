// Procedural low-poly 3D models — the "real geometry" layer of Doomcraft.
//
// Everything that used to be a flat billboard (critters, remote players,
// pickups, projectiles) and the first-person weapon viewmodels are built here
// from chunky primitives (boxes / cylinders / cones / octahedra) with vertex
// colors and flat shading, so they share the pixel-art palette and the
// low-poly silhouette language of the vegetation while reading as real 3D
// from every angle. Static parts are merged into a single buffer geometry
// (one draw call per body) with the legs kept separate so the walk cycle can
// swing them. Purely procedural — no external assets.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CRITTERS } from './textures.js';

type RGB = [number, number, number];

const shade = (c: RGB, k: number): RGB =>
  [Math.min(255, c[0] * k), Math.min(255, c[1] * k), Math.min(255, c[2] * k)];

// ---- primitive builders (all carry a vertex-color attribute) ---------------

function paint(geo: THREE.BufferGeometry, c: RGB): THREE.BufferGeometry {
  const n = geo.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    col[i * 3] = c[0] / 255; col[i * 3 + 1] = c[1] / 255; col[i * 3 + 2] = c[2] / 255;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

function box(w: number, h: number, d: number, x: number, y: number, z: number,
             c: RGB, rz = 0, rx = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rz) g.rotateZ(rz);
  if (rx) g.rotateX(rx);
  g.translate(x, y, z);
  return paint(g, c);
}

function cyl(rt: number, rb: number, h: number, seg: number,
             x: number, y: number, z: number, c: RGB, rx = 0, rz = 0): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg);
  if (rz) g.rotateZ(rz);
  if (rx) g.rotateX(rx);
  g.translate(x, y, z);
  return paint(g, c);
}

function cone(r: number, h: number, seg: number,
              x: number, y: number, z: number, c: RGB, rx = 0, rz = 0): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(r, h, seg);
  if (rz) g.rotateZ(rz);
  if (rx) g.rotateX(rx);
  g.translate(x, y, z);
  return paint(g, c);
}

function ico(r: number, x: number, y: number, z: number, c: RGB): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(r, 0);
  g.translate(x, y, z);
  return paint(g, c);
}

function octa(r: number, x: number, y: number, z: number, c: RGB): THREE.BufferGeometry {
  const g = new THREE.OctahedronGeometry(r, 0);
  g.translate(x, y, z);
  return paint(g, c);
}

// mergeGeometries refuses mixed index states (boxes/cylinders are indexed,
// polyhedra are not) — normalize everything to non-indexed first.
const merge = (geos: THREE.BufferGeometry[]): THREE.BufferGeometry => {
  const anyPlain = geos.some((g) => !g.index);
  const list = anyPlain ? geos.map((g) => (g.index ? g.toNonIndexed() : g)) : geos;
  return mergeGeometries(list, false)!;
};

// ---- detail helpers ---------------------------------------------------------

// Oriented box stretched between two points (used for limbs / arms).
function limbBox(p: THREE.BufferGeometry[], x0: number, y0: number, z0: number,
                 x1: number, y1: number, z1: number, thick: number, c: RGB) {
  const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
  const len = Math.hypot(dx, dy, dz) || 0.001;
  const g = new THREE.BoxGeometry(thick, thick, len);
  g.rotateX(-Math.asin(dy / len));
  g.rotateY(Math.atan2(dx, dz));
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  p.push(paint(g, c));
}

// Layered eye: sclera + pupil + catchlight (reads as a face at any distance).
function eye(p: THREE.BufferGeometry[], x: number, y: number, z: number,
             sclera: RGB, pupil: RGB) {
  p.push(box(0.10, 0.11, 0.04, x, y, z, sclera));
  p.push(box(0.055, 0.065, 0.03, x, y - 0.005, z + 0.02, pupil));
  p.push(box(0.025, 0.025, 0.02, x - 0.02, y + 0.028, z + 0.035, [255, 255, 255]));
}

// Leg with thigh, foot + two toes (origin at the hip so it swings). Bird /
// predator species pass a claw colour for the little talon nubs on the toes.
function legGeo(c: RGB, foot: RGB, claw?: RGB): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    box(0.14, 0.12, 0.17, 0, -0.05, 0, c),          // thigh (slightly wider)
    box(0.12, 0.12, 0.15, 0, -0.16, 0, c),          // shin
    box(0.15, 0.07, 0.20, 0, -0.24, 0.03, foot),    // foot
    box(0.05, 0.05, 0.06, -0.045, -0.26, 0.13, foot),
    box(0.05, 0.05, 0.06, 0.045, -0.26, 0.13, foot),
  ];
  if (claw) {
    for (const x of [-0.045, 0, 0.045])
      parts.push(box(0.022, 0.022, 0.045, x, -0.25, 0.155, claw));
  }
  return merge(parts);
}

// Player forearm + gloved hand reaching from a shoulder anchor to a grip,
// with a cuff and three finger knobs wrapping it. Used by the viewmodels so
// the first-person body (arms/hands) is visible holding each weapon.
function playerArm(p: THREE.BufferGeometry[], glow: THREE.BufferGeometry[],
                   sx: number, sy: number, sz: number,
                   hx: number, hy: number, hz: number) {
  const sleeve: RGB = [46, 87, 48];
  const sleeveHi: RGB = [119, 178, 87];
  // olive tactical glove, DARK base: viewmodel lights run ~2.4x and ACES
  // desaturates mid-tones toward khaki, so a light olive melts into the tan
  // wood grips — only a dark saturated base survives the tonemap as olive
  const glove: RGB = [22, 30, 16];
  const gloveHi: RGB = [40, 52, 28];
  // Sit the hand BESIDE the grip, not inside it: anchored hands hide behind
  // the weapon body at viewmodel distance, so the palm/knuckles/fingers only
  // read once they protrude to the visible side of the grip.
  hx += (sx > 0 ? 0.035 : -0.035);
  hy += 0.02;
  // elbow midway, slightly out and down for a natural bend
  const ex = (sx + hx) / 2 + (sx > 0 ? 0.05 : -0.05);
  const ey = (sy + hy) / 2 - 0.06;
  const ez = (sz + hz) / 2 + 0.04;
  limbBox(p, sx, sy, sz, ex, ey, ez, 0.11, sleeve);
  limbBox(p, ex, ey, ez, hx, hy, hz, 0.09, sleeve);
  // lit edge stripe along the forearm + elbow pad so the bent arm catches light
  limbBox(p, ex + 0.03, ey + 0.03, ez, hx + 0.03, hy + 0.03, hz, 0.03, sleeveHi);
  p.push(box(0.07, 0.07, 0.07, ex, ey + 0.045, ez, [30, 58, 32]));
  // cuff ring at the wrist; no strap band across the hand top — at the
  // top-down viewmodel angle any strap lid hides the knuckles underneath
  p.push(box(0.09, 0.05, 0.09, hx, hy + 0.02, hz, [16, 24, 12]));
  // Gloved hand: palm, raised back plate, four wrapped fingers with knuckle
  // caps and an opposing thumb with a lit tip — the hand has to read as a
  // hand at viewmodel distance, not a mitt.
  p.push(box(0.10, 0.09, 0.10, hx, hy, hz, glove));
  p.push(box(0.104, 0.026, 0.104, hx, hy + 0.036, hz, gloveHi));
  for (let i = 0; i < 4; i++) {
    const fx = hx - 0.036 + i * 0.024;
    p.push(box(0.02, 0.06, 0.032, fx, hy - 0.055, hz + 0.045, glove));
    // knuckle caps ride at palm-top level so they read from the top-down
    // viewmodel camera instead of hiding under the palm overhang
    p.push(box(0.02, 0.03, 0.02, fx, hy - 0.005, hz + 0.052, gloveHi));
  }
  const tx = hx + (sx > 0 ? -0.056 : 0.056);
  p.push(box(0.028, 0.06, 0.03, tx, hy + 0.005, hz + 0.024, glove));
  p.push(box(0.028, 0.016, 0.016, tx, hy + 0.032, hz + 0.03, gloveHi));
  void glow;
}

// ---- characters (critters + marine) ---------------------------------------

export interface CharRig {
  group: THREE.Group;
  mat: THREE.MeshStandardMaterial;   // per-instance: hit flash / telegraph tint
  body: THREE.Mesh;
  legL: THREE.Mesh;
  legR: THREE.Mesh;
}

function makeRig(bodyGeo: THREE.BufferGeometry, legGeoL: THREE.BufferGeometry,
                 legGeoR: THREE.BufferGeometry, mat: THREE.MeshStandardMaterial): CharRig {
  const group = new THREE.Group();
  const body = new THREE.Mesh(bodyGeo, mat);
  const legL = new THREE.Mesh(legGeoL, mat);
  const legR = new THREE.Mesh(legGeoR, mat);
  legL.position.set(-0.13, 0.28, 0);
  legR.position.set(0.13, 0.28, 0);
  group.add(body, legL, legR);
  group.visible = false;
  return { group, mat, body, legL, legR };
}

const critterMat = () => new THREE.MeshStandardMaterial({
  vertexColors: true, flatShading: true, roughness: 0.92, metalness: 0,
});

// Pool slots get recycled across species, so the merged geometries are cached
// per type and shared; each rig owns only its material (for tinting).
const critterGeoCache: Record<number, {
  body: THREE.BufferGeometry; legL: THREE.BufferGeometry; legR: THREE.BufferGeometry;
}> = {};

export function getCritterGeo(type: number) {
  const t = Math.max(0, Math.min(12, type | 0));
  let g = critterGeoCache[t];
  if (!g) {
    g = critterGeoCache[t] = buildCritterGeo(t);
  }
  return g;
}

export function buildCritter(type: number): CharRig {
  const t = Math.max(0, Math.min(12, type | 0));
  const g = getCritterGeo(t);
  return makeRig(g.body, g.legL, g.legR, critterMat());
}

function buildCritterGeo(type: number) {
  const sp = CRITTERS[type] ?? CRITTERS[0];
  const fur = sp.fur as RGB;
  const belly = (sp.belly ?? shade(fur, 1.12)) as RGB;
  const legsC = (sp.legs ?? shade(fur, 0.8)) as RGB;
  const earC = (sp.earColor ?? fur) as RGB;
  const earIn = (sp.earInner ?? fur) as RGB;
  const dark: RGB = [34, 28, 24];
  const black = (sp.black ?? dark) as RGB;
  const hi = shade(fur, 1.25);
  const lo = shade(fur, 0.7);
  const paw = (sp.legs ?? shade(fur, 1.05)) as RGB;
  const tuft = shade(fur, 1.15);
  const p: THREE.BufferGeometry[] = [];

  // ---- torso: main + belly + back + chest highlight + side shading ----
  p.push(box(0.42, 0.36, 0.32, 0, 0.44, 0, fur));
  p.push(box(0.26, 0.20, 0.05, 0, 0.42, 0.17, belly));
  p.push(box(0.30, 0.24, 0.05, 0, 0.46, -0.17, lo));          // back
  p.push(box(0.16, 0.10, 0.04, 0, 0.56, 0.17, hi));           // chest gloss
  p.push(box(0.05, 0.26, 0.26, -0.22, 0.44, 0, lo));          // side shade L
  p.push(box(0.05, 0.26, 0.26, 0.22, 0.44, 0, lo));           // side shade R
  p.push(box(0.40, 0.06, 0.30, 0, 0.30, 0, lo));              // under-belly
  // rounded rump + hip so the silhouette is not a plain brick
  p.push(box(0.36, 0.24, 0.12, 0, 0.42, -0.20, lo));
  p.push(box(0.28, 0.12, 0.10, 0, 0.31, -0.19, shade(legsC, 0.95)));
  // neck bridging head and torso
  p.push(box(0.24, 0.12, 0.20, 0, 0.64, 0.01, fur));
  // chest fluff: three downward tufts along the breast
  for (const tx of [-0.09, 0, 0.09])
    p.push(cone(0.045, 0.09, 5, tx, 0.335, 0.15, tuft, Math.PI));
  // spine tufts along the upper back
  p.push(cone(0.05, 0.10, 5, 0, 0.615, -0.06, hi));
  p.push(cone(0.04, 0.08, 5, 0, 0.60, -0.14, hi));

  // ---- head: main + muzzle base + cheeks + brow ----
  p.push(box(0.46, 0.36, 0.36, 0, 0.80, 0, fur));
  p.push(box(0.30, 0.16, 0.06, 0, 0.70, 0.19, belly));        // muzzle base
  p.push(box(0.08, 0.08, 0.05, -0.20, 0.72, 0.17, hi));       // cheek L
  p.push(box(0.08, 0.08, 0.05, 0.20, 0.72, 0.17, hi));        // cheek R
  p.push(box(0.44, 0.06, 0.30, 0, 0.97, 0, hi));              // brow / crown
  // muzzle bridge linking nose to eyes (reads as a snout at any distance)
  p.push(box(0.18, 0.12, 0.06, 0, 0.76, 0.185, belly));
  // brow ridges above the eyes — the slight inward tilt gives every critter
  // a determined (but still cute) expression instead of a flat stare
  p.push(box(0.14, 0.035, 0.05, -0.11, 0.915, 0.165, lo, 0.18));
  p.push(box(0.14, 0.035, 0.05, 0.11, 0.915, 0.165, lo, -0.18));

  // ---- eyes: layered sclera/pupil/catchlight ----
  const frog = type === 11;
  if (frog) {
    // eyes perched on top of the head
    p.push(box(0.14, 0.12, 0.14, -0.14, 1.00, 0.06, fur));
    p.push(box(0.14, 0.12, 0.14, 0.14, 1.00, 0.06, fur));
    eye(p, -0.14, 1.02, 0.13, [250, 250, 240], dark);
    eye(p, 0.14, 1.02, 0.13, [250, 250, 240], dark);
    // bony ridges over the perched eyes
    p.push(box(0.16, 0.04, 0.06, -0.14, 1.075, 0.05, lo, 0, 0.15));
    p.push(box(0.16, 0.04, 0.06, 0.14, 1.075, 0.05, lo, 0, -0.15));
    p.push(box(0.20, 0.03, 0.03, 0, 0.70, 0.19, dark));       // wide mouth line
  } else {
    if (sp.eyePatch) {
      p.push(box(0.15, 0.15, 0.04, -0.11, 0.84, 0.17, sp.eyePatch as RGB));
      p.push(box(0.15, 0.15, 0.04, 0.11, 0.84, 0.17, sp.eyePatch as RGB));
    }
    eye(p, -0.11, 0.84, 0.185, [250, 250, 244], dark);
    eye(p, 0.11, 0.84, 0.185, [250, 250, 244], dark);
    // small mouth
    p.push(box(0.08, 0.03, 0.02, 0, 0.66, 0.19, dark));
  }

  // ---- ears ----
  switch (sp.ear) {
    case 'long':
      p.push(box(0.10, 0.34, 0.10, -0.12, 1.12, 0, fur, 0.12));
      p.push(box(0.10, 0.34, 0.10, 0.12, 1.12, 0, fur, -0.12));
      p.push(box(0.05, 0.22, 0.03, -0.12, 1.12, 0.06, earIn, 0.12));
      p.push(box(0.05, 0.22, 0.03, 0.12, 1.12, 0.06, earIn, -0.12));
      p.push(box(0.11, 0.06, 0.11, -0.14, 1.28, 0, lo, 0.12));
      p.push(box(0.11, 0.06, 0.11, 0.14, 1.28, 0, lo, -0.12));
      // fluff at the ear bases
      p.push(cone(0.05, 0.09, 5, -0.12, 0.99, 0.03, hi));
      p.push(cone(0.05, 0.09, 5, 0.12, 0.99, 0.03, hi));
      break;
    case 'point':
      p.push(cone(0.10, 0.20, 6, -0.16, 1.06, 0, earC));
      p.push(cone(0.10, 0.20, 6, 0.16, 1.06, 0, earC));
      p.push(cone(0.05, 0.10, 6, -0.16, 1.04, 0.03, earIn));
      p.push(cone(0.05, 0.10, 6, 0.16, 1.04, 0.03, earIn));
      p.push(box(0.12, 0.05, 0.12, -0.16, 0.98, 0, lo));
      p.push(box(0.12, 0.05, 0.12, 0.16, 0.98, 0, lo));
      break;
    case 'floppy':
      p.push(box(0.09, 0.22, 0.13, -0.27, 0.84, 0, earC, 0.25));
      p.push(box(0.09, 0.22, 0.13, 0.27, 0.84, 0, earC, -0.25));
      p.push(box(0.07, 0.10, 0.11, -0.29, 0.72, 0, shade(earC, 0.8), 0.25));
      p.push(box(0.07, 0.10, 0.11, 0.29, 0.72, 0, shade(earC, 0.8), -0.25));
      break;
    case 'round':
      p.push(box(0.13, 0.13, 0.09, -0.21, 1.02, 0, earC));
      p.push(box(0.13, 0.13, 0.09, 0.21, 1.02, 0, earC));
      p.push(box(0.07, 0.07, 0.04, -0.21, 1.02, 0.05, earIn));
      p.push(box(0.07, 0.07, 0.04, 0.21, 1.02, 0.05, earIn));
      break;
    case 'huge':
      p.push(box(0.15, 0.32, 0.10, -0.21, 1.14, 0, earC, 0.2));
      p.push(box(0.15, 0.32, 0.10, 0.21, 1.14, 0, earC, -0.2));
      p.push(box(0.08, 0.20, 0.04, -0.21, 1.14, 0.06, earIn, 0.2));
      p.push(box(0.08, 0.20, 0.04, 0.21, 1.14, 0.06, earIn, -0.2));
      // deep inner shadow + base fluff on the huge ears
      p.push(box(0.04, 0.14, 0.03, -0.21, 1.12, 0.085, shade(earIn, 0.85), 0.2));
      p.push(box(0.04, 0.14, 0.03, 0.21, 1.12, 0.085, shade(earIn, 0.85), -0.2));
      p.push(cone(0.06, 0.10, 5, -0.18, 0.99, 0.02, hi));
      p.push(cone(0.06, 0.10, 5, 0.18, 0.99, 0.02, hi));
      break;
    default: break;
  }

  // ---- face bits: beak / snout / nose ----
  if (sp.beak) {
    p.push(cone(0.06, 0.14, 4, 0, 0.76, 0.22, sp.beak as RGB, Math.PI / 2));
    p.push(cone(0.04, 0.08, 4, 0, 0.74, 0.20, shade(sp.beak as RGB, 0.8), Math.PI / 2));
  }
  if (sp.snout) {
    p.push(box(0.16, 0.12, 0.07, 0, 0.74, 0.20, sp.snout as RGB));
    p.push(box(0.03, 0.04, 0.02, -0.04, 0.74, 0.24, dark));
    p.push(box(0.03, 0.04, 0.02, 0.04, 0.74, 0.24, dark));
  }
  if (sp.nose && !sp.snout) {
    p.push(box(0.08, 0.06, 0.04, 0, 0.78, 0.20, sp.nose as RGB));
    p.push(box(0.03, 0.02, 0.02, 0, 0.80, 0.22, [255, 255, 255]));
  }

  // ---- arms / wings ----
  if (sp.wing) {
    const wc = sp.wing as RGB;
    p.push(box(0.06, 0.26, 0.22, -0.24, 0.46, 0, wc));
    p.push(box(0.06, 0.26, 0.22, 0.24, 0.46, 0, wc));
    p.push(box(0.04, 0.16, 0.14, -0.25, 0.44, 0.04, shade(wc, 1.2)));
    p.push(box(0.04, 0.16, 0.14, 0.25, 0.44, 0.04, shade(wc, 1.2)));
    // layered flight feathers + downy tips
    p.push(box(0.05, 0.16, 0.16, -0.27, 0.40, 0.01, shade(wc, 0.85)));
    p.push(box(0.05, 0.16, 0.16, 0.27, 0.40, 0.01, shade(wc, 0.85)));
    p.push(cone(0.035, 0.10, 4, -0.27, 0.30, -0.03, shade(wc, 0.75), Math.PI * 0.92));
    p.push(cone(0.035, 0.10, 4, 0.27, 0.30, -0.03, shade(wc, 0.75), Math.PI * 0.92));
    // shoulder caps blend the wing into the torso
    p.push(box(0.08, 0.08, 0.14, -0.23, 0.58, 0, fur));
    p.push(box(0.08, 0.08, 0.14, 0.23, 0.58, 0, fur));
  } else if (!frog) {
    // stubby arms with paws (panda uses black limbs)
    const armC = sp.black ? black : fur;
    p.push(box(0.10, 0.20, 0.12, -0.26, 0.50, 0, armC));
    p.push(box(0.10, 0.20, 0.12, 0.26, 0.50, 0, armC));
    p.push(box(0.09, 0.09, 0.11, -0.26, 0.38, 0.02, sp.black ? black : paw));
    p.push(box(0.09, 0.09, 0.11, 0.26, 0.38, 0.02, sp.black ? black : paw));
    // shoulder caps + paw-pad highlights
    p.push(box(0.11, 0.06, 0.13, -0.26, 0.585, 0, shade(armC, 1.15)));
    p.push(box(0.11, 0.06, 0.13, 0.26, 0.585, 0, shade(armC, 1.15)));
    if (!sp.black) {
      p.push(box(0.05, 0.03, 0.05, -0.26, 0.345, 0.05, shade(paw, 0.85)));
      p.push(box(0.05, 0.03, 0.05, 0.26, 0.345, 0.05, shade(paw, 0.85)));
    }
  }

  // ---- tail ----
  if (sp.tail === 'stub') {
    const tc = (sp.tailColor ?? fur) as RGB;
    p.push(box(0.09, 0.09, 0.16, 0, 0.46, -0.22, tc));
    p.push(box(0.07, 0.07, 0.10, 0, 0.52, -0.30, shade(tc, 1.1)));
    // light tip; tabby gets dark rings so the tail reads at a glance
    p.push(box(0.06, 0.06, 0.05, 0, 0.50, -0.365, shade(tc, 1.3)));
    if (type === 1) {
      p.push(box(0.095, 0.095, 0.03, 0, 0.46, -0.19, (sp.stripes ?? belly) as RGB));
      p.push(box(0.075, 0.075, 0.03, 0, 0.50, -0.27, (sp.stripes ?? belly) as RGB));
    }
  } else if (sp.tail === 'fluff') {
    if (type === 12) { // red panda: ringed striped tail
      p.push(ico(0.10, 0, 0.46, -0.24, (sp.tailColor ?? fur) as RGB));
      p.push(box(0.12, 0.12, 0.07, 0, 0.48, -0.32, (sp.stripes ?? belly) as RGB));
      p.push(ico(0.09, 0, 0.52, -0.40, (sp.tailColor ?? fur) as RGB));
      p.push(box(0.10, 0.10, 0.06, 0, 0.54, -0.46, (sp.stripes ?? belly) as RGB));
      p.push(ico(0.05, 0, 0.56, -0.51, shade((sp.tailColor ?? fur) as RGB, 1.2)));
    } else {
      p.push(ico(0.10, 0, 0.46, -0.24, (sp.tailColor ?? fur) as RGB));
      p.push(ico(0.06, 0, 0.50, -0.30, shade((sp.tailColor ?? fur) as RGB, 1.15)));
      // extra pompom fluff per species
      if (type === 0) p.push(ico(0.045, 0.03, 0.53, -0.335, shade((sp.tailColor ?? fur) as RGB, 1.25)));
      if (type === 6) p.push(ico(0.05, -0.03, 0.44, -0.325, belly));
    }
  }

  // ---- species markings ----
  // fluffy species get cheek ruffs (bunny / hamster / panda / koala / red panda)
  if (type === 0 || type === 5 || type === 6 || type === 7 || type === 12) {
    p.push(cone(0.05, 0.09, 4, -0.235, 0.70, 0.06, hi, 0, 1.9));
    p.push(cone(0.05, 0.09, 4, 0.235, 0.70, 0.06, hi, 0, -1.9));
  }
  if (type === 1) { // tabby: head stripes + whiskers + tail rings
    p.push(box(0.30, 0.05, 0.05, 0, 0.96, 0.12, sp.stripes as RGB));
    p.push(box(0.05, 0.05, 0.28, 0, 0.98, 0, sp.stripes as RGB));
    p.push(box(0.05, 0.05, 0.20, 0, 0.86, -0.10, sp.stripes as RGB));
    for (const s of [-1, 1]) {
      p.push(box(0.10, 0.015, 0.015, s * 0.20, 0.72, 0.20, [240, 240, 240]));
      p.push(box(0.10, 0.015, 0.015, s * 0.20, 0.68, 0.20, [240, 240, 240]));
    }
  }
  if (type === 2) { // puppy: tongue peeking out + lighter brow spot
    p.push(box(0.05, 0.07, 0.03, 0.03, 0.635, 0.20, [240, 130, 150]));
    p.push(box(0.09, 0.06, 0.03, -0.12, 0.925, 0.17, hi));
  }
  if (type === 3) { // chick: head tuft + blush
    p.push(cone(0.035, 0.10, 4, -0.05, 1.01, 0.02, shade(fur, 1.1), 0, 0.3));
    p.push(cone(0.04, 0.12, 4, 0, 1.02, 0, shade(fur, 1.15)));
    p.push(cone(0.035, 0.10, 4, 0.05, 1.01, 0.02, shade(fur, 1.1), 0, -0.3));
    p.push(box(0.05, 0.04, 0.02, -0.17, 0.72, 0.18, [250, 170, 120]));
    p.push(box(0.05, 0.04, 0.02, 0.17, 0.72, 0.18, [250, 170, 120]));
  }
  if (type === 5 || type === 9) { // hamster / fennec: cheek pouches
    p.push(box(0.06, 0.06, 0.04, -0.18, 0.74, 0.18, hi));
    p.push(box(0.06, 0.06, 0.04, 0.18, 0.74, 0.18, hi));
  }
  if (type === 5) { // hamster: darker saddle patch on the back
    p.push(box(0.30, 0.07, 0.20, 0, 0.60, -0.03, shade(fur, 0.92)));
  }
  if (type === 6) { // panda: black shoulder bands
    p.push(box(0.10, 0.16, 0.12, -0.26, 0.52, 0, black));
    p.push(box(0.10, 0.16, 0.12, 0.26, 0.52, 0, black));
  }
  if (type === 8) { // penguin: orange cheek + brow patches
    p.push(box(0.07, 0.09, 0.03, -0.20, 0.86, 0.13, [250, 190, 90]));
    p.push(box(0.07, 0.09, 0.03, 0.20, 0.86, 0.13, [250, 190, 90]));
    p.push(box(0.10, 0.04, 0.03, -0.11, 0.945, 0.165, belly));
    p.push(box(0.10, 0.04, 0.03, 0.11, 0.945, 0.165, belly));
  }
  if (type === 9) { // fennec: whiskers
    for (const s of [-1, 1]) {
      p.push(box(0.10, 0.015, 0.015, s * 0.20, 0.72, 0.20, [240, 240, 240]));
      p.push(box(0.10, 0.015, 0.015, s * 0.20, 0.68, 0.20, [240, 240, 240]));
    }
  }
  if (type === 10) { // owl: facial disc + tufts + belly speckles
    p.push(box(0.34, 0.26, 0.04, 0, 0.82, 0.18, belly));
    p.push(cone(0.05, 0.12, 4, -0.16, 1.02, 0, earC));
    p.push(cone(0.05, 0.12, 4, 0.16, 1.02, 0, earC));
    p.push(box(0.05, 0.05, 0.03, -0.07, 0.46, 0.17, hi));
    p.push(box(0.05, 0.05, 0.03, 0.06, 0.52, 0.17, hi));
    p.push(box(0.05, 0.05, 0.03, -0.02, 0.38, 0.17, hi));
  }
  if (type === 11) { // frog: throat pouch + back spots
    p.push(box(0.22, 0.08, 0.10, 0, 0.635, 0.13, shade(belly, 1.05)));
    p.push(box(0.07, 0.05, 0.07, -0.10, 0.615, -0.08, shade(fur, 0.85)));
    p.push(box(0.06, 0.05, 0.06, 0.09, 0.60, -0.02, shade(fur, 0.85)));
  }
  if (type === 12) { // red panda: face mask stripes + white ear-tip tufts
    p.push(box(0.06, 0.10, 0.04, -0.16, 0.86, 0.18, (sp.stripes ?? belly) as RGB));
    p.push(box(0.06, 0.10, 0.04, 0.16, 0.86, 0.18, (sp.stripes ?? belly) as RGB));
    p.push(cone(0.04, 0.09, 4, -0.19, 1.13, 0, (sp.stripes ?? belly) as RGB, 0, 0.2));
    p.push(cone(0.04, 0.09, 4, 0.19, 1.13, 0, (sp.stripes ?? belly) as RGB, 0, -0.2));
  }
  if (type === 4) { // piglet: curly tail tip + blush
    p.push(ico(0.05, 0, 0.50, -0.30, (sp.tailColor ?? fur) as RGB));
    p.push(box(0.05, 0.04, 0.02, -0.16, 0.72, 0.19, [250, 150, 160]));
    p.push(box(0.05, 0.04, 0.02, 0.16, 0.72, 0.19, [250, 150, 160]));
  }

  const bodyGeo = merge(p);
  // legs with feet + toes + claws; origin at the hip so rotation.x swings.
  // Birds get dark talons, felines/pandas get white claw nubs.
  const bird = type === 3 || type === 8 || type === 10;
  const footC = (type === 3 || type === 8) ? (sp.beak ?? legsC) as RGB : legsC;
  const clawC: RGB | undefined = bird ? [70, 58, 44]
    : (type === 1 || type === 9 || type === 12) ? [245, 245, 238] : undefined;
  const lg = legGeo(legsC, footC, clawC);
  const rg = legGeo(legsC, footC, clawC);
  return { body: bodyGeo, legL: lg, legR: rg };
}

// ---- per-player avatar palette ---------------------------------------------
// Every nickname maps to a stable armor hue, so each player reads as a
// distinct marine at a glance instead of a clone of the same blue rig. The
// hash is case-insensitive and identical on every peer, so the same name
// wears the same colours everywhere; `hue === undefined` keeps the classic
// blue for rigs that stand in for no one in particular.
export function avatarHue(name: string): number {
  let h = 7;
  for (const ch of name.toUpperCase())
    h = (h * 31 + (ch.codePointAt(0) ?? 0)) % 360;
  return h;
}

function hsl(h: number, s: number, l: number): RGB {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return [f(0), f(8), f(4)];
}

// Roster/scoreboard tint matching the 3D armor: same hue, brighter. Packed
// like the HUD palette (css() reads r from the low byte, so b<<16|g<<8|r).
export function avatarNum(name: string): number {
  const [r, g, b] = hsl(avatarHue(name), 0.55, 0.62);
  return 0xff000000 | (b << 16) | (g << 8) | r;
}

export function buildMarine(hue?: number): CharRig {
  const armor: RGB = hue === undefined ? [46, 96, 176] : hsl(hue, 0.45, 0.42);
  const armorHi: RGB = hue === undefined ? [96, 156, 226] : hsl(hue, 0.55, 0.62);
  const armorLo: RGB = hue === undefined ? [28, 62, 122] : hsl(hue, 0.5, 0.28);
  const pants: RGB = hue === undefined ? [40, 48, 66] : hsl(hue, 0.18, 0.21);
  const pantsHi: RGB = hue === undefined ? [58, 68, 92] : hsl(hue, 0.18, 0.31);
  const skin: RGB = [232, 196, 168];
  const steel: RGB = [120, 128, 140];
  const steelHi: RGB = [168, 176, 188];
  const p: THREE.BufferGeometry[] = [];
  // torso + chest plate + collar + belt + buckle + pouches
  p.push(box(0.40, 0.40, 0.28, 0, 0.52, 0, armor));
  p.push(box(0.26, 0.20, 0.05, 0, 0.56, 0.15, armorHi));
  p.push(box(0.10, 0.10, 0.04, 0, 0.60, 0.18, [240, 240, 244]));   // chest emblem
  p.push(box(0.40, 0.06, 0.28, 0, 0.70, 0, armorLo));              // collar
  p.push(box(0.40, 0.07, 0.28, 0, 0.34, 0, armorLo));              // belt
  p.push(box(0.08, 0.06, 0.04, 0, 0.34, 0.16, steel));             // buckle
  p.push(box(0.10, 0.08, 0.06, -0.14, 0.34, 0.14, armorLo));       // pouch L
  p.push(box(0.10, 0.08, 0.06, 0.14, 0.34, 0.14, armorLo));        // pouch R
  p.push(box(0.05, 0.30, 0.24, -0.21, 0.52, 0, armorLo));          // side shade L
  p.push(box(0.05, 0.30, 0.24, 0.21, 0.52, 0, armorLo));           // side shade R
  // shoulder pads + trim + arms + elbows + gloves
  p.push(box(0.14, 0.12, 0.20, -0.26, 0.68, 0, armorLo));
  p.push(box(0.14, 0.12, 0.20, 0.26, 0.68, 0, armorLo));
  p.push(box(0.15, 0.04, 0.21, -0.26, 0.74, 0, armorHi));
  p.push(box(0.15, 0.04, 0.21, 0.26, 0.74, 0, armorHi));
  p.push(box(0.10, 0.16, 0.12, -0.28, 0.56, 0, armor));
  p.push(box(0.10, 0.16, 0.12, 0.28, 0.56, 0, armor));
  p.push(box(0.09, 0.06, 0.11, -0.28, 0.46, 0, armorLo));          // elbow L
  p.push(box(0.09, 0.06, 0.11, 0.28, 0.46, 0, armorLo));
  p.push(box(0.09, 0.14, 0.11, -0.28, 0.38, 0, armor));
  p.push(box(0.09, 0.14, 0.11, 0.28, 0.38, 0, armor));
  p.push(box(0.08, 0.08, 0.10, -0.28, 0.28, 0.01, skin));          // hands
  p.push(box(0.08, 0.08, 0.10, 0.28, 0.28, 0.01, skin));
  // backpack + tank + antenna
  p.push(box(0.26, 0.24, 0.10, 0, 0.56, -0.18, armorLo));
  p.push(cyl(0.05, 0.05, 0.20, 10, -0.08, 0.58, -0.24, steel));
  p.push(cyl(0.05, 0.05, 0.20, 10, 0.08, 0.58, -0.24, steel));
  // bedroll strapped on top of the pack
  p.push(cyl(0.05, 0.05, 0.30, 8, 0, 0.71, -0.19, [96, 112, 72], 0, Math.PI / 2));
  p.push(box(0.03, 0.11, 0.11, -0.09, 0.71, -0.19, [60, 66, 48]));
  p.push(box(0.03, 0.11, 0.11, 0.09, 0.71, -0.19, [60, 66, 48]));
  // slung rifle diagonally across the pack
  p.push(box(0.05, 0.30, 0.05, -0.07, 0.56, -0.30, [52, 56, 64], 0.7));
  p.push(box(0.04, 0.14, 0.04, -0.20, 0.735, -0.30, [52, 56, 64], 0.7));
  p.push(box(0.03, 0.06, 0.03, 0.03, 0.42, -0.30, [52, 56, 64], 0.7));
  p.push(box(0.02, 0.16, 0.02, 0.10, 0.76, -0.20, steel));         // antenna
  p.push(box(0.03, 0.03, 0.03, 0.10, 0.85, -0.20, [240, 80, 60])); // beacon
  // crossed ammo belts + buckle on the chest plate
  p.push(box(0.045, 0.40, 0.025, -0.02, 0.545, 0.163, armorLo, 0.75));
  p.push(box(0.045, 0.40, 0.025, 0.02, 0.545, 0.163, armorLo, -0.75));
  p.push(box(0.06, 0.05, 0.03, 0, 0.545, 0.175, steel));
  // helmet + visor + glow strip + crest + head lamp
  p.push(box(0.30, 0.26, 0.30, 0, 0.92, 0, armor));
  p.push(box(0.22, 0.10, 0.04, 0, 0.92, 0.16, [24, 40, 52]));
  p.push(box(0.18, 0.03, 0.02, 0, 0.92, 0.18, [98, 194, 255]));    // visor glow
  p.push(box(0.30, 0.06, 0.30, 0, 1.06, 0, armorHi));
  p.push(box(0.06, 0.06, 0.30, 0, 1.08, 0, armorHi));              // crest
  p.push(box(0.04, 0.10, 0.04, -0.16, 0.94, 0, armorLo));         // ear pods
  p.push(box(0.04, 0.10, 0.04, 0.16, 0.94, 0, armorLo));
  p.push(box(0.09, 0.06, 0.03, 0, 1.00, 0.155, [60, 64, 72]));    // lamp housing
  p.push(box(0.055, 0.04, 0.02, 0, 1.00, 0.175, [255, 244, 200]));// lamp lens
  // shoulder-pad rivets
  for (const s of [-1, 1]) {
    p.push(box(0.03, 0.025, 0.03, s * 0.29, 0.765, 0.06, steelHi));
    p.push(box(0.03, 0.025, 0.03, s * 0.23, 0.765, -0.06, steelHi));
  }
  const bodyGeo = merge(p);
  // legs with thigh strap + knee pad + boot + sole
  const mkLeg = (): THREE.BufferGeometry => merge([
    box(0.14, 0.18, 0.16, 0, -0.09, 0, pants),
    box(0.145, 0.03, 0.165, 0, -0.115, 0, pantsHi),
    box(0.12, 0.06, 0.14, 0, -0.20, 0.02, pantsHi),
    box(0.13, 0.07, 0.05, 0, -0.19, 0.085, armorLo),
    box(0.14, 0.10, 0.18, 0, -0.28, 0.02, [30, 34, 44]),
    box(0.12, 0.06, 0.04, 0, -0.30, 0.10, [44, 48, 58]),
    box(0.15, 0.03, 0.19, 0, -0.315, 0.02, [18, 20, 26]),
  ]);
  return makeRig(bodyGeo, mkLeg(), mkLeg(), critterMat());
}

// ---- pickups (single merged mesh each, vertex colors) ----------------------

const PICKUP_GLOW = new Set([12, 13, 14]); // coin / crystal / diamond sparkle

type GeoMat = { geo: THREE.BufferGeometry; mat: THREE.Material };
const pickupGeoCache: Record<number, GeoMat> = {};
const projGeoCache: Record<number, GeoMat> = {};

export function makePickup(type: number): THREE.Mesh {
  const t = Math.max(1, Math.min(14, type | 0));
  let g = pickupGeoCache[t];
  if (!g) g = pickupGeoCache[t] = buildPickupGeo(t);
  const m = new THREE.Mesh(g.geo, g.mat);
  m.visible = false;
  return m;
}

export function makeProjectile(type: number): THREE.Mesh {
  const t = Math.max(0, Math.min(2, type | 0));
  let g = projGeoCache[t];
  if (!g) g = projGeoCache[t] = buildProjectileGeo(t);
  const m = new THREE.Mesh(g.geo, g.mat);
  m.visible = false;
  return m;
}

function buildPickupGeo(type: number): GeoMat {
  const p: THREE.BufferGeometry[] = [];
  const steel: RGB = [120, 128, 140];
  const steelHi: RGB = [168, 176, 188];
  const ink: RGB = [24, 20, 16];
  switch (type) {
    case 1: { // health: white box + red cross + trim rails + gloss
      p.push(box(0.20, 0.20, 0.14, 0, 0.12, 0, [238, 238, 232]));
      p.push(box(0.21, 0.03, 0.15, 0, 0.215, 0, [206, 206, 200]));
      p.push(box(0.21, 0.03, 0.15, 0, 0.025, 0, [206, 206, 200]));
      p.push(box(0.13, 0.045, 0.03, 0, 0.12, 0.08, [212, 60, 48]));
      p.push(box(0.045, 0.13, 0.03, 0, 0.12, 0.08, [212, 60, 48]));
      p.push(box(0.03, 0.03, 0.02, -0.06, 0.185, 0.075, [255, 255, 255]));
      break;
    }
    case 2: { // armor: steel plate + cyan chevron + rivets + back strap
      p.push(box(0.20, 0.22, 0.10, 0, 0.13, 0, steel));
      p.push(box(0.20, 0.03, 0.11, 0, 0.235, 0, steelHi));
      p.push(box(0.09, 0.028, 0.035, -0.032, 0.155, 0.062, [64, 192, 224], -0.7));
      p.push(box(0.09, 0.028, 0.035, 0.032, 0.155, 0.062, [64, 192, 224], 0.7));
      for (const [rx, ry] of [[-0.08, 0.205], [0.08, 0.205], [-0.08, 0.055], [0.08, 0.055]])
        p.push(box(0.022, 0.022, 0.02, rx, ry, 0.055, steelHi));
      p.push(box(0.05, 0.24, 0.03, 0, 0.13, -0.06, [70, 76, 88]));
      break;
    }
    case 3: // ammo: olive crate + brass band + planks + corner caps + stencil
    case 7: // rocket ammo crate
    case 8: // plasma ammo crate
    case 9: { // BFG ammo crate
      const base: RGB = type === 3 ? [102, 116, 50]
        : type === 7 ? [120, 60, 50]
        : type === 8 ? [40, 70, 130] : [40, 90, 50];
      const dark = shade(base, 0.8) as RGB;
      p.push(box(0.22, 0.16, 0.16, 0, 0.10, 0, base));
      p.push(box(0.225, 0.012, 0.165, 0, 0.16, 0, dark));
      p.push(box(0.225, 0.012, 0.165, 0, 0.04, 0, dark));
      for (const cx of [-0.105, 0.105])
        for (const cz of [-0.075, 0.075])
          p.push(box(0.02, 0.17, 0.02, cx, 0.10, cz, dark));
      if (type === 3) p.push(box(0.225, 0.04, 0.165, 0, 0.12, 0, [207, 147, 52]));
      else {
        const band: RGB = type === 7 ? [238, 238, 232]
          : type === 8 ? [98, 194, 255] : [100, 223, 110];
        p.push(box(0.225, 0.04, 0.045, 0, 0.13, 0, band));
      }
      p.push(box(0.06, 0.025, 0.012, -0.04, 0.06, 0.083, [226, 226, 214]));
      break;
    }
    case 4: { // rocket launcher pickup: mini tube + warhead + grip + sight
      p.push(box(0.10, 0.10, 0.30, 0, 0.12, 0, [70, 78, 60]));
      p.push(cyl(0.055, 0.055, 0.03, 10, 0, 0.12, 0.15, [50, 56, 44], Math.PI / 2));
      p.push(cyl(0.05, 0.05, 0.10, 8, 0, 0.12, 0.18, [212, 60, 48], Math.PI / 2));
      p.push(box(0.04, 0.09, 0.05, 0, 0.045, 0.02, [40, 36, 30], 0.3));
      p.push(box(0.03, 0.03, 0.08, 0.06, 0.14, -0.04, steel));
      p.push(box(0.02, 0.05, 0.02, 0, 0.185, -0.10, steelHi));
      break;
    }
    case 5: { // plasma gun pickup: body + emitter + side fins + grip
      p.push(box(0.10, 0.12, 0.26, 0, 0.12, 0, [46, 84, 152]));
      p.push(box(0.06, 0.06, 0.08, 0, 0.14, 0.14, [98, 194, 255]));
      p.push(box(0.012, 0.08, 0.10, 0.056, 0.13, -0.04, [120, 180, 240]));
      p.push(box(0.012, 0.08, 0.10, -0.056, 0.13, -0.04, [120, 180, 240]));
      p.push(box(0.05, 0.05, 0.04, 0, 0.05, 0.08, [40, 44, 52]));
      break;
    }
    case 6: { // BFG pickup: housing + caged core + grip + top rail
      p.push(box(0.14, 0.14, 0.24, 0, 0.13, 0, [58, 84, 40]));
      p.push(box(0.08, 0.08, 0.08, 0, 0.16, 0.12, [100, 223, 110]));
      p.push(box(0.012, 0.10, 0.012, -0.05, 0.16, 0.16, [40, 60, 30]));
      p.push(box(0.012, 0.10, 0.012, 0.05, 0.16, 0.16, [40, 60, 30]));
      p.push(box(0.11, 0.012, 0.012, 0, 0.21, 0.16, [40, 60, 30]));
      p.push(box(0.11, 0.012, 0.012, 0, 0.11, 0.16, [40, 60, 30]));
      p.push(box(0.04, 0.06, 0.05, 0, 0.045, -0.02, [40, 36, 30], 0.3));
      p.push(box(0.10, 0.02, 0.02, 0, 0.205, -0.06, steel));
      break;
    }
    case 10: { // shells: two red hulls, brass bases, crimps + rims
      p.push(cyl(0.04, 0.04, 0.16, 10, -0.05, 0.10, 0, [212, 60, 48]));
      p.push(cyl(0.04, 0.04, 0.16, 10, 0.05, 0.10, 0, [212, 60, 48]));
      p.push(cyl(0.045, 0.045, 0.05, 10, -0.05, 0.03, 0, [207, 147, 52]));
      p.push(cyl(0.045, 0.045, 0.05, 10, 0.05, 0.03, 0, [207, 147, 52]));
      p.push(cyl(0.041, 0.034, 0.02, 10, -0.05, 0.185, 0, [180, 50, 40]));
      p.push(cyl(0.041, 0.034, 0.02, 10, 0.05, 0.185, 0, [180, 50, 40]));
      p.push(cyl(0.047, 0.047, 0.012, 10, -0.05, 0.056, 0, [230, 170, 70]));
      p.push(cyl(0.047, 0.047, 0.012, 10, 0.05, 0.056, 0, [230, 170, 70]));
      break;
    }
    case 11: { // belts: brass link strip + end links + rounds on top
      p.push(box(0.24, 0.06, 0.10, 0, 0.08, 0, [207, 147, 52]));
      p.push(box(0.06, 0.06, 0.10, -0.08, 0.08, 0, ink));
      p.push(box(0.06, 0.06, 0.10, 0.08, 0.08, 0, ink));
      for (let i = -1; i <= 1; i++) {
        p.push(box(0.03, 0.035, 0.075, i * 0.045, 0.115, 0, [230, 170, 70]));
        p.push(box(0.012, 0.025, 0.05, i * 0.045 + 0.017, 0.115, 0, ink));
      }
      break;
    }
    case 12: { // coin: disc + face field + embossed star + milled rim
      p.push(cyl(0.11, 0.11, 0.04, 18, 0, 0.14, 0, [245, 198, 60], Math.PI / 2));
      p.push(cyl(0.082, 0.082, 0.046, 16, 0, 0.14, 0, [255, 232, 130], Math.PI / 2));
      const star: RGB = [184, 120, 24];
      for (const zz of [0.026, -0.026]) {
        p.push(box(0.075, 0.016, 0.008, 0, 0.14, zz, star));
        p.push(box(0.016, 0.075, 0.008, 0, 0.14, zz, star));
        p.push(box(0.055, 0.014, 0.008, 0, 0.14, zz, star, Math.PI / 4));
        p.push(box(0.055, 0.014, 0.008, 0, 0.14, zz, star, -Math.PI / 4));
      }
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        p.push(box(0.024, 0.014, 0.046,
          Math.cos(a) * 0.104, 0.14 + Math.sin(a) * 0.104, 0, [200, 150, 40], a));
      }
      break;
    }
    case 13: { // crystal: bipyramid + glow core + girdle ring
      p.push(cone(0.09, 0.16, 6, 0, 0.17, 0, [255, 108, 208]));
      p.push(cone(0.09, 0.10, 6, 0, 0.06, 0, [224, 84, 184], Math.PI));
      p.push(octa(0.045, 0, 0.15, 0, [255, 190, 235]));
      p.push(cyl(0.095, 0.095, 0.015, 6, 0, 0.10, 0, [255, 160, 224]));
      break;
    }
    default: { // diamond: brilliant cut (crown + pavilion + table + girdle)
      p.push(cyl(0.055, 0.11, 0.05, 8, 0, 0.185, 0, [140, 224, 255]));
      p.push(cone(0.11, 0.13, 8, 0, 0.095, 0, [95, 214, 255], Math.PI));
      p.push(box(0.075, 0.012, 0.075, 0, 0.215, 0, [210, 245, 255]));
      p.push(cyl(0.112, 0.112, 0.012, 8, 0, 0.16, 0, [230, 250, 255]));
      break;
    }
  }
  const mat = PICKUP_GLOW.has(type)
    ? new THREE.MeshBasicMaterial({ vertexColors: true })
    : new THREE.MeshStandardMaterial({
        vertexColors: true, flatShading: true, roughness: 0.8, metalness: 0.1 });
  return { geo: merge(p), mat };
}

// ---- projectiles (bright unlit meshes so bloom picks them up) --------------

function buildProjectileGeo(type: number): GeoMat {
  const p: THREE.BufferGeometry[] = [];
  if (type === 0) { // rocket: steel body + stripe + red nose + cross fins + exhaust
    p.push(cyl(0.05, 0.05, 0.22, 10, 0, 0, 0, [196, 204, 214], Math.PI / 2));
    p.push(cyl(0.052, 0.052, 0.035, 10, 0, 0, 0.04, [212, 60, 48], Math.PI / 2));
    p.push(cone(0.05, 0.10, 10, 0, 0, 0.16, [212, 60, 48], Math.PI / 2));
    p.push(box(0.12, 0.02, 0.06, 0, 0, -0.09, [120, 128, 140]));
    p.push(box(0.02, 0.10, 0.06, 0, 0, -0.09, [120, 128, 140]));
    // exhaust glow (unlit material -> bloom picks it up)
    p.push(cone(0.035, 0.09, 8, 0, 0, -0.155, [255, 200, 90], -Math.PI / 2));
    p.push(cone(0.02, 0.05, 8, 0, 0, -0.135, [255, 250, 220], -Math.PI / 2));
  } else if (type === 1) { // plasma bolt: core + halo + orbit ring
    p.push(ico(0.07, 0, 0, 0, [98, 194, 255]));
    p.push(ico(0.04, 0, 0, 0, [203, 242, 255]));
    const ring = new THREE.TorusGeometry(0.095, 0.012, 6, 18);
    p.push(paint(ring, [140, 220, 255]));
  } else { // fireball: core + four flame licks
    p.push(ico(0.08, 0, 0, 0, [255, 120, 40]));
    p.push(ico(0.045, 0, 0, 0, [255, 224, 102]));
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      p.push(cone(0.025, 0.07, 4,
        Math.cos(a) * 0.075, Math.sin(a) * 0.075, 0, [255, 170, 60], 0, a - Math.PI / 2));
    }
  }
  return { geo: merge(p), mat: new THREE.MeshBasicMaterial({ vertexColors: true }) };
}

// ---- first-person weapon viewmodels ----------------------------------------

export interface WeaponModel {
  group: THREE.Group;      // lit body (standard material)
  glow: THREE.Mesh | null;      // unlit emissive-looking parts
  glowMat: THREE.MeshBasicMaterial | null;
  flash: THREE.Mesh;       // muzzle flash burst (hidden until firing)
  flashAt: THREE.Vector3;  // local muzzle position
  // animated action parts (null when the weapon has none):
  slide: THREE.Mesh | null;   // pistol slide — racks back on the shot
  pump: THREE.Mesh | null;    // shotgun forend — pumps after the shot
  spin: THREE.Mesh | null;    // chaingun barrel cluster — spins while firing
}

const weaponMat = () => new THREE.MeshStandardMaterial({
  vertexColors: true, flatShading: true, roughness: 0.55, metalness: 0.35,
});
const glowMat = () => new THREE.MeshBasicMaterial({ vertexColors: true });

interface WParts { body: THREE.BufferGeometry[]; glow: THREE.BufferGeometry[];
  flashAt: [number, number, number];
  slide?: THREE.BufferGeometry[]; pump?: THREE.BufferGeometry[];
  spin?: THREE.BufferGeometry[]; }

function wpnFist(): WParts {
  const glove: RGB = [58, 72, 44], gloveHi: RGB = [96, 116, 68];
  const sleeve: RGB = [46, 87, 48];
  const plate: RGB = [96, 104, 80];
  const body: THREE.BufferGeometry[] = [
    box(0.16, 0.14, 0.20, 0, -0.02, 0.10, sleeve, 0, -0.5),
    box(0.15, 0.13, 0.16, 0, 0.02, -0.06, glove),
    box(0.05, 0.05, 0.10, -0.06, 0.06, -0.12, gloveHi),
    box(0.05, 0.05, 0.10, 0.00, 0.07, -0.12, gloveHi),
    box(0.05, 0.05, 0.10, 0.06, 0.06, -0.12, gloveHi),
    box(0.05, 0.06, 0.09, -0.09, 0.00, -0.04, glove, 0, 0.4),
    // armor plate on the back of the hand + knuckle studs + wrist guard
    box(0.13, 0.04, 0.10, 0, 0.10, -0.04, plate),
    box(0.045, 0.03, 0.05, -0.05, 0.085, -0.115, gloveHi),
    box(0.045, 0.03, 0.05, 0, 0.09, -0.115, gloveHi),
    box(0.045, 0.03, 0.05, 0.05, 0.085, -0.115, gloveHi),
    box(0.11, 0.05, 0.03, 0, -0.02, 0.03, plate),
  ];
  const glow: THREE.BufferGeometry[] = [
    box(0.05, 0.05, 0.03, 0, 0.02, -0.14, [100, 223, 110]),
    box(0.02, 0.02, 0.012, 0, 0.10, -0.095, [160, 255, 170]), // rune on the plate
  ];
  // both forearms reach in from the bottom corners to the gauntlet
  playerArm(body, glow, 0.30, -0.44, 0.34, 0.05, -0.02, 0.02);
  playerArm(body, glow, -0.30, -0.44, 0.34, -0.05, -0.02, 0.02);
  return { body, glow, flashAt: [0, 0.02, -0.18] };
}

function wpnPistol(): WParts {
  const steel: RGB = [85, 92, 105], steelHi: RGB = [152, 162, 178];
  const wood: RGB = [116, 73, 35];
  // frame + grip stay put; the slide (barrel + sights + serrations) racks back
  const body: THREE.BufferGeometry[] = [
    box(0.06, 0.05, 0.14, 0, -0.01, -0.06, steel),
    box(0.05, 0.14, 0.06, 0, -0.10, 0.02, wood, 0.35),
    // trigger guard loop + trigger + grip panel lines
    box(0.018, 0.014, 0.075, 0, -0.055, -0.015, steel),
    box(0.018, 0.045, 0.014, 0, -0.033, -0.05, steel),
    box(0.014, 0.03, 0.014, 0, -0.036, -0.018, steelHi),
    box(0.052, 0.012, 0.012, 0, -0.075, 0.048, shade(wood, 0.72), 0.35),
    box(0.052, 0.012, 0.012, 0, -0.105, 0.036, shade(wood, 0.72), 0.35),
  ];
  const slide: THREE.BufferGeometry[] = [
    box(0.06, 0.06, 0.26, 0, 0.05, -0.16, steel),
    box(0.05, 0.03, 0.06, 0, 0.10, -0.26, steelHi),     // front sight
    box(0.05, 0.03, 0.03, 0, 0.09, -0.05, steelHi),     // rear sight
    box(0.066, 0.024, 0.018, 0, 0.05, -0.03, steelHi),  // serration ribs
    box(0.066, 0.024, 0.018, 0, 0.05, -0.06, steelHi),
    box(0.066, 0.024, 0.018, 0, 0.05, -0.09, steelHi),
    box(0.062, 0.028, 0.05, 0, 0.064, -0.14, [46, 50, 58]), // ejection port
    box(0.03, 0.03, 0.02, 0, 0.05, -0.295, [40, 44, 52]),  // muzzle crown
  ];
  const glow: THREE.BufferGeometry[] = [];
  // right hand on the grip, left hand cradling it
  playerArm(body, glow, 0.30, -0.44, 0.34, 0.02, -0.10, 0.04);
  playerArm(body, glow, -0.30, -0.44, 0.34, -0.05, -0.10, 0.02);
  return { body, glow, slide, flashAt: [0, 0.05, -0.32] };
}

function wpnShotgun(): WParts {
  const steel: RGB = [70, 76, 88], wood: RGB = [116, 73, 35];
  const body: THREE.BufferGeometry[] = [
    cyl(0.028, 0.028, 0.34, 12, -0.032, 0.06, -0.18, steel, Math.PI / 2),
    cyl(0.028, 0.028, 0.34, 12, 0.032, 0.06, -0.18, steel, Math.PI / 2),
    box(0.09, 0.07, 0.12, 0, 0.00, -0.02, steel),
    box(0.05, 0.12, 0.16, 0, -0.08, 0.06, wood, 0.4),
    // tube magazine under the barrel + muzzle cap
    cyl(0.016, 0.016, 0.24, 8, 0, 0.025, -0.16, steel, Math.PI / 2),
    cyl(0.02, 0.02, 0.02, 8, 0, 0.025, -0.285, [152, 162, 178], Math.PI / 2),
    // receiver ejection port + brass shell loops on the stock
    box(0.014, 0.035, 0.05, 0.048, 0.005, -0.02, [40, 44, 52]),
    cyl(0.012, 0.012, 0.03, 6, 0.033, -0.055, 0.045, [207, 147, 52]),
    cyl(0.012, 0.012, 0.03, 6, -0.033, -0.055, 0.045, [207, 147, 52]),
  ];
  // wooden forend slides back and forth on the shot (pump action)
  const pump: THREE.BufferGeometry[] = [
    box(0.07, 0.05, 0.12, 0, 0.01, -0.14, wood),
    box(0.076, 0.02, 0.02, 0, 0.01, -0.10, shade(wood, 0.8)),
    // action bars reaching back to the receiver (travel with the pump)
    box(0.012, 0.012, 0.12, 0.032, 0.005, -0.10, [152, 162, 178]),
    box(0.012, 0.012, 0.12, -0.032, 0.005, -0.10, [152, 162, 178]),
    // grip checkering streak
    box(0.072, 0.012, 0.012, 0, -0.005, -0.165, shade(wood, 0.75)),
  ];
  const glow: THREE.BufferGeometry[] = [
    box(0.015, 0.015, 0.015, 0, 0.10, -0.30, [244, 207, 104]),
  ];
  // left hand pumps, right hand on the stock wrist
  playerArm(body, glow, -0.30, -0.44, 0.34, 0.0, 0.01, -0.14);
  playerArm(body, glow, 0.30, -0.44, 0.34, 0.0, -0.08, 0.06);
  return { body, glow, pump, flashAt: [0, 0.06, -0.36] };
}

function wpnChaingun(): WParts {
  const steel: RGB = [60, 65, 75], steelHi: RGB = [115, 124, 139];
  const body: THREE.BufferGeometry[] = [
    box(0.12, 0.10, 0.16, 0, -0.02, 0.02, steel),
    box(0.06, 0.06, 0.10, 0, -0.10, 0.06, steelHi, 0.3),
    // motor housing on top + feed cover
    box(0.07, 0.05, 0.07, 0, 0.055, 0.04, steelHi),
    box(0.03, 0.03, 0.03, 0.05, 0.06, 0.06, [207, 147, 52]),
    // barrel support plate + clamp lugs around the cluster axis (y 0.04)
    cyl(0.09, 0.09, 0.015, 12, 0, 0.04, -0.065, steelHi, Math.PI / 2),
    box(0.03, 0.035, 0.03, 0, 0.125, -0.065, steel),
    box(0.03, 0.035, 0.03, 0, -0.045, -0.065, steel),
    box(0.035, 0.03, 0.03, 0.105, 0.04, -0.065, steel),
    box(0.035, 0.03, 0.03, -0.105, 0.04, -0.065, steel),
    // ammo belt stub feeding the right side of the receiver
    box(0.022, 0.022, 0.03, 0.072, -0.02, 0.05, [207, 147, 52]),
    box(0.022, 0.022, 0.03, 0.088, -0.048, 0.035, [207, 147, 52]),
    box(0.022, 0.022, 0.03, 0.098, -0.076, 0.02, [207, 147, 52]),
  ];
  // six-barrel cluster + muzzle ring, built around the bore axis (origin at
  // the cluster centre) so the mesh can spin; the mesh sits at y = 0.04
  const spin: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    spin.push(cyl(0.02, 0.02, 0.30, 10, Math.cos(a) * 0.045, Math.sin(a) * 0.045,
      -0.16, steelHi, Math.PI / 2));
  }
  spin.push(cyl(0.05, 0.05, 0.04, 14, 0, 0, -0.30, steel, Math.PI / 2));
  const glow: THREE.BufferGeometry[] = [
    box(0.03, 0.02, 0.02, 0.05, -0.02, 0.06, [255, 120, 60]),
  ];
  // both hands on the spade grips
  playerArm(body, glow, 0.30, -0.44, 0.34, 0.05, -0.10, 0.06);
  playerArm(body, glow, -0.30, -0.44, 0.34, -0.05, -0.10, 0.06);
  return { body, glow, spin, flashAt: [0, 0.04, -0.34] };
}

function wpnRocket(): WParts {
  const olive: RGB = [102, 116, 50], steel: RGB = [85, 92, 105];
  const body: THREE.BufferGeometry[] = [
    cyl(0.06, 0.06, 0.34, 14, 0, 0.04, -0.14, olive, Math.PI / 2),
    cyl(0.07, 0.07, 0.04, 14, 0, 0.04, -0.30, steel, Math.PI / 2),
    box(0.05, 0.12, 0.06, 0, -0.08, 0.02, [40, 36, 30], 0.3),
    box(0.04, 0.04, 0.10, 0.07, 0.06, -0.10, steel),
    // scope + mount + shoulder rest + exhaust vents + front sight
    box(0.045, 0.04, 0.11, 0, 0.135, -0.12, [50, 54, 62]),
    box(0.04, 0.04, 0.06, 0, 0.105, -0.12, steel),
    box(0.06, 0.06, 0.05, 0, 0.04, 0.055, [60, 64, 50]),
    box(0.012, 0.03, 0.02, 0.062, 0.055, -0.06, [30, 32, 28]),
    box(0.012, 0.03, 0.02, -0.062, 0.055, -0.06, [30, 32, 28]),
    box(0.012, 0.03, 0.02, 0.062, 0.055, -0.10, [30, 32, 28]),
    box(0.012, 0.03, 0.02, -0.062, 0.055, -0.10, [30, 32, 28]),
    box(0.02, 0.04, 0.02, 0, 0.115, -0.27, [152, 162, 178]),
  ];
  const glow: THREE.BufferGeometry[] = [
    cone(0.04, 0.08, 8, 0, 0.04, -0.34, [212, 60, 48], -Math.PI / 2),
    box(0.03, 0.03, 0.012, 0, 0.135, -0.178, [120, 255, 150]), // scope lens
  ];
  // left foregrip, right trigger grip
  playerArm(body, glow, -0.30, -0.44, 0.34, 0.0, -0.08, -0.10);
  playerArm(body, glow, 0.30, -0.44, 0.34, 0.0, -0.08, 0.02);
  return { body, glow, flashAt: [0, 0.04, -0.40] };
}

function wpnPlasma(): WParts {
  const steel: RGB = [60, 65, 75], fin: RGB = [90, 98, 112];
  const body: THREE.BufferGeometry[] = [
    box(0.10, 0.10, 0.26, 0, 0.02, -0.10, steel),
    box(0.05, 0.12, 0.06, 0, -0.08, 0.02, steel, 0.3),
    box(0.06, 0.06, 0.08, 0, 0.06, -0.24, [46, 84, 152]),
    // heat-sink fins along both flanks + top rail + rear cell housing
    box(0.014, 0.075, 0.016, 0.058, 0.02, -0.14, fin),
    box(0.014, 0.075, 0.016, 0.058, 0.02, -0.105, fin),
    box(0.014, 0.075, 0.016, 0.058, 0.02, -0.07, fin),
    box(0.014, 0.075, 0.016, 0.058, 0.02, -0.035, fin),
    box(0.014, 0.075, 0.016, -0.058, 0.02, -0.14, fin),
    box(0.014, 0.075, 0.016, -0.058, 0.02, -0.105, fin),
    box(0.014, 0.075, 0.016, -0.058, 0.02, -0.07, fin),
    box(0.014, 0.075, 0.016, -0.058, 0.02, -0.035, fin),
    box(0.03, 0.02, 0.14, 0, 0.082, -0.10, fin),
    box(0.07, 0.07, 0.05, 0, 0.02, 0.05, [46, 52, 62]),
  ];
  const glow: THREE.BufferGeometry[] = [
    cyl(0.035, 0.035, 0.16, 12, 0, 0.06, -0.16, [98, 194, 255], Math.PI / 2),
    box(0.02, 0.02, 0.06, 0.05, 0.02, -0.10, [98, 194, 255]),
    box(0.02, 0.02, 0.06, -0.05, 0.02, -0.10, [98, 194, 255]),
    // coil emitter nodes around the barrel + cell window
    box(0.018, 0.018, 0.02, 0.05, 0.06, -0.115, [140, 220, 255]),
    box(0.018, 0.018, 0.02, -0.05, 0.06, -0.115, [140, 220, 255]),
    box(0.018, 0.018, 0.02, 0, 0.11, -0.115, [140, 220, 255]),
    box(0.018, 0.018, 0.02, 0, 0.01, -0.115, [140, 220, 255]),
    box(0.018, 0.018, 0.02, 0.05, 0.06, -0.165, [140, 220, 255]),
    box(0.018, 0.018, 0.02, -0.05, 0.06, -0.165, [140, 220, 255]),
    box(0.012, 0.04, 0.03, 0.036, 0.02, 0.05, [160, 230, 255]),
  ];
  playerArm(body, glow, -0.30, -0.44, 0.34, 0.0, -0.06, -0.10);
  playerArm(body, glow, 0.30, -0.44, 0.34, 0.0, -0.08, 0.02);
  return { body, glow, flashAt: [0, 0.06, -0.30] };
}

function wpnBfg(): WParts {
  const steel: RGB = [60, 65, 75], olive: RGB = [82, 95, 45];
  const body: THREE.BufferGeometry[] = [
    box(0.16, 0.14, 0.24, 0, 0.02, -0.10, olive),
    box(0.06, 0.14, 0.08, 0, -0.08, 0.04, [40, 36, 30], 0.3),
    box(0.05, 0.05, 0.16, -0.10, 0.04, -0.12, steel),
    box(0.05, 0.05, 0.16, 0.10, 0.04, -0.12, steel),
    // core cage around the glow disc + top conduits + carry handle
    box(0.015, 0.145, 0.015, -0.075, 0.04, -0.24, [152, 162, 178]),
    box(0.015, 0.145, 0.015, 0.075, 0.04, -0.24, [152, 162, 178]),
    box(0.165, 0.015, 0.015, 0, 0.105, -0.24, [152, 162, 178]),
    box(0.165, 0.015, 0.015, 0, -0.025, -0.24, [152, 162, 178]),
    cyl(0.012, 0.012, 0.18, 6, 0.045, 0.095, -0.10, [50, 54, 62], Math.PI / 2),
    cyl(0.012, 0.012, 0.18, 6, -0.045, 0.095, -0.10, [50, 54, 62], Math.PI / 2),
    box(0.03, 0.03, 0.10, 0, 0.125, -0.08, [50, 54, 62]),
    box(0.02, 0.03, 0.02, 0, 0.10, -0.12, [50, 54, 62]),
    box(0.02, 0.03, 0.02, 0, 0.10, -0.04, [50, 54, 62]),
    // warning stripes + rear heat vents
    box(0.012, 0.04, 0.05, 0.082, 0.02, -0.04, [240, 200, 60]),
    box(0.012, 0.04, 0.05, -0.082, 0.02, -0.04, [240, 200, 60]),
    box(0.012, 0.04, 0.02, 0.082, 0.02, -0.075, [24, 20, 16]),
    box(0.012, 0.04, 0.02, -0.082, 0.02, -0.075, [24, 20, 16]),
    box(0.10, 0.015, 0.02, 0, 0.06, 0.025, [30, 32, 28]),
    box(0.10, 0.015, 0.02, 0, 0.03, 0.025, [30, 32, 28]),
  ];
  const glow: THREE.BufferGeometry[] = [
    cyl(0.06, 0.06, 0.06, 16, 0, 0.04, -0.24, [100, 223, 110], Math.PI / 2),
    box(0.03, 0.03, 0.03, 0, 0.10, -0.20, [192, 255, 182]),
  ];
  playerArm(body, glow, -0.30, -0.44, 0.34, 0.0, -0.06, -0.10);
  playerArm(body, glow, 0.30, -0.44, 0.34, 0.0, -0.08, 0.04);
  return { body, glow, flashAt: [0, 0.04, -0.30] };
}

const WPN_BUILDERS = [wpnFist, wpnPistol, wpnShotgun, wpnChaingun,
  wpnRocket, wpnPlasma, wpnBfg];

const weaponCache: WeaponModel[] = [];

export function buildWeapon(w: number): WeaponModel {
  const i = Math.max(0, Math.min(6, w | 0));
  if (weaponCache[i]) return weaponCache[i];
  const parts = WPN_BUILDERS[i]();
  const group = new THREE.Group();
  group.add(new THREE.Mesh(merge(parts.body), weaponMat()));
  const gMat = parts.glow.length ? glowMat() : null;
  const glow = gMat ? new THREE.Mesh(merge(parts.glow), gMat) : null;
  if (glow) group.add(glow);
  // animated action parts ride on the group at their baked positions
  const slide = parts.slide ? new THREE.Mesh(merge(parts.slide), weaponMat()) : null;
  if (slide) group.add(slide);
  const pump = parts.pump ? new THREE.Mesh(merge(parts.pump), weaponMat()) : null;
  if (pump) group.add(pump);
  const spin = parts.spin ? new THREE.Mesh(merge(parts.spin), weaponMat()) : null;
  if (spin) { spin.position.set(0, 0.04, 0); group.add(spin); }
  // muzzle flash: additive star burst, hidden until the weapon fires
  const f = parts.flashAt;
  const flashGeo = merge([
    cone(0.07, 0.20, 4, f[0], f[1], f[2], [255, 224, 102], -Math.PI / 2),
    cone(0.045, 0.14, 4, f[0], f[1], f[2] - 0.05, [255, 255, 240], -Math.PI / 2),
    box(0.16, 0.03, 0.03, f[0], f[1], f[2], [255, 190, 80]),
    box(0.03, 0.16, 0.03, f[0], f[1], f[2], [255, 190, 80]),
  ]);
  const flash = new THREE.Mesh(flashGeo, new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, opacity: 0.95,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  flash.visible = false;
  group.add(flash);
  const model: WeaponModel = {
    group, glow, glowMat: gMat, flash, slide, pump, spin,
    flashAt: new THREE.Vector3(f[0], f[1], f[2]),
  };
  weaponCache[i] = model;
  return model;
}

// Collectible glow pulse: crystal + diamond breathe (their unlit materials
// are shared per type, so every instance pulses together — same treat).
export function pulsePickupGlow(time: number) {
  const k = 1 + 0.18 * Math.sin(time * 4.2);
  for (const t of [13, 14]) {
    const g = pickupGeoCache[t];
    if (g && g.mat instanceof THREE.MeshBasicMaterial) g.mat.color.setScalar(k);
  }
}

// Debug/test hook: mesh + triangle counts per viewmodel (smoke test guards
// that the 3D weapons stay detailed enough).
export function weaponModelStats(w: number): { meshes: number; tris: number } {
  const m = buildWeapon(w);
  let meshes = 0, tris = 0;
  m.group.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      meshes++;
      const g = (o as THREE.Mesh).geometry;
      tris += (g.index ? g.index.count : g.getAttribute('position').count) / 3;
    }
  });
  return { meshes, tris: Math.round(tris) };
}