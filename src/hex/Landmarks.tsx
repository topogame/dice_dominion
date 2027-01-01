import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { BonusType, PlayerColor, UnitKind } from '../types/GameTypes';
import { strikeOdds } from '../core/HexAi';
import { REBEL } from '../core/HexGrid';
import { COARSE_POINTER } from '../scene/view';
import { say, useSettings } from '../settings';
import { currentPlayer, useGame } from '../state/game';
import { cellToWorld } from '../theme';
import { useMaps, useShapes, type PropName } from './assets';
import { flameGeometry, flameMaterial } from './Castles';
import { BRIDGES, CASTLES, TOWER, groundHeight } from './map';
import { kindText } from './HexHud';
import { TEAM_LIGHT, propMaterial, uTime } from './materials';
import { kindCanvas } from './banners';

/** Light that stands in the air: a shaft over the tower, a haze over a crystal. Always turned to the camera. */
export function haloMaterial(color: string, power: number, shaft: boolean) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime, uColor: { value: new THREE.Color(color).multiplyScalar(power) } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 at = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec2 size = vec2(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz));
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 up = ${shaft ? 'vec3(0.0, 1.0, 0.0)' : 'vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1])'};
        gl_Position = projectionMatrix * viewMatrix * vec4(at.xyz + right * position.x * size.x + up * position.y * size.y, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float breathe = 0.9 + 0.1 * sin(uTime * 1.6);
        ${
          shaft
            ? 'float m = exp(-p.x * p.x * 26.0) * smoothstep(-1.0, -0.7, p.y) * pow(max(0.0, 0.5 - p.y * 0.5), 1.4);'
            : 'float m = exp(-dot(p, p) * 4.2) - 0.015;'
        }
        gl_FragColor = vec4(uColor * max(0.0, m) * breathe, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
const plane = new THREE.PlaneGeometry(2, 2);

/** Sparks that climb and fade, for the tower and the prizes. */
export function Motes({ count, radius, height, color, size = 0.05 }: { count: number; radius: number; height: number; color: string; size?: number }) {
  const { geometry, material } = useMemo(() => {
    const seeds = new Float32Array(count * 3);
    for (let i = 0; i < count * 3; i++) seeds[i] = Math.random();
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(seeds, 3));
    const material = new THREE.ShaderMaterial({
      uniforms: { uTime, uColor: { value: new THREE.Color(color).multiplyScalar(2.4) }, uBox: { value: new THREE.Vector3(radius, height, size) } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uBox;
        varying float vFade;
        void main() {
          float k = fract(position.y + uTime * (0.05 + position.z * 0.07));
          float a = position.x * 6.2831 + uTime * (0.3 + position.z * 0.4);
          float r = uBox.x * (0.35 + position.z * 0.65);
          vec4 mv = modelViewMatrix * vec4(cos(a) * r, k * uBox.y, sin(a) * r, 1.0);
          vFade = sin(k * 3.1416) * (0.6 + 0.4 * sin(uTime * 5.0 + position.x * 40.0));
          gl_Position = projectionMatrix * mv;
          gl_PointSize = max(1.5, uBox.z * projectionMatrix[1][1] * 900.0 / -mv.z);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        varying float vFade;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          gl_FragColor = vec4(uColor * vFade * smoothstep(1.0, 0.1, d), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    return { geometry, material };
  }, [count, radius, height, color, size]);
  return <points geometry={geometry} material={material} frustumCulled={false} renderOrder={6} />;
}

/** The crystal tower in the middle of the map: nobody's, and the light everyone fights by. */
export function Tower() {
  const [geometry] = useShapes('tower');
  const maps = useMaps('tower');
  const look = useMemo(
    () => ({
      stone: propMaterial(maps, { glow: '#4aa4ff', glowPower: 2.6, brighten: 1.7 }),
      halo: haloMaterial('#3f8dff', 0.62, false),
      shaft: haloMaterial('#6fb4ff', 0.75, true),
      ring: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.55, 1.35, 2.9), transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }),
    }),
    [maps],
  );
  const rings = useRef<THREE.Group>(null!);
  const top = useMemo(() => {
    geometry.computeBoundingBox();
    return geometry.boundingBox!.max.y;
  }, [geometry]);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    rings.current.children.forEach((r, i) => {
      r.position.y = top * (0.42 + i * 0.12) + Math.sin(t * 0.9 + i * 2) * 0.07;
      r.rotation.set(Math.PI / 2 + Math.sin(t * 0.5 + i) * 0.09, Math.cos(t * 0.4 + i) * 0.09, t * (i ? -0.4 : 0.3));
    });
  });
  // Its steps end where its own tile does, so the tiles round it stay free to see and to tap.
  const s = 0.98;
  return (
    <group position={[TOWER.x, groundHeight(TOWER.x, TOWER.z) - 0.03, TOWER.z]} scale={s}>
      <mesh geometry={geometry} material={look.stone} castShadow receiveShadow />
      <mesh geometry={plane} material={look.halo} position={[0, top * 0.55, 0]} scale={[1.7, 1.9, 1]} renderOrder={5} />
      <mesh geometry={plane} material={look.shaft} position={[0, top * 1.05, 0]} scale={[0.5, 1.9, 1]} renderOrder={5} />
      <group ref={rings}>
        {[0.62, 0.8].map((r) => (
          <mesh key={r} material={look.ring} renderOrder={5}>
            <torusGeometry args={[r, 0.008, 4, 64, 5.2]} />
          </mesh>
        ))}
      </group>
      <Motes count={34} radius={0.85} height={top * 1.15} color="#7cc0ff" />
    </group>
  );
}

export function Bridges() {
  const [geometry] = useShapes('bridge');
  const maps = useMaps('bridge');
  const material = useMemo(() => propMaterial(maps, { brighten: 1.3 }), [maps]);
  return (
    <>
      {BRIDGES.map((b) => (
        <mesh key={`${b.x},${b.y}`} geometry={geometry} material={material} position={[b.wx, -0.02, b.wz]} rotation-y={b.turn} scale={[0.87, 1, 1.15]} castShadow receiveShadow />
      ))}
    </>
  );
}

/** What each prize looks like on the map. */
const PRIZES: Record<BonusType, { prop: PropName; glow: string; size: number; flame?: number }> = {
  speed: { prop: 'crystals', glow: '#4aa4ff', size: 1.05 },
  attack: { prop: 'shrine', glow: '#ffae3c', size: 1.0, flame: 0.62 },
  defense: { prop: 'ruin', glow: '#ffb45c', size: 1.0 },
  bridge: { prop: 'ruin', glow: '#ffb45c', size: 1.0 },
};

function Prize({ x, y, bonus }: { x: number; y: number; bonus: BonusType }) {
  const spec = PRIZES[bonus];
  const [geometry] = useShapes(spec.prop);
  const maps = useMaps(spec.prop);
  const look = useMemo(
    () => ({
      body: propMaterial(maps, { glow: spec.glow, glowPower: 2.4, brighten: 1.7, fire: 2.6 }),
      halo: haloMaterial(spec.glow, 0.42, false),
      flame: spec.flame ? flameMaterial() : null,
    }),
    [maps, spec],
  );
  const flame = useRef<THREE.InstancedMesh>(null);
  const [top, reach] = useMemo(() => {
    geometry.computeBoundingBox();
    const b = geometry.boundingBox!;
    return [b.max.y, Math.max(b.max.x - b.min.x, b.max.z - b.min.z)];
  }, [geometry]);
  useEffect(() => {
    const m = new THREE.Matrix4();
    const s = spec.flame ?? 1;
    flame.current?.setMatrixAt(0, m.makeScale(s, s, s).setPosition(0, top * 0.5, 0));
    if (flame.current) flame.current.instanceMatrix.needsUpdate = true;
  }, [spec, top]);
  const [wx, wz] = cellToWorld(x, y);
  // Every prize fills its tile about equally, whatever size its model came out.
  const scale = (1.22 * spec.size) / reach;
  return (
    <group position={[wx, groundHeight(wx, wz) - 0.02, wz]}>
      <group scale={scale}>
        <mesh geometry={geometry} material={look.body} castShadow receiveShadow />
        {look.flame && <instancedMesh ref={flame} args={[flameGeometry, look.flame, 1]} frustumCulled={false} renderOrder={5} />}
      </group>
      <mesh geometry={plane} material={look.halo} position={[0, 0.42, 0]} scale={[0.95, 0.85, 1]} renderOrder={5} />
      <Motes count={14} radius={0.5} height={1.25} color={spec.glow} />
    </group>
  );
}

export function Prizes() {
  const gs = useGame((s) => s.gs);
  useGame((s) => s.version);
  return (
    <>
      {gs.chests
        .filter((c) => !c.isCollected)
        .map((c) => (
          <Prize key={`${c.x},${c.y}`} x={c.x} y={c.y} bonus={c.bonusType} />
        ))}
    </>
  );
}

// ── Marks over the tiles of a fight ────────────────────────────────────
/** Crossed swords, as they hang over a tile that can be struck. */
function swordsPicture(): THREE.CanvasTexture {
  const S = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const ctx = canvas.getContext('2d')!;
  ctx.translate(S / 2, S / 2);
  ctx.shadowColor = '#ff7a2a';
  ctx.shadowBlur = 9;
  for (const side of [1, -1]) {
    ctx.save();
    ctx.rotate((side * Math.PI) / 4);
    ctx.fillStyle = '#fff3dc';
    ctx.beginPath();
    ctx.moveTo(0, -50);
    ctx.lineTo(6, -40);
    ctx.lineTo(6, 20);
    ctx.lineTo(-6, 20);
    ctx.lineTo(-6, -40);
    ctx.fill();
    ctx.fillRect(-16, 20, 32, 6);
    ctx.fillRect(-3.5, 26, 7, 15);
    ctx.beginPath();
    ctx.arc(0, 45, 6, 0, 7);
    ctx.fill();
    ctx.restore();
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** An arrow along +X, one unit long, brightening towards its head. */
function arrowMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime },
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        float x = vUv.x;
        float y = abs(vUv.y - 0.5) * 2.0;
        float shaft = smoothstep(0.26, 0.12, y) * step(x, 0.7) * smoothstep(0.0, 0.2, x);
        float head = smoothstep(0.02, -0.04, y - (1.0 - x) / 0.34) * step(0.66, x);
        float run = 0.7 + 0.5 * smoothstep(0.25, 0.0, abs(fract(x - uTime * 0.9) - 0.5));
        float m = max(shaft * (0.35 + x * 0.6), head);
        gl_FragColor = vec4(mix(vec3(0.35, 0.8, 1.6), vec3(1.7, 0.75, 0.25), x) * m * run, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** The chance of winning, written on a small plate; made once per value. */
const plates = new Map<string, THREE.SpriteMaterial>();
function plate(text: string, good: number) {
  const known = plates.get(text);
  if (known) return known;
  const c = document.createElement('canvas');
  c.width = 160;
  c.height = 72;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgba(8,11,17,0.9)';
  ctx.strokeStyle = good >= 0.6 ? '#8fe08a' : good >= 0.45 ? '#f0d28a' : '#ff8a6a';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.roundRect(4, 4, 152, 64, 18);
  ctx.fill();
  ctx.stroke();
  ctx.font = '700 44px "Spectral", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = ctx.strokeStyle;
  ctx.fillText(text, 80, 39);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.SpriteMaterial({ map, depthTest: false, depthWrite: false, transparent: true, toneMapped: false });
  plates.set(text, m);
  return m;
}

// ── Under the finger ───────────────────────────────────────────────────
const sprite = (canvas: HTMLCanvasElement) => {
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.SpriteMaterial({ map, depthTest: false, depthWrite: false, transparent: true, toneMapped: false });
};
const signs = new Map<string, THREE.SpriteMaterial>();
/** The sign of a kind of squad, to hang over the tile it is meant for. */
function signOf(team: PlayerColor, kind: UnitKind) {
  const key = `${team} ${kind}`;
  if (!signs.has(key)) signs.set(key, sprite(kindCanvas(team, kind)));
  return signs.get(key)!;
}
const names = new Map<string, { material: THREE.SpriteMaterial; wide: number }>();
/** A plate that says what a squad is and what it can do. */
function nameplate(title: string, sub: string, tone: string) {
  const key = `${title} ${sub} ${tone}`;
  const known = names.get(key);
  if (known) return known;
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d')!;
  const big = '700 46px "Spectral", Georgia, serif';
  const small = '500 34px "Spectral", Georgia, serif';
  ctx.font = big;
  const a = ctx.measureText(title).width;
  ctx.font = small;
  c.width = Math.ceil(Math.max(a, ctx.measureText(sub).width) + 64);
  c.height = 128;
  ctx.fillStyle = 'rgba(8,11,17,0.94)';
  ctx.strokeStyle = tone;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.roundRect(4, 4, c.width - 8, 120, 20);
  ctx.fill();
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = big;
  ctx.fillStyle = '#fff3d9';
  ctx.fillText(title, c.width / 2, 43);
  ctx.font = small;
  ctx.fillStyle = '#cfc3a8';
  ctx.fillText(sub, c.width / 2, 90);
  const made = { material: sprite(c), wide: c.width / 128 };
  names.set(key, made);
  return made;
}

/** What the finger, or the pointer, is on: the squad about to be set down there, or the name of the one that stands there. */
export function Aim() {
  useSettings((s) => s.lang);
  useGame((s) => s.version);
  const hover = useGame((s) => s.hover);
  const phase = useGame((s) => s.phase);
  const kind = useGame((s) => s.kind);
  const valid = useGame((s) => s.valid);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const mark = useRef<THREE.Sprite>(null);
  // A mouse passes over many squads; only the one it rests on is named.
  const [rested, setRested] = useState<string | null>(null);
  useEffect(() => {
    setRested(null);
    const t = setTimeout(() => setRested(hover), COARSE_POINTER ? 120 : 380);
    return () => clearTimeout(t);
  }, [hover]);
  useFrame(({ clock }) => {
    if (mark.current) mark.current.position.y = 1.62 + Math.sin(clock.elapsedTime * 5) * 0.06;
  });
  if (!hover || phase === 'combat' || phase === 'over') return null;
  const { grid, gs, tappable } = useGame.getState();
  const [x, y] = hover.split(',').map(Number);
  const cell = grid[y]?.[x];
  if (!cell) return null;
  const [wx, wz] = cellToWorld(x, y);
  if (phase === 'placing' && valid.has(hover)) return <sprite ref={mark} material={signOf(currentPlayer(gs).color, kind)} position={[wx, 1.62, wz]} scale={[0.95, 1.064, 1]} renderOrder={22} />;
  if (rested !== hover || tappable.has(hover) || cell.type !== 'unit' || !cell.ownerId) return null;
  const raider = cell.ownerId === REBEL;
  const { name, sub } = raider ? { name: say('Barbarians', 'Barbarlar'), sub: say('attack everybody', 'herkese saldırır') } : kindText(cell.kind ?? 'rider');
  const tone = TEAM_LIGHT[gs.players[cell.ownerId]?.color ?? 'purple'];
  const { material, wide } = nameplate(name, sub, tone);
  // As large on screen wherever the camera is.
  const unit = (2 * Math.tan(((camera as THREE.PerspectiveCamera).fov * Math.PI) / 360) * camera.position.length()) / size.height;
  const tall = unit * (COARSE_POINTER ? 46 : 50);
  return <sprite material={material} position={[wx, 2.1, wz]} scale={[tall * wide, tall, 1]} center={[0.5, 0]} renderOrder={23} />;
}

export function Marks() {
  const lang = useSettings((s) => s.lang);
  const targets = useGame((s) => s.targets);
  const selected = useGame((s) => s.selected);
  const phase = useGame((s) => s.phase);
  const look = useMemo(
    () => ({
      swords: new THREE.SpriteMaterial({ map: swordsPicture(), color: new THREE.Color(1.5, 1.05, 0.7), depthTest: false, depthWrite: false, transparent: true }),
      arrow: arrowMaterial(),
      strip: new THREE.PlaneGeometry(1, 0.42).rotateX(-Math.PI / 2),
    }),
    [],
  );
  const group = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    group.current?.children.forEach((s, i) => (s.position.y = (s.userData.y as number) + Math.sin(clock.elapsedTime * 2.6 + i) * 0.05));
  });
  if (phase !== 'attacking' || !targets.size) return null;
  const point = (key: string) => {
    const [x, y] = key.split(',').map(Number);
    return cellToWorld(x, y);
  };
  const from = selected ? point(selected) : null;
  const { grid, gs } = useGame.getState();
  /** Where the swords hang: over a squad, or clear of a castle's gate. */
  const list = [...targets].map((key) => {
    const [x, y] = key.split(',').map(Number);
    const castle = grid[y][x].isCastle ? CASTLES[Number(grid[y][x].ownerId!.slice(-1)) - 1] : null;
    return castle ? { x: castle.x, z: castle.z + 1.9, up: 1.72, size: 1.15, castle: true } : { x: point(key)[0], z: point(key)[1], up: 1.42, size: 0.72, castle: false };
  });
  const odds = [...targets].map((key) => {
    if (!selected) return null;
    const [fx, fy] = selected.split(',').map(Number);
    const [x, y] = key.split(',').map(Number);
    const p = strikeOdds(grid, gs, { x: fx, y: fy }, { x, y }, currentPlayer(gs).id);
    const n = Math.round(p * 100);
    return plate(lang === 'tr' ? `%${n}` : `${n}%`, p);
  });
  return (
    <>
      {list.map(({ x, z, castle }, i) => odds[i] && <sprite key={`p${x},${z}`} material={odds[i]!} position={[x, castle ? 0.72 : 0.52, castle ? z : z + 0.35]} scale={COARSE_POINTER || castle ? [1.02, 0.46, 1] : [0.86, 0.39, 1]} renderOrder={21} />)}
      <group ref={group}>
        {list.map(({ x, z, up, size }) => (
          <sprite key={`${x},${z}`} material={look.swords} position={[x, up, z]} userData={{ y: up }} scale={size} renderOrder={20} />
        ))}
      </group>
      {from &&
        [...targets].map(point).map(([x, z]) => {
          const dx = x - from[0];
          const dz = z - from[1];
          return (
            <mesh
              key={`a${x},${z}`}
              geometry={look.strip}
              material={look.arrow}
              position={[from[0] + dx * 0.52, 0.42, from[1] + dz * 0.52]}
              rotation-y={-Math.atan2(dz, dx)}
              scale={[0.95, 1, 1]}
              renderOrder={8}
            />
          );
        })}
    </>
  );
}
