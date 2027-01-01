import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { PlayerColor, UnitKind } from '../types/GameTypes';
import { REBEL, hexNeighbours, hexSymbol } from '../core/HexGrid';
import { fx, useGame, type Cell } from '../state/game';
import { COLS, KINGDOMS, ROWS, cellToWorld } from '../theme';
import { COARSE_POINTER } from '../scene/view';
import { useMaps, useShapes } from './assets';
import { FLIGHT, battle, dust, embers } from './battle';
import { DECK_Y, groundHeight } from './map';
import { TEAM_CLOTH, propMaterial, uTime, type Troop } from './materials';
import { KIND_BOX, SHEET, kindSheet, sheetPlace } from './banners';

/** What a squad looks like: one of the four kinds, or a band of barbarians. */
type Look = UnitKind | 'raider';
interface Drill {
  model: Troop;
  /** At rest: across, ahead, and how far out of step they move. */
  rest: [number, number, number][];
  /** The same side by side, as they meet an enemy. */
  line: [number, number][];
  scale: number;
  /** How far behind the middle the point is on which one of them rears or leans back. */
  haunch: number;
  /** Strikes from where it stands. */
  shoots: boolean;
  /** How far it backs off before it charges, and how far it has come when they meet. */
  back: number;
  reach: number;
  stride: number;
}
const DRILL: Record<Look, Drill> = {
  rider: { model: 'horse', rest: [[-0.27, 0.16, 0], [0.29, -0.08, 0.45]], line: [[-0.34, 0.06], [0.34, 0]], scale: 1.02, haunch: 0.2, shoots: false, back: 0.42, reach: 0.68, stride: 15 },
  archer: { model: 'archer', rest: [[0.02, 0.28, 0], [-0.4, -0.06, 0.4], [0.4, -0.1, 0.7]], line: [[0, 0.12], [-0.4, 0], [0.4, 0]], scale: 1.24, haunch: 0.04, shoots: true, back: 0, reach: 0, stride: 13 },
  guard: { model: 'guard', rest: [[0, 0.26, 0], [-0.41, 0, 0.4], [0.41, -0.04, 0.75]], line: [[0, 0.1], [-0.38, 0.04], [0.38, 0.04]], scale: 1.26, haunch: 0.04, shoots: false, back: 0.18, reach: 0.82, stride: 12 },
  siege: { model: 'engine', rest: [[0, 0, 0]], line: [[0, 0]], scale: 1.2, haunch: 0.34, shoots: true, back: 0, reach: 0, stride: 0 },
  raider: { model: 'raider', rest: [[-0.04, 0.3, 0], [0.4, 0, 0.45], [-0.42, -0.08, 0.8]], line: [[0, 0.12], [-0.42, 0.02], [0.42, 0]], scale: 1.24, haunch: 0.04, shoots: false, back: 0.3, reach: 0.84, stride: 14 },
};
const LOOKS = Object.keys(DRILL) as Look[];
const MOST = 3;
const STANDARD_SCALE = 0.95;
/** How wide a squad's banner is, and how many CSS pixels of it there should be at least, however far the camera. */
const FLAG = 0.5;
const FLAG_PX = COARSE_POINTER ? 15 : 25;
const MAX_GHOSTS = 64;
const SQUADS = COLS * ROWS + MAX_GHOSTS;

/** Seconds a new squad rides from the tile it came from. */
const RIDE_TIME = 0.62;
/** In front of a castle nobody gets further than this. */
const REACH_WALL = 0.28;
/** After a won fight: a cheer, then the ride home. */
const CHEER = 0.95;
const HOME = 0.7;
/** A beaten squad lies where it fell, then burns away in its own colours. */
const BURN_FROM = 0.5;
const BURN_TIME = 0.8;
/** A captured squad rises again under its new colours. */
const RISE_FROM = 0.3;
const RISE_TIME = 0.75;

interface Squad {
  key: string;
  x: number;
  y: number;
  owner: string;
  team: PlayerColor;
  look: Look;
  seed: number;
}

/** What a squad in a fight is doing. Times are the battle's own. */
interface Fight {
  stage: 'muster' | 'charge' | 'brace' | 'cheer';
  t0: number;
  /** Towards the enemy. */
  dx: number;
  dz: number;
  attacker: boolean;
  wall: boolean;
  /** The blow comes from two tiles away. */
  far: boolean;
  brief: boolean;
  /** Seconds to the moment lances meet. */
  impact: number;
  /** Where the squad was when this stage began, so that nothing jumps. */
  fromX: number;
  fromZ: number;
  fromLine: number;
  fromYaw: number;
}

/** A squad as last drawn. */
interface Shown {
  ox: number;
  oz: number;
  line: number;
  yaw: number;
  look: Look;
  /** x, y, z, yaw of each of them. */
  riders: number[][];
}

interface Ghost {
  x: number;
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vy: number;
  vz: number;
  roll: number;
  t0: number;
  team: PlayerColor;
  look: Look;
  seed: number;
  standard: boolean;
  lit: boolean;
}

const TEAM_BY_COLOR = new Map((Object.keys(KINGDOMS) as PlayerColor[]).map((t) => [KINGDOMS[t].color, t]));
const CLOTH = Object.fromEntries((Object.keys(TEAM_CLOTH) as PlayerColor[]).map((t) => [t, new THREE.Color(TEAM_CLOTH[t])])) as Record<PlayerColor, THREE.Color>;
/** Seen from the side of a battle, embers are this bright. */
const GLOW = Object.fromEntries((Object.keys(KINGDOMS) as PlayerColor[]).map((t) => [t, KINGDOMS[t].color])) as Record<PlayerColor, string>;

const clamp01 = (k: number) => Math.max(0, Math.min(1, k));
const smooth = (k: number) => {
  const c = clamp01(k);
  return c * c * (3 - 2 * c);
};
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const turnTo = (a: number, b: number, k: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
const standing = (x: number, y: number) => {
  const [wx, wz] = cellToWorld(x, y);
  return hexSymbol(x, y) === '=' ? DECK_Y : groundHeight(wx, wz);
};

const out = new THREE.Matrix4();
/** Height of the standard's crossbar in its own model. */
const STANDARD_TOP = 1.66;
const pole = new THREE.Vector3();
const at = new THREE.Vector3();
const quat = new THREE.Quaternion();
const scl = new THREE.Vector3();
const euler = new THREE.Euler();

/** Which part of the rider each point belongs to; the places are those of rider.py, turned to face +Z. */
function markParts(geometry: THREE.BufferGeometry) {
  const p = geometry.attributes.position;
  const part = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const ax = Math.abs(x);
    const cloth = ax > 0.092 && (z > 0.262 || z < -0.285);
    if (ax < 0.112 && y < 0.34 && z > 0.12 && z < 0.36 && !cloth) part[i] = x < 0 ? 1 : 2;
    else if (ax < 0.125 && ax > 0.01 && y < 0.34 && z < -0.1 && z > -0.33 && !cloth) part[i] = x < 0 ? 3 : 4;
    else if ((x > 0.13 && y > 0.62 && z > 0.08) || (x > 0.14 && y > 0.95) || (Math.abs(x - 0.1525) < 0.017 && y > 0.28 && y < 0.5 && z > 0.1)) part[i] = 5;
    else if (ax < 0.045 && z < -0.28 && y < 0.45) part[i] = 6 + clamp01((0.45 - y) / 0.32) * 0.99;
    else if (z < -0.08 && y > 0.5 && y < 0.75) part[i] = 6 + clamp01((-z - 0.06) / 0.24) * 0.9;
    else if (ax > 0.112 && y < 0.32) part[i] = 6 + clamp01((0.32 - y) / 0.2) * 0.45;
  }
  geometry.setAttribute('aPart', new THREE.BufferAttribute(part, 1));
}

/** An instanced shape that also carries its movement per copy; see ddMove in materials.ts. */
function useTroop(name: Look | 'standard', count: number) {
  const [shape] = useShapes(name);
  const maps = useMaps(name);
  return useMemo(() => {
    const geometry = shape.clone();
    const parts = geometry.getAttribute('_part');
    if (name === 'rider') markParts(geometry);
    else if (parts) {
      geometry.setAttribute('aPart', parts);
      geometry.deleteAttribute('_part');
    } else geometry.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(geometry.attributes.position.count), 1));
    const move = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
    move.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aMove', move);
    const material = propMaterial(maps, { troop: name === 'standard' ? 'horse' : DRILL[name].model, metal: name !== 'standard', brighten: 1.9, glowPower: 0 });
    return { geometry, material, move, count };
  }, [shape, maps, count, name]);
}

/** Small banners, one per squad: the cloth of its kingdom with the sign of its kind. */
function useBanners(count: number) {
  return useMemo(() => {
    const sheet = new THREE.CanvasTexture(kindSheet());
    sheet.colorSpace = THREE.SRGBColorSpace;
    sheet.anisotropy = 4;
    const geometry = new THREE.PlaneGeometry(FLAG, (FLAG * KIND_BOX[1]) / KIND_BOX[0], 3, 4).translate(0, (-0.5 * FLAG * KIND_BOX[1]) / KIND_BOX[0], 0.02);
    const place = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
    place.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aPlace', place);
    const material = new THREE.MeshStandardMaterial({ map: sheet, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85, emissive: '#ffffff', emissiveMap: sheet, emissiveIntensity: 0.62 });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = uTime;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aPlace;\nuniform float uTime;')
        .replace('#include <uv_vertex>', `#include <uv_vertex>\nvMapUv = vec2((uv.x + aPlace) / ${SHEET}.0, uv.y);\nvEmissiveMapUv = vMapUv;`)
        .replace('#include <begin_vertex>', 'vec3 transformed = position;\nfloat loose = 1.0 - uv.y;\ntransformed.z += sin(uTime * 2.3 + instanceMatrix[3][0] * 2.0 + loose * 3.2) * 0.04 * loose;');
    };
    material.customProgramCacheKey = () => 'squad-banner';
    return { geometry, material, place };
  }, [count]);
}
const lookOf = (owner: string, kind?: UnitKind): Look => (owner === REBEL ? 'raider' : (kind ?? 'rider'));

/** Every squad on the board, and those still falling. */
export function Cavalry() {
  const grid = useGame((s) => s.grid);
  const gs = useGame((s) => s.gs);
  const version = useGame((s) => s.version);
  const made = {
    rider: useTroop('rider', SQUADS * MOST),
    archer: useTroop('archer', SQUADS * MOST),
    guard: useTroop('guard', SQUADS * MOST),
    siege: useTroop('siege', SQUADS * 2),
    raider: useTroop('raider', SQUADS * MOST),
  };
  const troops = useRef(made);
  troops.current = made;
  const flags = useTroop('standard', SQUADS);
  const banners = useBanners(SQUADS);
  const bannerMesh = useRef<THREE.InstancedMesh>(null!);
  const meshes = useRef({} as Record<Look, THREE.InstancedMesh>);
  const flagMesh = useRef<THREE.InstancedMesh>(null!);

  /** When each squad appeared, and the point it rode in from. */
  const born = useRef(new Map<string, { t0: number; fx: number; fy: number; fz: number; arrived: boolean }>());
  const fights = useRef(new Map<string, Fight>());
  const rising = useRef(new Map<string, number>());
  const shown = useRef(new Map<string, Shown>());
  const ghosts = useRef<Ghost[]>([]);
  const lastDust = useRef(0);
  /** 1 while the player's own fight is watched: the standards of everybody else are lowered. */
  const hush = useRef(0);

  const squads = useMemo(() => {
    const list: Squad[] = [];
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const cell = grid[y][x];
        if (cell.type !== 'unit' || !cell.ownerId) continue;
        const player = gs.players[cell.ownerId];
        if (!player) continue;
        const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
        list.push({ key: `${x},${y}`, x, y, owner: cell.ownerId, team: player.color, look: lookOf(cell.ownerId, cell.kind), seed: s - Math.floor(s) });
      }
    }
    return list;
    // `version` is what actually changes when the grid is mutated in place.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [grid, gs, version]);

  // Another match has begun: nothing of the old one goes on.
  useEffect(() => {
    fights.current.clear();
    rising.current.clear();
    shown.current.clear();
    born.current.clear();
    ghosts.current = [];
  }, [grid]);

  useEffect(() => {
    /** Sends a squad into the next stage of its fight, from wherever it is now. */
    const enter = (on: Cell, facing: Cell, stage: Fight['stage'], rest: Partial<Fight>) => {
      const key = `${on.x},${on.y}`;
      const [ax, az] = cellToWorld(on.x, on.y);
      const [bx, bz] = cellToWorld(facing.x, facing.y);
      const len = Math.hypot(bx - ax, bz - az) || 1;
      const s = shown.current.get(key);
      const before = fights.current.get(key);
      fights.current.set(key, {
        attacker: true, wall: false, far: false, brief: false, impact: 0.6, ...before,
        dx: (bx - ax) / len, dz: (bz - az) / len, ...rest, stage, t0: battle.time,
        fromX: s?.ox ?? 0, fromZ: s?.oz ?? 0, fromLine: s?.line ?? 0, fromYaw: s?.yaw ?? 0,
      });
    };
    /** The riders last seen on a tile fall, thrown along (dx, dz), and burn away. */
    const fell = (key: string, wx: number, wy: number, wz: number, team: PlayerColor, dx: number, dz: number, delay: number) => {
      const look = shown.current.get(key)?.look ?? 'rider';
      const heavy = look === 'siege';
      const list = shown.current.get(key)?.riders ?? DRILL[look].rest.map(([x, z]) => [wx + x, wy, wz + z, 0]);
      const thrown = Math.hypot(dx, dz) > 0;
      list.forEach(([x, y, z, yaw], i) => {
        if (ghosts.current.length >= MAX_GHOSTS * 3) ghosts.current.shift();
        const hard = heavy ? 0.25 : thrown ? 1.5 + Math.random() * 0.9 : 0.1;
        const side = (Math.random() - 0.5) * (thrown ? 1.3 : 0.4);
        ghosts.current.push({
          x, y, z, yaw, team, look, standard: i === 0, lit: false, seed: Math.random(),
          vx: dx * hard - dz * side, vz: dz * hard + dx * side, vy: heavy ? 0.8 : thrown ? 1.9 + Math.random() * 1.1 : 0.7,
          roll: (i % 2 ? -1 : 1) * (heavy ? 0.42 : 1.25 + Math.random() * 0.4), t0: battle.time + delay + i * 0.05,
        });
      });
    };
    return fx.on((e) => {
      if (e.type === 'muster') {
        enter(e.from, e.to, 'muster', { attacker: true, wall: !!e.castle, far: e.far, brief: false });
        if (!e.castle) enter(e.to, e.from, 'muster', { attacker: false, wall: false, far: e.far, brief: false });
      } else if (e.type === 'attack') {
        enter(e.from, e.to, 'charge', { attacker: true, wall: !!e.castle, far: e.far, brief: e.brief, impact: e.impact });
        if (!e.castle) enter(e.to, e.from, 'brace', { attacker: false, wall: false, far: e.far, brief: e.brief, impact: e.impact });
      } else if (e.type === 'verdict') {
        const winner = e.won ? e.from : e.to;
        if (fights.current.has(`${winner.x},${winner.y}`)) enter(winner, e.won ? e.to : e.from, 'cheer', {});
      } else if (e.type === 'capture') {
        const key = `${e.x},${e.y}`;
        const [wx, wz] = cellToWorld(e.x, e.y);
        const f = fights.current.get(key);
        fell(key, wx, standing(e.x, e.y), wz, TEAM_BY_COLOR.get(e.fromColor) ?? 'blue', -(f?.dx ?? 0), -(f?.dz ?? 0), 0);
        fights.current.delete(key);
        shown.current.delete(key);
        rising.current.set(key, battle.time);
      } else if (e.type === 'unitDeath') {
        const len = Math.hypot(e.dx, e.dz);
        const [wx, wz] = cellToWorld(e.x, e.y);
        fell(`${e.x},${e.y}`, wx, standing(e.x, e.y), wz, TEAM_BY_COLOR.get(e.color) ?? 'blue', len ? e.dx / len : 0, len ? e.dz / len : 0, e.delay ?? 0);
        fights.current.delete(`${e.x},${e.y}`);
      }
    });
  }, []);

  useFrame(({ camera, size }, delta) => {
    const t = battle.time;
    const lens = camera as THREE.PerspectiveCamera;
    /** Pixels one step on the ground takes, near the middle of the board. */
    const px = size.height / (2 * Math.tan((lens.fov * Math.PI) / 360) * Math.max(1, lens.position.length()));
    const wave = Math.max(0.84, Math.min(1.5, FLAG_PX / (FLAG * px)));
    const count = { rider: 0, archer: 0, guard: 0, siege: 0, raider: 0 };
    let nf = 0;
    const raiseDust = t - lastDust.current > 0.05;
    if (raiseDust) lastDust.current = t;

    /** One of a squad. `rear` lifts a horse on its hind legs, `roll` lays it on its side, `gone` 0…1 burns it away. */
    const figure = (look: Look, team: PlayerColor, x: number, y: number, z: number, yaw: number, rear: number, roll: number, gait: number, beat: number, lance: number, glow: number, gone: number) => {
      euler.set(-rear, yaw, roll, 'YXZ');
      quat.setFromEuler(euler);
      const { haunch, scale } = DRILL[look];
      const own = haunch * scale;
      at.set(0, 0, own).applyQuaternion(quat);
      at.x += x - Math.sin(yaw) * own;
      at.y += y;
      at.z += z - Math.cos(yaw) * own;
      const mesh = meshes.current[look];
      const n = count[look]++;
      mesh.setMatrixAt(n, out.compose(at, quat, scl.setScalar(scale)));
      mesh.setColorAt(n, CLOTH[team]);
      troops.current[look].move.setXYZW(n, gone > 0 ? 1 + gone : Math.min(1, glow), gait, beat, lance);
    };
    /** The squad's standard, leaning by `lean`, its cloth shrinking away as it burns. */
    const standard = (team: PlayerColor, look: Look, x: number, y: number, z: number, yaw: number, lean: number, seed: number, sway: number, glow: number, gone: number, size = 1) => {
      euler.set(sway, yaw + 0.25 + Math.sin(t * 1.7 + seed * 8) * 0.12, lean, 'YXZ');
      flagMesh.current.setMatrixAt(nf, out.compose(at.set(x, y, z), quat.setFromEuler(euler), scl.setScalar(STANDARD_SCALE * size)));
      flagMesh.current.setColorAt(nf, CLOTH[team]);
      flags.move.setXYZW(nf, gone > 0 ? 1 + gone : Math.min(1, glow), 0, 0, 0);
      // The cloth hangs from the crossbar and always shows its face.
      pole.set(0, STANDARD_TOP, 0.02).applyMatrix4(out);
      euler.set(-0.12, Math.sin(t * 0.8 + seed * 9) * 0.16, lean * 0.7);
      bannerMesh.current.setMatrixAt(nf, out.compose(pole, quat.setFromEuler(euler), scl.setScalar(Math.max(0.001, 1 - gone * 1.4) * wave * size)));
      banners.place.array[nf] = sheetPlace(team, look);
      nf++;
    };

    let watched = false;
    for (const q of fights.current.values()) if (!q.brief) watched = true;
    hush.current += ((watched ? 1 : 0) - hush.current) * (1 - Math.exp(-Math.min(delta, 0.1) * 6));

    const alive = new Set<string>();
    for (const u of squads) {
      alive.add(u.key);
      const [wx, wz] = cellToWorld(u.x, u.y);
      const wy = standing(u.x, u.y);
      let b = born.current.get(u.key);
      if (!b) {
        // It rides in from a neighbouring tile its kingdom already holds.
        const cells = useGame.getState().grid;
        const from = hexNeighbours(u.x, u.y).find((n) => {
          const c = cells[n.y]?.[n.x];
          return c?.ownerId === u.owner && (c.isCastle || (born.current.get(`${n.x},${n.y}`)?.arrived ?? false));
        });
        const [ox, oz] = from ? cellToWorld(from.x, from.y) : [wx, wz];
        b = { t0: t, fx: ox, fy: from ? standing(from.x, from.y) : wy, fz: oz, arrived: false };
        born.current.set(u.key, b);
      }

      // At rest a squad looks towards the middle of the map, half turned to the viewer.
      const rest = Math.atan2(-wx * 0.7, 5) * 0.85 + (u.seed - 0.5) * 0.35;
      let yaw = rest;
      let gait = 0;
      let glow = 0;
      let line = 0;
      let ox = 0;
      let oy = 0;
      let oz = 0;
      const drill = DRILL[u.look];
      const men = drill.rest.length;
      const mounted = u.look === 'rider';
      const rear = [0, 0, 0, 0];
      /** How far the weapon is lowered, raised or swung; what it means is in materials.ts. */
      const lance = [0, 0, 0, 0];
      const along = [0, 0, 0, 0];
      const jump = [0, 0, 0, 0];

      const age = (t - b.t0) / RIDE_TIME;
      if (age < 1) {
        const k = 1 - (1 - age) * (1 - age);
        ox = (b.fx - wx) * (1 - k);
        oz = (b.fz - wz) * (1 - k);
        oy = (b.fy - wy) * (1 - k);
        if (b.fx !== wx || b.fz !== wz) yaw = Math.atan2(wx - b.fx, wz - b.fz);
        gait = 1 - age * age * age;
      } else {
        if (!b.arrived) {
          b.arrived = true;
          fx.emit({ type: 'land', x: u.x, y: u.y, color: KINGDOMS[u.team].color });
        }
        // Ease out of the direction it arrived in.
        const settle = clamp01((age - 1) * 1.4);
        if (settle < 1 && (b.fx !== wx || b.fz !== wz)) yaw = turnTo(Math.atan2(wx - b.fx, wz - b.fz), rest, smooth(settle));
      }

      const f = fights.current.get(u.key);
      if (f) {
        const a = t - f.t0;
        const toEnemy = Math.atan2(f.dx, f.dz);
        const reach = f.wall ? REACH_WALL : drill.reach;
        /** Axes and spears at work after the two sides have met. */
        const blow = (since: number, i: number) => 0.5 - 0.5 * Math.cos(Math.max(0, since) * 13 + i * 1.9);
        /** Distance along the line to the enemy, blended out of where the squad was. */
        const ride = (d: number, blend: number) => {
          ox = lerp(f.fromX, f.dx * d, blend);
          oz = lerp(f.fromZ, f.dz * d, blend);
        };
        if (f.stage === 'muster') {
          // Fall into line, back off, rear one after another, and lower the lances.
          const k = smooth(a / 0.45);
          line = lerp(f.fromLine, 1, k);
          yaw = turnTo(f.fromYaw, toEnemy, k);
          ride(f.attacker ? -drill.back * smooth((a - 0.25) / 0.6) : 0, k);
          gait = f.attacker && !drill.shoots ? Math.sin(clamp01((a - 0.1) / 0.8) * Math.PI) * 0.6 : Math.sin(clamp01(a / 0.45) * Math.PI) * 0.5;
          for (let i = 0; i < men; i++) {
            const h = clamp01((a - (f.attacker ? 0.55 : 0.75) - i * 0.13) / 0.62);
            if (mounted) {
              rear[i] = Math.sin(h * Math.PI) * (f.attacker ? 0.62 : 0.34);
              lance[i] = smooth((a - 1.12 - i * 0.05) / 0.28);
            } else if (u.look === 'archer') {
              // Bows come up one after another.
              lance[i] = smooth((a - 0.6 - i * 0.12) / 0.4);
              rear[i] = lance[i] * 0.06;
            } else if (u.look === 'guard') {
              // Shields beat the ground, then spears come down.
              jump[i] = Math.sin(h * Math.PI) * 0.05;
              lance[i] = smooth((a - 1.05 - i * 0.05) / 0.25);
            } else if (u.look === 'raider') {
              // They shake their axes at the enemy.
              jump[i] = Math.abs(Math.sin(h * Math.PI * 2)) * 0.1;
              lance[i] = -0.18 + 0.22 * Math.sin(clamp01((a - 0.3) / 1.2) * 18 + i * 2);
            }
          }
        } else if (f.stage === 'charge') {
          const k = smooth(a / 0.16);
          line = lerp(f.fromLine, 1, k);
          yaw = turnTo(f.fromYaw, toEnemy, k);
          if (u.look === 'siege') {
            // The arm flies up a moment before its load arrives; the frame kicks back.
            const shot = a - (f.impact - FLIGHT.siege);
            lance[0] = shot < 0 ? -0.05 * smooth(a / 0.15) : Math.min(1, shot / 0.11) + Math.sin(clamp01((shot - 0.11) / 0.5) * 12) * 0.05 * (1 - clamp01((shot - 0.11) / 0.5));
            rear[0] = Math.sin(clamp01(shot / 0.35) * Math.PI) * 0.12;
            along[0] = Math.sin(clamp01((shot - 0.05) / 0.5) * Math.PI) * -0.07;
          } else if (u.look === 'archer') {
            const shot = a - (f.impact - FLIGHT.archer);
            for (let i = 0; i < men; i++) {
              // Two volleys, the second straight after the first.
              const s = shot - i * 0.03;
              lance[i] = (f.far || f.wall ? 1.3 : 1.05) + (s > 0 ? Math.sin(clamp01(s / 0.2) * Math.PI) * 0.16 : 0);
              rear[i] = 0.08 - (s > 0 ? Math.sin(clamp01(s / 0.16) * Math.PI) * 0.1 : 0);
            }
          } else for (let i = 0; i < men; i++) {
            // The leader arrives first, the others a moment later.
            const q = clamp01((a - i * 0.05) / f.impact);
            const start = f.fromX * f.dx + f.fromZ * f.dz;
            along[i] = lerp(start, reach, q ** 1.7) + (q >= 1 ? Math.sin(Math.min(1, (a - i * 0.05 - f.impact) / 0.3) * Math.PI) * -0.07 : 0);
            const met = a - i * 0.05 - f.impact;
            if (mounted) {
              lance[i] = f.wall ? 0.35 : smooth(a / 0.18);
              // They strike, and the horses rise against each other.
              rear[i] = q >= 1 ? smooth(met / 0.2) * (f.wall ? 0.55 : 0.4) : 0;
            } else if (u.look === 'raider') {
              // Axes high while they run, then blow after blow.
              lance[i] = q < 1 ? -0.3 * smooth(a / 0.2) : lerp(-0.3, 1, blow(met, 0) * 0.9 + 0.1);
              rear[i] = q < 1 ? -0.16 : -0.1;
              jump[i] = q < 1 && q > 0.72 ? Math.sin(((q - 0.72) / 0.28) * Math.PI) * 0.16 : 0;
            } else {
              lance[i] = q < 1 ? 1 : 0.9 + 0.2 * blow(met, i);
              rear[i] = -0.1;
              along[i] += q >= 1 ? 0.07 * blow(met, i) : 0;
            }
          }
          gait = drill.shoots ? 0 : a < f.impact ? 1 : 0.35;
          if (raiseDust && !drill.shoots && a < f.impact) for (let i = 0; i < men; i++) dust(wx + f.dx * along[i] - f.dz * drill.line[i][0], wy, wz + f.dz * along[i] + f.dx * drill.line[i][0], -f.dx * 0.8, -f.dz * 0.8);
        } else if (f.stage === 'brace') {
          const k = smooth(a / 0.2);
          line = lerp(f.fromLine, 1, k);
          yaw = turnTo(f.fromYaw, toEnemy, k);
          const met = clamp01((a - f.impact) / 0.35);
          ride(f.far || u.look === 'siege' ? 0 : 0.06 * smooth(a / f.impact) - Math.sin(met * Math.PI) * 0.1, k);
          for (let i = 0; i < men; i++) {
            const since = a - f.impact - i * 0.05;
            if (mounted) {
              lance[i] = f.far ? 0.2 : smooth(a / 0.18);
              rear[i] = smooth(since / 0.2) * 0.36;
            } else if (u.look === 'archer') {
              lance[i] = 1.05 + (f.far ? 0 : Math.sin(clamp01((a - 0.2 - i * 0.04) / 0.2) * Math.PI) * 0.14);
              rear[i] = Math.sin(clamp01(since / 0.5) * Math.PI) * 0.2;
            } else if (u.look === 'guard') {
              // The shield wall: they crouch behind it and push back.
              lance[i] = f.far ? 0.15 : 1 + 0.15 * (since > 0 ? blow(since, i) : 0);
              jump[i] = -0.035 * smooth(a / 0.2);
              rear[i] = -0.12 + Math.sin(clamp01(since / 0.3) * Math.PI) * 0.14;
            } else if (u.look === 'raider') {
              lance[i] = since > 0 && !f.far ? lerp(-0.3, 1, blow(since, i)) : -0.3;
              rear[i] = -0.08;
            } else rear[i] = Math.sin(clamp01(since / 0.4) * Math.PI) * 0.06;
          }
          glow = met > 0 && met < 1 ? (1 - met) * 0.12 : 0;
          gait = u.look === 'siege' ? 0 : 0.15;
        } else {
          // Cheer: rear in triumph, lances high; then turn, ride home and fall in.
          const cheer = f.brief ? 0.25 : CHEER;
          const home = f.brief ? 0.45 : HOME;
          const back = smooth((a - cheer) / home);
          const push = f.attacker && !f.wall && !f.brief && !drill.shoots ? smooth(a / 0.3) * 0.14 : 0;
          ox = (f.fromX + f.dx * push) * (1 - back);
          oz = (f.fromZ + f.dz * push) * (1 - back);
          line = f.fromLine * (1 - smooth((a - cheer - home * 0.55) / 0.5));
          for (let i = 0; i < men; i++) {
            const h = clamp01((a - 0.08 - i * 0.1) / (cheer * 0.85));
            const down = 1 - smooth((a - cheer) / 0.35);
            if (mounted) {
              rear[i] = Math.max(Math.sin(h * Math.PI) * 0.78, 0.36 * (1 - smooth(a / 0.15)));
              lance[i] = (1 - smooth(a / 0.25)) * (f.wall ? 0.35 : 1);
            } else if (u.look === 'siege') lance[0] = f.attacker ? 1 - smooth((a - 0.25) / (cheer + home - 0.25)) : 0;
            else {
              // On foot they leap, weapons in the air.
              jump[i] = Math.abs(Math.sin(h * Math.PI * (u.look === 'guard' ? 2 : 3))) * (u.look === 'guard' ? 0.07 : 0.15);
              lance[i] = u.look === 'archer' ? lerp(1.1, 1.75, Math.sin(h * Math.PI)) * down : u.look === 'guard' ? (1 - smooth(a / 0.25)) : -0.28 * Math.sin(h * Math.PI) * down;
            }
          }
          const far = Math.hypot(f.fromX, f.fromZ) > 0.2;
          const homeward = far ? turnTo(f.fromYaw, Math.atan2(-f.dx, -f.dz), smooth((a - cheer) / 0.22)) : f.fromYaw;
          yaw = turnTo(homeward, rest, smooth((a - cheer - home * 0.8) / 0.45));
          gait = far && a > cheer ? Math.sin(clamp01((a - cheer) / home) * Math.PI) * 0.85 : 0;
          if (raiseDust && gait > 0.4) dust(wx + ox, wy, wz + oz);
          if (a > cheer + home + 0.55) fights.current.delete(u.key);
        }
      }

      // Rising from the embers of the squad it was.
      let gone = 0;
      const rose = rising.current.get(u.key);
      if (rose !== undefined) {
        const k = (t - rose - RISE_FROM) / RISE_TIME;
        gone = 1 - clamp01(k);
        glow = Math.max(glow, clamp01(1.6 - k) * 0.5);
        if (k > 1.6) rising.current.delete(u.key);
      }

      const s = shown.current.get(u.key) ?? { ox: 0, oz: 0, line: 0, yaw, look: u.look, riders: [] };
      if (s.look !== u.look) s.riders = [];
      s.look = u.look;
      s.line = line;
      s.yaw = yaw;
      const lead = f?.stage === 'charge' ? along[0] : 0;
      s.ox = f?.stage === 'charge' ? f.dx * lead : ox;
      s.oz = f?.stage === 'charge' ? f.dz * lead : oz;
      shown.current.set(u.key, s);
      if (gone >= 1) continue;

      const sin = Math.sin(yaw);
      const cos = Math.cos(yaw);
      for (let i = 0; i < men; i++) {
        const [fx0, fz0, step] = drill.rest[i];
        const lx = lerp(fx0, drill.line[i][0], line);
        const lz = lerp(fz0, drill.line[i][1], line);
        const beat = t * drill.stride + (step + u.seed) * 6.28;
        if (u.look === 'siege') {
          const x = wx + (f?.stage === 'charge' ? f.dx * along[0] : ox);
          const z = wz + (f?.stage === 'charge' ? f.dz * along[0] : oz);
          figure('siege', u.team, x, wy + oy, z, yaw, rear[0], 0, (ox * sin + oz * cos) / (0.15 * drill.scale), 0, lance[0], glow, gone);
          s.riders[0] = [x, wy + oy, z, yaw];
          continue;
        }
        // Bounding while they run; at rest the horses shift their weight and toss their heads a little.
        const hop = (mounted ? Math.max(0, Math.sin(beat + 1.1)) * 0.075 : Math.abs(Math.sin(beat)) * 0.035) * gait + jump[i];
        const rock = (mounted ? Math.sin(beat) * 0.1 : -0.14) * gait + Math.sin(t * 1.4 + (step + u.seed) * 9) * 0.018 * (1 - gait);
        const turn = Math.sin(t * 0.5 + (step + u.seed) * 7) * 0.09 * (1 - gait) * (1 - line) + (step - 0.35) * 0.18 * (1 - line);
        const x = wx + (f?.stage === 'charge' ? f.dx * along[i] : ox) + lx * cos + lz * sin;
        const z = wz + (f?.stage === 'charge' ? f.dz * along[i] : oz) - lx * sin + lz * cos;
        const y = wy + oy + hop;
        // A rearing horse paws the air.
        const paw = mounted && rear[i] > 0.15 ? 0.45 : 0;
        figure(u.look, u.team, x, y, z, yaw + turn, rear[i] + rock, 0, Math.max(gait, paw), beat, lance[i], glow, gone);
        s.riders[i] = [x, y, z, yaw + turn];
      }
      standard(u.team, u.look, wx + s.ox + 0.03 * cos - 0.02 * sin, wy + oy + 0.12, wz + s.oz - 0.03 * sin - 0.02 * cos, yaw, 0, u.seed, Math.sin(t * 15 + u.seed * 6) * 0.08 * gait - rear[0] * 0.25, glow, gone, f ? 1 : Math.max(0.001, 1 - hush.current));
    }

    ghosts.current = ghosts.current.filter((g) => t - g.t0 < BURN_FROM + BURN_TIME);
    for (const g of ghosts.current) {
      const a = Math.max(0, t - g.t0);
      // Thrown, down on its side, a short slide.
      const air = (2 * g.vy) / 9;
      const fly = Math.min(a, air);
      const slide = a > air ? (1 - Math.exp(-(a - air) * 5)) * 0.12 : 0;
      const gone = clamp01((a - BURN_FROM) / BURN_TIME);
      const down = smooth(a / (air * 1.05));
      const x = g.x + g.vx * (fly + slide);
      const z = g.z + g.vz * (fly + slide);
      const y = g.y + g.vy * fly - 4.5 * fly * fly + down * 0.1;
      if (gone > 0 && !g.lit) {
        g.lit = true;
        embers([x, y, z], GLOW[g.team], 13, 0.3, 1.2);
      }
      const engine = g.look === 'siege';
      figure(g.look, g.team, x, y, z, g.yaw, Math.sin(clamp01(a / air) * Math.PI) * (engine ? 0.1 : 0.5), g.roll * down, engine ? 0 : a < air ? 0.7 : 0, t * 11 + g.seed * 6, engine ? 0.3 * down : 1 - down, 0, gone);
      if (g.standard) standard(g.team, g.look, x, y, z, g.yaw, g.roll * -0.95 * smooth(a / 0.6), g.seed, 0, 0, gone);
    }

    for (const look of LOOKS) {
      meshes.current[look].count = count[look];
      meshes.current[look].visible = count[look] > 0;
      troops.current[look].move.needsUpdate = true;
    }
    flagMesh.current.count = nf;
    bannerMesh.current.count = nf;
    banners.place.needsUpdate = true;
    for (const mesh of [...LOOKS.map((l) => meshes.current[l]), flagMesh.current, bannerMesh.current]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    flags.move.needsUpdate = true;

    for (const key of born.current.keys()) {
      if (!alive.has(key)) {
        born.current.delete(key);
        fights.current.delete(key);
        rising.current.delete(key);
        shown.current.delete(key);
      }
    }
  });

  return (
    <>
      {LOOKS.map((l) => (
        <instancedMesh key={l} ref={(m) => void (m && (meshes.current[l] = m))} args={[made[l].geometry, made[l].material, made[l].count]} count={0} castShadow receiveShadow frustumCulled={false} />
      ))}
      <instancedMesh ref={flagMesh} args={[flags.geometry, flags.material, flags.count]} count={0} castShadow frustumCulled={false} />
      <instancedMesh ref={bannerMesh} args={[banners.geometry, banners.material, SQUADS]} count={0} frustumCulled={false} />
    </>
  );
}
