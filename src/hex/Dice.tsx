import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { COARSE_POINTER } from '../scene/view';
import { fx, useGame, type DieId } from '../state/game';

// Landing times of the three bounces and the moment of rest, as fractions of a throw.
const T1 = 0.33;
const T2 = 0.6;
const T3 = 0.77;
const T_REST = 0.9;

// BoxGeometry face order is +X, -X, +Y, -Y, +Z, -Z. Opposite faces sum to 7.
const FACE_VALUES = [2, 5, 1, 6, 3, 4];
const PIPS: Record<number, [number, number][]> = {
  1: [[0.5, 0.5]],
  2: [[0.3, 0.3], [0.7, 0.7]],
  3: [[0.28, 0.28], [0.5, 0.5], [0.72, 0.72]],
  4: [[0.3, 0.3], [0.7, 0.3], [0.3, 0.7], [0.7, 0.7]],
  5: [[0.28, 0.28], [0.72, 0.28], [0.5, 0.5], [0.28, 0.72], [0.72, 0.72]],
  6: [[0.31, 0.26], [0.69, 0.26], [0.31, 0.5], [0.69, 0.5], [0.31, 0.74], [0.69, 0.74]],
};

/**
 * One face: a lacquered panel in a gold frame with gold pips. `part` picks the
 * colour, the glow (gold only) or the shine (gold is metal, lacquer is not).
 */
function face(value: number, body: string, part: 'color' | 'glow' | 'metal'): THREE.CanvasTexture {
  const S = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const ctx = canvas.getContext('2d')!;
  const gold = (x0: number, y0: number, x1: number, y1: number) => {
    if (part === 'metal') return '#0060ff';
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    const stops = part === 'glow' ? ['#7a4a10', '#c8842a', '#5e360a'] : ['#ffe9ad', '#e0a63c', '#8d5a17'];
    stops.forEach((c, i) => g.addColorStop(i / 2, c));
    return g;
  };
  ctx.fillStyle = part === 'color' ? gold(0, 0, S, S) : part === 'glow' ? '#2a1804' : '#0060ff';
  ctx.fillRect(0, 0, S, S);
  const panel = new Path2D();
  panel.roundRect(27, 27, S - 54, S - 54, 26);
  if (part === 'color') {
    const g = ctx.createRadialGradient(S / 2, S / 2, 20, S / 2, S / 2, S * 0.7);
    const c = new THREE.Color(body);
    g.addColorStop(0, `#${c.clone().multiplyScalar(1.5).getHexString()}`);
    g.addColorStop(1, `#${c.clone().multiplyScalar(0.5).getHexString()}`);
    ctx.fillStyle = g;
  } else ctx.fillStyle = part === 'glow' ? '#000' : '#005000';
  ctx.fill(panel);
  ctx.lineWidth = 3;
  ctx.strokeStyle = part === 'metal' ? '#0060ff' : gold(0, 0, 0, S);
  const inner = new Path2D();
  inner.roundRect(37, 37, S - 74, S - 74, 18);
  ctx.stroke(inner);
  const r = value === 1 ? 33 : 21;
  for (const [px, py] of PIPS[value]) {
    ctx.beginPath();
    ctx.arc(px * S, py * S, r, 0, Math.PI * 2);
    ctx.fillStyle = part === 'metal' ? '#0060ff' : part === 'glow' ? '#ffb04a' : gold(px * S - r, py * S - r, px * S + r, py * S + r);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = part === 'metal' ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function dieMaterials(body: string): THREE.MeshStandardMaterial[] {
  return FACE_VALUES.map((v) => {
    const shine = face(v, body, 'metal');
    return new THREE.MeshStandardMaterial({
      map: face(v, body, 'color'),
      emissiveMap: face(v, body, 'glow'),
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: 1.25,
      metalnessMap: shine,
      roughnessMap: shine,
      metalness: 0.85,
      roughness: 0.9,
      envMapIntensity: 1.6,
    });
  });
}

/** Orientation that turns the face showing `value` towards +Y. */
function faceUp(value: number): THREE.Quaternion {
  const e = new THREE.Euler();
  switch (value) {
    case 2: e.set(0, 0, Math.PI / 2); break;
    case 5: e.set(0, 0, -Math.PI / 2); break;
    case 3: e.set(-Math.PI / 2, 0, 0); break;
    case 4: e.set(Math.PI / 2, 0, 0); break;
    case 6: e.set(Math.PI, 0, 0); break;
    default: e.set(0, 0, 0);
  }
  return new THREE.Quaternion().setFromEuler(e);
}

const ringMaterial = () =>
  new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color() }, uTime: { value: 0 }, uAlpha: { value: 0 }, uPulse: { value: 1 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uTime, uAlpha, uPulse;
      varying vec2 vUv;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        float a = atan(p.y, p.x);
        float line = smoothstep(0.03, 0.0, abs(r - 0.82)) + smoothstep(0.016, 0.0, abs(r - 0.7)) * 0.6;
        float ticks = smoothstep(0.04, 0.0, abs(r - 0.76)) * step(0.62, fract(a * 12.0 / 6.2831 + uTime * 0.15));
        float ripple = smoothstep(0.08, 0.0, abs(r - uPulse)) * (1.0 - uPulse) * 2.0;
        float glow = smoothstep(1.0, 0.0, r) * 0.4 + exp(-abs(r - 0.82) * 14.0) * 0.4 * step(r, 1.0);
        gl_FragColor = vec4(uColor * (line * 1.6 + ticks + ripple + glow) * uAlpha, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });

const qSpinA = new THREE.Quaternion();
const qSpinB = new THREE.Quaternion();
const qYaw = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);
const cube = new RoundedBoxGeometry(1, 1, 1, 5, 0.12);
const plane = new THREE.PlaneGeometry(1, 1);
const WHITE = new THREE.Color('#ffffff');

/** One die: `main` is thrown for new squads; `atk` and `def` are the pair of a fight. */
function Die({ id }: { id: DieId }) {
  const main = id === 'main';
  const group = useRef<THREE.Group>(null!);
  const die = useRef<THREE.Mesh>(null!);
  const disc = useRef<THREE.Mesh>(null!);
  const materials = useMemo(() => dieMaterials(main ? '#141218' : '#b9b9c4'), [main]);
  const ring = useMemo(ringMaterial, []);
  const anim = useRef({
    rollId: 0, t0: -10, bounces: 0, pulseAt: -10, scale: 0,
    final: new THREE.Quaternion(), axisA: new THREE.Vector3(1, 0, 0), axisB: new THREE.Vector3(0, 0, 1), start: [0, 0] as [number, number],
  });

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    const d = useGame.getState().dice[id];
    const a = anim.current;
    // The big die lands on open ground; a fight's dice hang over the heads of the squads.
    // The big one is larger on a phone, where the whole board is small; a fight is seen from close by.
    const size = main ? (COARSE_POINTER ? 2.1 : 1.7) : 0.56;
    const floor = main ? 0.1 : 1.35;

    if (d.rollId !== a.rollId) {
      a.rollId = d.rollId;
      a.t0 = t;
      a.bounces = 0;
      a.final.copy(faceUp(d.value)).premultiply(qYaw.setFromAxisAngle(UP, 0.35 + (Math.random() - 0.5) * 0.5));
      a.axisA.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      a.axisB.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      // The big die is thrown in from the player's side of the table.
      a.start = main ? [0, 10.5] : [d.at[0] + (Math.random() - 0.5) * 0.5, d.at[1] + (Math.random() - 0.5) * 0.5];
      ring.uniforms.uColor.value.set(d.color);
      if (!main) materials.forEach((m) => m.color.set(d.color).lerp(WHITE, 0.3));
    }

    const target = d.visible ? 1 : 0;
    a.scale += (target - a.scale) * Math.min(1, delta * (target ? 14 : 9));
    group.current.visible = a.scale > 0.01;
    if (!group.current.visible) return;

    const k = (t - a.t0) / d.duration;
    // A drop followed by three shrinking bounces.
    let h: number;
    if (k < T1) h = (main ? 3.4 : 4.5) * (1 - (k / T1) ** 2);
    else if (k < T2) {
      const u = (k - T1) / (T2 - T1);
      h = 1.1 * 4 * u * (1 - u);
    } else if (k < T3) {
      const u = (k - T2) / (T3 - T2);
      h = 0.42 * 4 * u * (1 - u);
    } else if (k < T_REST) {
      const u = (k - T3) / (T_REST - T3);
      h = 0.12 * 4 * u * (1 - u);
    } else h = main ? 0 : 0.08 + Math.sin((k - T_REST) * d.duration * 2.2) * 0.05;
    h *= size;

    const landings = [T1, T2, T3];
    while (a.bounces < landings.length && k >= landings[a.bounces]) {
      fx.emit({ type: 'diceLand', strength: [1, 0.5, 0.25][a.bounces], main });
      a.pulseAt = t;
      a.bounces++;
    }

    const travel = THREE.MathUtils.clamp(k / T_REST, 0, 1);
    const ease = 1 - (1 - travel) * (1 - travel);
    die.current.position.set(a.start[0] + (d.at[0] - a.start[0]) * ease, floor + size / 2 + h, a.start[1] + (d.at[1] - a.start[1]) * ease);
    // Tumble fast at first and slow down exactly onto the rolled face.
    const left = 1 - travel;
    const angle = 17 * left * left;
    qSpinA.setFromAxisAngle(a.axisA, angle);
    qSpinB.setFromAxisAngle(a.axisB, angle * 0.6);
    die.current.quaternion.copy(a.final).multiply(qSpinA).multiply(qSpinB);
    die.current.scale.setScalar(a.scale * size);

    disc.current.position.set(d.at[0], floor + 0.04, d.at[1]);
    disc.current.scale.setScalar(size * 3);
    ring.uniforms.uTime.value = t;
    ring.uniforms.uAlpha.value = a.scale * (k > T1 ? 1 : 0.25);
    ring.uniforms.uPulse.value = Math.min(1, (t - a.pulseAt) * 1.8);
  });

  return (
    <group ref={group} visible={false}>
      <mesh ref={die} geometry={cube} material={materials} castShadow />
      <mesh ref={disc} geometry={plane} rotation-x={-Math.PI / 2} material={ring} renderOrder={4} />
    </group>
  );
}
export function Dice() {
  return (
    <>
      <Die id="main" />
      <Die id="atk" />
      <Die id="def" />
    </>
  );
}
