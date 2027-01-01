/**
 * The hex map. The rules are the same as on the square board (grow into a
 * neighbouring tile, strike a neighbouring enemy); only "neighbouring" and
 * the lie of the land differ.
 *
 * Tiles stand on a point and lie in rows; every odd row is shifted half a
 * tile to the right and is one tile shorter, so the board is symmetric.
 */
import type { GameState, GridCell, KingdomColor, PlayerState, Position, UnitKind } from '../types/GameTypes';
import { applyCombatResult, type CombatOutcome } from './CombatSystem';
import { hasActiveBonus } from './ChestSystem';
import { isValidPlacement } from './GridLogic';
import { MAP } from './maps';

/** The lie of the land; see maps.ts for the letters. */
export const HEX_MAP = MAP.rows;
export const HEX_COLS = HEX_MAP[0].length;
export const HEX_ROWS = HEX_MAP.length;

export type HexTerrain = 'grass' | 'river' | 'bridge' | 'mountain';

/** What a letter of the map means; outside the board there is nothing to stand on. */
export function hexSymbol(x: number, y: number): string {
  return HEX_MAP[y]?.[x] ?? ' ';
}

/** The six tiles round a tile, whether or not they lie on the board. */
export function hexNeighbours(x: number, y: number): Position[] {
  const right = y % 2 === 0 ? 0 : 1;
  return [
    { x: x + 1, y },
    { x: x - 1, y },
    { x: x - 1 + right, y: y - 1 },
    { x: x + right, y: y - 1 },
    { x: x - 1 + right, y: y + 1 },
    { x: x + right, y: y + 1 },
  ];
}

/** Steps from one tile to another, straight over whatever lies between. */
export function hexDistance(a: Position, b: Position): number {
  const q = a.x - ((a.y - (a.y & 1)) >> 1) - (b.x - ((b.y - (b.y & 1)) >> 1));
  const r = a.y - b.y;
  return (Math.abs(q) + Math.abs(r) + Math.abs(q + r)) / 2;
}

/** The tiles exactly two steps away, whether or not they lie on the board. */
export function hexFar(x: number, y: number): Position[] {
  const list: Position[] = [];
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (hexDistance({ x, y }, { x: x + dx, y: y + dy }) === 2) list.push({ x: x + dx, y: y + dy });
  return list;
}

/** What a squad costs, in points of the die. */
export const COST: Record<UnitKind, number> = { rider: 1, archer: 2, guard: 2, siege: 3 };
export const KINDS: UnitKind[] = ['rider', 'archer', 'guard', 'siege'];
/** What guards add to their die when attacked, and engines to theirs against a castle. */
export const GUARD_POWER = 2;
export const SIEGE_POWER = 2;

/** The barbarians' place among the players. They have no castle and no seat in the order of turns. */
export const REBEL = 'rebel';

/** How many tiles a kingdom can move on with one throw, however many squads it gives. */
export const MARCH = 3;

/** Every tile within a day's march of what the player holds now. */
export function hexReach(grid: GridCell[][], playerId: string): Record<string, true> {
  const reach: Record<string, true> = {};
  let edge = grid.flat().filter((c) => c.ownerId === playerId) as Position[];
  for (let i = 0; i < MARCH; i++) {
    const next: Position[] = [];
    for (const c of edge)
      for (const n of hexNeighbours(c.x, c.y)) {
        const key = `${n.x},${n.y}`;
        if (reach[key] || !isValidPlacement(grid, n.x, n.y, HEX_COLS, HEX_ROWS)) continue;
        reach[key] = true;
        next.push(n);
      }
    edge = next;
  }
  return reach;
}

/** Empty tiles next to any tile the player holds; only those in `reach`, if it is given. */
export function hexPlacements(grid: GridCell[][], playerId: string, reach?: Record<string, true> | null): Set<string> {
  const valid = new Set<string>();
  for (const row of grid) {
    for (const cell of row) {
      if (cell.ownerId !== playerId) continue;
      for (const n of hexNeighbours(cell.x, cell.y)) {
        if (isValidPlacement(grid, n.x, n.y, HEX_COLS, HEX_ROWS) && (!reach || reach[`${n.x},${n.y}`])) valid.add(`${n.x},${n.y}`);
      }
    }
  }
  return valid;
}

/** Enemy units and castles a squad can strike: those next to it, and for archers and engines some two tiles away. */
export function hexAttackable(grid: GridCell[][], x: number, y: number, playerId: string): Set<string> {
  const enemies = new Set<string>();
  for (const n of hexNeighbours(x, y)) {
    const cell = grid[n.y]?.[n.x];
    if (!cell?.ownerId || cell.ownerId === playerId) continue;
    if (cell.type === 'unit' || cell.type === 'castle') enemies.add(`${n.x},${n.y}`);
  }
  const kind = grid[y]?.[x]?.kind;
  if (kind === 'archer' || kind === 'siege') {
    for (const n of hexFar(x, y)) {
      const cell = grid[n.y]?.[n.x];
      if (!cell?.ownerId || cell.ownerId === playerId) continue;
      if (cell.type === (kind === 'archer' ? 'unit' : 'castle')) enemies.add(`${n.x},${n.y}`);
    }
  }
  return enemies;
}

/** The most that comrades can add to an attack. */
export const MAX_SUPPORT = 2;

/** Other squads of the attacker beside the target: each adds one to the attack die. */
export function hexSupport(grid: GridCell[][], from: Position, to: Position, playerId: string): number {
  let n = 0;
  for (const p of hexNeighbours(to.x, to.y)) {
    if (p.x === from.x && p.y === from.y) continue;
    const cell = grid[p.y]?.[p.x];
    if (cell?.type === 'unit' && cell.ownerId === playerId) n++;
  }
  return Math.min(MAX_SUPPORT, n);
}

/** No attack gets more than this on top of its die, so none is ever certain. */
const MAX_POWER = 4;

/** All that is added to the attacker's die: the squads beside the target, a prize, one for each castle taken, and what the squad or its kingdom is good at. */
export function hexPower(grid: GridCell[][], gs: GameState, from: Position, to: Position, playerId: string): number {
  const me = gs.players[playerId];
  const far = hexDistance(from, to) > 1;
  let power = (far ? 0 : hexSupport(grid, from, to, playerId)) + (hasActiveBonus(me, 'attack') ? 1 : 0) + (me.conquests ?? 0);
  if (grid[to.y][to.x].isCastle && grid[from.y][from.x].kind === 'siege') power += SIEGE_POWER;
  // Red: the first blow of every turn.
  if (me.color === 'red' && !gs.struck) power += 1;
  if (me.color === 'green' && besideWoods(from.x, from.y)) power += 1;
  return Math.min(MAX_POWER, power);
}

/** All that is added to the defender's die. */
export function hexDefence(grid: GridCell[][], gs: GameState, to: Position): number {
  const cell = grid[to.y][to.x];
  const foe = gs.players[cell.ownerId!];
  let power = hasActiveBonus(foe, 'defense') ? 1 : 0;
  if (cell.isCastle) {
    // Blue: walls nobody else can build.
    if (foe.color === 'blue') power += 1;
  } else {
    if (cell.kind === 'guard') power += GUARD_POWER;
    // Green: at home beside the woods, in defence as in attack.
    if (foe.color === 'green' && besideWoods(to.x, to.y)) power += 1;
  }
  return Math.min(3, power);
}

const besideWoods = (x: number, y: number) => hexNeighbours(x, y).some((n) => hexSymbol(n.x, n.y) === 'f');
/** A match lasts at most this many turns; then the largest realm wins. */
export const TURN_LIMIT = 40;
/** Whoever holds this share of the land when their turn comes has won. */
export const DOMINION = 0.5;
/** Hits a castle can take. Each can be reached from three tiles only, so five are enough: matches keep their pace. */
export const CASTLE_HP = 5;
/** Every tile a kingdom can hold. */
export const HEX_LAND = HEX_MAP.join('').replace(/[ ~ftm]/g, '').length;

/** Tiles held: every squad, and the three under the castle. */
export const hexTiles = (p: PlayerState) => (p.isAlive ? p.unitCount + (p.castleMaxHP ? 3 : 0) : 0);
/** The same as a share of the land, 0 to 1. */
export const hexShare = (p: PlayerState) => hexTiles(p) / HEX_LAND;

export type Victory = 'conquest' | 'land' | 'time';

/** Asked as a turn begins: has the match been won by land or by time? */
export function hexVerdict(gs: GameState): { winner: string; how: Victory } | null {
  const id = gs.turnOrder[gs.currentPlayerIndex];
  if (hexShare(gs.players[id]) >= DOMINION) return { winner: id, how: 'land' };
  if (gs.currentTurn <= TURN_LIMIT) return null;
  const [first] = gs.turnOrder.map((p) => gs.players[p]).sort((a, b) => hexTiles(b) - hexTiles(a) || b.castleHP - a.castleHP);
  return { winner: first.id, how: 'time' };
}

export const PLAYERS: { id: string; color: KingdomColor }[] = [
  { id: 'player1', color: 'blue' },
  { id: 'player2', color: 'yellow' },
  { id: 'player3', color: 'green' },
  { id: 'player4', color: 'red' },
];

/** A kingdom that takes no part: its castle is a ruin from the start. */
export function leaveOut(grid: GridCell[][], gs: GameState, id: string) {
  for (const row of grid) for (const c of row) if (c.ownerId === id) Object.assign(c, { type: 'empty', ownerId: null, isCastle: false });
  Object.assign(gs.players[id], { isAlive: false, castleHP: 0, castleMaxHP: 0 });
  gs.turnOrder = gs.turnOrder.filter((p) => p !== id);
}

/** The tiles a player's castle stands on at the start. */
export function hexCastleCells(playerIndex: number): Position[] {
  const cells: Position[] = [];
  HEX_MAP.forEach((row, y) => [...row].forEach((s, x) => s === String(playerIndex + 1) && cells.push({ x, y })));
  return cells;
}

export function createHexGameState(): { grid: GridCell[][]; gameState: GameState } {
  const grid: GridCell[][] = Array.from({ length: HEX_ROWS }, (_, y) =>
    Array.from({ length: HEX_COLS }, (_, x): GridCell => {
      const s = hexSymbol(x, y);
      const cell: GridCell = { x, y, type: 'empty', ownerId: null, isCastle: false };
      if (s === '~') cell.type = 'river';
      else if (s === '=') cell.type = 'bridge';
      else if (s === 'f' || s === 't' || s === 'm' || s === ' ') cell.type = 'mountain';
      else if (s >= '1' && s <= '4') {
        cell.type = 'castle';
        cell.isCastle = true;
        cell.ownerId = `player${s}`;
      }
      return cell;
    }),
  );

  const players: Record<string, PlayerState> = {};
  PLAYERS.forEach(({ id, color }, i) => {
    const cells = hexCastleCells(i);
    players[id] = {
      id,
      displayName: id,
      color,
      castleHP: CASTLE_HP,
      castleMaxHP: CASTLE_HP,
      castleFirstDamageTurn: null,
      // The corner of the smallest square round the castle, as the shared rules expect.
      castlePosition: { x: Math.min(...cells.map((c) => c.x)), y: Math.min(...cells.map((c) => c.y)) },
      activeBonuses: [],
      isAlive: true,
      isConnected: true,
      unitCount: 0,
      conquests: 0,
      level: 1,
    };
  });

  return {
    grid,
    gameState: {
      gameId: `hex-${Date.now()}`,
      status: 'playing',
      mapType: 'river',
      gridWidth: HEX_COLS,
      gridHeight: HEX_ROWS,
      turnTimerSeconds: 15,
      currentTurn: 1,
      currentPlayerIndex: 0,
      turnOrder: PLAYERS.map((p) => p.id),
      grid,
      players,
      rebels: null,
      chests: [],
      rebelSpawnCountdown: 10,
      winner: null,
      people: [PLAYERS[0].id],
      seed: 1,
      raid: null,
      hazard: null,
      struck: false,
      rerolled: false,
    },
  };
}

/** Nobody stands on a tile any more: a bridge goes back to being one, everything else is open ground. */
export function clearTile(grid: GridCell[][], x: number, y: number) {
  Object.assign(grid[y][x], { type: hexSymbol(x, y) === '=' ? 'bridge' : 'empty', ownerId: null, isCastle: false, kind: undefined });
}

/**
 * The shared combat rules, on hexes. They clear a fallen castle as a square of
 * four tiles; here it stands on three, so the fourth is put back as it was,
 * and the three become open ground.
 */
export function hexCombat(
  grid: GridCell[][],
  gameState: GameState,
  from: Position,
  to: Position,
  attackerWins: boolean,
  playerId: string,
): CombatOutcome {
  const target = grid[to.y][to.x];
  const loser = target.ownerId;
  // From two tiles away nobody is taken and nothing is risked: what is hit falls, what is missed stands.
  if (hexDistance(from, to) > 1 && !(attackerWins && target.isCastle)) {
    if (!attackerWins) return { missed: true };
    clearTile(grid, to.x, to.y);
    gameState.players[loser!].unitCount--;
    return { unitShot: true };
  }
  const before = grid.map((row) => row.map((cell) => ({ ...cell })));
  const outcome = applyCombatResult(grid, gameState, from, to, attackerWins, playerId);

  if (outcome.attackerDestroyed) clearTile(grid, from.x, from.y);
  if (outcome.eliminatedPlayer) {
    const victor = gameState.players[playerId];
    // Barbarians come for the plunder and learn nothing from it.
    if (playerId !== REBEL) victor.conquests = (victor.conquests ?? 0) + 1;
    for (const row of before) {
      for (const was of row) {
        const cell = grid[was.y][was.x];
        if (was.ownerId === loser) clearTile(grid, was.x, was.y);
        else Object.assign(cell, was);
      }
    }
  }
  return outcome;
}
