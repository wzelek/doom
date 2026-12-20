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

// Leg with foot + two toes (origin at the hip so it swings).
function legGeo(c: RGB, foot: RGB): THREE.BufferGeometry {
  return merge([
    box(0.13, 0.22, 0.16, 0, -0.11, 0, c),
    box(0.15, 0.07, 0.20, 0, -0.24, 0.03, foot),
    box(0.05, 0.05, 0.06, -0.045, -0.26, 0.13, foot),
    box(0.05, 0.05, 0.06, 0.045, -0.26, 0.13, foot),
  ]);
}

// Player forearm + gloved hand reaching from a shoulder anchor to a grip,
// with a cuff and three finger knobs wrapping it. Used by the viewmodels so
// the first-person body (arms/hands) is visible holding each weapon.
function playerArm(p: THREE.BufferGeometry[], glow: THREE.BufferGeometry[],
                   sx: number, sy: number, sz: number,
                   hx: number, hy: number, hz: number) {
  const sleeve: RGB = [46, 87, 48];
  const sleeveHi: RGB = [119, 178, 87];
  const glove: RGB = [88, 73, 47];
  const gloveHi: RGB = [123, 103, 65];
  // elbow midway, slightly out and down for a natural bend
  const ex = (sx + hx) / 2 + (sx > 0 ? 0.05 : -0.05);
  const ey = (sy + hy) / 2 - 0.06;
  const ez = (sz + hz) / 2 + 0.04;
  limbBox(p, sx, sy, sz, ex, ey, ez, 0.11, sleeve);
  limbBox(p, ex, ey, ez, hx, hy, hz, 0.09, sleeve);
  // lit edge stripe along the forearm
  limbBox(p, ex + 0.03, ey + 0.03, ez, hx + 0.03, hy + 0.03, hz, 0.03, sleeveHi);
  // cuff ring at the wrist
  p.push(box(0.10, 0.05, 0.10, hx, hy + 0.02, hz, [30, 58, 32]));
  // gloved palm + fingers wrapping the grip
  p.push(box(0.09, 0.09, 0.09, hx, hy, hz, glove));
  for (let i = -1; i <= 1; i++)
    p.push(box(0.03, 0.05, 0.03, hx + i * 0.03, hy - 0.05, hz + 0.04, gloveHi));
  p.push(box(0.03, 0.06, 0.03, hx + (sx > 0 ? -0.05 : 0.05), hy, hz + 0.02, glove)); // thumb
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
  const p: THREE.BufferGeometry[] = [];

  // ---- torso: main + belly + back + chest highlight + side shading ----
  p.push(box(0.42, 0.36, 0.32, 0, 0.44, 0, fur));
  p.push(box(0.26, 0.20, 0.05, 0, 0.42, 0.17, belly));
  p.push(box(0.30, 0.24, 0.05, 0, 0.46, -0.17, lo));          // back
  p.push(box(0.16, 0.10, 0.04, 0, 0.56, 0.17, hi));           // chest gloss
  p.push(box(0.05, 0.26, 0.26, -0.22, 0.44, 0, lo));          // side shade L
  p.push(box(0.05, 0.26, 0.26, 0.22, 0.44, 0, lo));           // side shade R
  p.push(box(0.40, 0.06, 0.30, 0, 0.30, 0, lo));              // under-belly

  // ---- head: main + muzzle base + cheeks + brow ----
  p.push(box(0.46, 0.36, 0.36, 0, 0.80, 0, fur));
  p.push(box(0.30, 0.16, 0.06, 0, 0.70, 0.19, belly));        // muzzle base
  p.push(box(0.08, 0.08, 0.05, -0.20, 0.72, 0.17, hi));       // cheek L
  p.push(box(0.08, 0.08, 0.05, 0.20, 0.72, 0.17, hi));        // cheek R
  p.push(box(0.44, 0.06, 0.30, 0, 0.97, 0, hi));              // brow / crown

  // ---- eyes: layered sclera/pupil/catchlight ----
  const frog = type === 11;
  if (frog) {
    // eyes perched on top of the head
    p.push(box(0.14, 0.12, 0.14, -0.14, 1.00, 0.06, fur));
    p.push(box(0.14, 0.12, 0.14, 0.14, 1.00, 0.06, fur));
    eye(p, -0.14, 1.02, 0.13, [250, 250, 240], dark);
    eye(p, 0.14, 1.02, 0.13, [250, 250, 240], dark);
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
      break;
    case 'point':
      p.push(cone(0.10, 0.20, 4, -0.16, 1.06, 0, earC));
      p.push(cone(0.10, 0.20, 4, 0.16, 1.06, 0, earC));
      p.push(cone(0.05, 0.10, 4, -0.16, 1.04, 0.03, earIn));
      p.push(cone(0.05, 0.10, 4, 0.16, 1.04, 0.03, earIn));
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
    p.push(box(0.06, 0.26, 0.22, -0.24, 0.46, 0, sp.wing as RGB));
    p.push(box(0.06, 0.26, 0.22, 0.24, 0.46, 0, sp.wing as RGB));
    p.push(box(0.04, 0.16, 0.14, -0.25, 0.44, 0.04, shade(sp.wing as RGB, 1.2)));
    p.push(box(0.04, 0.16, 0.14, 0.25, 0.44, 0.04, shade(sp.wing as RGB, 1.2)));
  } else if (!frog) {
    // stubby arms with paws (panda uses black limbs)
    const armC = sp.black ? black : fur;
    p.push(box(0.10, 0.20, 0.12, -0.26, 0.50, 0, armC));
    p.push(box(0.10, 0.20, 0.12, 0.26, 0.50, 0, armC));
    p.push(box(0.09, 0.09, 0.11, -0.26, 0.38, 0.02, sp.black ? black : paw));
    p.push(box(0.09, 0.09, 0.11, 0.26, 0.38, 0.02, sp.black ? black : paw));
  }

  // ---- tail ----
  if (sp.tail === 'stub') {
    p.push(box(0.09, 0.09, 0.16, 0, 0.46, -0.22, (sp.tailColor ?? fur) as RGB));
    p.push(box(0.07, 0.07, 0.10, 0, 0.52, -0.30, shade((sp.tailColor ?? fur) as RGB, 1.1)));
  } else if (sp.tail === 'fluff') {
    if (type === 12) { // red panda: ringed striped tail
      p.push(ico(0.10, 0, 0.46, -0.24, (sp.tailColor ?? fur) as RGB));
      p.push(box(0.12, 0.12, 0.07, 0, 0.48, -0.32, (sp.stripes ?? belly) as RGB));
      p.push(ico(0.09, 0, 0.52, -0.40, (sp.tailColor ?? fur) as RGB));
      p.push(box(0.10, 0.10, 0.06, 0, 0.54, -0.46, (sp.stripes ?? belly) as RGB));
    } else {
      p.push(ico(0.10, 0, 0.46, -0.24, (sp.tailColor ?? fur) as RGB));
      p.push(ico(0.06, 0, 0.50, -0.30, shade((sp.tailColor ?? fur) as RGB, 1.15)));
    }
  }

  // ---- species markings ----
  if (type === 1) { // tabby: head stripes + whiskers + tail rings
    p.push(box(0.30, 0.05, 0.05, 0, 0.96, 0.12, sp.stripes as RGB));
    p.push(box(0.05, 0.05, 0.28, 0, 0.98, 0, sp.stripes as RGB));
    p.push(box(0.05, 0.05, 0.20, 0, 0.86, -0.10, sp.stripes as RGB));
    for (const s of [-1, 1]) {
      p.push(box(0.10, 0.015, 0.015, s * 0.20, 0.72, 0.20, [240, 240, 240]));
      p.push(box(0.10, 0.015, 0.015, s * 0.20, 0.68, 0.20, [240, 240, 240]));
    }
  }
  if (type === 5 || type === 9) { // hamster / fennec: cheek pouches + spots
    p.push(box(0.06, 0.06, 0.04, -0.18, 0.74, 0.18, hi));
    p.push(box(0.06, 0.06, 0.04, 0.18, 0.74, 0.18, hi));
  }
  if (type === 6) { // panda: black shoulder bands
    p.push(box(0.10, 0.16, 0.12, -0.26, 0.52, 0, black));
    p.push(box(0.10, 0.16, 0.12, 0.26, 0.52, 0, black));
  }
  if (type === 10) { // owl: facial disc + tufts
    p.push(box(0.34, 0.26, 0.04, 0, 0.82, 0.18, belly));
    p.push(cone(0.05, 0.12, 4, -0.16, 1.02, 0, earC));
    p.push(cone(0.05, 0.12, 4, 0.16, 1.02, 0, earC));
  }
  if (type === 12) { // red panda: face mask stripes
    p.push(box(0.06, 0.10, 0.04, -0.16, 0.86, 0.18, (sp.stripes ?? belly) as RGB));
    p.push(box(0.06, 0.10, 0.04, 0.16, 0.86, 0.18, (sp.stripes ?? belly) as RGB));
  }
  if (type === 4) { // piglet: curly tail tip + blush
    p.push(ico(0.05, 0, 0.50, -0.30, (sp.tailColor ?? fur) as RGB));
    p.push(box(0.05, 0.04, 0.02, -0.16, 0.72, 0.19, [250, 150, 160]));
    p.push(box(0.05, 0.04, 0.02, 0.16, 0.72, 0.19, [250, 150, 160]));
  }

  const bodyGeo = merge(p);
  // legs with feet + toes; origin at the hip so rotation.x swings
  const lg = legGeo(legsC, type === 3 || type === 8 ? (sp.beak ?? legsC) : legsC);
  const rg = legGeo(legsC, type === 3 || type === 8 ? (sp.beak ?? legsC) : legsC);
  return { body: bodyGeo, legL: lg, legR: rg };
}

export function buildMarine(): CharRig {
  const armor: RGB = [46, 96, 176];
  const armorHi: RGB = [96, 156, 226];
  const armorLo: RGB = [28, 62, 122];
  const pants: RGB = [40, 48, 66];
  const pantsHi: RGB = [58, 68, 92];
  const skin: RGB = [232, 196, 168];
  const steel: RGB = [120, 128, 140];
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
  p.push(box(0.02, 0.16, 0.02, 0.10, 0.76, -0.20, steel));         // antenna
  p.push(box(0.03, 0.03, 0.03, 0.10, 0.85, -0.20, [240, 80, 60])); // beacon
  // helmet + visor + glow strip + crest
  p.push(box(0.30, 0.26, 0.30, 0, 0.92, 0, armor));
  p.push(box(0.22, 0.10, 0.04, 0, 0.92, 0.16, [24, 40, 52]));
  p.push(box(0.18, 0.03, 0.02, 0, 0.92, 0.18, [98, 194, 255]));    // visor glow
  p.push(box(0.30, 0.06, 0.30, 0, 1.06, 0, armorHi));
  p.push(box(0.06, 0.06, 0.30, 0, 1.08, 0, armorHi));              // crest
  p.push(box(0.04, 0.10, 0.04, -0.16, 0.94, 0, armorLo));         // ear pods
  p.push(box(0.04, 0.10, 0.04, 0.16, 0.94, 0, armorLo));
  const bodyGeo = merge(p);
  // legs with knee pad + boot
  const mkLeg = (): THREE.BufferGeometry => merge([
    box(0.14, 0.18, 0.16, 0, -0.09, 0, pants),
    box(0.12, 0.06, 0.14, 0, -0.20, 0.02, pantsHi),
    box(0.14, 0.10, 0.18, 0, -0.28, 0.02, [30, 34, 44]),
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
  const ink: RGB = [24, 20, 16];
  switch (type) {
    case 1: // health: white box + red cross
      p.push(box(0.20, 0.20, 0.14, 0, 0.12, 0, [238, 238, 232]));
      p.push(box(0.12, 0.04, 0.03, 0, 0.12, 0.08, [212, 60, 48]));
      p.push(box(0.04, 0.12, 0.03, 0, 0.12, 0.08, [212, 60, 48]));
      break;
    case 2: // armor: steel plate + cyan trim
      p.push(box(0.20, 0.22, 0.10, 0, 0.13, 0, steel));
      p.push(box(0.14, 0.14, 0.04, 0, 0.14, 0.06, [64, 192, 224]));
      break;
    case 3: // ammo: olive crate + brass band
      p.push(box(0.22, 0.16, 0.16, 0, 0.10, 0, [102, 116, 50]));
      p.push(box(0.22, 0.04, 0.16, 0, 0.12, 0, [207, 147, 52]));
      break;
    case 4: // rocket launcher pickup
      p.push(box(0.10, 0.10, 0.30, 0, 0.12, 0, [70, 78, 60]));
      p.push(cyl(0.05, 0.05, 0.10, 8, 0, 0.12, 0.18, [212, 60, 48], Math.PI / 2));
      break;
    case 5: // plasma gun pickup
      p.push(box(0.10, 0.12, 0.26, 0, 0.12, 0, [46, 84, 152]));
      p.push(box(0.06, 0.06, 0.08, 0, 0.14, 0.14, [98, 194, 255]));
      break;
    case 6: // BFG pickup
      p.push(box(0.14, 0.14, 0.24, 0, 0.13, 0, [58, 84, 40]));
      p.push(box(0.08, 0.08, 0.08, 0, 0.16, 0.12, [100, 223, 110]));
      break;
    case 7: // rocket ammo crate
      p.push(box(0.22, 0.16, 0.16, 0, 0.10, 0, [120, 60, 50]));
      p.push(box(0.22, 0.04, 0.04, 0, 0.14, 0, [238, 238, 232]));
      break;
    case 8: // plasma ammo crate
      p.push(box(0.22, 0.16, 0.16, 0, 0.10, 0, [40, 70, 130]));
      p.push(box(0.16, 0.04, 0.04, 0, 0.14, 0, [98, 194, 255]));
      break;
    case 9: // BFG ammo crate
      p.push(box(0.22, 0.16, 0.16, 0, 0.10, 0, [40, 90, 50]));
      p.push(box(0.16, 0.04, 0.04, 0, 0.14, 0, [100, 223, 110]));
      break;
    case 10: // shells: two red hulls with brass bases
      p.push(cyl(0.04, 0.04, 0.16, 10, -0.05, 0.10, 0, [212, 60, 48]));
      p.push(cyl(0.04, 0.04, 0.16, 10, 0.05, 0.10, 0, [212, 60, 48]));
      p.push(cyl(0.045, 0.045, 0.05, 10, -0.05, 0.03, 0, [207, 147, 52]));
      p.push(cyl(0.045, 0.045, 0.05, 10, 0.05, 0.03, 0, [207, 147, 52]));
      break;
    case 11: // belts: brass link strip
      p.push(box(0.24, 0.06, 0.10, 0, 0.08, 0, [207, 147, 52]));
      p.push(box(0.06, 0.06, 0.10, -0.08, 0.08, 0, ink));
      p.push(box(0.06, 0.06, 0.10, 0.08, 0.08, 0, ink));
      break;
    case 12: // coin
      p.push(cyl(0.11, 0.11, 0.04, 18, 0, 0.14, 0, [245, 198, 60], Math.PI / 2));
      p.push(cyl(0.06, 0.06, 0.05, 14, 0, 0.14, 0, [255, 245, 176], Math.PI / 2));
      break;
    case 13: // crystal
      p.push(octa(0.13, 0, 0.15, 0, [255, 108, 208]));
      break;
    default: // diamond
      p.push(octa(0.12, 0, 0.15, 0, [95, 214, 255]));
      break;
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
  if (type === 0) { // rocket: steel body + red nose + fins
    p.push(cyl(0.05, 0.05, 0.22, 10, 0, 0, 0, [196, 204, 214], Math.PI / 2));
    p.push(cone(0.05, 0.10, 10, 0, 0, 0.16, [212, 60, 48], Math.PI / 2));
    p.push(box(0.12, 0.02, 0.06, 0, 0, -0.09, [120, 128, 140]));
  } else if (type === 1) { // plasma bolt
    p.push(ico(0.07, 0, 0, 0, [98, 194, 255]));
    p.push(ico(0.04, 0, 0, 0, [203, 242, 255]));
  } else { // fireball
    p.push(ico(0.08, 0, 0, 0, [255, 120, 40]));
    p.push(ico(0.045, 0, 0, 0, [255, 224, 102]));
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
  const glove: RGB = [88, 73, 47], gloveHi: RGB = [123, 103, 65];
  const sleeve: RGB = [46, 87, 48];
  const body: THREE.BufferGeometry[] = [
    box(0.16, 0.14, 0.20, 0, -0.02, 0.10, sleeve, 0, -0.5),
    box(0.15, 0.13, 0.16, 0, 0.02, -0.06, glove),
    box(0.05, 0.05, 0.10, -0.06, 0.06, -0.12, gloveHi),
    box(0.05, 0.05, 0.10, 0.00, 0.07, -0.12, gloveHi),
    box(0.05, 0.05, 0.10, 0.06, 0.06, -0.12, gloveHi),
    box(0.05, 0.06, 0.09, -0.09, 0.00, -0.04, glove, 0, 0.4),
  ];
  const glow: THREE.BufferGeometry[] = [
    box(0.05, 0.05, 0.03, 0, 0.02, -0.14, [100, 223, 110]),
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
  ];
  const slide: THREE.BufferGeometry[] = [
    box(0.06, 0.06, 0.26, 0, 0.05, -0.16, steel),
    box(0.05, 0.03, 0.06, 0, 0.10, -0.26, steelHi),     // front sight
    box(0.05, 0.03, 0.03, 0, 0.09, -0.05, steelHi),     // rear sight
    box(0.066, 0.024, 0.018, 0, 0.05, -0.03, steelHi),  // serration ribs
    box(0.066, 0.024, 0.018, 0, 0.05, -0.06, steelHi),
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
  ];
  // wooden forend slides back and forth on the shot (pump action)
  const pump: THREE.BufferGeometry[] = [
    box(0.07, 0.05, 0.12, 0, 0.01, -0.14, wood),
    box(0.076, 0.02, 0.02, 0, 0.01, -0.10, shade(wood, 0.8)),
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
  ];
  const glow: THREE.BufferGeometry[] = [
    cone(0.04, 0.08, 8, 0, 0.04, -0.34, [212, 60, 48], -Math.PI / 2),
  ];
  // left foregrip, right trigger grip
  playerArm(body, glow, -0.30, -0.44, 0.34, 0.0, -0.08, -0.10);
  playerArm(body, glow, 0.30, -0.44, 0.34, 0.0, -0.08, 0.02);
  return { body, glow, flashAt: [0, 0.04, -0.40] };
}

function wpnPlasma(): WParts {
  const steel: RGB = [60, 65, 75];
  const body: THREE.BufferGeometry[] = [
    box(0.10, 0.10, 0.26, 0, 0.02, -0.10, steel),
    box(0.05, 0.12, 0.06, 0, -0.08, 0.02, steel, 0.3),
    box(0.06, 0.06, 0.08, 0, 0.06, -0.24, [46, 84, 152]),
  ];
  const glow: THREE.BufferGeometry[] = [
    cyl(0.035, 0.035, 0.16, 12, 0, 0.06, -0.16, [98, 194, 255], Math.PI / 2),
    box(0.02, 0.02, 0.06, 0.05, 0.02, -0.10, [98, 194, 255]),
    box(0.02, 0.02, 0.06, -0.05, 0.02, -0.10, [98, 194, 255]),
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