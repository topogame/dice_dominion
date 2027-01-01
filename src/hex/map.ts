/**
 * The lie of the land on the hex map: where the river winds, where the plateau
 * ends, how high the ground is, where paths, woods and castles are. Everything
 * here is plain numbers, shared by the ground, the river, the woods and the rest.
 */
import * as THREE from 'three';
import { HEX_COLS, HEX_MAP, HEX_ROWS, hexCastleCells, hexNeighbours, hexSymbol } from '../core/HexGrid';
import { MAP } from '../core/maps';
import { HEX_ROW, HEX_W, cellToWorld, mulberry32 } from '../theme';
import { LAND } from './land';

/** From the middle of the board to the middle of its outermost tiles; everything round the board keeps its distance from there. */
export const BOARD_X = ((HEX_COLS - 1) / 2) * HEX_W;
export const BOARD_Z = ((HEX_ROWS - 1) / 2) * HEX_ROW;

// ── Noise ──────────────────────────────────────────────────────────────
const hash = (x: number, y: number) => {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** Smooth value noise, 0…1. */
export function noise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy) + (hash(ix + 1, iy) - hash(ix, iy)) * u;
  const b = hash(ix, iy + 1) + (hash(ix + 1, iy + 1) - hash(ix, iy + 1)) * u;
  return a + (b - a) * v;
}
export function fbm(x: number, y: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += noise(x, y) * amp;
    norm += amp;
    x = x * 2.03 + 17.1;
    y = y * 2.03 + 9.7;
    amp *= 0.5;
  }
  return sum / norm;
}
export const step = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ── Picking ────────────────────────────────────────────────────────────
export interface Tile {
  x: number;
  y: number;
}

/** The tile under a point of the ground, or null beyond the board. */
export function worldToCell(wx: number, wz: number): Tile | null {
  const gy = wz / HEX_ROW + (HEX_ROWS - 1) / 2;
  let best: Tile | null = null;
  let bestDist = Infinity;
  for (const y of [Math.floor(gy), Math.floor(gy) + 1]) {
    const x = Math.round(wx / HEX_W + (HEX_COLS - 1) / 2 - (y & 1 ? 0.5 : 0));
    const [cx, cz] = cellToWorld(x, y);
    const d = (cx - wx) ** 2 + (cz - wz) ** 2;
    if (d < bestDist) {
      bestDist = d;
      best = { x, y };
    }
  }
  if (!best || hexSymbol(best.x, best.y) === ' ') return null;
  return best;
}

// ── The river ──────────────────────────────────────────────────────────
export const RIVER_HALF = 0.62;
export const WATER_Y = -0.24;
/** How deep the bed is cut. Ice lies almost level with its banks: squads stand on it. */
const BED = LAND.river === 'ice' ? 0.09 : 0.62;
/** Where the river leaves the plateau, at the front. */
export const FALL_Z = BOARD_Z + 2.56;
const RIVER_BACK = -BOARD_Z - 4.96;

const riverPoints: [number, number][] = [];
if (LAND.river) {
  HEX_MAP.forEach((row, y) => {
    const x = [...row].findIndex((s) => '~=i'.includes(s));
    const [wx, wz] = cellToWorld(x, y);
    riverPoints.push([wx, wz]);
  });
  const [first] = riverPoints[0];
  riverPoints.unshift([first - 1.4, RIVER_BACK], [first - 0.5, -BOARD_Z - 2.06]);
  const [x] = riverPoints[riverPoints.length - 1];
  riverPoints.push([x - 0.35, BOARD_Z + 1.66], [x - 0.45, BOARD_Z + 3.86]);
}

/** The river's middle at depth z: smooth, and true to the tiles it runs through. Without a river, somewhere far away. */
export function riverX(z: number): number {
  const p = riverPoints;
  if (!p.length) return 999;
  let i = 1;
  while (i < p.length - 2 && z > p[i][1]) i++;
  const [x0, z0] = p[i - 1];
  const [x1, z1] = p[i];
  const t = Math.max(0, Math.min(1, (z - z0) / (z1 - z0)));
  const xa = p[Math.max(0, i - 2)][0];
  const xb = p[Math.min(p.length - 1, i + 1)][0];
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (2 * x0 + (x1 - xa) * t + (2 * xa - 5 * x0 + 4 * x1 - xb) * t2 + (3 * x0 - xa - 3 * x1 + xb) * t3);
}
const riverSlope = (z: number) => (riverX(z + 0.1) - riverX(z - 0.1)) / 0.2;
/** Distance from the river's middle line. */
export function riverDistance(x: number, z: number): number {
  const s = riverSlope(z);
  return Math.abs(x - riverX(z)) / Math.sqrt(1 + s * s);
}

export const BRIDGES = HEX_MAP.flatMap((row, y) =>
  [...row].flatMap((s, x) => {
    if (s !== '=') return [];
    const [wx, wz] = cellToWorld(x, y);
    // Square to the current, but never so far off that it misses the neighbouring tiles.
    const turn = Math.max(-0.35, Math.min(0.35, Math.atan(riverSlope(wz)) * 0.6));
    return [{ x, y, wx: riverX(wz), wz, turn }];
  }),
);
/** Height of a bridge's deck in the middle, where a squad stands. */
export const DECK_Y = 0.34;

// ── Castles ────────────────────────────────────────────────────────────
export const CASTLE_SCALE = 1.14;
/** Half the width and depth of the ring of light round a castle; no tile in play reaches inside it. */
export const CASTLE_HALF = [2.62, 2.1] as const;
/** Where each castle stands: over its three tiles, pushed out towards its corner until it is clear of every other tile. */
export const CASTLES = [0, 1, 2, 3].map((i) => {
  const cells = hexCastleCells(i).map((c) => cellToWorld(c.x, c.y));
  const x = cells.reduce((s, c) => s + c[0], 0) / cells.length;
  const z = cells.reduce((s, c) => s + c[1], 0) / cells.length;
  return { x: x + Math.sign(x) * 1.62, z: z + Math.sign(z) * 1.05 };
});

const [towerX, towerZ] = (() => {
  const y = HEX_MAP.findIndex((r) => r.includes('t'));
  return cellToWorld(HEX_MAP[y].indexOf('t'), y);
})();
export const TOWER = { x: towerX, z: towerZ };

// ── The plateau ────────────────────────────────────────────────────────
/** How far a point lies inside the plateau's edge; negative beyond it. */
export function inland(x: number, z: number): number {
  const a = Math.atan2(z, x);
  const wobble =
    (fbm(Math.cos(a) * 2.6 + 5, Math.sin(a) * 2.6 + 5, 3) - 0.5) * 3.4 + (noise(Math.cos(a) * 9 + 30, Math.sin(a) * 9 + 30) - 0.5) * 1.5;
  const hx = BOARD_X + 3.7 + wobble * 0.8;
  const hz = BOARD_Z + 3.46 + wobble * 0.8;
  // A rounded box: straight enough to hold the board, round enough to look grown.
  const r = 4.2;
  const qx = Math.abs(x) - (hx - r);
  const qz = Math.abs(z) - (hz - r);
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - r;
  // The river has cut a notch where it falls over the front.
  const notch = z > BOARD_Z - 0.54 ? Math.exp(-((x - riverX(Math.min(z, BOARD_Z + 3.46))) ** 2) / 1.6) * 0.8 : 0;
  return -outside - notch;
}

/** Height of the ground. Flat enough to stand on inside the board, rolling at its rim. */
export function groundHeight(x: number, z: number): number {
  const edge = inland(x, z);
  const beside = step(BOARD_X + 0.4, BOARD_X + 2.2, Math.abs(x));
  const onBoard = (1 - beside) * (1 - step(BOARD_Z + 0.66, BOARD_Z + 1.86, Math.abs(z)));
  let y = (fbm(x * 0.55, z * 0.55, 3) - 0.5) * 0.2;
  y += (fbm(x * 0.32 + 40, z * 0.32, 3) - 0.38) * 1.5 * (1 - onBoard);
  // Woods stand on low knolls.
  for (const w of WOODS) {
    const d = ((x - w.x) ** 2 + (z - w.z) ** 2) / (w.r * w.r);
    if (d < 3) y += Math.exp(-d * 2.2) * 0.22;
  }
  // Castles stand on level ground.
  for (const c of CASTLES) {
    const d = Math.max(Math.abs(x - c.x) / 3.3, Math.abs(z - c.z) / 2.8);
    const k = 1 - step(0.86, 1.25, d);
    y = y * (1 - k) + 0.1 * k;
  }
  const t = Math.hypot(x - TOWER.x, z - TOWER.z);
  y *= step(0.9, 1.7, t);
  // The riverbed.
  const r = riverDistance(x, z);
  const bank = step(RIVER_HALF - 0.12, RIVER_HALF + 0.42 + (noise(x * 1.7, z * 1.7) - 0.5) * 0.3, r);
  // It wells up from under the rocks at the far end.
  const spring = 1 - step(-BOARD_Z - 2.96, -BOARD_Z - 2.06, z);
  const dry = Math.max(bank, spring);
  y = y * dry - (1 - dry) * BED + spring * (1 - bank) * 0.25;
  // Beyond the edge the ground breaks off.
  if (edge < 0.35) {
    const drop = 0.35 - edge;
    const ledges = (fbm(x * 0.9, z * 0.9, 4) - 0.5) * 1.6;
    y -= Math.min(9, drop * drop * 2.4 + Math.max(0, drop - 0.4) * (3.6 + ledges));
  }
  return y;
}

// ── Woods ──────────────────────────────────────────────────────────────
/** Clumps of trees: on the forest tiles, and in thickets along the plateau's rim. */
export const WOODS: { x: number; z: number; r: number; n: number; pine: number }[] = [];
HEX_MAP.forEach((row, y) =>
  [...row].forEach((s, x) => {
    if (s !== 'f') return;
    const [wx, wz] = cellToWorld(x, y);
    WOODS.push({ x: wx, z: wz, r: 0.74, n: 10, pine: { vale: 0.3, frost: 0.85, ash: 0.35, steppe: 0 }[MAP.id] });
  }),
);
/** Thickets outside the board: x, z, radius, trees, share of pines. */
const THICKETS: [number, number, number, number, number][] = [
  [-7.4, -8.8, 1.3, 12, 0.7], [-4.1, -9.1, 1.1, 9, 0.5], [4.6, -8.9, 1.3, 11, 0.6], [7.9, -9.1, 1.2, 10, 0.8],
  [-15.0, -2.6, 1.0, 9, 0.8], [-15.3, 1.3, 1.1, 10, 0.6], [15.0, -2.3, 1.0, 9, 0.6], [15.4, 1.7, 1.2, 12, 0.8],
  [-7.0, 8.8, 1.0, 9, 0.3], [-4.2, 8.9, 0.8, 6, 0.6], [2.4, 8.8, 1.1, 10, 0.2], [7.2, 9.0, 0.9, 7, 0.5],
];
// Few trees grow where it is dry.
for (const [x, z, r, n, pine] of THICKETS) WOODS.push({ x, z, r, n: MAP.id === 'steppe' ? Math.round(n * 0.45) : n, pine: MAP.id === 'steppe' ? 0 : MAP.id === 'frost' ? 0.9 : pine });

export interface Tree {
  x: number;
  z: number;
  y: number;
  size: number;
  turn: number;
  pine: boolean;
  shade: number;
}

export const TREES: Tree[] = (() => {
  const rng = mulberry32(77);
  const list: Tree[] = [];
  for (const w of WOODS) {
    let placed = 0;
    for (let tries = 0; tries < w.n * 8 && placed < w.n; tries++) {
      const a = rng() * Math.PI * 2;
      const d = Math.sqrt(rng()) * w.r;
      const x = w.x + Math.cos(a) * d;
      const z = w.z + Math.sin(a) * d * 0.9;
      if (riverDistance(x, z) < RIVER_HALF + 0.35 || inland(x, z) < 0.45) continue;
      if (list.some((t) => Math.hypot(t.x - x, t.z - z) < 0.3)) continue;
      // The tallest stand in the middle of a clump.
      // Those on the board stay low, so they hide no squad behind them.
      const size = (0.78 + rng() * 0.4) * (1.12 - (d / w.r) * 0.42) * (w.r === 0.74 ? 0.86 : 1.05);
      list.push({ x, z, y: groundHeight(x, z) - 0.03, size, turn: rng() * Math.PI * 2, pine: rng() < w.pine, shade: 0.78 + rng() * 0.4 });
      placed++;
    }
  }
  return list;
})();

// ── Paths ──────────────────────────────────────────────────────────────
const gate = (i: number) => [CASTLES[i].x * 0.82, CASTLES[i].z + (i < 2 ? 2.5 : -0.4)] as [number, number];
/** The ways people would take from castle to castle and to the tower, from tile to tile; where somebody has gone before, others follow. */
function trodden(): [number, number][][] {
  const rng = mulberry32(91);
  const rough = new Map<string, number>();
  const cost = (x: number, y: number) => {
    const key = `${x},${y}`;
    if (!rough.has(key)) rough.set(key, 1 + rng() * 0.9);
    return rough.get(key)!;
  };
  const walk = (x: number, y: number) => '.=i'.includes(hexSymbol(x, y));
  const nearest = (wx: number, wz: number) => {
    let best: Tile = { x: 0, y: 0 };
    let far = Infinity;
    for (let y = 0; y < HEX_ROWS; y++)
      for (let x = 0; x < HEX_COLS; x++) {
        if (!walk(x, y)) continue;
        const [cx, cz] = cellToWorld(x, y);
        const d = Math.hypot(cx - wx, cz - wz);
        if (d < far) [far, best] = [d, { x, y }];
      }
    return best;
  };
  const way = (from: Tile, to: Tile) => {
    const known = new Map([[`${from.x},${from.y}`, { at: from, sum: 0, back: null as Tile | null, done: false }]]);
    for (;;) {
      const next = [...known.values()].filter((n) => !n.done).sort((a, b) => a.sum - b.sum)[0];
      if (!next) return [];
      next.done = true;
      if (next.at.x === to.x && next.at.y === to.y) break;
      for (const n of hexNeighbours(next.at.x, next.at.y)) {
        if (!walk(n.x, n.y)) continue;
        const key = `${n.x},${n.y}`;
        const sum = next.sum + cost(n.x, n.y);
        const old = known.get(key);
        if (!old || sum < old.sum) known.set(key, { at: n, sum, back: next.at, done: false });
      }
    }
    const list: Tile[] = [];
    for (let at: Tile | null = to; at; at = known.get(`${at.x},${at.y}`)!.back) list.unshift(at);
    for (const c of list) rough.set(`${c.x},${c.y}`, 0.45);
    return list;
  };
  const doors = [0, 1, 2, 3].map((i) => nearest(...gate(i)));
  const square = nearest(TOWER.x, TOWER.z + 0.3);
  const lines: [number, number][][] = [];
  for (const [a, b, start, end] of [
    [doors[0], square, gate(0), [TOWER.x, TOWER.z]], [doors[3], square, gate(3), [TOWER.x, TOWER.z]],
    [doors[1], square, gate(1), [TOWER.x, TOWER.z]], [doors[2], square, gate(2), [TOWER.x, TOWER.z]],
    [doors[0], doors[2], gate(0), gate(2)], [doors[1], doors[3], gate(1), gate(3)], [doors[2], doors[3], gate(2), gate(3)],
  ] as [Tile, Tile, [number, number], [number, number]][]) {
    lines.push([start, ...way(a, b).map((c) => cellToWorld(c.x, c.y) as [number, number]), end]);
  }
  return lines;
}

/** Worn tracks between the castles, the tower and the bridges, as smooth curves. */
export const PATHS: THREE.Vector2[][] = (() => {
  const b = BRIDGES.map((q) => [q.wx, q.wz] as [number, number]);
  const t: [number, number] = [TOWER.x, TOWER.z];
  // In the first land they were laid by hand.
  const lines: [number, number][][] = MAP.id !== 'vale' ? trodden() : [
    [gate(0), [-7.6, -4.1], [-4.8, -2.9], t],
    [t, [-1.5, -3.4], [-0.9, -5.1], b[0], [3.0, -5.5], [6.0, -5.6], [8.8, -4.7], gate(1)],
    [t, [0.2, -1.2], b[1], [3.4, -1.0], [5.5, -0.7], [6.4, 1.4], [6.9, 3.4], [7.5, 5.3], gate(3)],
    [t, [-2.4, 0.4], [-1.4, 1.3], b[2], [1.6, 1.5], [3.6, 1.3], [6.4, 1.4]],
    [gate(2), [-8.2, 5.3], [-6.0, 5.5], [-3.6, 5.0], b[3], [1.2, 5.4], [3.8, 5.0], [6.0, 5.4], [7.5, 5.3]],
    [[-4.8, -2.9], [-7.0, -0.2], [-6.4, 2.2], [-4.6, 4.0], [-3.6, 5.0]],
    [[8.8, -4.7], [7.8, -2.3], [5.5, -0.7]],
  ];
  return lines.map((l) =>
    new THREE.SplineCurve(l.map(([x, z]) => new THREE.Vector2(x, z)))
      .getPoints(60)
      .map((p) => p.set(p.x + (noise(p.x * 1.3, p.y * 1.3) - 0.5) * 0.5, p.y + (noise(p.x * 1.3 + 9, p.y * 1.3) - 0.5) * 0.5)),
  );
})();
