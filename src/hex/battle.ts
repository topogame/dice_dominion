/**
 * What a fight throws into the air: smoke, fire, sparks, splinters, rings and
 * pillars of light. Everything lives in three fixed pools that the graphics
 * card moves by itself, so a battle costs the same few draw calls however wild
 * it gets. All of it runs on the battle's own clock, which slows down for a
 * moment when lances meet.
 */
import * as THREE from 'three';
import { COARSE_POINTER } from '../scene/view';

// ── The clock ──────────────────────────────────────────────────────────
let slowFrom = -10;
let slowFor = 0;
let slowTo = 1;
let queue: { at: number; run: () => void }[] = [];

export const uBattle = { value: 0 };
export const battle = {
  /** Seconds of battle time; every movement of the armies uses it. */
  time: 0,
  /** Slows everything to `scale` for a while, then eases back. */
  slow(seconds: number, scale: number) {
    slowFrom = performance.now() / 1000;
    slowFor = seconds;
    slowTo = scale;
  },
  after(seconds: number, run: () => void) {
    queue.push({ at: battle.time + seconds, run });
  },
  tick(delta: number) {
    const since = performance.now() / 1000 - slowFrom - slowFor;
    const scale = since < 0 ? slowTo : slowTo + (1 - slowTo) * Math.min(1, since / 0.3);
    battle.time += Math.min(delta, 0.25) * scale;
    uBattle.value = battle.time;
    const due = queue.filter((e) => e.at <= battle.time);
    if (due.length) {
      queue = queue.filter((e) => e.at > battle.time);
      due.forEach((e) => e.run());
    }
  },
  /** A new match: whatever was still to happen no longer does. */
  clear() {
    queue = [];
  },
};

// ── Pools ──────────────────────────────────────────────────────────────
interface Pool {
  geometry: THREE.InstancedBufferGeometry;
  size: number;
  next: number;
  parts: THREE.InstancedBufferAttribute[];
}
function pool(shape: THREE.BufferGeometry, size: number, names: string[]): Pool {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = shape.index;
  for (const k of ['position', 'normal', 'uv']) geometry.setAttribute(k, shape.attributes[k]);
  const parts = names.map((name) => {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(size * 4), 4);
    a.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, a);
    return a;
  });
  // Born long ago: nothing shows until something is thrown.
  for (let i = 0; i < size; i++) parts[0].setW(i, -1000);
  geometry.instanceCount = size;
  return { geometry, size, next: 0, parts };
}
function put(p: Pool, values: number[][]) {
  const i = p.next;
  p.next = (i + 1) % p.size;
  values.forEach((v, k) => {
    p.parts[k].setXYZW(i, v[0], v[1], v[2], v[3]);
    p.parts[k].needsUpdate = true;
  });
}

export const LITE = COARSE_POINTER;
const some = (n: number) => Math.max(1, Math.round(LITE ? n * 0.55 : n));
export const puffs = pool(new THREE.PlaneGeometry(2, 2), LITE ? 800 : 1500, ['aFrom', 'aVel', 'aSize', 'aTint']);
export const chips = pool(new THREE.BoxGeometry(1, 1, 1), LITE ? 130 : 280, ['aFrom', 'aVel', 'aShape', 'aTint']);
export const glyphs = pool(new THREE.PlaneGeometry(2, 2), 40, ['aFrom', 'aLook', 'aTint']);

// ── Throwing things ────────────────────────────────────────────────────
export type Vec = [number, number, number];
export const SMOKE = 0;
export const FIRE = 1;
export const SPARK = 2;
export const STAR = 3;

const tint = new THREE.Color();
export const rand = (a: number, b: number) => a + Math.random() * (b - a);

interface Puff {
  kind: number;
  at: Vec;
  v?: Vec;
  life: number;
  /** Radius at birth and at the end. */
  size: [number, number];
  color: THREE.ColorRepresentation;
  alpha?: number;
  drag?: number;
  fall?: number;
  delay?: number;
}
export function puff({ kind, at, v = [0, 0, 0], life, size, color, alpha = 1, drag = 0, fall = 0, delay = 0 }: Puff) {
  tint.set(color);
  put(puffs, [
    [...at, battle.time + delay],
    [...v, life],
    [size[0], size[1], drag, fall],
    [tint.r, tint.g, tint.b, kind + Math.min(0.99, alpha)],
  ]);
}
export function chip(at: Vec, v: Vec, shape: Vec, color: THREE.ColorRepresentation, life: number, ground: number) {
  tint.set(color);
  put(chips, [[...at, battle.time], [...v, life], [...shape, Math.random()], [tint.r, tint.g, tint.b, ground]]);
}
export const RING = 0;
export const PILLAR = 1;
export const SCORCH = 2;
export const SHIELD = 3;
export function glyph(kind: number, at: Vec, size: [number, number], life: number, color: THREE.ColorRepresentation, alpha = 1, delay = 0) {
  tint.set(color);
  put(glyphs, [[...at, battle.time + delay], [size[0], size[1], life, kind], [tint.r, tint.g, tint.b, alpha]]);
}

/** One lamp for all fights; it stays in the scene, dark, so that nothing has to be compiled in the middle of one. */
export const flash = { color: new THREE.Color('#ffb060'), at: new THREE.Vector3(), power: 0, fade: 6 };
export function light(at: Vec, color: THREE.ColorRepresentation, power: number, fade = 6) {
  if (power < flash.power) return;
  flash.at.set(...at);
  flash.color.set(color);
  flash.power = power;
  flash.fade = fade;
}

// ── Recipes ────────────────────────────────────────────────────────────
/** Dust under galloping hooves. */
export function dust(x: number, y: number, z: number, vx = 0, vz = 0) {
  puff({ kind: SMOKE, at: [x + rand(-0.1, 0.1), y + 0.05, z + rand(-0.1, 0.1)], v: [vx + rand(-0.25, 0.25), rand(0.25, 0.6), vz + rand(-0.25, 0.25)], life: rand(0.5, 0.95), size: [0.07, rand(0.24, 0.38)], color: '#8d7a5c', alpha: 0.34, drag: 2.2 });
}

/** Where a lance meets a shield. */
export function impact(at: Vec, dx: number, dz: number, ground: number, colors: [string, string], big: boolean) {
  puff({ kind: STAR, at, life: 0.2, size: [0.2, big ? 1.25 : 0.7], color: '#ffd38a', alpha: 0.8 });
  puff({ kind: FIRE, at, life: 0.24, size: [0.1, big ? 0.42 : 0.3], color: '#ff9a3c', alpha: 0.55 });
  for (let i = some(big ? 26 : 9); i--; ) {
    const a = rand(0, 6.283);
    const s = rand(1.2, 5);
    puff({ kind: SPARK, at, v: [Math.cos(a) * s + dx * 1.4, rand(0.6, 4.4), Math.sin(a) * s + dz * 1.4], life: rand(0.3, 0.75), size: [0.022, 0.008], color: Math.random() < 0.4 ? '#fff4d0' : '#ffb347', drag: 1.1, fall: 8 });
  }
  if (!big) return;
  // The lances fly to pieces.
  for (let i = some(13); i--; ) {
    chip([at[0] + rand(-0.1, 0.1), at[1] + rand(-0.05, 0.1), at[2] + rand(-0.1, 0.1)], [rand(-1.9, 1.9) + dx * rand(-1.2, 1.6), rand(1.6, 4.6), rand(-1.9, 1.9) + dz * rand(-1.2, 1.6)], [rand(0.012, 0.024), rand(0.05, 0.26), rand(0.012, 0.024)], Math.random() < 0.7 ? '#b98a52' : '#e6c48c', rand(1.1, 1.7), ground);
  }
  for (let i = some(6); i--; ) chip(at, [rand(-1.5, 1.5), rand(1.5, 3.6), rand(-1.5, 1.5)], [rand(0.04, 0.09), 0.012, rand(0.04, 0.09)], colors[i % 2], rand(1.1, 1.6), ground);
  for (let i = some(5); i--; ) dust(at[0] + rand(-0.4, 0.4), ground, at[2] + rand(-0.4, 0.4), rand(-0.8, 0.8), rand(-0.8, 0.8));
}

/** Embers in a kingdom's colour, drifting up from what is no more, or from what is being made. */
export function embers(at: Vec, color: string, n: number, spread = 0.35, rise = 1.4) {
  for (let i = some(n); i--; ) {
    const a = rand(0, 6.283);
    const r = Math.sqrt(Math.random()) * spread;
    puff({ kind: FIRE, at: [at[0] + Math.cos(a) * r, at[1] + rand(0, 0.55), at[2] + Math.sin(a) * r], v: [rand(-0.35, 0.35), rand(0.3, 1) * rise, rand(-0.35, 0.35)], life: rand(0.6, 1.5), size: [rand(0.035, 0.075), 0.008], color, drag: 0.7, fall: -0.4, delay: rand(0, 0.3) });
  }
}

/** Fire, smoke and flying stone. `size` 1 is a blow on a wall. */
export function blast(at: Vec, size: number, ground: number, stone = '#8b8a86') {
  light(at, '#ff9a48', 26 * size, 5);
  puff({ kind: STAR, at, life: 0.22, size: [0.5 * size, 2.3 * size], color: '#ffdca0' });
  for (let i = some(9 * size); i--; ) {
    const a = rand(0, 6.283);
    puff({ kind: FIRE, at, v: [Math.cos(a) * rand(0.3, 2) * size, rand(0.2, 2.2) * size, Math.sin(a) * rand(0.3, 2) * size], life: rand(0.28, 0.62), size: [0.26 * size, rand(0.6, 1.1) * size], color: Math.random() < 0.35 ? '#ffc46a' : '#ff6a1c', alpha: 0.98, drag: 2.6 });
  }
  for (let i = some(8 * size); i--; ) {
    const a = rand(0, 6.283);
    puff({ kind: SMOKE, at, v: [Math.cos(a) * rand(0.3, 1.5) * size, rand(0.6, 2) * size, Math.sin(a) * rand(0.3, 1.5) * size], life: rand(1, 2.1), size: [0.22 * size, rand(0.7, 1.25) * size], color: Math.random() < 0.5 ? '#3a332d' : '#6f6558', alpha: 0.55, drag: 1.7, fall: -0.25, delay: rand(0, 0.1) });
  }
  for (let i = some(15 * size); i--; ) {
    const a = rand(0, 6.283);
    const s = rand(1.5, 5.5) * size;
    puff({ kind: SPARK, at, v: [Math.cos(a) * s, rand(1, 5.5) * size, Math.sin(a) * s], life: rand(0.4, 1), size: [0.028, 0.01], color: '#ffa53c', drag: 0.9, fall: 7 });
  }
  for (let i = some(9 * size); i--; ) {
    const a = rand(0, 6.283);
    const s = rand(0.6, 2.7) * size;
    const e = rand(0.05, 0.16) * Math.min(1.5, size);
    chip(at, [Math.cos(a) * s, rand(1.4, 4.4) * Math.min(1.4, size), Math.sin(a) * s], [e, e * rand(0.6, 1), e * rand(0.7, 1.3)], stone, rand(1.4, 2.3), ground);
  }
}

// ── Flaming bolts ──────────────────────────────────────────────────────
/** Seconds between letting go and the hit, for those who strike from afar. */
export const FLIGHT = { archer: 0.42, siege: 0.5 };

interface Bolt {
  from: Vec;
  to: Vec;
  t0: number;
  time: number;
  arc: number;
  color: string;
  size: number;
  last: number;
  land: () => void;
}
let bolts: Bolt[] = [];
export function bolt(from: Vec, to: Vec, delay: number, time: number, arc: number, color: string, land: () => void, size = 1) {
  bolts.push({ from, to, t0: battle.time + delay, time, arc, color, size, last: 0, land });
}
export function flyBolts() {
  if (!bolts.length) return;
  const at = (b: Bolt, k: number): Vec => [b.from[0] + (b.to[0] - b.from[0]) * k, b.from[1] + (b.to[1] - b.from[1]) * k + Math.sin(k * Math.PI) * b.arc, b.from[2] + (b.to[2] - b.from[2]) * k];
  for (const b of bolts) {
    const k = Math.min(1, (battle.time - b.t0) / b.time);
    if (k <= 0) continue;
    // A trail without gaps, however few frames there are.
    for (let q = b.last; q < k; q += 0.045) {
      const p = at(b, q);
      if (b.size < 1) {
        // An arrow is a streak along its path, not a flame.
        const on = at(b, q + 0.02);
        const v = p.map((c, i) => (on[i] - c) / (0.02 * b.time)) as Vec;
        puff({ kind: SPARK, at: p, v, life: 0.07, size: [0.034, 0.02], color: b.color });
        if (Math.random() < 0.35) puff({ kind: FIRE, at: p, life: 0.2, size: [0.05, 0.01], color: b.color, alpha: 0.6 });
        continue;
      }
      puff({ kind: FIRE, at: p, v: [rand(-0.15, 0.15), rand(-0.1, 0.3), rand(-0.15, 0.15)], life: rand(0.16, 0.34) * Math.min(1, b.size), size: [0.13 * b.size, 0.02], color: b.color });
      if (Math.random() < 0.3 * b.size) puff({ kind: SMOKE, at: p, v: [0, 0.25, 0], life: 0.7, size: [0.05 * b.size, 0.2 * b.size], color: '#4a4038', alpha: 0.3 });
    }
    b.last = k;
    if (k >= 1) b.land();
  }
  bolts = bolts.filter((b) => b.last < 1);
}
export const dropBolts = () => {
  bolts = [];
};
