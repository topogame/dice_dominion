/**
 * How the computer kingdoms think on the hex map. Pure functions: they look at
 * the board and answer; the store carries the answer out.
 */
import type { GameState, GridCell, Position, UnitKind } from '../types/GameTypes';
import { COST, HEX_COLS, HEX_ROWS, KINDS, hexAttackable, hexDefence, hexDistance, hexFar, hexNeighbours, hexPlacements, hexPower } from './HexGrid';
import { hasActiveBonus } from './ChestSystem';

export type Level = 'easy' | 'normal' | 'hard';
/** The levels a player can choose, and how the barbarians think at any of them. */
export type Temper = Level | 'raid';

interface Mind {
  /** How far a guess may stray from the best move. */
  whim: number;
  /** Pull towards a rival's castle, per tile of the way. */
  march: number;
  /** Pull towards a prize, per tile. */
  greed: number;
  /** Worth of standing beside one's own castle while an enemy is near it. */
  guard: number;
  /** Worth of a tile next to a castle under siege, where a squad helps the others strike. */
  siege: number;
  /** How ready it is to fight rather than spread; 1 weighs the odds as they are. */
  nerve: number;
  /** How far it looks for somebody other than the player to fight: 0 not at all. */
  mercy: number;
  /** How much it turns on whoever holds the most land. */
  wary: number;
  /** How well it uses archers, guards and engines: 0 rides only. */
  craft: number;
}

const MINDS: Record<Temper, Mind> = {
  easy: { whim: 3.2, march: 0.5, greed: 0.5, guard: 0, siege: 0.5, nerve: 0.75, mercy: 0.4, wary: 0, craft: 0.45 },
  normal: { whim: 1.3, march: 1, greed: 0.45, guard: 2, siege: 2.5, nerve: 1.05, mercy: 0.25, wary: 0.2, craft: 0.9 },
  hard: { whim: 0.3, march: 1.2, greed: 0.4, guard: 3, siege: 3, nerve: 1.2, mercy: -0.2, wary: 1.2, craft: 1.15 },
  // Bold, aimless and after plunder; whoever is nearest will do.
  raid: { whim: 2, march: 0.8, greed: 0.3, guard: 0, siege: 1.5, nerve: 1.35, mercy: 0, wary: 0, craft: 0 },
};

export interface Strike {
  from: Position;
  to: Position;
  castle: boolean;
  /** Chance of winning, 0 to 1. */
  chance: number;
  /** What winning is worth, in squads. */
  prize: number;
  /** What losing costs, in squads. */
  stake: number;
}

/** Chance that the attacker's die beats the defender's, a tie going to the defender. */
export function winChance(attackBonus: number, defenseBonus: number): number {
  let wins = 0;
  for (let a = 1; a <= 6; a++) for (let d = 1; d <= 6; d++) if (a + attackBonus > d + defenseBonus) wins++;
  return wins / 36;
}

/** Chance of one squad beating what stands on a tile within its reach. */
export function strikeOdds(grid: GridCell[][], gs: GameState, from: Position, to: Position, id: string): number {
  return winChance(hexPower(grid, gs, from, to, id), hexDefence(grid, gs, to));
}

/** Of a castle's tiles within reach only the one with the best odds: to whoever strikes it, a castle is one thing. */
export function oneGate(grid: GridCell[][], gs: GameState, from: Position, enemies: Set<string>, id: string): Set<string> {
  const best = new Map<string, { key: string; odds: number }>();
  for (const key of enemies) {
    const [x, y] = key.split(',').map(Number);
    const cell = grid[y][x];
    const odds = strikeOdds(grid, gs, from, cell, id);
    const name = cell.isCastle ? cell.ownerId! : key;
    if (odds > (best.get(name)?.odds ?? -1)) best.set(name, { key, odds });
  }
  return new Set([...best.values()].map((b) => b.key));
}

/** How much a kingdom is worth fighting, 1 being ordinary: less for the player when the rivals are kind, more for a leader. */
function appeal(gs: GameState, foe: string, mind: Mind): number {
  const others = gs.turnOrder.filter((p) => p !== foe).map((p) => gs.players[p].unitCount);
  const lead = gs.players[foe].unitCount - Math.max(0, ...others);
  return (gs.people?.includes(foe) ? 1 - mind.mercy : 1) + mind.wary * Math.min(1, Math.max(0, lead) / 10);
}

/** Every blow the kingdom can strike now, with its odds. */
export function hexStrikes(grid: GridCell[][], gs: GameState, id: string, level: Temper = 'normal'): Strike[] {
  const list: Strike[] = [];
  for (const row of grid) {
    for (const cell of row) {
      if (cell.type !== 'unit' || cell.ownerId !== id) continue;
      for (const key of hexAttackable(grid, cell.x, cell.y, id)) {
        const [x, y] = key.split(',').map(Number);
        const target = grid[y][x];
        const foe = gs.players[target.ownerId!];
        const chance = strikeOdds(grid, gs, cell, target, id);
        // Every hit on a castle counts for more than the last; the final one ends a kingdom.
        const prize = target.isCastle ? 3 + (foe.castleMaxHP - foe.castleHP) * 1.2 + (foe.castleHP === 1 ? 6 : 0) : nearCastle(grid, target, id) ? 2.6 : 1.4;
        // From afar the tile is not won, but nothing is lost by missing either.
        const far = hexDistance(cell, target) > 1;
        list.push({ from: { x: cell.x, y: cell.y }, to: { x, y }, castle: target.isCastle, chance, prize: (prize - (far && !target.isCastle ? 0.35 : 0)) * appeal(gs, foe.id, MINDS[level]), stake: far ? 0 : (COST[cell.kind ?? 'rider'] + 1) / 2 });
      }
    }
  }
  return list;
}

/** Whether a tile touches the kingdom's own castle. */
function nearCastle(grid: GridCell[][], at: Position, id: string): boolean {
  return hexNeighbours(at.x, at.y).some((n) => {
    const c = grid[n.y]?.[n.x];
    return c?.isCastle && c.ownerId === id;
  });
}

/** What a strike is worth on average; a lost one costs the squad. */
const worth = (s: Strike, then = 0) => s.chance * (s.prize + then) - (1 - s.chance) * s.stake;

/** Whether going on is better than stopping here. */
export const worthStriking = (s: Strike, level: Temper) => worth(s) * MINDS[level].nerve > 0.08;

export function chooseStrike(grid: GridCell[][], gs: GameState, id: string, level: Temper, rng = Math.random): Strike | null {
  let best: Strike | null = null;
  let top = -Infinity;
  for (const s of hexStrikes(grid, gs, id, level)) {
    const score = worth(s) + rng() * MINDS[level].whim * 0.6;
    if (score > top) {
      top = score;
      best = s;
    }
  }
  return best;
}

/** How many squads could still be set down, up to a handful. */
function room(grid: GridCell[][], id: string): number {
  return Math.min(7, hexPlacements(grid, id).size * 1.5);
}

/** Spread, strike and spread, or charge for as long as it goes well. */
export function chooseTurn(grid: GridCell[][], gs: GameState, id: string, level: Temper, rng = Math.random): 'A' | 'B' | 'C' {
  const strikes = hexStrikes(grid, gs, id, level).sort((a, b) => worth(b) - worth(a));
  if (!strikes.length) return 'A';
  const mind = MINDS[level];
  const spread = Math.min(room(grid, id), 3.5 + (hasActiveBonus(gs.players[id], 'speed') ? 2 : 0)) * 0.62;
  const second = strikes[1] ?? strikes[0];
  const value = {
    A: spread,
    B: worth(strikes[0], spread) * mind.nerve,
    // A castle's walls stop the charge; anywhere else it may roll on.
    C: worth(strikes[0], strikes[0].castle ? 0 : Math.max(0, worth(second, Math.max(0, worth(second)) * 0.8))) * mind.nerve,
  };
  let pick: 'A' | 'B' | 'C' = 'A';
  let top = -Infinity;
  for (const option of ['A', 'B', 'C'] as const) {
    const score = value[option] + rng() * mind.whim * 0.5;
    if (score > top) {
      top = score;
      pick = option;
    }
  }
  return pick;
}

/** Steps from every tile to the castle of a kingdom; tiles others hold have to be fought for and count double. */
export function marchField(grid: GridCell[][], castleOf: string): number[][] {
  const field = Array.from({ length: HEX_ROWS }, () => Array<number>(HEX_COLS).fill(Infinity));
  const open: Position[] = [];
  for (const row of grid) {
    for (const cell of row) {
      if (cell.isCastle && cell.ownerId === castleOf) {
        field[cell.y][cell.x] = 0;
        open.push(cell);
      }
    }
  }
  // Small board: relax until nothing changes.
  for (let i = 0; i < open.length; i++) {
    const at = open[i];
    for (const n of hexNeighbours(at.x, at.y)) {
      const cell = grid[n.y]?.[n.x];
      if (!cell || cell.type === 'river' || cell.type === 'mountain' || cell.isCastle) continue;
      const step = field[at.y][at.x] + (cell.type === 'unit' ? 2 : 1);
      if (step < field[n.y][n.x]) {
        field[n.y][n.x] = step;
        open.push(n);
      }
    }
  }
  return field;
}

/** The tile a kingdom should take next, and with what; `points` is what is left of the throw. */
export function choosePlacement(grid: GridCell[][], gs: GameState, id: string, level: Temper, rng = Math.random, points = 1): (Position & { kind: UnitKind }) | null {
  const valid = hexPlacements(grid, id, gs.reach);
  if (!valid.size) return null;
  const mind = MINDS[level];

  // The rival whose castle is nearest to our lines, a weak one counting as nearer.
  let goal: number[][] | null = null;
  let nearest = Infinity;
  for (const foe of gs.turnOrder) {
    if (foe === id) continue;
    const field = marchField(grid, foe);
    let d = Infinity;
    for (const row of grid) for (const c of row) if (c.ownerId === id) for (const n of hexNeighbours(c.x, c.y)) d = Math.min(d, field[n.y]?.[n.x] ?? Infinity);
    d = (d + gs.players[foe].castleHP * 0.7) / appeal(gs, foe, mind);
    if (d < nearest) {
      nearest = d;
      goal = field;
    }
  }

  const home = marchField(grid, id);
  let threat = Infinity;
  for (const row of grid) for (const c of row) if (c.type === 'unit' && c.ownerId !== id) threat = Math.min(threat, home[c.y][c.x]);
  const prizes = gs.chests.filter((c) => !c.isCollected);
  const doomed = new Set(gs.hazard?.cells.map((c) => `${c.x},${c.y}`));

  let best: (Position & { kind: UnitKind }) | null = null;
  let top = -Infinity;
  for (const key of valid) {
    const [x, y] = key.split(',').map(Number);
    let score = rng() * mind.whim;
    const way = goal?.[y][x] ?? Infinity;
    if (way < Infinity) score -= way * mind.march;
    if (way === 1) score += mind.siege;
    if (grid[y][x].type === 'chest') score += 5;
    if (prizes.length) score -= Math.min(...prizes.map((c) => straight(c.x - x, c.y - y))) * mind.greed;
    // With an enemy at most three tiles from the walls, close the ring.
    if (threat <= 5 && home[y][x] === 1) score += mind.guard;
    // Whoever stands there when the land strikes is gone.
    if (doomed.has(key)) score -= mind.whim > 3 ? 1 : 4;
    for (const kind of mind.craft ? KINDS : KINDS.slice(0, 1)) {
      if (COST[kind] > points) continue;
      const total = score + (kind === 'rider' ? 0 : useOf(grid, kind, x, y, id, home[y][x] === 1 && threat <= 5) * mind.craft - (COST[kind] - 1) * 1.1);
      if (total > top) {
        top = total;
        best = { x, y, kind };
      }
    }
  }
  return best;
}

/** Not Math.hypot, whose last digit differs from browser to browser: in a match over the internet every device must think alike. */
const straight = (x: number, y: number) => Math.sqrt(x * x + y * y);

/** What a special squad would be good for on a tile, in squads. */
function useOf(grid: GridCell[][], kind: UnitKind, x: number, y: number, id: string, gate: boolean): number {
  const beside = hexNeighbours(x, y).map((n) => grid[n.y]?.[n.x]).filter((c) => c?.ownerId && c.ownerId !== id);
  const beyond = hexFar(x, y).map((n) => grid[n.y]?.[n.x]).filter((c) => c?.ownerId && c.ownerId !== id);
  const foes = beside.filter((c) => c!.type === 'unit').length;
  if (kind === 'guard') return Math.min(3, foes) * 0.75 + (gate ? 1 : 0) + (beside.some((c) => c!.isCastle) ? 0.6 : 0);
  if (kind === 'archer') return Math.min(3, beyond.filter((c) => c!.type === 'unit').length) * 0.75 - foes * 0.7;
  // One engine in reach of a castle is enough, and it wants company.
  const wall = beyond.find((c) => c!.isCastle) ?? beside.find((c) => c!.isCastle);
  if (!wall) return -9;
  const already = grid.flat().some((c) => c.kind === 'siege' && c.ownerId === id && hexDistance(c, wall) <= 2);
  return already ? -9 : 4.2 - foes * 0.8;
}
