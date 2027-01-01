import { useLayoutEffect, useMemo, useRef } from 'react';
import { useTexture } from '@react-three/drei';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HEX_MAP } from '../core/HexGrid';
import { MAP } from '../core/maps';
import { cellToWorld, mulberry32 } from '../theme';
import { url, useMaps, useShapes, type Maps, type RockName } from './assets';
import { BOARD_Z, BRIDGES, CASTLES, FALL_Z, RIVER_HALF, TREES, groundHeight, inland, noise, riverDistance, riverX } from './map';
import { DEPTH_GLSL, depthUniforms } from './depths';
import { LAND } from './land';
import { uTime } from './materials';

// ── Trees ──────────────────────────────────────────────────────────────
/** Collects leaf cards: small pictures of twigs, lit as if they were one round crown. */
class Crown {
  position: number[] = [];
  normal: number[] = [];
  uv: number[] = [];
  color: number[] = [];
  index: number[] = [];

  /** `at` the middle of the card, `right`/`up` its half axes, `u0` which half of the sheet. */
  card(at: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3, normal: THREE.Vector3, u0: number, shade: number) {
    const o = this.position.length / 3;
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      this.position.push(at.x + right.x * a + up.x * b, at.y + right.y * a + up.y * b, at.z + right.z * a + up.z * b);
      this.normal.push(normal.x, normal.y, normal.z);
      this.uv.push(u0 + (a + 1) * 0.25, (b + 1) * 0.5);
      this.color.push(shade, shade, shade);
    }
    this.index.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    g.setIndex(this.index);
    return g;
  }
}

/** A broad tree one unit tall: a few billows of leaves over a short trunk. */
function broadleaf(seed: number): THREE.BufferGeometry {
  const rng = mulberry32(seed);
  const crown = new Crown();
  const centre = new THREE.Vector3(0, 0.62, 0);
  const billows: [number, number, number, number][] = [[0, 0.74, 0, 0.27]];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + rng();
    billows.push([Math.cos(a) * 0.21, 0.46 + rng() * 0.16, Math.sin(a) * 0.21, 0.19 + rng() * 0.06]);
  }
  const dir = new THREE.Vector3();
  const at = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (const [bx, by, bz, r] of billows) {
    for (let i = 0; i < 11; i++) {
      dir.set(rng() * 2 - 1, rng() * 1.6 - 0.45, rng() * 2 - 1).normalize();
      at.set(bx, by, bz).addScaledVector(dir, r * (0.55 + rng() * 0.45));
      right.set(rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1).cross(dir).normalize();
      up.crossVectors(dir, right).normalize();
      // Tilt each card a little out of the surface, so the outline is ragged.
      up.addScaledVector(dir, rng() * 0.9 - 0.25).normalize();
      const s = 0.12 + rng() * 0.055;
      n.copy(at).sub(centre).multiplyScalar(1.6).addScaledVector(dir, 0.7).add(new THREE.Vector3(0, 0.35, 0)).normalize();
      const depth = Math.min(1, at.distanceTo(centre) / 0.36);
      const shade = (0.34 + 0.66 * depth) * (0.5 + 0.62 * Math.min(1, Math.max(0, (at.y - 0.28) / 0.55)));
      crown.card(at, right.multiplyScalar(s), up.multiplyScalar(s), n, 0, shade);
    }
  }
  return crown.build();
}

/** A pine one unit tall: tiers of drooping boughs. */
function pine(seed: number): THREE.BufferGeometry {
  const rng = mulberry32(seed);
  const crown = new Crown();
  const at = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const n = new THREE.Vector3();
  const tiers = 8;
  for (let t = 0; t < tiers; t++) {
    const k = t / (tiers - 1);
    const y = 0.18 + k * 0.66;
    const reach = 0.31 * (1 - k * 0.78) * (0.92 + rng() * 0.16);
    const boughs = t < 5 ? 7 : 5;
    for (let i = 0; i < boughs; i++) {
      const a = ((i + (t % 2) * 0.5) / boughs) * Math.PI * 2 + rng() * 0.3;
      const droop = 0.42 - k * 0.75 + rng() * 0.16;
      up.set(Math.cos(a), -droop, Math.sin(a)).normalize();
      right.set(-Math.sin(a), (rng() - 0.5) * 0.5, Math.cos(a)).normalize();
      at.set(0, y, 0).addScaledVector(up, reach * 0.5);
      n.set(Math.cos(a) * 0.8, 0.75, Math.sin(a) * 0.8).normalize();
      crown.card(at, right.multiplyScalar(reach * 0.44), up.multiplyScalar(reach * 0.52), n, 0.5, 0.42 + k * 0.5 + rng() * 0.14);
    }
  }
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI;
    crown.card(at.set(0, 0.86, 0), right.set(Math.cos(a) * 0.075, 0, Math.sin(a) * 0.075), up.set(0, 0.16, 0), n.set(0, 1, 0), 0.5, 0.95);
  }
  return crown.build();
}

/** A tree with nothing left on it, one unit tall: a trunk that forks three times. */
function bare(seed: number): THREE.BufferGeometry {
  const rng = mulberry32(seed);
  const parts: THREE.BufferGeometry[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const grow = (from: THREE.Vector3, dir: THREE.Vector3, long: number, thick: number, left: number) => {
    const to = from.clone().addScaledVector(dir, long);
    const g = new THREE.CylinderGeometry(thick * 0.55, thick, long, left > 1 ? 5 : 3, 1, true);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, dir)).translate(...from.clone().lerp(to, 0.5).toArray());
    parts.push(g);
    if (!left) return;
    const turn = rng() * 6.28;
    for (let i = 0; i < 3; i++) {
      const a = turn + (i / 3) * 6.28 + rng() * 0.6;
      const side = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      grow(from.clone().lerp(to, 0.62 + 0.38 * (i / 2)), dir.clone().addScaledVector(side, 0.62 + rng() * 0.35).addScaledVector(up, 0.18).normalize(), long * (0.56 + rng() * 0.16), thick * 0.55, left - 1);
    }
  };
  grow(new THREE.Vector3(), new THREE.Vector3((rng() - 0.5) * 0.2, 1, (rng() - 0.5) * 0.2).normalize(), 0.42, 0.036, 3);
  return mergeGeometries(parts);
}

function leafMaterial(sheet: THREE.Texture) {
  const m = new THREE.MeshStandardMaterial({ map: sheet, vertexColors: true, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.92 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       #ifdef USE_INSTANCING
         float sway = position.y * position.y;
         transformed.x += sin(uTime * 1.3 + instanceMatrix[3][0] * 1.7 + position.z * 4.0) * 0.012 * sway;
         transformed.z += cos(uTime * 1.1 + instanceMatrix[3][2] * 1.9 + position.x * 4.0) * 0.012 * sway;
       #endif`,
    );
    // The normals are those of the whole crown: the back of a card is lit like its front.
    if (LAND.snow) {
      // Snow lies on the upper side of every bough.
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying float vSnow;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSnow = smoothstep(0.3, 0.85, normal.y) * smoothstep(0.16, 0.5, position.y);');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vSnow;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.27, 0.335, 0.45) * (0.6 + 2.2 * diffuseColor.g), vSnow * 0.78);');
    }
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;')
      .replace('#include <emissivemap_fragment>', '// Light that comes through the leaves.\ntotalEmissiveRadiance += diffuseColor.rgb * vec3(0.9, 0.62, 0.3) * 0.22;');
  };
  m.customProgramCacheKey = () => 'hex-leaves';
  return m;
}

/** The same crown, cut out, for the shadow. */
function leafShadow(sheet: THREE.Texture) {
  return new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: sheet, alphaTest: 0.42, side: THREE.DoubleSide });
}

interface Stand {
  x: number;
  y: number;
  z: number;
  size: number;
  turn: number;
  shade: number;
}

function Stands({ geometry, material, shadow, list, tint }: { geometry: THREE.BufferGeometry; material: THREE.Material; shadow?: THREE.Material; list: Stand[]; tint: string }) {
  const ref = useRef<THREE.InstancedMesh>(null!);
  useLayoutEffect(() => {
    const o = new THREE.Object3D();
    const c = new THREE.Color();
    list.forEach((s, i) => {
      o.position.set(s.x, s.y, s.z);
      o.rotation.set(0, s.turn, 0);
      o.scale.set(s.size, s.size * (0.92 + s.shade * 0.12), s.size);
      o.updateMatrix();
      ref.current.setMatrixAt(i, o.matrix);
      ref.current.setColorAt(i, c.set(tint).multiplyScalar(s.shade));
    });
    ref.current.instanceMatrix.needsUpdate = true;
    if (ref.current.instanceColor) ref.current.instanceColor.needsUpdate = true;
    ref.current.computeBoundingSphere();
  }, [list, tint]);
  return <instancedMesh ref={ref} args={[geometry, material, list.length]} customDepthMaterial={shadow} castShadow receiveShadow />;
}

/** Low shrubs: on the rim, by the river, at the foot of the castles. */
const SHRUBS: Stand[] = (() => {
  const rng = mulberry32(191);
  const list: Stand[] = [];
  const add = (x: number, z: number, size: number) => {
    if (riverDistance(x, z) < RIVER_HALF + 0.24 || inland(x, z) < 0.25) return;
    if (CASTLES.some((c) => Math.abs(c.x - x) < 2.5 && Math.abs(c.z - z) < 2.1)) return;
    if (BRIDGES.some((b) => Math.hypot(b.wx - x, b.wz - z) < 1.6 && Math.abs(b.wz - z) < 0.6)) return;
    list.push({ x, y: groundHeight(x, z) - size * 0.32, z, size, turn: rng() * 6.28, shade: 0.7 + rng() * 0.4 });
  };
  // Along the rim, in loose groups with gaps between them.
  for (let a = 0; a < Math.PI * 2; a += 0.022) {
    if (noise(Math.cos(a) * 5 + 3, Math.sin(a) * 5 + 8) < 0.47) continue;
    let r = 6;
    while (inland(Math.cos(a) * r, Math.sin(a) * r) > 0.35 + rng() * 0.9) r += 0.08;
    add(Math.cos(a) * r, Math.sin(a) * r, 0.42 + rng() * 0.4);
  }
  // By the water.
  for (let z = -BOARD_Z - 1.46; z < BOARD_Z + 2.06; z += 0.24) {
    if (noise(z * 0.8, 51) < 0.52) continue;
    const s = rng() < 0.5 ? -1 : 1;
    add(riverX(z) + s * (RIVER_HALF + 0.42 + rng() * 0.25), z, 0.3 + rng() * 0.24);
  }
  return list;
})();

export function Woods() {
  const sheet = useTexture(url('leaves.webp'));
  const parts = useMemo(() => {
    sheet.colorSpace = THREE.SRGBColorSpace;
    sheet.anisotropy = 4;
    const naked = (i: number) => ((i * 0.618) % 1) < LAND.leaves.bare;
    const of = (isPine: boolean, odd: number) => TREES.filter((t, i) => t.pine === isPine && i % 2 === odd && (isPine || !naked(i))).map((t) => ({ ...t, size: t.size * (isPine ? 1.5 : 1.12) }));
    const trunk = mergeGeometries([new THREE.CylinderGeometry(0.018, 0.034, 0.62, 5).translate(0, 0.31, 0)]);
    return {
      material: leafMaterial(sheet),
      shadow: leafShadow(sheet),
      bark: new THREE.MeshStandardMaterial({ color: LAND.river === 'lava' ? '#1d1715' : '#3b2a1c', roughness: 1 }),
      trunk,
      leafy: [broadleaf(3), broadleaf(8)].map((geometry, i) => ({ geometry, list: of(false, i) })),
      pines: [pine(5), pine(12)].map((geometry, i) => ({ geometry, list: of(true, i) })),
      shrub: broadleaf(21),
      bare: [bare(4), bare(9)].map((geometry, odd) => ({ geometry, list: TREES.filter((t, i) => !t.pine && naked(i) && i % 2 === odd).map((t) => ({ ...t, size: t.size * 1.25 })) })),
      all: TREES.filter((t, i) => t.pine || !naked(i)).map((t) => ({ ...t })),
    };
  }, [sheet]);
  return (
    <>
      {parts.leafy.map((p, i) => (
        <Stands key={`l${i}`} geometry={p.geometry} material={parts.material} shadow={parts.shadow} list={p.list} tint={LAND.leaves.broad[i]} />
      ))}
      {parts.pines.map((p, i) => (
        <Stands key={`p${i}`} geometry={p.geometry} material={parts.material} shadow={parts.shadow} list={p.list} tint={LAND.leaves.pine[i]} />
      ))}
      <Stands geometry={parts.shrub} material={parts.material} shadow={parts.shadow} list={SHRUBS} tint={LAND.leaves.shrub} />
      {parts.bare.map((p, i) => p.list.length > 0 && <Stands key={`b${i}`} geometry={p.geometry} material={parts.bark} list={p.list} tint="#ffffff" />)}
      <Stands geometry={parts.trunk} material={parts.bark} list={parts.all} tint="#ffffff" />
    </>
  );
}

// ── Rock ───────────────────────────────────────────────────────────────
interface Stone {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: [number, number, number];
  lean: number;
}

/** The rocks the river wells up from under. */
const SPRING = LAND.river ? [[-0.9, -10.1, 0.72], [0.35, -10.5, 0.9], [1.4, -10.2, 0.62]].map(([x, z, s]) => [x + riverX(-BOARD_Z - 2.06), z, s]) : [];
/** The rock that holds the plateau up, and what has rolled off it. */
const ROCKS: Record<RockName, Stone[]> = (() => {
  const rng = mulberry32(404);
  const out: Record<RockName, Stone[]> = { boulder: [], crag: [], cliff: [] };
  /** The rim in the direction of an angle, and which way it faces there. */
  const rim = (a: number, inset: number) => {
    let r = 6;
    while (inland(Math.cos(a) * r, Math.sin(a) * r) > inset) r += 0.05;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const e = 0.4;
    const nx = inland(x - e, z) - inland(x + e, z);
    const nz = inland(x, z - e) - inland(x, z + e);
    return { x, z, face: Math.atan2(nx, nz) };
  };
  // Walk round the rim in steps of equal length, two courses of cliff one above the other.
  for (const course of [0, 1]) {
    let a = course * 0.05;
    while (a < Math.PI * 2 + course * 0.05) {
      const p = rim(a, 0.18 - course * 0.7);
      const gap = p.z > 4 && Math.abs(p.x - riverX(FALL_Z)) < 1.35;
      if (!gap) {
        const s = 1.05 + rng() * 0.45 + course * 0.35;
        out.cliff.push({
          x: p.x, z: p.z,
          y: (course ? -1.9 : -0.12) - rng() * 0.35,
          yaw: p.face + (rng() - 0.5) * 0.7,
          scale: [s, s * (0.8 + rng() * 0.35), s],
          lean: (rng() - 0.5) * 0.12,
        });
      }
      a += (1.45 + rng() * 0.75 + course * 0.5) / Math.hypot(p.x, p.z);
    }
  }
  // Crags stand up behind the far castles and at the corners.
  for (const [x, z, s] of [
    [-16.2, -8.6, 1.7], [-15.0, -10.0, 1.4], [16.3, -8.4, 1.8], [14.8, -10.1, 1.4], [-17.0, 7.3, 1.4], [17.1, 7.2, 1.6],
    [-16.9, -4.8, 1.2], [17.0, -4.4, 1.3], ...SPRING, [-10.4, 10.3, 0.8], [10.9, 10.4, 0.9],
  ]) {
    out.crag.push({ x, z, y: Math.max(-1.2, groundHeight(x, z)) - 0.35, yaw: rng() * 6.28, scale: [s * (0.9 + rng() * 0.3), s * (0.7 + rng() * 0.5), s * (0.9 + rng() * 0.3)], lean: (rng() - 0.5) * 0.3 });
  }
  // Crags that stand on the board itself, each filling its tile.
  HEX_MAP.forEach((row, y) =>
    [...row].forEach((symbol, cx) => {
      if (symbol !== 'm') return;
      const [x, z] = cellToWorld(cx, y);
      for (const [dx, dz, s] of [[0.05, -0.08, 0.5], [-0.34, 0.2, 0.3], [0.38, 0.22, 0.26]])
        out.crag.push({ x: x + dx, z: z + dz, y: groundHeight(x + dx, z + dz) - 0.16 * s, yaw: rng() * 6.28, scale: [s, s * (0.85 + rng() * 0.35), s], lean: (rng() - 0.5) * 0.24 });
    }),
  );
  // Boulders along the edge, in the river and scattered by the paths, always in twos and threes.
  const heap = (x: number, z: number, s: number) => {
    for (let i = 0; i < 3; i++) {
      const bx = x + (rng() - 0.5) * s * 2.2;
      const bz = z + (rng() - 0.5) * s * 2.2;
      const k = s * (1 - i * 0.27) * (0.8 + rng() * 0.4);
      out.boulder.push({ x: bx, z: bz, y: groundHeight(bx, bz) - k * 0.12, yaw: rng() * 6.28, scale: [k, k * (0.7 + rng() * 0.4), k], lean: (rng() - 0.5) * 0.5 });
    }
  };
  for (let a = 0.1; a < Math.PI * 2; a += 0.17 + rng() * 0.16) {
    const p = rim(a, 0.45 + rng() * 0.5);
    if (riverDistance(p.x, p.z) > 1.1) heap(p.x, p.z, 0.42 + rng() * 0.4);
  }
  for (const z of LAND.river ? [-8.6, -6.9, -4.2, -2.8, -0.2, 2.9, 4.3, 7.0, 8.8] : []) {
    const s = rng() < 0.5 ? -1 : 1;
    heap(riverX(z) + s * (RIVER_HALF + 0.14), z, 0.24 + rng() * 0.12);
  }
  for (const [x, z] of MAP.id !== 'vale' ? [] : [[-7.4, -1.6], [7.0, -2.9], [-3.4, 6.6], [11.6, 0.9], [-10.6, 2.7], [5.2, 7.0], [-4.2, -6.2], [3.0, 3.4]]) heap(x, z, 0.2 + rng() * 0.1);
  return out;
})();
/** Rock with moss where it faces the sky. */
function rockMaterial(maps: Maps, moss = 0.5): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map: maps.color, normalMap: maps.normal, roughness: 0.94 });
  m.color.setRGB(...LAND.rock);
  m.normalScale.set(1.1, -1.1);
  const uMoss = { value: moss };
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, depthUniforms, { uMoss });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRockPos;\nvarying vec3 vRockN;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vec4 ddPos = vec4(position, 1.0);
         vec3 ddN = normal;
         #ifdef USE_INSTANCING
           ddPos = instanceMatrix * ddPos;
           ddN = mat3(instanceMatrix) * ddN;
         #endif
         vRockPos = (modelMatrix * ddPos).xyz;
         vRockN = normalize(mat3(modelMatrix) * ddN);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uMoss;\nuniform float uTime;\nvarying vec3 vRockPos;\nvarying vec3 vRockN;\n${DEPTH_GLSL}`)
      .replace(
        '#include <color_fragment>',
        `float ddUp = smoothstep(0.45, 0.85, vRockN.y + (diffuseColor.r - 0.3) * 0.5);
         diffuseColor.rgb = mix(diffuseColor.rgb, ${LAND.cover.tone}, min(1.0, ddUp * uMoss * ${LAND.cover.strength.toFixed(2)}) * smoothstep(-2.6, -0.6, vRockPos.y));
         // Down in the gorge everything fades into the mist.
         diffuseColor.rgb *= mix(0.6, 1.0, smoothstep(-4.0, -0.8, vRockPos.y));`,
      )
      .replace('#include <opaque_fragment>', `outgoingLight = sink(outgoingLight, vRockPos);\n#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'hex-rock';
  return m;
}

function Family({ name, moss }: { name: RockName; moss: number }) {
  const shapes = useShapes(name);
  const maps = useMaps(name);
  const material = useMemo(() => rockMaterial(maps, moss), [maps, moss]);
  const refs = useRef<(THREE.InstancedMesh | null)[]>([]);
  const lists = useMemo(() => shapes.map((_, i) => ROCKS[name].filter((_, j) => j % shapes.length === i)), [shapes, name]);
  useLayoutEffect(() => {
    const o = new THREE.Object3D();
    lists.forEach((list, k) => {
      const mesh = refs.current[k];
      if (!mesh) return;
      list.forEach((s, i) => {
        o.position.set(s.x, s.y, s.z);
        o.rotation.set(s.lean, s.yaw, s.lean * 0.7, 'YXZ');
        o.scale.set(...s.scale);
        o.updateMatrix();
        mesh.setMatrixAt(i, o.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    });
  }, [lists]);
  return (
    <>
      {shapes.map((g, i) => (
        <instancedMesh
          key={i}
          ref={(m) => {
            refs.current[i] = m;
          }}
          args={[g, material, lists[i].length]}
          castShadow={name !== 'cliff'}
          receiveShadow
        />
      ))}
    </>
  );
}

export function Rocks() {
  return (
    <>
      <Family name="cliff" moss={0.75} />
      <Family name="crag" moss={0.6} />
      <Family name="boulder" moss={0.5} />
    </>
  );
}
