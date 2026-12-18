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
  const p: THREE.BufferGeometry[] = [];

  // torso + belly plate
  p.push(box(0.42, 0.36, 0.32, 0, 0.44, 0, fur));
  p.push(box(0.26, 0.20, 0.05, 0, 0.42, 0.17, belly));
  // head
  p.push(box(0.46, 0.36, 0.36, 0, 0.80, 0, fur));
  // eyes
  p.push(box(0.07, 0.09, 0.03, -0.11, 0.84, 0.19, dark));
  p.push(box(0.07, 0.09, 0.03, 0.11, 0.84, 0.19, dark));
  if (sp.eyePatch) {
    p.push(box(0.14, 0.14, 0.03, -0.11, 0.84, 0.18, sp.eyePatch as RGB));
    p.push(box(0.14, 0.14, 0.03, 0.11, 0.84, 0.18, sp.eyePatch as RGB));
  }

  // ears
  switch (sp.ear) {
    case 'long':
      p.push(box(0.10, 0.34, 0.10, -0.12, 1.12, 0, fur, 0.12));
      p.push(box(0.10, 0.34, 0.10, 0.12, 1.12, 0, fur, -0.12));
      p.push(box(0.05, 0.22, 0.03, -0.12, 1.12, 0.06, earIn, 0.12));
      p.push(box(0.05, 0.22, 0.03, 0.12, 1.12, 0.06, earIn, -0.12));
      break;
    case 'point':
      p.push(cone(0.10, 0.20, 4, -0.16, 1.06, 0, earC));
      p.push(cone(0.10, 0.20, 4, 0.16, 1.06, 0, earC));
      p.push(cone(0.05, 0.10, 4, -0.16, 1.04, 0.03, earIn));
      p.push(cone(0.05, 0.10, 4, 0.16, 1.04, 0.03, earIn));
      break;
    case 'floppy':
      p.push(box(0.09, 0.22, 0.13, -0.27, 0.84, 0, earC, 0.25));
      p.push(box(0.09, 0.22, 0.13, 0.27, 0.84, 0, earC, -0.25));
      break;
    case 'round':
      p.push(box(0.13, 0.13, 0.09, -0.21, 1.02, 0, earC));
      p.push(box(0.13, 0.13, 0.09, 0.21, 1.02, 0, earC));
      break;
    case 'huge':
      p.push(box(0.15, 0.32, 0.10, -0.21, 1.14, 0, earC, 0.2));
      p.push(box(0.15, 0.32, 0.10, 0.21, 1.14, 0, earC, -0.2));
      p.push(box(0.08, 0.20, 0.04, -0.21, 1.14, 0.06, earIn, 0.2));
      p.push(box(0.08, 0.20, 0.04, 0.21, 1.14, 0.06, earIn, -0.2));
      break;
    default: break;
  }

  // face bits
  if (sp.beak) p.push(cone(0.06, 0.14, 4, 0, 0.76, 0.22, sp.beak as RGB, Math.PI / 2));
  if (sp.snout) {
    p.push(box(0.16, 0.12, 0.07, 0, 0.74, 0.20, sp.snout as RGB));
    p.push(box(0.03, 0.04, 0.02, -0.04, 0.74, 0.24, dark));
    p.push(box(0.03, 0.04, 0.02, 0.04, 0.74, 0.24, dark));
  }
  if (sp.nose && !sp.snout) p.push(box(0.08, 0.06, 0.04, 0, 0.78, 0.20, sp.nose as RGB));

  // wings / flippers
  if (sp.wing) {
    p.push(box(0.06, 0.26, 0.22, -0.24, 0.46, 0, sp.wing as RGB));
    p.push(box(0.06, 0.26, 0.22, 0.24, 0.46, 0, sp.wing as RGB));
  }

  // tail
  if (sp.tail === 'stub') {
    p.push(box(0.09, 0.09, 0.18, 0, 0.44, -0.22, (sp.tailColor ?? fur) as RGB));
  } else if (sp.tail === 'fluff') {
    p.push(ico(0.10, 0, 0.46, -0.24, (sp.tailColor ?? fur) as RGB));
    if (type === 12) { // red panda: striped ringed tail
      p.push(box(0.11, 0.11, 0.06, 0, 0.46, -0.30, (sp.stripes ?? belly) as RGB));
      p.push(box(0.11, 0.11, 0.06, 0, 0.46, -0.38, (sp.tailColor ?? fur) as RGB));
    }
  }

  // stripes (tabby head stripes / red panda tail band)
  if (sp.stripes && type === 1) {
    p.push(box(0.30, 0.05, 0.05, 0, 0.96, 0.10, sp.stripes as RGB));
    p.push(box(0.05, 0.05, 0.30, 0, 0.98, 0, sp.stripes as RGB));
  }

  // frog: squat body, eyes perched on top
  if (type === 11) {
    p.push(box(0.12, 0.10, 0.12, -0.14, 1.00, 0.08, fur));
    p.push(box(0.12, 0.10, 0.12, 0.14, 1.00, 0.08, fur));
    p.push(box(0.06, 0.06, 0.03, -0.14, 1.02, 0.15, dark));
    p.push(box(0.06, 0.06, 0.03, 0.14, 1.02, 0.15, dark));
  }

  const bodyGeo = merge(p);
  // leg geometry origin sits at the hip so rotation.x swings like a pendulum
  const lg = box(0.13, 0.26, 0.16, 0, -0.13, 0, legsC);
  const rg = box(0.13, 0.26, 0.16, 0, -0.13, 0, legsC);
  return { body: bodyGeo, legL: lg, legR: rg };
}

export function buildMarine(): CharRig {
  const armor: RGB = [46, 96, 176];
  const armorHi: RGB = [96, 156, 226];
  const armorLo: RGB = [28, 62, 122];
  const pants: RGB = [40, 48, 66];
  const skin: RGB = [232, 196, 168];
  const p: THREE.BufferGeometry[] = [];
  // torso + chest plate + belt
  p.push(box(0.40, 0.40, 0.28, 0, 0.52, 0, armor));
  p.push(box(0.26, 0.20, 0.05, 0, 0.56, 0.15, armorHi));
  p.push(box(0.40, 0.07, 0.28, 0, 0.34, 0, armorLo));
  // shoulder pads + arms
  p.push(box(0.14, 0.12, 0.20, -0.26, 0.68, 0, armorLo));
  p.push(box(0.14, 0.12, 0.20, 0.26, 0.68, 0, armorLo));
  p.push(box(0.10, 0.28, 0.12, -0.28, 0.50, 0, armor));
  p.push(box(0.10, 0.28, 0.12, 0.28, 0.50, 0, armor));
  p.push(box(0.09, 0.08, 0.10, -0.28, 0.34, 0, skin));
  p.push(box(0.09, 0.08, 0.10, 0.28, 0.34, 0, skin));
  // backpack
  p.push(box(0.26, 0.24, 0.10, 0, 0.56, -0.18, armorLo));
  // helmet + visor
  p.push(box(0.30, 0.26, 0.30, 0, 0.92, 0, armor));
  p.push(box(0.22, 0.10, 0.04, 0, 0.92, 0.16, [24, 40, 52]));
  p.push(box(0.30, 0.06, 0.30, 0, 1.06, 0, armorHi));
  const bodyGeo = merge(p);
  const lg = box(0.14, 0.30, 0.16, 0, -0.15, 0, pants);
  const rg = box(0.14, 0.30, 0.16, 0, -0.15, 0, pants);
  return makeRig(bodyGeo, lg, rg, critterMat());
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
      p.push(cyl(0.04, 0.04, 0.16, 8, -0.05, 0.10, 0, [212, 60, 48]));
      p.push(cyl(0.04, 0.04, 0.16, 8, 0.05, 0.10, 0, [212, 60, 48]));
      p.push(cyl(0.045, 0.045, 0.05, 8, -0.05, 0.03, 0, [207, 147, 52]));
      p.push(cyl(0.045, 0.045, 0.05, 8, 0.05, 0.03, 0, [207, 147, 52]));
      break;
    case 11: // belts: brass link strip
      p.push(box(0.24, 0.06, 0.10, 0, 0.08, 0, [207, 147, 52]));
      p.push(box(0.06, 0.06, 0.10, -0.08, 0.08, 0, ink));
      p.push(box(0.06, 0.06, 0.10, 0.08, 0.08, 0, ink));
      break;
    case 12: // coin
      p.push(cyl(0.11, 0.11, 0.04, 12, 0, 0.14, 0, [245, 198, 60], Math.PI / 2));
      p.push(cyl(0.06, 0.06, 0.05, 10, 0, 0.14, 0, [255, 245, 176], Math.PI / 2));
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
    p.push(cyl(0.05, 0.05, 0.22, 8, 0, 0, 0, [196, 204, 214], Math.PI / 2));
    p.push(cone(0.05, 0.10, 8, 0, 0, 0.16, [212, 60, 48], Math.PI / 2));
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
  glow: THREE.Mesh;        // unlit emissive-looking parts
  flash: THREE.Mesh;       // muzzle flash burst (hidden until firing)
  flashAt: THREE.Vector3;  // local muzzle position
}

const weaponMat = () => new THREE.MeshStandardMaterial({
  vertexColors: true, flatShading: true, roughness: 0.55, metalness: 0.35,
});
const glowMat = () => new THREE.MeshBasicMaterial({ vertexColors: true });

interface WParts { body: THREE.BufferGeometry[]; glow: THREE.BufferGeometry[];
  flashAt: [number, number, number]; }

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
  return { body, glow, flashAt: [0, 0.02, -0.18] };
}

function wpnPistol(): WParts {
  const steel: RGB = [85, 92, 105], steelHi: RGB = [152, 162, 178];
  const wood: RGB = [116, 73, 35];
  const body: THREE.BufferGeometry[] = [
    box(0.06, 0.06, 0.26, 0, 0.05, -0.16, steel),
    box(0.05, 0.03, 0.06, 0, 0.10, -0.26, steelHi),
    box(0.06, 0.05, 0.14, 0, -0.01, -0.06, steel),
    box(0.05, 0.14, 0.06, 0, -0.10, 0.02, wood, 0.35),
    box(0.02, 0.02, 0.02, 0, 0.10, -0.29, steelHi),
  ];
  const glow: THREE.BufferGeometry[] = [
    box(0.015, 0.015, 0.015, 0, 0.11, -0.28, [100, 223, 110]),
  ];
  return { body, glow, flashAt: [0, 0.05, -0.32] };
}

function wpnShotgun(): WParts {
  const steel: RGB = [70, 76, 88], wood: RGB = [116, 73, 35];
  const body: THREE.BufferGeometry[] = [
    cyl(0.028, 0.028, 0.34, 8, -0.032, 0.06, -0.18, steel, Math.PI / 2),
    cyl(0.028, 0.028, 0.34, 8, 0.032, 0.06, -0.18, steel, Math.PI / 2),
    box(0.09, 0.07, 0.12, 0, 0.00, -0.02, steel),
    box(0.07, 0.05, 0.12, 0, 0.01, -0.14, wood),
    box(0.05, 0.12, 0.16, 0, -0.08, 0.06, wood, 0.4),
  ];
  const glow: THREE.BufferGeometry[] = [
    box(0.015, 0.015, 0.015, 0, 0.10, -0.30, [244, 207, 104]),
  ];
  return { body, glow, flashAt: [0, 0.06, -0.36] };
}

function wpnChaingun(): WParts {
  const steel: RGB = [60, 65, 75], steelHi: RGB = [115, 124, 139];
  const body: THREE.BufferGeometry[] = [
    box(0.12, 0.10, 0.16, 0, -0.02, 0.02, steel),
    box(0.06, 0.06, 0.10, 0, -0.10, 0.06, steelHi, 0.3),
  ];
  // six-barrel cluster
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    body.push(cyl(0.02, 0.02, 0.30, 6, Math.cos(a) * 0.045, 0.04 + Math.sin(a) * 0.045,
      -0.16, steelHi, Math.PI / 2));
  }
  body.push(cyl(0.05, 0.05, 0.04, 10, 0, 0.04, -0.30, steel, Math.PI / 2));
  const glow: THREE.BufferGeometry[] = [
    box(0.03, 0.02, 0.02, 0.05, -0.02, 0.06, [255, 120, 60]),
  ];
  return { body, glow, flashAt: [0, 0.04, -0.34] };
}

function wpnRocket(): WParts {
  const olive: RGB = [102, 116, 50], steel: RGB = [85, 92, 105];
  const body: THREE.BufferGeometry[] = [
    cyl(0.06, 0.06, 0.34, 10, 0, 0.04, -0.14, olive, Math.PI / 2),
    cyl(0.07, 0.07, 0.04, 10, 0, 0.04, -0.30, steel, Math.PI / 2),
    box(0.05, 0.12, 0.06, 0, -0.08, 0.02, [40, 36, 30], 0.3),
    box(0.04, 0.04, 0.10, 0.07, 0.06, -0.10, steel),
  ];
  const glow: THREE.BufferGeometry[] = [
    cone(0.04, 0.08, 8, 0, 0.04, -0.34, [212, 60, 48], -Math.PI / 2),
  ];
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
    cyl(0.035, 0.035, 0.16, 8, 0, 0.06, -0.16, [98, 194, 255], Math.PI / 2),
    box(0.02, 0.02, 0.06, 0.05, 0.02, -0.10, [98, 194, 255]),
    box(0.02, 0.02, 0.06, -0.05, 0.02, -0.10, [98, 194, 255]),
  ];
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
    cyl(0.06, 0.06, 0.06, 12, 0, 0.04, -0.24, [100, 223, 110], Math.PI / 2),
    box(0.03, 0.03, 0.03, 0, 0.10, -0.20, [192, 255, 182]),
  ];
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
  const glow = new THREE.Mesh(merge(parts.glow), glowMat());
  group.add(glow);
  // muzzle flash: additive star burst, hidden until the weapon fires
  const f = parts.flashAt;
  const flashGeo = merge([
    cone(0.05, 0.14, 4, f[0], f[1], f[2], [255, 224, 102], -Math.PI / 2),
    cone(0.03, 0.10, 4, f[0], f[1], f[2] - 0.04, [255, 255, 240], -Math.PI / 2),
    box(0.10, 0.02, 0.02, f[0], f[1], f[2], [255, 190, 80]),
    box(0.02, 0.10, 0.02, f[0], f[1], f[2], [255, 190, 80]),
  ]);
  const flash = new THREE.Mesh(flashGeo, new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, opacity: 0.95,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  flash.visible = false;
  group.add(flash);
  const model = { group, glow, flash, flashAt: new THREE.Vector3(f[0], f[1], f[2]) };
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