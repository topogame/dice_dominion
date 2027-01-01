/**
 * Dice Dominion - Game Type Definitions
 * Phaser 3 Version
 */

// Position type (x, y coordinates)
export interface Position {
  x: number;
  y: number;
}

// Grid cell types
export type CellType =
  | 'empty'      // Empty cell
  | 'unit'       // Soldier unit
  | 'castle'     // Castle
  | 'river'      // River (impassable)
  | 'mountain'   // Mountain (impassable)
  | 'bridge'     // Bridge
  | 'chest';     // Treasure chest

// Single grid cell
export interface GridCell {
  x: number;
  y: number;
  type: CellType;
  ownerId: string | null;  // Player ID, 'rebel' or null
  isCastle: boolean;
  /** What kind of squad stands here; none given means ordinary riders. */
  kind?: UnitKind;
}

/** Hex map: riders for one point; archers strike from two tiles away, guards hold, engines break walls. */
export type UnitKind = 'rider' | 'archer' | 'guard' | 'siege';

// Player colors
export type KingdomColor = 'blue' | 'red' | 'green' | 'yellow';
/** Purple are the barbarians, who have neither castle nor turn of their own among the kingdoms. */
export type PlayerColor = KingdomColor | 'purple';

// Bonus types
export type BonusType = 'defense' | 'attack' | 'speed' | 'bridge';

// Active bonus
export interface ActiveBonus {
  type: BonusType;
  turnsRemaining: number;
  usesRemaining?: number;  // Only for 'bridge' (max 2)
}

// Player state
export interface PlayerState {
  id: string;
  displayName: string;
  color: PlayerColor;
  castleHP: number;           // 0-4
  castleMaxHP: number;
  castleFirstDamageTurn: number | null;
  castlePosition: Position;   // Top-left corner of 2x2 castle
  activeBonuses: ActiveBonus[];
  isAlive: boolean;
  isConnected: boolean;
  unitCount: number;
  /** Castles this kingdom has brought down; each one adds to its attacks on the hex map. */
  conquests?: number;
  level: number;
}

// Rebel state
export interface RebelState {
  units: Position[];
  activeBonuses: ActiveBonus[];
}

// Treasure chest state
export interface ChestState {
  x: number;
  y: number;
  bonusType: BonusType;
  isCollected: boolean;
}

// Map types
export type MapType = 'flat' | 'river' | 'mountain';

// Game status
export type GameStatus = 'waiting' | 'playing' | 'finished';

// Main game state
export interface GameState {
  gameId: string;
  status: GameStatus;
  mapType: MapType;
  gridWidth: number;          // 24 or 28
  gridHeight: number;         // 12
  turnTimerSeconds: 10 | 15;
  currentTurn: number;
  currentPlayerIndex: number;
  turnOrder: string[];        // Sorted player IDs

  grid: GridCell[][];         // 2D grid state
  players: Record<string, PlayerState>;
  rebels: RebelState | null;
  chests: ChestState[];

  rebelSpawnCountdown: number;
  winner: string | null;

  // ── Hex map only ──
  /** The seats played by people; everybody else is the computer's. */
  people?: string[];
  /** In a match over the internet: which of those people plays on this device. */
  mine?: string;
  /** The computer finishes this turn for a person who is away or too slow. */
  auto?: boolean;
  /** Where the dice come from: a seed that moves on with every throw, so a match can be played again exactly. */
  seed?: number;
  /** The barbarians, when the match has them. */
  raid?: RaidState | null;
  /** What the land is about to do. */
  hazard?: HazardState | null;
  /** The tiles the squads of this throw can be set on: none lies further than a day's march from what was held before it. */
  reach?: Record<string, true> | null;
  /** This turn's first blow has been struck; this turn's second throw has been taken. */
  struck?: boolean;
  rerolled?: boolean;
  /** The battle of the campaign this is, or the day of a daily one. */
  quest?: string | null;
}

/** The barbarians: a band rides in at a gate on the board's edge at the end of turn `turn`. */
export interface RaidState {
  turn: number;
  gate: number;
  /** Bands that have come so far. */
  bands: number;
  /** It is the barbarians' move. */
  acting: boolean;
}

/** Tiles that will be struck at the end of turn `turn`. */
export interface HazardState {
  turn: number;
  cells: Position[];
}

// Player actions
export type PlayerAction =
  | { type: 'expand'; placements: Position[] }
  | { type: 'attackAndExpand'; attackFrom: Position; attackTarget: Position; placements: Position[] }
  | { type: 'doubleAttack'; attack1From: Position; attack1Target: Position; attack2From: Position; attack2Target: Position }
  | { type: 'skipTurn' };

// Turn options
export type TurnOption = 'A' | 'B' | 'C';

// Colors for rendering
export const PlayerColors: Record<PlayerColor, number> = {
  blue: 0x4488ff,
  red: 0xff4444,
  green: 0x44cc44,
  yellow: 0xffcc00,
  purple: 0x9a4ce0,
};

export const TerrainColors = {
  grass: {
    base: 0x4a7c34,
    light: 0x5a8c44,
    dark: 0x3a6c24,
  },
  water: {
    base: 0x3a7ca5,
    light: 0x5a9cc5,
  },
  rock: {
    base: 0x5a5a6a,
    light: 0x7a7a8a,
    dark: 0x3a3a4a,
  },
  wood: {
    base: 0x8b7355,
    plank: 0xa08060,
  },
};
