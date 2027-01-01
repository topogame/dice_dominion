import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { useTexture } from '@react-three/drei';
import * as THREE from 'three';
import type { KingdomColor } from '../types/GameTypes';
import { mulberry32 } from '../theme';
import { useSettings } from '../settings';
import { fx, personOf, useGame } from '../state/game';
import { usePeople } from '../state/people';
import { url, useMaps, useShapes } from './assets';
import { bannerCanvas, read } from './banners';
import { LITE, SMOKE, battle, puff } from './battle';
import { CASTLES, CASTLE_SCALE } from './map';
import { TEAM_CLOTH, TEAM_LIGHT, propMaterial, uTime } from './materials';

/** The torch bowls on the walls, as castle.py builds them: across, back, up. */
export const POSTS: [number, number, number][] = [
  [-1.75, 1.2, 0.76], [-0.6, 1.62, 0.76], [0.7, 1.6, 0.76], [1.8, 1.15, 0.76], [1.98, -0.5, 0.76],
  [1.15, -1.28, 0.76], [-1.95, -0.55, 0.76], [-1.15, -1.28, 0.76], [0.42, -1.52, 0.66], [-0.42, -1.52, 0.66],
];
/** The order of the kingdoms on the banner sheet (scripts/hex-banners.mjs). */
const BANNERS: KingdomColor[] = ['blue', 'yellow', 'green', 'red'];

const HIT_TIME = 0.55;
const FALL_TIME = 1.7;

// ── Fire ───────────────────────────────────────────────────────────────
/** A flame that always faces the camera, licking upwards; many are drawn at once. */
export function flameMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying float vSeed;
      void main() {
        vUv = uv;
        vec4 at = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vSeed = fract(at.x * 3.17 + at.z * 1.93);
        float size = length(instanceMatrix[0].xyz) * length(modelMatrix[0].xyz);
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 up = normalize(vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]) + vec3(0.0, 0.6, 0.0));
        vec3 p = at.xyz + (right * position.x + up * position.y) * size;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying float vSeed;
      void main() {
        vec2 p = vec2((vUv.x - 0.5) * 2.0, vUv.y * 2.0 - 0.62);
        float t = uTime * 3.2 + vSeed * 40.0;
        // The glow round the flame.
        float glow = exp(-dot(p, p) * 5.5) * (0.42 + 0.05 * sin(t * 1.7));
        // The flame itself, narrowing upwards and swaying at its tip.
        float h = clamp(p.y / 0.95, -0.3, 1.2);
        float sway = (sin(t + p.y * 5.0) * 0.07 + sin(t * 2.3 + p.y * 9.0) * 0.04) * max(h, 0.0);
        float w = 0.2 * (1.0 - h) * (0.75 + 0.35 * smoothstep(-0.25, 0.15, h));
        float body = smoothstep(w, w * 0.25, abs(p.x - sway)) * smoothstep(-0.24, -0.05, p.y) * smoothstep(1.0, 0.55, h);
        vec3 c = vec3(1.0, 0.46, 0.12) * glow + mix(vec3(2.6, 0.9, 0.16), vec3(3.2, 2.3, 1.1), smoothstep(0.6, 0.0, h)) * body;
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
export const flameGeometry = new THREE.PlaneGeometry(1, 1).translate(0, 0.19, 0);

// ── Cloth ──────────────────────────────────────────────────────────────
/** Cloth in the wind: held along its top (banners) or its left side (pennants). */
function clothMaterial(map: THREE.Texture | null, color: string, hangs: boolean) {
  const m = new THREE.MeshStandardMaterial({ map, color, roughness: 0.85, side: THREE.DoubleSide, alphaTest: map ? 0.5 : 0, emissive: color, emissiveIntensity: map ? 0.16 : 0.12, emissiveMap: map });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace(
      '#include <begin_vertex>',
      `vec3 transformed = position;
       float seed = modelMatrix[3][0] * 1.3 + modelMatrix[3][2];
       ${
         hangs
           ? 'float loose = 1.0 - uv.y; transformed.z += (sin(uTime * 1.9 + seed + loose * 3.0 + uv.x * 2.0) * 0.07 + 0.05) * loose;'
           : 'float loose = uv.x; transformed.z += sin(uTime * 5.0 + seed - loose * 6.0) * 0.13 * loose; transformed.y += sin(uTime * 3.1 + seed - loose * 4.0) * 0.07 * loose - loose * loose * 0.08;'
       }`,
    );
  };
  m.customProgramCacheKey = () => `cloth-${hangs}`;
  return m;
}

/** A long pennant that runs out to two points. */
const pennantGeometry = (() => {
  const g = new THREE.PlaneGeometry(1.15, 0.36, 12, 2).translate(0.575, 0, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) / 1.15;
    const v = p.getY(i) / 0.18; // -1 … 1
    // Narrows along its length; the middle is cut back at the end.
    p.setY(i, p.getY(i) * (1 - u * 0.5));
    if (Math.abs(v) < 0.5) p.setX(i, p.getX(i) * (1 - u * u * 0.24));
  }
  return g;
})();
const poleGeometry = new THREE.CylinderGeometry(0.018, 0.024, 1, 6).translate(0, 0.5, 0);
const poleMaterial = new THREE.MeshStandardMaterial({ color: '#4a3621', roughness: 0.7 });
const knobGeometry = new THREE.OctahedronGeometry(0.05);
const goldMaterial = new THREE.MeshStandardMaterial({ color: '#d9a441', roughness: 0.35, metalness: 0.8, emissive: '#6b4512', emissiveIntensity: 0.5 });

// ── Hit points ─────────────────────────────────────────────────────────
const gemGeometry = new THREE.OctahedronGeometry(0.155);
const gemOff = new THREE.MeshStandardMaterial({ color: '#1b1d22', roughness: 0.5, metalness: 0.3 });

// ── Damage ─────────────────────────────────────────────────────────────
/** Where a castle catches fire, one place more for every hit it has taken: across, up, back. */
const WOUNDS: [number, number, number][] = [[0.95, 1.25, -0.35], [-1.05, 1.1, 0.35], [0.35, 1.75, 0.5], [-0.35, 0.85, -0.95], [1.3, 0.9, 0.7]];
/** Lets smoke rise from some places, a puff now and then. */
function useSmoke(spots: [number, number, number][], thick: number) {
  const next = useRef(0);
  useFrame(() => {
    if (!spots.length || battle.time < next.current) return;
    next.current = battle.time + (LITE ? 0.34 : 0.2) / Math.min(3, spots.length);
    const [x, y, z] = spots[Math.floor(Math.random() * spots.length)];
    puff({ kind: SMOKE, at: [x + (Math.random() - 0.5) * 0.2, y + 0.3, z], v: [0.22 + Math.random() * 0.2, 0.75 + Math.random() * 0.4, -0.1], life: 2.6 + Math.random(), size: [0.14, 0.62 + Math.random() * 0.4], color: Math.random() < 0.5 ? '#2b2724' : '#4a443d', alpha: thick, drag: 0.35 });
  });
}

interface CastleProps {
  index: number;
  playerId: string;
  team: KingdomColor;
  hp: number;
  maxHp: number;
  /** Set once the castle has been destroyed and is sinking into the ground. */
  falling?: boolean;
}

function Castle({ index, playerId, team, hp, maxHp, falling = false }: CastleProps) {
  const [geometry] = useShapes(`castle_${team}`);
  const maps = useMaps(`castle_${team}`);
  const sheet = useTexture(url('banners.webp'));
  useGame((s) => s.gs);
  useSettings((s) => s.flag);
  usePeople();
  /** The banner its player has made, if there is one. */
  const flag = personOf(team)?.flag ?? '';
  const body = useRef<THREE.Group>(null!);
  const flames = useRef<THREE.InstancedMesh>(null!);
  const gems = useRef<THREE.Group>(null!);
  const hitAt = useRef(-10);
  const hitPending = useRef(false);
  const fallAt = useRef(-1);

  const cloth = useMemo(() => {
    const own = read(flag);
    const map = own ? new THREE.CanvasTexture(bannerCanvas(own, TEAM_LIGHT[team], 'flag', 256)) : sheet.clone();
    map.colorSpace = THREE.SRGBColorSpace;
    if (!own) {
      map.repeat.set(0.2, 1);
      map.offset.set(BANNERS.indexOf(team) * 0.2, 0);
    }
    map.anisotropy = 8;
    map.needsUpdate = true;
    return clothMaterial(map, '#ffffff', true);
  }, [sheet, team, flag]);
  const look = useMemo(() => {
    const light = new THREE.Color(TEAM_LIGHT[team]);
    // The keep's flagpole stands on the highest point of the model.
    const p = geometry.attributes.position;
    let top = 0;
    for (let i = 1; i < p.count; i++) if (p.getY(i) > p.getY(top)) top = i;
    return {
      stone: propMaterial(maps, { team: TEAM_CLOTH[team], fire: 3.4, glow: '#ffae4a', glowPower: 1.35, brighten: 1.4 }),
      pennant: clothMaterial(null, TEAM_CLOTH[team], false),
      flame: flameMaterial(),
      gem: new THREE.MeshStandardMaterial({ color: light, emissive: light, emissiveIntensity: 0.75, roughness: 0.25 }),
      top: new THREE.Vector3(p.getX(top), p.getY(top) - 0.12, p.getZ(top)),
    };
  }, [geometry, maps, team]);

  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    POSTS.forEach(([x, back, up], i) => {
      const s = 1.0;
      flames.current.setMatrixAt(i, m.makeScale(s, s, s).setPosition(x, up + 0.06, -back));
    });
    flames.current.instanceMatrix.needsUpdate = true;
  }, []);

  useEffect(
    () =>
      fx.on((e) => {
        if (e.type === 'castleHit' && e.playerId === playerId) hitPending.current = true;
      }),
    [playerId],
  );

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    if (hitPending.current) {
      hitPending.current = false;
      hitAt.current = t;
    }
    // A hit rattles the walls; a destroyed castle tilts and sinks out of sight.
    const rattle = Math.max(0, 1 - (t - hitAt.current) / HIT_TIME);
    let sink = 0;
    if (falling) {
      if (fallAt.current < 0) fallAt.current = t;
      sink = Math.min(1, (t - fallAt.current) / FALL_TIME);
    }
    const shake = rattle * rattle * 0.07 + (falling ? (1 - sink) * 0.05 : 0);
    body.current.position.set(Math.sin(t * 71) * shake, 0.06 - sink * sink * 4.4, Math.cos(t * 59) * shake);
    body.current.rotation.set(sink * 0.14, 0, Math.sin(t * 83) * shake * 0.6 + sink * 0.2);
    gems.current.children.forEach((g, i) => (g.rotation.y = t * 1.2 + i));
  });

  const spot = CASTLES[index];
  const wounds = falling ? 0 : maxHp - hp;
  const burning = useMemo(() => WOUNDS.slice(0, wounds).map(([x, y, z]): [number, number, number] => [spot.x + x * CASTLE_SCALE, y * CASTLE_SCALE, spot.z + z * CASTLE_SCALE]), [spot, wounds]);
  useSmoke(burning, 0.42);
  const fires = useRef<THREE.InstancedMesh>(null!);
  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    WOUNDS.forEach(([x, y, z], i) => fires.current.setMatrixAt(i, m.makeScale(1.25, 1.25, 1.25).setPosition(x, y, z)));
    fires.current.instanceMatrix.needsUpdate = true;
  }, []);
  // Banners hang from poles on the wall towers, one low at the front, one high at the back;
  // on the near castles both on the outer side, where no squad can stand behind them.
  const outer = index % 2 ? 1 : -1;
  const poles: { x: number; z: number; base: number; height: number; size: number }[] = [
    { x: outer * 1.94, z: 0.55, base: 0.7, height: 1.55, size: 0.62 },
    { x: outer * (index > 1 ? 1.75 : -1.75), z: -1.15, base: 0.7, height: 1.9, size: 0.58 },
  ];
  // What somebody has made themselves is there to be seen.
  if (flag)
    for (const p of poles) {
      p.height += 0.62;
      p.size *= 1.62;
    }

  return (
    <group name={`castle-player${index + 1}`} position={[spot.x, 0, spot.z]}>
      <group ref={body} scale={CASTLE_SCALE}>
        <mesh geometry={geometry} material={look.stone} castShadow receiveShadow />
        <instancedMesh ref={flames} args={[flameGeometry, look.flame, POSTS.length]} frustumCulled={false} renderOrder={5} />
        <instancedMesh ref={fires} args={[flameGeometry, look.flame, WOUNDS.length]} count={wounds} visible={wounds > 0} frustumCulled={false} renderOrder={6} />
        <group position={look.top}>
          <mesh geometry={poleGeometry} material={poleMaterial} scale={[0.9, 0.72, 0.9]} />
          <mesh geometry={pennantGeometry} material={look.pennant} position={[0.01, 0.54, 0]} rotation-y={-0.25} castShadow />
        </group>
        {poles.map((p, i) => (
          <group key={i} position={[p.x, p.base, p.z]}>
            <mesh geometry={poleGeometry} material={poleMaterial} scale={[1.5, p.height, 1.5]} castShadow />
            <mesh geometry={knobGeometry} material={goldMaterial} position={[0, p.height + 0.03, 0]} />
            <mesh geometry={poleGeometry} material={goldMaterial} position={[-p.size * 0.58, p.height - 0.1, 0.05]} rotation-z={-Math.PI / 2} scale={[1, p.size * 1.16, 1]} />
            <mesh material={cloth} position={[0, p.height - 0.1 - p.size * 0.75, 0.06]} castShadow>
              <planeGeometry args={[p.size, p.size * 1.5, 4, 8]} />
            </mesh>
          </group>
        ))}
        <group ref={gems} position={[0, 0.34, 2.12]}>
          {Array.from({ length: maxHp }, (_, i) => (
            <mesh key={i} geometry={gemGeometry} material={i < hp ? look.gem : gemOff} position={[(i - (maxHp - 1) / 2) * 0.36, 0, 0]} />
          ))}
        </group>
      </group>
    </group>
  );
}

// ── What is left ───────────────────────────────────────────────────────
const rubbleGeometry = new THREE.BoxGeometry(1, 1, 1);
const rubbleMaterial = new THREE.MeshStandardMaterial({ color: '#7d7a74', roughness: 0.95 });
const RUBBLE = 46;

/** A smoking heap of stone where a castle stood. */
function Remains({ index }: { index: number }) {
  const spot = CASTLES[index];
  const stones = useRef<THREE.InstancedMesh>(null!);
  const flames = useRef<THREE.InstancedMesh>(null!);
  const flame = useMemo(flameMaterial, []);
  const hot = useMemo(() => [0, 1, 2].map((i): [number, number, number] => [spot.x + Math.cos(i * 2.2 + index) * 0.85, 0.2, spot.z + Math.sin(i * 2.2 + index) * 0.7]), [spot, index]);
  useSmoke(hot, 0.5);
  useLayoutEffect(() => {
    const rng = mulberry32(31 + index);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const shade = new THREE.Color();
    for (let i = 0; i < RUBBLE; i++) {
      const a = rng() * 6.283;
      const r = Math.sqrt(rng()) * 1.75;
      const s = 0.14 + rng() * 0.3;
      // Heaped up towards the middle.
      const y = Math.max(0, 0.62 - r * 0.4) * rng() + s * 0.25;
      e.set(rng() * 0.9 - 0.45, rng() * 3, rng() * 0.9 - 0.45);
      m.compose(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r), q.setFromEuler(e), new THREE.Vector3(s * (1 + rng()), s * (0.6 + rng() * 0.5), s));
      stones.current.setMatrixAt(i, m);
      stones.current.setColorAt(i, shade.setScalar(0.35 + rng() * 0.6));
    }
    hot.forEach(([x, , z], i) => flames.current.setMatrixAt(i, m.makeScale(0.9, 0.9, 0.9).setPosition(x - spot.x, 0.3, z - spot.z)));
  }, [index, hot, spot]);
  return (
    <group name={`ruin-player${index + 1}`} position={[spot.x, 0, spot.z]}>
      <instancedMesh ref={stones} args={[rubbleGeometry, rubbleMaterial, RUBBLE]} castShadow receiveShadow />
      <instancedMesh ref={flames} args={[flameGeometry, flame, 3]} frustumCulled={false} renderOrder={6} />
    </group>
  );
}

/** One stone too small to see, so that the heap needs no preparing at the moment a castle falls. */
function FirstStone() {
  const stone = useRef<THREE.InstancedMesh>(null!);
  useLayoutEffect(() => {
    stone.current.setMatrixAt(0, new THREE.Matrix4().makeScale(0, 0, 0));
    stone.current.setColorAt(0, new THREE.Color('#ffffff'));
  }, []);
  return <instancedMesh ref={stone} args={[rubbleGeometry, rubbleMaterial, 1]} castShadow receiveShadow frustumCulled={false} />;
}

interface Fallen {
  playerId: string;
  team: KingdomColor;
}

export function Castles() {
  const gs = useGame((s) => s.gs);
  useGame((s) => s.version);
  // A destroyed castle leaves the game state at once, so its collapse is played from a local copy.
  const [fallen, setFallen] = useState<Fallen[]>([]);
  useEffect(
    () =>
      fx.on((e) => {
        if (e.type !== 'castleFall') return;
        const entry = { playerId: e.playerId, team: useGame.getState().gs.players[e.playerId].color as KingdomColor };
        setFallen((list) => [...list, entry]);
        setTimeout(() => setFallen((list) => list.filter((f) => f !== entry)), FALL_TIME * 1000 + 100);
      }),
    [],
  );
  const place = (id: string) => Number(id.slice(-1)) - 1;
  return (
    <>
      <FirstStone />
      {fallen.map((f) => (
        <Castle key={`fallen-${f.playerId}`} index={place(f.playerId)} playerId={f.playerId} team={f.team} hp={0} maxHp={0} falling />
      ))}
      {Object.values(gs.players)
        .filter((p) => !p.isAlive)
        .map((p) => (
          <Remains key={`r${p.id}`} index={place(p.id)} />
        ))}
      {Object.values(gs.players)
        .filter((p) => p.isAlive && p.castleMaxHP > 0)
        .map((p) => (
          <Castle key={p.id} index={place(p.id)} playerId={p.id} team={p.color as KingdomColor} hp={p.castleHP} maxHp={p.castleMaxHP} />
        ))}
    </>
  );
}
