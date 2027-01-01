import { useEffect, useLayoutEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { COARSE_POINTER } from '../scene/view';
import { fx, useGame } from '../state/game';
import { cellToWorld } from '../theme';
import { BOARD_X, BOARD_Z, CASTLES, TREES } from './map';

export const HEX_FOV = 20;
/** On touch screens a tile should be at least this many CSS pixels wide while choosing one. */
const COMFORT_TILE_PX = 62;
/** Height of the view at distance 1. */
const SPAN = 2 * Math.tan(THREE.MathUtils.degToRad(HEX_FOV) / 2);
const PITCH = THREE.MathUtils.degToRad(40);
/** From the point looked at to the camera. */
const DIR = new THREE.Vector3(0, Math.sin(PITCH), Math.cos(PITCH));
const UP = new THREE.Vector3(0, Math.cos(PITCH), -Math.sin(PITCH));

/** What the HUD may ask of the camera: the whole board, and back to the tiles in play. Everything else the game decides. */
export const cameraCalls = { overview: () => {} };

interface Pose {
  target: THREE.Vector3;
  distance: number;
}

type Point = [number, number, number];
/** Shares of the screen the HUD keeps for itself. */
interface Clear {
  top: number;
  bottom: number;
  side: number;
}

/** The outline of a castle: the wall's foot, the banners on its towers, the flag on the keep. */
const outline = (i: number): Point[] => {
  const { x, z } = CASTLES[i];
  return [[x - 2.5, 0, z + 2.4], [x + 2.5, 0, z + 2.4], [x - 2.7, 2.9, z], [x + 2.7, 2.9, z], [x - 0.9, 4.9, z - 0.3], [x + 1.1, 4.9, z - 0.3]];
};

/** What must be on screen at the start of a match: the castles from foot to flag, the board's corners, the near edge. */
const BOARD: Point[] = [
  ...[0, 1, 2, 3].flatMap(outline), [-BOARD_X - 4.2, 0, BOARD_Z], [BOARD_X + 4.2, 0, BOARD_Z],
  [-BOARD_X - 0.8, -0.6, BOARD_Z + 3], [BOARD_X + 0.8, -0.6, BOARD_Z + 3], [0, -1.6, BOARD_Z + 3.4],
];

/** Height in pixels of the strip along the top with the faces, the message and the tools (hex-hud.css). No castle stands behind it. */
const strip = (height: number) => (height <= 520 ? 47 : 74);

/** A phone on its side is short: there the bar is slim and the board may reach further under it. */
const whole = (width: number, height: number) =>
  frame(BOARD, { top: strip(height) / height, ...(height <= 520 ? { bottom: 0.115, side: 0.03 } : { bottom: 0.125, side: 0.04 }) }, width / height, 15, 260);

/** How far a set of points reaches on screen from a pose: up, down, left and right, as shares of half the screen. */
const p = new THREE.Vector3();
function reach(points: Point[], target: THREE.Vector3, distance: number, aspect: number) {
  const r = { hi: -Infinity, lo: Infinity, left: Infinity, right: -Infinity };
  for (const q of points) {
    p.set(...q).sub(target);
    const depth = ((distance - p.dot(DIR)) * SPAN) / 2;
    const v = p.dot(UP) / depth;
    r.hi = Math.max(r.hi, v);
    r.lo = Math.min(r.lo, v);
    r.left = Math.min(r.left, p.x / (depth * aspect));
    r.right = Math.max(r.right, p.x / (depth * aspect));
  }
  return r;
}
/** Whether a pose already shows every point clear of the HUD. */
function shows(points: Point[], pose: Pose, clear: Clear, aspect: number): boolean {
  const r = reach(points, pose.target, pose.distance, aspect);
  const spare = 0.02;
  return r.hi <= 1 - clear.top * 2 + spare && r.lo >= -1 + clear.bottom * 2 - spare && Math.max(-r.left, r.right) <= 1 - clear.side * 2 + spare;
}

/** The closest camera, within the two distances, that shows every point clear of the HUD. */
function frame(points: Point[], clear: Clear, aspect: number, nearest: number, farthest: number): Pose {
  const half = SPAN / 2;
  const top = 1 - clear.top * 2;
  const bottom = -1 + clear.bottom * 2;
  const side = 1 - clear.side * 2;
  const target = new THREE.Vector3();
  /** Slides the aim over the ground until the points sit in the middle of the free screen; returns how much too big they are. */
  const settle = (distance: number) => {
    let over = 1;
    for (let i = 0; i < 12; i++) {
      const { hi, lo, left, right } = reach(points, target, distance, aspect);
      over = Math.max((hi - lo) / (top - bottom), (right - left) / 2 / side);
      target.x += ((left + right) / 2) * distance * half * aspect;
      target.z -= (((hi + lo) / 2 - (top + bottom) / 2) * distance * half) / Math.sin(PITCH);
    }
    return over;
  };
  if (settle(nearest) <= 1) return { target: target.clone(), distance: nearest };
  let near = nearest;
  let far = farthest;
  for (let i = 0; i < 20; i++) {
    const mid = (near + far) / 2;
    if (settle(mid) > 1) near = mid;
    else far = mid;
  }
  settle(far);
  return { target: target.clone(), distance: far };
}

// ── Inside a fight ─────────────────────────────────────────────────────
/** A closer, lower look at a fight, from the side of the charge. */
interface Shot extends Pose {
  pitch: number;
  yaw: number;
  /** Radians a second the camera drifts round the fight. */
  drift: number;
  t0: number;
}
const RAD = Math.PI / 180;
const CALM = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** How many trees and other squads stand between the camera and these points. */
function hidden(points: Point[], others: { x: number; z: number }[], pitch: number, yaw: number): number {
  const sx = Math.sin(yaw);
  const sz = Math.cos(yaw);
  const climb = Math.tan(pitch);
  let n = 0;
  for (const [px, py, pz] of points)
    for (const t of TREES) {
      const ahead = (t.x - px) * sx + (t.z - pz) * sz;
      if (ahead < 0.1 || ahead > 9) continue;
      const aside = Math.abs((t.x - px) * sz - (t.z - pz) * sx);
      if (aside < 0.42 * t.size + 0.35 && t.y + t.size * 1.5 > py + ahead * climb) n++;
    }
  for (const [px, py, pz] of points)
    for (const o of others) {
      const ahead = (o.x - px) * sx + (o.z - pz) * sz;
      if (ahead > 0.1 && ahead < 4 && Math.abs((o.x - px) * sz - (o.z - pz) * sx) < 0.7 && 0.95 > py + ahead * climb) n += 1.5;
    }
  return n;
}

/** The best place to watch two points from: side on, low, and with nothing in the way. */
function duelShot(a: Point, b: Point, tall: number, width: number, height: number): Shot {
  const others: { x: number; z: number }[] = [];
  useGame.getState().grid.forEach((row) =>
    row.forEach((c) => {
      const [x, z] = cellToWorld(c.x, c.y);
      if (c.type === 'unit' && Math.hypot(x - a[0], z - a[2]) > 0.5 && Math.hypot(x - b[0], z - b[2]) > 0.5) others.push({ x, z });
    }),
  );
  const along = Math.atan2(b[2] - a[2], b[0] - a[0]);
  // Turned so that the charge runs across the screen, but never far from the usual view.
  let side = -along;
  while (side > Math.PI / 2) side -= Math.PI;
  while (side < -Math.PI / 2) side += Math.PI;
  const best = { cost: Infinity, pitch: PITCH, yaw: 0 };
  const eye: Point[] = [[a[0], 0.35, a[2]], [b[0], 0.35, b[2]]];
  for (const pitch of [27, 32, 38, 45, 52])
    for (const yaw of [-34, -24, -12, 0, 12, 24, 34]) {
      const cost = hidden(eye, others, pitch * RAD, yaw * RAD) * 9 + (pitch - 27) * 0.45 + Math.abs(Math.sin(yaw * RAD - side)) * 12 + Math.abs(yaw) * 0.06;
      if (cost < best.cost) Object.assign(best, { cost, pitch: pitch * RAD, yaw: yaw * RAD });
    }
  const low = height < 520;
  // Height of the picture, in tiles' terms: the fight itself, plus room for the card below it on a phone.
  const view = Math.max(tall * (low ? 1.5 : 1.42), (tall * 2.7) / (width / height));
  const target = new THREE.Vector3((a[0] + b[0]) / 2, 0, (a[2] + b[2]) / 2);
  // The card with the dice lies along the lower edge, so the fight sits above the middle.
  const lower = view * (low ? 0.06 : 0.03) - tall * 0.27;
  target.x += (Math.sin(best.yaw) * lower) / Math.sin(best.pitch);
  target.z += (Math.cos(best.yaw) * lower) / Math.sin(best.pitch);
  return { target, distance: view / SPAN, pitch: best.pitch, yaw: best.yaw, drift: (best.yaw > side ? -1 : 1) * 1.6 * RAD, t0: performance.now() };
}

export function HexCamera() {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const overview = useRef<Pose | null>(null);
  /** Where the camera is, apart from fights. */
  const pose = useRef<Pose>({ target: new THREE.Vector3(), distance: 50 });
  /** The closer look at the tiles to choose from, while there are any; and whether the player has asked to see past them. */
  const close = useRef<Pose | null>(null);
  const wide = useRef(false);
  const tween = useRef<{ from: Pose; to: Pose; t0: number } | null>(null);
  /** The fight being watched; where the camera is meanwhile; and where it goes back to. */
  const shot = useRef<Shot | null>(null);
  const flying = useRef<{ target: THREE.Vector3; distance: number; pitch: number; yaw: number } | null>(null);
  const home = useRef<Pose | null>(null);

  const applyPose = (target: THREE.Vector3, distance: number) => {
    camera.position.copy(target).addScaledVector(DIR, distance);
    camera.lookAt(target);
    pose.current = { target: target.clone(), distance };
  };
  /** Here; while a fight is being watched, the place it goes back to. */
  const current = (): Pose => home.current ?? pose.current;
  const travel = (to: Pose) => {
    tween.current = { from: current(), to, t0: performance.now() };
  };

  // Frame the whole board on arrival, and again when the screen changes shape (a phone is turned).
  useLayoutEffect(() => {
    const next = whole(size.width, size.height);
    overview.current = next;
    if (flying.current) {
      home.current = next;
      return;
    }
    tween.current = null;
    applyPose(next.target, next.distance);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera, size.width, size.height]);

  // The small map in the HUD shows the whole board, and at a second touch the tiles in play again.
  useEffect(() => {
    cameraCalls.overview = () => {
      if (!close.current) return;
      wide.current = !wide.current;
      travel(wide.current ? overview.current! : close.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera]);

  // The player's own fights are watched from close by, and so is the end of any castle.
  useEffect(() => {
    if (CALM) return;
    const watch = (s: Shot) => {
      if (!flying.current) {
        const now = current();
        home.current = now;
        flying.current = { target: now.target.clone(), distance: now.distance, pitch: PITCH, yaw: 0 };
      }
      shot.current = s;
    };
    const spot = (id: string): Point => {
      const c = CASTLES[Number(id.slice(-1)) - 1];
      return [c.x, 0, c.z];
    };
    const point = (c: { x: number; y: number }): Point => {
      const [x, z] = cellToWorld(c.x, c.y);
      return [x, 0, z];
    };
    const off = fx.on((e) => {
      if (e.type === 'muster') watch(duelShot(point(e.from), e.castle ? spot(e.castle) : point(e.to), (e.castle ? 4.6 : 2.7) + (e.far ? 0.4 : 0), size.width, size.height));
      else if (e.type === 'clash' && shot.current) shot.current.distance *= 0.9;
      else if (e.type === 'castleFall') {
        const c = spot(e.playerId);
        const s = duelShot([c[0] - 1, 0, c[2]], [c[0] + 1, 0, c[2]], 5.4, size.width, size.height);
        s.pitch = Math.max(s.pitch, 33 * RAD);
        watch(s);
      }
    });
    // A fight is over when the turn moves on.
    const unsubscribe = useGame.subscribe((s) => {
      if (shot.current && s.phase !== 'combat') shot.current = null;
    });
    return () => {
      off();
      unsubscribe();
      shot.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera, size.width, size.height]);

  // Touch screens move in while the player has tiles to pick, and back out afterwards.
  useEffect(() => {
    if (!COARSE_POINTER) return;
    const aspect = size.width / size.height;
    // Never closer than comfortable, never beyond the overview.
    const comfort = Math.min(overview.current!.distance, (1.6 * size.height) / COMFORT_TILE_PX / SPAN);
    // Clear of the strip above, the die below, and a notch at the side.
    const hud = document.querySelector('.hx-hud');
    const inset = (side: 'paddingLeft' | 'paddingRight' | 'paddingBottom') => (hud ? parseFloat(getComputedStyle(hud)[side]) || 0 : 0);
    const clear: Clear = {
      top: (strip(size.height) + 6) / size.height,
      // The die, and the line of advice above it.
      bottom: (inset('paddingBottom') + (size.height <= 520 ? 120 : 236)) / size.height,
      side: Math.max(0.05, (Math.max(inset('paddingLeft'), inset('paddingRight')) + 10) / size.width),
    };
    /** Castles that would stand half behind the menus, or half off the screen, in this view. */
    const cut = (pose: Pose): number[] =>
      [0, 1, 2, 3].filter((i) => {
        const r = reach(outline(i), pose.target, pose.distance, aspect);
        const away = r.lo >= 1 || r.hi <= -1 || r.left >= 1 || r.right <= -1;
        return !away && !shows(outline(i), pose, clear, aspect);
      });
    /** Frames the tiles in play; a castle that would show in part is taken in whole, as far as the view may reach. */
    const closeUp = (points: Point[], comfort: number, farthest: number): Pose => {
      const all = [...points];
      let pose = frame(all, clear, aspect, comfort, farthest);
      for (let round = 0; round < 3; round++) {
        const more = cut(pose);
        if (!more.length) break;
        all.push(...more.flatMap(outline));
        pose = frame(all, clear, aspect, comfort, farthest);
      }
      if (cut(pose).length) return overview.current!;
      // In a corner of the island half the picture would be empty air: slide towards the board for as long as all of it stays in view.
      const half = (pose.distance * SPAN * aspect) / 2;
      const room = Math.max(0, BOARD_X + 4.2 - half);
      const way = THREE.MathUtils.clamp(pose.target.x, -room, room) - pose.target.x;
      for (let step = 10; step > 0; step--) {
        const slid: Pose = { target: pose.target.clone(), distance: pose.distance };
        slid.target.x += (way * step) / 10;
        if (shows(all, slid, clear, aspect) && !cut(slid).length) return slid;
      }
      return pose;
    };
    /** Moves in on the tiles a tap can act on, with room for the squads and dice standing on them. */
    const follow = (state: ReturnType<typeof useGame.getState>, fresh: boolean) => {
      if (state.phase === 'combat') return;
      if (state.phase !== 'placing' && state.phase !== 'attacking') {
        if (close.current) travel(overview.current!);
        close.current = null;
        wide.current = false;
        return;
      }
      if (!state.tappable.size) return;
      const points = [...state.tappable].flatMap((key): Point[] => {
        const [x, y] = key.split(',').map(Number);
        const cell = state.grid[y][x];
        if (cell.isCastle) {
          const c = CASTLES[Number(cell.ownerId!.slice(-1)) - 1];
          return [[c.x - 2.4, 0, c.z], [c.x + 2.4, 0, c.z], [c.x, 0, c.z + 2.2], [c.x, 2.6, c.z]];
        }
        const [wx, wz] = cellToWorld(x, y);
        return [[wx - 1.1, 0, wz], [wx + 1.1, 0, wz], [wx, 0, wz + 1], [wx, 2.2, wz]];
      });
      // While the choices stay in sight the picture holds still; it moves when one would be missed.
      if (!fresh && close.current && shows(points, close.current, clear, aspect)) return;
      close.current = closeUp(points, comfort, overview.current!.distance);
      if (!wide.current) travel(close.current);
    };
    follow(useGame.getState(), true);
    return useGame.subscribe((state, prev) => {
      if (state.phase !== prev.phase || state.tappable !== prev.tappable) follow(state, state.phase !== prev.phase);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera, size.width, size.height]);

  useFrame((_, delta) => {
    const fly = flying.current;
    if (fly) {
      const s = shot.current;
      // Meanwhile the way back may change: the player's next tiles are somewhere else.
      if (tween.current) {
        home.current = tween.current.to;
        tween.current = null;
      }
      const goal = s ?? { ...home.current!, pitch: PITCH, yaw: 0, drift: 0, t0: 0 };
      const k = 1 - Math.exp(-Math.min(delta, 0.1) * (s ? 4.2 : 5));
      fly.target.lerp(goal.target, k);
      fly.distance += (goal.distance - fly.distance) * k;
      fly.pitch += (goal.pitch - fly.pitch) * k;
      fly.yaw += (goal.yaw + (s ? ((performance.now() - s.t0) / 1000) * s.drift : 0) - fly.yaw) * k;
      camera.position.set(Math.sin(fly.yaw) * Math.cos(fly.pitch), Math.sin(fly.pitch), Math.cos(fly.yaw) * Math.cos(fly.pitch)).multiplyScalar(fly.distance).add(fly.target);
      camera.lookAt(fly.target);
      if (!s && Math.abs(fly.distance - goal.distance) < goal.distance * 0.004 && fly.target.distanceTo(goal.target) < 0.05 && Math.abs(fly.yaw) < 0.004) {
        flying.current = null;
        home.current = null;
        applyPose(goal.target, goal.distance);
      }
      return;
    }
    const tw = tween.current;
    if (tw) {
      const k = Math.min(1, (performance.now() - tw.t0) / 650);
      const e = k * k * (3 - 2 * k);
      applyPose(new THREE.Vector3().lerpVectors(tw.from.target, tw.to.target, e), THREE.MathUtils.lerp(tw.from.distance, tw.to.distance, e));
      if (k >= 1) tween.current = null;
    }
  });

  return null;
}
