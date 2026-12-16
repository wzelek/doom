// Photoreal asset loader: embedded CC0 HDRI + PBR texture sets (colour,
// normal, roughness) decoded from base64 data URIs at runtime. The lite build
// resolves assets-data.js to assets-lite-data.ts (PHOTOREAL_PRESENT=false) so
// the scene keeps its procedural sky / canvas textures.
import * as THREE from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import {
  PHOTOREAL_PRESENT, HDRI_HDR_B64, PBR_TEX_B64,
} from './assets-data.js';

export interface PhotoTexSet {
  color: THREE.Texture;
  normal: THREE.Texture;
  rough: THREE.Texture;
}

export interface PhotoAssets {
  hdr: THREE.DataTexture;
  materials: Record<string, PhotoTexSet>;
  grassImage: HTMLImageElement;
}

const clean = (s: string) => s.replace(/\s+/g, '');

export function photorealAvailable(): boolean {
  return PHOTOREAL_PRESENT && HDRI_HDR_B64.length > 0;
}

const dataUri = (mime: string, b64: string) =>
  `data:${mime};base64,${clean(b64)}`;

// Load the embedded HDRI and every PBR texture set. Throws on decode failure
// (caller falls back to the procedural scene).
export async function loadPhotorealAssets(maxAniso: number): Promise<PhotoAssets> {
  if (!photorealAvailable()) throw new Error('photoreal assets not included');
  const hdrLoader = new HDRLoader();
  const texLoader = new THREE.TextureLoader();

  const configure = (t: THREE.Texture, srgb: boolean): THREE.Texture => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = maxAniso;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.needsUpdate = true;
    return t;
  };

  const materials: Record<string, PhotoTexSet> = {};
  const names = Object.keys(PBR_TEX_B64);
  await Promise.all(names.map(async (name) => {
    const set = PBR_TEX_B64[name];
    const [color, normal, rough] = await Promise.all([
      texLoader.loadAsync(dataUri('image/jpeg', set.color)),
      texLoader.loadAsync(dataUri('image/jpeg', set.normal)),
      texLoader.loadAsync(dataUri('image/jpeg', set.rough)),
    ]);
    materials[name] = {
      color: configure(color, true),
      normal: configure(normal, false),
      rough: configure(rough, false),
    };
  }));

  const hdr = await hdrLoader.loadAsync(dataUri('application/octet-stream', HDRI_HDR_B64));
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  hdr.needsUpdate = true;

  // Grass colour image for repainting the terrain floor canvas
  const grassImg = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('grass image decode failed'));
    img.src = dataUri('image/jpeg', PBR_TEX_B64.Grass005.color);
  });

  return { hdr, materials, grassImage: grassImg };
}
