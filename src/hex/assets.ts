/** Loading of what scripts/hex-assets.mjs packed into public/hex. */
import { useGLTF, useTexture } from '@react-three/drei';
import * as THREE from 'three';
import { LAND } from './land';

/** In the phone app every file travels inside the page itself, as text (telefon/araclar/paketle.mjs). */
const packed = (globalThis as { DD_FILES?: Record<string, string> }).DD_FILES;
const unpacked = new Map<string, string>();

export const url = (file: string): string => {
  const known = unpacked.get(file);
  if (known) return known;
  const text = packed?.[file];
  if (!text) return `${import.meta.env.BASE_URL}hex/${file}`;
  const raw = atob(text);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  const made = URL.createObjectURL(new Blob([bytes], { type: file.endsWith('.webp') ? 'image/webp' : 'application/octet-stream' }));
  unpacked.set(file, made);
  // The text is not needed any more.
  delete packed![file];
  return made;
};

export type PropName =
  | 'castle_blue' | 'castle_yellow' | 'castle_green' | 'castle_red'
  | 'tower' | 'bridge' | 'shrine' | 'ruin' | 'crystals' | 'rider' | 'standard' | 'archer' | 'guard' | 'raider' | 'siege' | 'dragon';
export type RockName = 'boulder' | 'crag' | 'cliff';

const PROPS: PropName[] = ['castle_blue', 'castle_yellow', 'castle_green', 'castle_red', 'tower', 'bridge', 'shrine', 'ruin', 'crystals', 'rider', 'standard', 'archer', 'guard', 'raider', 'siege', 'dragon'];
const ROCKS: RockName[] = ['boulder', 'crag', 'cliff'];

/** Ask for everything at once, so nothing waits for something else to arrive first. */
for (const n of [...PROPS, ...ROCKS]) useGLTF.preload(url(`${n}.glb`), false, false);
for (const n of PROPS) for (const k of ['c', 'n', 'm']) useTexture.preload(url(`${n}_${k}.webp`));
for (const n of [...ROCKS, 'grass', 'dirt', 'rock']) for (const k of ['c', 'n']) useTexture.preload(url(`${n}_${k}.webp`));
for (const n of ['leaves.webp', 'banners.webp', LAND.far]) useTexture.preload(url(n));

export interface Maps {
  color: THREE.Texture;
  normal: THREE.Texture;
  mask: THREE.Texture | null;
}

const mapsOf = new Map<string, Maps>();

/** The pictures of a baked thing. Tiling ones repeat; the rest are laid out as Blender exported them. */
export function useMaps(name: PropName | RockName | 'grass' | 'dirt' | 'rock'): Maps {
  const hasMask = (PROPS as string[]).includes(name);
  const files = (hasMask ? ['c', 'n', 'm'] : ['c', 'n']).map((k) => url(`${name}_${k}.webp`));
  const list = useTexture(files);
  // One and the same object every time, so materials made from it are not made twice.
  const known = mapsOf.get(name);
  if (known && known.color === list[0]) return known;
  const tiling = name === 'grass' || name === 'dirt' || name === 'rock';
  list.forEach((t, i) => {
    t.colorSpace = i === 0 ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.flipY = false;
    t.anisotropy = 8;
    if (tiling) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  });
  const maps = { color: list[0], normal: list[1], mask: list[2] ?? null };
  mapsOf.set(name, maps);
  return maps;
}

/** The shapes in a model file, each with its place in the file already applied. */
export function useShapes(name: PropName | RockName): THREE.BufferGeometry[] {
  const gltf = useGLTF(url(`${name}.glb`), false, false);
  const cache = gltf as unknown as { ddShapes?: THREE.BufferGeometry[] };
  if (!cache.ddShapes) {
    gltf.scene.updateMatrixWorld(true);
    const shapes: { name: string; geometry: THREE.BufferGeometry }[] = [];
    gltf.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) shapes.push({ name: mesh.name, geometry: mesh.geometry.clone().applyMatrix4(mesh.matrixWorld) });
    });
    cache.ddShapes = shapes.sort((a, b) => a.name.localeCompare(b.name)).map((s) => s.geometry);
  }
  return cache.ddShapes;
}
