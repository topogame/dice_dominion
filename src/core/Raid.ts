/**
 * What comes upon a match from outside: bands of barbarians riding in from
 * the board's edge, and what the land itself does (ice breaking, fire from the
 * mountain, a dragon). Both are announced a turn ahead and strike between two
 * rounds. Pure functions on the match; the store tells the story.
 */
import type { GameState, GridCell, PlayerState, Position } from '../types/GameTypes';
import { HEX_COLS, HEX_MAP, HEX_ROWS, REBEL, clearTile, hexDistance, hexNeighbours, hexSymbol } from './HexGrid';
import { MAP } from './maps';

// ── Dice ───────────────────────────────────────────────────────────────
/** The next number from the match's own dice, 0 to 1. Everything left to chance in a match comes from here. */
export function draw(gs: GameState): number {
  const a = ((gs.seed ?? 1) + 0x6d2b79f5) >>> 0;
  gs.seed = a;
  let t = a;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const throwDie = (gs: GameState) => 1 + Math.floor(draw(gs) * 6);

// ── Barbarians ─────────────────────────────────────────────────────────
/** The first band comes at the end of this turn, the next ones so many turns later. */
export const RAID_FIRST = 4;
export const RAID_EVERY = 5;
/** Squads in the first band, and the most a later one can grow to. */
const BAND = 3;
const BAND_MOST = 5;

const middle = (y: number) => Math.floor(HEX_MAP[y].trimEnd().length / 2);
/** Where bands can ride in: the middle of each edge. North, south, west, east. */
export const GATES: Position[] = [
  { x: middle(0), y: 0 },
  { x: middle(HEX_ROWS - 1), y: HEX_ROWS - 1 },
  { x: 0, y: (HEX_ROWS - 1) / 2 },
  { x: HEX_MAP[(HEX_ROWS - 1) / 2].length - 1, y: (HEX_ROWS - 1) / 2 },
];

export const newRebels = (): PlayerState => ({
  id: REBEL,
  displayName: REBEL,
  color: 'purple',
  castleHP: 0,
  castleMaxHP: 0,
  castleFirstDamageTurn: null,
  castlePosition: { x: -9, y: -9 },
  activeBonuses: [],
  isAlive: true,
  isConnected: true,
  unitCount: 0,
  conquests: 0,
  level: 1,
});

const open = (c: GridCell | undefined) => !!c && (c.type === 'empty' || c.type === 'bridge');
const byCastle = (grid: GridCell[][], x: number, y: number) => hexNeighbours(x, y).some((n) => grid[n.y]?.[n.x]?.isCastle);

/** Free ground at a gate, the nearest first. */
export function gateTiles(grid: GridCell[][], gate: number): Position[] {
  const at = GATES[gate];
  const list: Position[] = [];
  for (const row of grid) for (const c of row) if (hexDistance(at, c) <= 2 && open(c) && !byCastle(grid, c.x, c.y)) list.push({ x: c.x, y: c.y });
  return list.sort((a, b) => hexDistance(at, a) - hexDistance(at, b) || a.y - b.y || a.x - b.x);
}

/** Where the next band will stand, as things are now. */
export const landing = (grid: GridCell[][], raid: { gate: number; bands: number }) => gateTiles(grid, raid.gate).slice(0, Math.min(BAND_MOST, BAND + raid.bands));

/** A gate with room for a band; any, if all are crowded. */
export function pickGate(grid: GridCell[][], gs: GameState): number {
  const free = GATES.map((_, i) => i).filter((i) => gateTiles(grid, i).length >= BAND);
  const from = free.length ? free : GATES.map((_, i) => i);
  return from[Math.floor(draw(gs) * from.length)];
}

/** The band rides in. Returns where it stands now. */
export function bandArrives(grid: GridCell[][], gs: GameState): Position[] {
  const raid = gs.raid!;
  if (gateTiles(grid, raid.gate).length < BAND) raid.gate = pickGate(grid, gs);
  const tiles = landing(grid, raid);
  for (const t of tiles) {
    Object.assign(grid[t.y][t.x], { type: 'unit', ownerId: REBEL, kind: undefined });
    gs.players[REBEL].unitCount++;
  }
  raid.bands++;
  raid.turn += RAID_EVERY;
  return tiles;
}

// ── What the land does ─────────────────────────────────────────────────
const HAZARD_FIRST = { ice: 4, fire: 4, dragon: 4 };
const HAZARD_EVERY = { ice: 4, fire: 3, dragon: 4 };
export const firstHazard = () => (MAP.hazard ? { turn: HAZARD_FIRST[MAP.hazard], cells: [] as Position[] } : null);

const walkable = (x: number, y: number) => '.=i'.includes(hexSymbol(x, y)) && hexSymbol(x, y) !== '';
/** Never right at a castle's walls. */
const fair = (grid: GridCell[][], x: number, y: number) => walkable(x, y) && !byCastle(grid, x, y);

/** Which tiles will be struck: told when the turn begins at whose end it happens. */
export function aimHazard(grid: GridCell[][], gs: GameState): Position[] {
  const all = grid.flat().filter((c) => fair(grid, c.x, c.y)).map(({ x, y }) => ({ x, y }));
  if (MAP.hazard === 'ice') return all.filter((c) => hexSymbol(c.x, c.y) === 'i');
  const pick = () => all[Math.floor(draw(gs) * all.length)];
  const cells = new Map<string, Position>();
  const add = (c: Position) => fair(grid, c.x, c.y) && cells.set(`${c.x},${c.y}`, c);
  if (MAP.hazard === 'fire') {
    const first = pick();
    let second = pick();
    for (let i = 0; i < 20 && hexDistance(first, second) < 5; i++) second = pick();
    for (const c of [first, second]) for (const n of [c, ...hexNeighbours(c.x, c.y)]) add(n);
  } else {
    // The dragon flies straight across the middle third of the board, aslant.
    const side = draw(gs) < 0.5 ? 0 : 1;
    let at: Position = { x: Math.floor(HEX_COLS * (0.3 + draw(gs) * 0.4)), y: 2 };
    for (; at.y < HEX_ROWS - 2; at = hexNeighbours(at.x, at.y)[4 + side]) {
      add(at);
      add(hexNeighbours(at.x, at.y)[0]);
    }
  }
  return [...cells.values()];
}

/** It happens: every squad on the tiles is gone. Returns who stood there, and sets the next time. */
export function hazardStrikes(grid: GridCell[][], gs: GameState): { x: number; y: number; owner: string }[] {
  const lost: { x: number; y: number; owner: string }[] = [];
  const hazard = gs.hazard!;
  for (const { x, y } of hazard.cells) {
    const c = grid[y][x];
    if (c.type !== 'unit' || !c.ownerId) continue;
    lost.push({ x, y, owner: c.ownerId });
    gs.players[c.ownerId].unitCount--;
    clearTile(grid, x, y);
  }
  gs.hazard = { turn: hazard.turn + HAZARD_EVERY[MAP.hazard!], cells: [] };
  return lost;
}
