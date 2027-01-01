import { create } from 'zustand';
import type { BonusType, GameState, GridCell, PlayerColor, UnitKind } from '../types/GameTypes';
import { createInitialGameState } from '../core/GameStateFactory';
import { calculateValidPlacements } from '../core/GridLogic';
import { calculatePlacementPoints, placeUnit } from '../core/PlacementSystem';
import { decrementBonuses, findChestSpawnPosition, hasActiveBonus } from '../core/ChestSystem';
import { advanceToNextPlayer, calculateAttackableEnemies } from '../core/TurnManager';
import { applyCombatResult, determineNextPhaseAfterCombat, resolveCombatRolls } from '../core/CombatSystem';
import { checkVictory } from '../core/PlayerManager';
import { createHexGameState, hexAttackable, hexCombat, hexDefence, hexDistance, hexPlacements, hexPower, hexReach, hexShare, hexVerdict, leaveOut, COST, DOMINION, PLAYERS, REBEL, TURN_LIMIT, type Victory } from '../core/HexGrid';
import { MAP, MAPS, type MapId } from '../core/maps';
import { RAID_FIRST, aimHazard, bandArrives, draw, firstHazard, hazardStrikes, newRebels, pickGate, throwDie } from '../core/Raid';
import { choosePlacement, chooseStrike, chooseTurn, oneGate, worthStriking, type Level, type Temper } from '../core/HexAi';
import { COLS, KINGDOMS, ROWS, cellToWorld } from '../theme';
import type { SoundName } from '../audio/recipes';
import { HEX, MAP_TYPE, SKIRMISH } from '../config';
import { say as choice, useSettings } from '../settings';
import { questOf } from '../core/Campaign';
import { ownPerson, usePeople, type Person } from './people';
import { clock } from './clock';
import { countBlow, countEnd, newTurn } from './progress';

export const HUMAN_ID = 'player1';

/** How long the placement die tumbles before its value counts. */
export const DICE_TUMBLE_MS = 1500;
const DICE_HOLD_MS = 550;

// Combat beats: dice roll, the strike lands, then a pause to read the outcome.
const COMBAT_ROLL_MS = 1150;
const COMBAT_STRIKE_MS = 420;
/** Delay between the lunge starting and the blow landing. Shared with the Units component. */
export const LUNGE_IMPACT_MS = 450;
const COMBAT_AFTERMATH_MS = HEX ? 1650 : 1250;
// On the hex map the squads face each other while the dice roll, the losing die
// breaks, then they charge; after the lances meet it takes a breath to see who fell.
const DIE_BREAK_MS = 220;
const CHARGE_MS = 620;
const BRIEF_CHARGE_MS = 420;
const VERDICT_MS = 430;
const BRIEF_VERDICT_MS = 120;

export type Terrain = 'grass' | 'river' | 'bridge' | 'mountain';
export type TurnOption = 'A' | 'B' | 'C';
export type Phase =
  | 'ready' // human, nothing to attack: roll for placement
  | 'choosing' // human picks expand / strike + expand / double strike
  | 'attacking' // human picks an attacker, then a target
  | 'combat' // a fight is being played out
  | 'rolling'
  | 'placing'
  | 'waiting' // a computer kingdom is acting, or the turn is changing
  | 'over';

export interface Cell {
  x: number;
  y: number;
}

// ── Visual-effect bus: game → scene, without React re-renders ──────────
export type FxEvent =
  | { type: 'land'; x: number; y: number; color: string }
  /** A die touches down. `main` is the big placement die, which also shakes the board. */
  | { type: 'diceLand'; strength: number; main: boolean }
  /** A sound that no visual effect already stands for. */
  | { type: 'cue'; name: SoundName }
  | { type: 'shake'; strength: number }
  | { type: 'burst'; at: [number, number, number]; color: string; count: number; speed: number; lift: number; life: number }
  | { type: 'clash'; at: [number, number, number]; from?: Cell; to?: Cell; colors?: [string, string]; brief?: boolean; castle?: boolean; arm?: UnitKind }
  /** Hex map: two squads (or a squad and a castle) turn to face each other while the dice roll. */
  | { type: 'muster'; from: Cell; to: Cell; castle: string | null; far: boolean }
  /** Hex map: it is settled who won; the winner of a fight between squads cheers. */
  | { type: 'verdict'; from: Cell; to: Cell; won: boolean }
  /** Hex map: the losing die of a pair breaks. */
  | { type: 'dieBreak'; at: [number, number]; color: string }
  | { type: 'text'; at: [number, number, number]; text: string; color: string }
  /** `impact` and `verdict` are the seconds until the blow lands, and from there until it is settled. */
  | { type: 'attack'; from: Cell; to: Cell; castle: string | null; arm: UnitKind; far: boolean; won: boolean; brief: boolean; impact: number; verdict: number; colors: [string, string] }
  | { type: 'block'; x: number; y: number }
  | { type: 'capture'; x: number; y: number; fromColor: string; color?: string }
  /** `delay` in seconds: a fallen kingdom's armies fade one after another. */
  | { type: 'unitDeath'; x: number; y: number; color: string; dx: number; dz: number; delay?: number }
  | { type: 'castleHit'; playerId: string; from?: Cell }
  | { type: 'castleFall'; playerId: string; x: number; y: number; color: string }
  /** Hex map: the land strikes these tiles; the blow lands after `impact` seconds. */
  | { type: 'hazard'; kind: 'ice' | 'fire' | 'dragon'; cells: Cell[]; impact: number }
  /** Hex map: a band of barbarians has ridden in. */
  | { type: 'band'; cells: Cell[] };

const fxListeners = new Set<(e: FxEvent) => void>();
export const fx = {
  /** True while a match is caught up with: what happened long ago is neither seen nor heard. */
  hush: false,
  emit(e: FxEvent) {
    if (fx.hush) return;
    fxListeners.forEach((l) => l(e));
  },
  on(l: (e: FxEvent) => void) {
    fxListeners.add(l);
    return () => {
      fxListeners.delete(l);
    };
  },
};

export interface Banner {
  id: number;
  text: string;
  sub?: string;
  color: string;
}

export type DieId = 'main' | 'atk' | 'def';

export interface DieState {
  value: number;
  /** Bumped to start a new throw. */
  rollId: number;
  visible: boolean;
  color: string;
  /** World x/z the die comes to rest above. */
  at: [number, number];
  size: number;
  /** Height of the invisible surface it bounces on. */
  floor: number;
  /** Seconds from release to rest. */
  duration: number;
}

export interface CombatView {
  attacker: { name: string; color: string; roll: number; bonus: number };
  defender: { name: string; color: string; roll: number; bonus: number; isCastle: boolean };
  /** `rolling` while the dice tumble, `rolled` once they lie still; afterwards the outcome from the attacker's side. */
  stage: 'rolling' | 'rolled' | 'won' | 'lost';
  attackerWins: boolean;
  isTie: boolean;
  outcome: string;
}

// ── A match played on several devices ──────────────────────────────────
/** What a person can decide. `go`, the beginning, and `auto`, the computer finishing somebody's turn, come from the server alone. */
export type Move =
  | ['roll']
  | ['again']
  | ['choose', TurnOption]
  | ['back']
  | ['stop']
  | ['put', number, number, UnitKind]
  | ['hit', number, number, number, number]
  | ['go']
  | ['auto'];
/** A move in its place in the order, with whose it is and the server's share in the dice thrown after it. */
export interface Entry {
  s: string;
  m: Move;
  r: number;
}
/**
 * The way to the other devices. Every device plays the whole match itself;
 * what a person decides goes out through here and is done once it has come
 * back, everywhere in the same order.
 */
export interface Wire {
  send: (move: Move) => void;
  /** Moves of others that have arrived and not been reached here yet. */
  behind: () => number;
}
let wire: Wire | null = null;

interface GameStore {
  grid: GridCell[][];
  gs: GameState;
  /** Fixed terrain layout, captured before any unit overwrites a cell type. */
  terrain: Terrain[][];
  /** Bumped after every mutation of grid / gs so React re-reads them. */
  version: number;
  phase: Phase;
  /** The decision of a person the match waits for, on whichever device; `phase` shows it only to the one who has to make it. */
  asked: Phase | 'begin' | null;
  dice: Record<DieId, DieState>;
  /** Colour of the kingdom whose turn it is. */
  turnColor: string;

  placementsLeft: number;
  placementsTotal: number;
  /** Legal placement tiles. */
  valid: Set<string>;

  turnOption: TurnOption | null;
  attacksLeft: number;
  /** True once an attack has been made this turn, after which the choice cannot be undone. */
  committed: boolean;
  /** The player's units that have an enemy next to them. */
  attackers: Set<string>;
  selected: string | null;
  /** Enemy tiles the selected unit can strike. */
  targets: Set<string>;
  /** Everything a tap can act on in the current phase. */
  tappable: Set<string>;
  combat: CombatView | null;
  winner: string | null;
  /** How the winner won; null while the match is on. */
  how: Victory | 'fallen' | null;
  /** How well the computer kingdoms play. */
  level: Level;
  /** What the next squad set down will be. */
  kind: UnitKind;

  hover: string | null;
  banner: Banner | null;

  roll: () => void;
  chooseOption: (option: TurnOption) => void;
  cancelAttack: () => void;
  /** Calls off a charge that has already struck, and ends the turn. */
  stopAttack: () => void;
  tapCell: (x: number, y: number) => void;
  pickKind: (kind: UnitKind) => void;
  /** Yellow may throw once more, before the first squad is set down. */
  reroll: () => void;
  setHover: (key: string | null) => void;
  /** Begins the first turn. Called once the 3D scene has drawn its first frames. */
  /** The player asked the rivals to hurry; good until the player's own turn, or until the player is attacked. */
  hurried: boolean;
  hurry: () => void;
  start: () => void;
  restart: (setup?: Partial<MatchSetup>) => void;
  /** Picks up the match kept on the device, at the start of the player's turn. */
  load: () => boolean;
  /** Sets up a match shared with other devices. It begins with the server's `go`. */
  share: (setup: MatchSetup, mine: string, through: Wire) => void;
  /** The next move in the order is made. Whoever it is not their turn to, or whatever cannot be done, is passed over, on every device alike. */
  take: (entry: Entry) => void;
  /** Leaves a shared match where it stands. */
  unshare: () => void;
}

/** The hex map speaks the chosen language; the earlier square board keeps its English. */
const say = (en: string, tr: string) => (HEX ? choice(en, tr) : en);

const bonusLabel = (type: BonusType) => ({
  defense: say('Defense Shield', 'Savunma Kalkanı'),
  attack: say('Attack Boost', 'Saldırı Gücü'),
  speed: say('Speed Bonus', 'Hız Kristali'),
  bridge: say('Bridge Builder', 'Köprü Ustası'),
})[type];

const TITLES_TR: Record<PlayerColor, { name: string; short: string }> = {
  blue: { name: 'Mavi Krallık', short: 'Mavi' },
  yellow: { name: 'Sarı İmparatorluk', short: 'Sarı' },
  green: { name: 'Yeşil İttifak', short: 'Yeşil' },
  red: { name: 'Kızıl Hanedan', short: 'Kızıl' },
  purple: { name: 'Barbarlar', short: 'Barbar' },
};
export const kingdomName = (color: PlayerColor) => say(KINGDOMS[color].name, TITLES_TR[color].name);
/** The person who plays this kingdom in the match on screen, if they have said who they are. */
export function personOf(color: PlayerColor): Person | null {
  const { gs } = useGame.getState();
  const id = Object.keys(NAMES).find((k) => NAMES[k] === color)!;
  if (gs.mine) return usePeople.getState()[id] ?? (id === gs.mine ? ownPerson() : null);
  // Of several people at one device, the first is the one it belongs to.
  return HEX && id === (gs.people ?? [HUMAN_ID])[0] ? ownPerson() : null;
}
/** What to call whoever plays this kingdom. */
export const nameOf = (color: PlayerColor) => personOf(color)?.name || kingdomName(color);
export const shortOf = (color: PlayerColor) => personOf(color)?.name || say(KINGDOMS[color].short, TITLES_TR[color].short);

// The two boards differ only in which tiles are neighbours.
const placementsFor = (grid: GridCell[][], id: string, reach?: Record<string, true> | null) =>
  HEX ? hexPlacements(grid, id, reach) : calculateValidPlacements(grid, id, COLS, ROWS);
const attackableFrom = (grid: GridCell[][], gs: GameState, x: number, y: number, id: string) =>
  HEX ? oneGate(grid, gs, { x, y }, hexAttackable(grid, x, y, id), id) : calculateAttackableEnemies(grid, x, y, id, COLS, ROWS);
const fight = HEX ? hexCombat : applyCombatResult;

const NAMES: Record<string, PlayerColor> = {
  player1: 'blue',
  player2: 'yellow',
  player3: 'green',
  player4: 'red',
  [REBEL]: 'purple',
};

/** What is settled before a match begins. */
export interface MatchSetup {
  level: Level;
  /** The seats played by people on this device. */
  people: string[];
  /** Whether barbarians come. */
  raid: boolean;
  /** The computer's kingdoms; everybody who is not a person, if left out. */
  rivals?: string[];
  seed?: number;
  quest?: string | null;
}
export const isPerson = (gs: GameState, id: string) => (gs.people ?? [HUMAN_ID]).includes(id);
/** Whether whoever sits at this device plays this kingdom. */
export const isMine = (gs: GameState, id: string) => (gs.mine ? id === gs.mine : isPerson(gs, id));
/** Whose side the screen is on: whoever plays now, or played last, of the people at this device. */
export function viewerOf(gs: GameState) {
  if (gs.mine) return gs.players[gs.mine];
  const people = gs.people ?? [HUMAN_ID];
  if (people.length > 1) {
    const n = gs.turnOrder.length;
    const from = gs.raid?.acting ? n : gs.currentPlayerIndex + n;
    for (let i = gs.raid?.acting ? 1 : 0; i <= n; i++) {
      const id = gs.turnOrder[(from - i + n) % n];
      if (people.includes(id)) return gs.players[id];
    }
  }
  return gs.players[people[0]];
}

const cellOf = (key: string): Cell => {
  const [x, y] = key.split(',').map(Number);
  return { x, y };
};

/** Waits are shorter when the player likes a brisk game. */
const pace = () => (!HEX ? 1 : useGame.getState().hurried ? 0.28 : useSettings.getState().fast || wire?.behind() ? 0.55 : 1);
const later = (ms: number, fn: () => void) => clock.after(ms * pace(), fn);

// ── The match in progress, kept on the device ──────────────────────────
const SAVE_KEY = 'dice-dominion.match';
interface Saved {
  /** Goes up whenever the board itself changes: a match on another board cannot be picked up. */
  v: 4;
  map: MapId;
  grid: GridCell[][];
  gs: Omit<GameState, 'grid'>;
  terrain: Terrain[][];
  level: Level;
}
export function savedMatch(): Saved | null {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY) ?? 'null') as Saved | null;
    const rows = s?.v === 4 ? MAPS[s.map]?.rows : undefined;
    return rows && s!.grid.length === rows.length && s!.grid[0].length === rows[0].length ? s : null;
  } catch {
    return null;
  }
}
function keepMatch(s: Saved | null) {
  if (!HEX || SKIRMISH || wire) return;
  try {
    if (s) localStorage.setItem(SAVE_KEY, JSON.stringify(s));
    // Not removed: the phone's shell would put an older copy back in its place.
    else localStorage.setItem(SAVE_KEY, 'null');
  } catch {
    // Without storage the match simply cannot be picked up again.
  }
}

/** A charge goes on for as long as it wins; the square board allowed two blows. */
const strikesFor = (option: TurnOption) => (option === 'C' ? (HEX ? 99 : 2) : 1);

let bannerId = 0;

/**
 * Add `?skirmish` to the URL to start with armies already in contact, so
 * combat can be tried without playing the opening turns: blue faces yellow
 * soldiers beside its castle and has one soldier at the gates of a green
 * castle that is down to its last hit point.
 */

function seedSkirmish(grid: GridCell[][], gameState: GameState) {
  const put = (x: number, y: number, id: string, kind?: UnitKind) => {
    if (kind) grid[y][x].kind = kind;
    grid[y][x].type = 'unit';
    grid[y][x].ownerId = id;
    gameState.players[id].unitCount++;
  };
  if (HEX) {
    put(2, 0, 'player1');
    put(1, 1, 'player1');
    put(3, 0, 'player2');
    put(2, 1, 'player2');
    put(2, ROWS - 1, 'player1');
    gameState.players.player3.castleHP = 1;
    return;
  }
  put(2, 0, 'player1');
  put(2, 1, 'player1');
  put(3, 0, 'player2');
  put(3, 1, 'player2');
  put(2, ROWS - 2, 'player1');
  gameState.players.player3.castleHP = 1;
}

function buildMatch(setup: Partial<MatchSetup> = {}) {
  const { grid, gameState } = HEX ? createHexGameState() : createInitialGameState(4, MAP_TYPE, COLS, ROWS, 0);

  gameState.seed = setup.seed ?? Math.floor(Math.random() * 2 ** 31);
  gameState.people = setup.people ?? [HUMAN_ID];
  const rng = () => draw(gameState);
  if (HEX) {
    // The first of the people begins; the others follow round the board.
    const first = PLAYERS.findIndex((p) => p.id === gameState.people![0]);
    gameState.turnOrder = PLAYERS.map((_, i) => PLAYERS[(first + i) % PLAYERS.length].id);
    gameState.hazard = firstHazard();
    gameState.quest = setup.quest ?? null;
    if (setup.rivals) for (const { id } of PLAYERS) if (!gameState.people.includes(id) && !setup.rivals.includes(id)) leaveOut(grid, gameState, id);
  }
  for (const p of Object.values(gameState.players)) {
    p.displayName = kingdomName(NAMES[p.id]);
  }

  const terrain: Terrain[][] = grid.map((row) =>
    row.map((c) =>
      c.type === 'river' || c.type === 'bridge' || c.type === 'mountain' ? c.type : 'grass',
    ),
  );

  if (SKIRMISH) seedSkirmish(grid, gameState);

  const bonuses: BonusType[] = ['speed', 'attack', 'defense', 'speed'];
  for (const bonusType of bonuses) {
    const pos = findChestSpawnPosition(grid, gameState.players, COLS, ROWS, HEX ? 2 : 3, rng);
    if (!pos) continue;
    grid[pos.y][pos.x].type = 'chest';
    gameState.chests.push({ x: pos.x, y: pos.y, bonusType, isCollected: false });
  }
  if (HEX && setup.raid) {
    gameState.players[REBEL] = newRebels();
    gameState.raid = { turn: RAID_FIRST, gate: pickGate(grid, gameState), bands: 0, acting: false };
  }

  return { grid, gs: gameState, terrain };
}

function initialDice(): Record<DieId, DieState> {
  const blank = { value: 1, rollId: 0, visible: false, color: KINGDOMS.blue.color };
  return {
    main: { ...blank, at: HEX ? [-0.6, 2.4] : [0, 1.2], size: HEX ? 1.5 : 1.05, floor: HEX ? 0.7 : 2, duration: DICE_TUMBLE_MS / 1000 },
    atk: { ...blank, at: [0, 0], size: 0.6, floor: 1.55, duration: COMBAT_ROLL_MS / 1000 },
    def: { ...blank, at: [0, 0], size: 0.6, floor: 1.55, duration: COMBAT_ROLL_MS / 1000 },
  };
}

const NO_CELLS: Set<string> = new Set();
/** The phases in which the match waits for a person. */
const ASKING: Phase[] = ['ready', 'choosing', 'attacking', 'placing'];
/** The dice go on from here in a way nobody could have known before the move was made. */
const stir = (gs: GameState, r: number) => {
  const t = Math.imul((gs.seed ?? 1) ^ (r >>> 0), 0x85ebca6b);
  gs.seed = (t ^ (t >>> 15)) >>> 0;
};

export const useGame = create<GameStore>((set, get) => {
  const currentId = () => currentPlayer(get().gs).id;
  const colorOf = (id: string) => KINGDOMS[get().gs.players[id].color].color;
  /** Whether a person decides now, here or on another device. */
  const isHuman = () => !get().gs.auto && isPerson(get().gs, currentId());
  const mine = () => isMine(get().gs, currentId());
  /** The next phase. What a person elsewhere has to decide looks here like any rival's turn. */
  const turnTo = (phase: Phase, rest: Partial<GameStore> = {}) => {
    const asking = ASKING.includes(phase);
    set({ ...rest, asked: asking ? phase : null, phase: asking && !mine() ? 'waiting' : phase });
  };
  const rng = () => draw(get().gs);
  /** How whoever plays now thinks, if it is the computer. */
  const temper = (): Temper => (get().gs.raid?.acting ? 'raid' : get().gs.auto ? 'normal' : get().level);

  const showBanner = (text: string, color: string, sub?: string) => {
    const id = ++bannerId;
    set({ banner: { id, text, sub, color } });
    later(1700, () => {
      if (get().banner?.id === id) set({ banner: null });
    });
  };

  const setDie = (id: DieId, patch: Partial<DieState>) =>
    set({ dice: { ...get().dice, [id]: { ...get().dice[id], ...patch } } });

  // ── Attack bookkeeping ───────────────────────────────────────────────
  /** Only soldiers attack; a castle next to an enemy cannot strike on its own. */
  const findAttackers = (playerId: string): Map<string, Set<string>> => {
    const { grid, gs } = get();
    const result = new Map<string, Set<string>>();
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const cell = grid[y][x];
        if (cell.type !== 'unit' || cell.ownerId !== playerId) continue;
        const enemies = attackableFrom(grid, gs, x, y, playerId);
        if (enemies.size) result.set(`${x},${y}`, enemies);
      }
    }
    return result;
  };

  const clearAttackUi = () =>
    set({ attackers: NO_CELLS, selected: null, targets: NO_CELLS, tappable: NO_CELLS });

  // ── Turn flow ────────────────────────────────────────────────────────
  /** Ends the match. The largest-realm and last-castle wins look the same from here on. */
  const finish = (winner: string, how: Victory | 'fallen') => {
    turnTo('over', { winner, how, version: get().version + 1, banner: null });
    clearAttackUi();
    keepMatch(null);
    if (HEX && !SKIRMISH) countEnd(get().gs, winner, get().level);
    fx.emit({ type: 'cue', name: isMine(get().gs, winner) ? 'victory' : 'defeat' });
  };

  const beginTurn = () => {
    if (HEX) {
      const verdict = hexVerdict(get().gs);
      if (verdict) {
        finish(verdict.winner, verdict.how);
        return;
      }
    }
    openTurn();
  };
  /** Somebody's move begins: a kingdom's, or the barbarians' between two rounds. */
  const openTurn = () => {
    const id = currentId();
    const player = get().gs.players[id];
    get().gs.struck = get().gs.rerolled = get().gs.auto = false;
    get().gs.reach = null;
    const human = isHuman();
    const canAttack = findAttackers(id).size > 0;
    turnTo(human ? (canAttack ? 'choosing' : 'ready') : 'waiting', {
      turnColor: colorOf(id),
      valid: NO_CELLS,
      placementsLeft: 0,
      placementsTotal: 0,
      turnOption: null,
      attacksLeft: 0,
      committed: false,
      combat: null,
      kind: 'rider',
    });
    clearAttackUi();
    setDie('main', { visible: false, color: colorOf(id) });
    if (human && mine()) {
      newTurn();
      set({ hurried: false });
      const { grid, gs, terrain, level } = get();
      const { grid: _shared, ...rest } = gs;
      keepMatch({ v: 4, map: MAP.id, grid, gs: rest, terrain, level });
    }
    showBanner(nameOf(player.color), colorOf(id), human && mine() ? (get().gs.people!.length > 1 && !get().gs.mine ? say('Take the device', 'Cihazı sen al') : say('Your turn', 'Sıra sende')) : undefined);
    fx.emit({ type: 'cue', name: human && mine() ? 'yourTurn' : 'turn' });
    if (!human) later(950, aiChoose);
  };

  const endTurn = () => {
    const { gs } = get();
    if (get().phase === 'over') return;
    const mover = gs.players[currentId()];
    decrementBonuses(mover);
    if (gs.raid?.acting) {
      gs.raid.acting = false;
      turnTo('waiting', { version: get().version + 1, valid: NO_CELLS });
      clearAttackUi();
      later(450, landMoves);
      return;
    }
    // One more turn like this and the match is theirs: everybody hears of it.
    if (HEX && hexShare(mover) >= DOMINION) {
      const own = isMine(gs, mover.id);
      showBanner(
        own ? say('The land is yours', 'Topraklar senin') : say(`${nameOf(mover.color)} rules the land`, `${nameOf(mover.color)} üstün`),
        colorOf(mover.id),
        own ? say('Hold it for one turn and you win', 'Bir tur koru, kazan') : say('Take some back before its next turn', 'Sırası gelmeden toprağını geri al'),
      );
    }
    const next = advanceToNextPlayer(gs.currentPlayerIndex, gs.turnOrder.length, gs.currentTurn);
    const round = HEX && next.newTurn > gs.currentTurn && next.newTurn <= TURN_LIMIT;
    gs.currentPlayerIndex = next.nextPlayerIndex;
    gs.currentTurn = next.newTurn;
    turnTo('waiting', { version: get().version + 1, valid: NO_CELLS });
    clearAttackUi();
    later(HEX && hexShare(mover) >= DOMINION ? 1900 : 450, round ? raidersMove : beginTurn);
  };

  // ── Between two rounds ───────────────────────────────────────────────
  /** The barbarians move like anybody else, if there are any. */
  const raidersMove = () => {
    const { gs } = get();
    if (!gs.raid || !gs.players[REBEL].unitCount) {
      landMoves();
      return;
    }
    gs.raid.acting = true;
    openTurn();
  };
  /** Then the land strikes where it was going to, a new band rides in, and what comes next is announced. */
  const landMoves = () => {
    const { gs, grid } = get();
    if (!gs.hazard || gs.currentTurn <= gs.hazard.turn) {
      bandMoves();
      return;
    }
    const kind = MAP.hazard!;
    const impact = { ice: 900, fire: 1500, dragon: 2100 }[kind];
    fx.emit({ type: 'hazard', kind, cells: gs.hazard.cells, impact: impact / 1000 });
    clock.after(impact, () => {
      const struck = gs.hazard!.cells;
      const lost = hazardStrikes(grid, gs);
      for (const c of lost) fx.emit({ type: 'unitDeath', x: c.x, y: c.y, color: colorOf(c.owner), dx: 0, dz: 0, delay: { ice: 0.05, fire: 0.12, dragon: 0.13 }[kind] * struck.findIndex((s) => s.x === c.x && s.y === c.y) });
      set({ version: get().version + 1 });
      later(1300, bandMoves);
    });
  };
  const bandMoves = () => {
    const { gs, grid } = get();
    if (!gs.raid || gs.currentTurn <= gs.raid.turn) {
      foretell();
      return;
    }
    const cells = bandArrives(grid, gs);
    fx.emit({ type: 'band', cells });
    fx.emit({ type: 'cue', name: 'warhorn' });
    showBanner(
      say('Barbarians!', 'Barbar akını!'),
      KINGDOMS.purple.color,
      [say('They come from the north', 'Kuzeyden geliyorlar'), say('They come from the south', 'Güneyden geliyorlar'), say('They come from the west', 'Batıdan geliyorlar'), say('They come from the east', 'Doğudan geliyorlar')][gs.raid.gate],
    );
    set({ version: get().version + 1 });
    later(2000, foretell);
  };
  const foretell = () => {
    const { gs, grid } = get();
    let wait = 0;
    if (gs.raid && gs.raid.turn === gs.currentTurn) {
      gs.raid.gate = pickGate(grid, gs);
      wait = 1;
    }
    if (gs.hazard && gs.hazard.turn === gs.currentTurn && !gs.hazard.cells.length) {
      gs.hazard.cells = aimHazard(grid, gs);
      const [text, sub] = {
        ice: [say('The ice is cracking', 'Buz çatırdıyor'), say('It breaks when this round ends', 'Bu turun sonunda kırılacak')],
        fire: [say('The mountain wakes', 'Yanardağ uyanıyor'), say('Fire falls on the marked tiles when this round ends', 'Turun sonunda işaretli yerlere ateş yağacak')],
        dragon: [say('A dragon is coming', 'Ejderha geliyor'), say('It burns the marked tiles when this round ends', 'Turun sonunda işaretli yerleri yakacak')],
      }[MAP.hazard!];
      showBanner(text, KINGDOMS.red.color, sub);
      fx.emit({ type: 'cue', name: 'omen' });
      wait = 1900;
    }
    if (wait) set({ version: get().version + 1 });
    later(wait, beginTurn);
  };

  // ── Placement ────────────────────────────────────────────────────────
  const refreshValid = () => {
    const valid = placementsFor(get().grid, currentId(), get().gs.reach);
    const shown = mine() ? valid : NO_CELLS;
    set({ valid: shown, tappable: shown });
    return valid;
  };

  const startRoll = () => {
    const id = currentId();
    const value = throwDie(get().gs);
    turnTo('rolling');
    clearAttackUi();
    fx.emit({ type: 'cue', name: 'rattle' });
    setDie('main', { value, rollId: get().dice.main.rollId + 1, visible: true, color: colorOf(id), duration: (DICE_TUMBLE_MS * pace()) / 1000 });
    later(DICE_TUMBLE_MS + DICE_HOLD_MS, () => {
      const player = get().gs.players[id];
      // Yellow's luck: a poor throw is taken back, once a turn.
      if (HEX && !isHuman() && player.color === 'yellow' && !get().gs.rerolled && value <= 2) {
        get().gs.rerolled = true;
        startRoll();
        return;
      }
      const points = calculatePlacementPoints(value, hasActiveBonus(player, 'speed'));
      if (HEX) get().gs.reach = hexReach(get().grid, id);
      const valid = refreshValid();
      setDie('main', { visible: false });
      if (valid.size === 0) {
        set({ tappable: NO_CELLS });
        endTurn();
        return;
      }
      set({ placementsLeft: points, placementsTotal: points });
      if (isHuman()) {
        turnTo('placing');
      } else {
        turnTo('waiting', { valid: NO_CELLS, tappable: NO_CELLS });
        later(250, aiPlace);
      }
    });
  };

  const doPlace = (x: number, y: number, kind: UnitKind = 'rider') => {
    const { grid, gs } = get();
    const id = currentId();
    const result = placeUnit(grid, gs, x, y, id);
    if (kind !== 'rider') grid[y][x].kind = kind;
    // The landing dust is emitted by the Units component when the figure touches down.
    if (result.chestCollected && result.chestBonusType) {
      const [wx, wz] = cellToWorld(x, y);
      fx.emit({ type: 'burst', at: [wx, 0.3, wz], color: '#ffd76a', count: 70, speed: 1.6, lift: 3.6, life: 1.1 });
      fx.emit({ type: 'cue', name: 'chest' });
      showBanner(bonusLabel(result.chestBonusType), '#f0d893', say(`${nameOf(gs.players[id].color)} claims it`, `${nameOf(gs.players[id].color)} ele geçirdi`));
    }
    const left = get().placementsLeft - COST[kind];
    set({ version: get().version + 1, placementsLeft: left, kind: COST[get().kind] > left ? 'rider' : get().kind });
  };

  // ── Combat ───────────────────────────────────────────────────────────
  const enterAttackPhase = () => {
    const attackers = findAttackers(currentId());
    if (attackers.size === 0) {
      // Nothing left in reach: strike + expand still gets its roll, double strike ends.
      clearAttackUi();
      if (get().turnOption === 'B') startRoll();
      else endTurn();
      return;
    }
    if (!mine()) {
      turnTo('attacking');
      return;
    }
    const keys = new Set(attackers.keys());
    // With a single candidate, select it straight away to save a tap.
    const only = keys.size === 1 ? [...keys][0] : null;
    const targets = only ? attackers.get(only)! : NO_CELLS;
    turnTo('attacking', {
      attackers: keys,
      selected: only,
      targets,
      tappable: new Set([...keys, ...targets]),
    });
  };

  const startCombat = (from: Cell, to: Cell) => {
    const { grid, gs } = get();
    const attackerId = currentId();
    const defenderCell = grid[to.y][to.x];
    const defenderId = defenderCell.ownerId!;
    const attacker = gs.players[attackerId];
    const defender = gs.players[defenderId];
    const isCastle = defenderCell.isCastle;

    const result = resolveCombatRolls(
      throwDie(gs),
      throwDie(gs),
      !HEX && hasActiveBonus(attacker, 'attack'),
      !HEX && hasActiveBonus(defender, 'defense'),
      HEX ? hexPower(grid, gs, from, to, attackerId) : 0,
      HEX ? hexDefence(grid, gs, to) : 0,
    );
    gs.struck = true;
    /** From two tiles away: nobody rides, and nobody is taken. */
    const far = HEX && hexDistance(from, to) > 1;
    const arm: UnitKind = (HEX && grid[from.y][from.x].kind) || 'rider';

    const atkShort = shortOf(attacker.color);
    const defShort = shortOf(defender.color);
    const atkColor = colorOf(attackerId);
    const defColor = colorOf(defenderId);
    const [ax, az] = cellToWorld(from.x, from.y);
    const [dx, dz] = cellToWorld(to.x, to.y);

    // Rivals settle things among themselves quickly, without dice or a report.
    const brief = HEX && !isPerson(gs, attackerId) && !isPerson(gs, defenderId);
    turnTo('combat', {
      committed: true,
      combat: brief ? null : {
        attacker: { name: attacker.displayName, color: atkColor, roll: result.attackerRoll, bonus: result.attackBonus },
        defender: { name: defender.displayName, color: defColor, roll: result.defenderRoll, bonus: result.defenseBonus, isCastle },
        stage: 'rolling',
        attackerWins: result.attackerWins,
        isTie: result.isTie,
        outcome: '',
      },
    });
    clearAttackUi();
    const dice = get().dice;
    if (!brief) {
      set({ hurried: false });
      fx.emit({ type: 'cue', name: 'rattle' });
    }
    const castle = isCastle ? defenderId : null;
    if (HEX && !brief) fx.emit({ type: 'muster', from, to, castle, far });
    const duration = (COMBAT_ROLL_MS * pace()) / 1000;
    if (!brief) set({
      dice: {
        ...dice,
        atk: { ...dice.atk, value: result.attackerRoll, rollId: dice.atk.rollId + 1, visible: true, color: atkColor, at: [ax, az], duration },
        def: { ...dice.def, value: result.defenderRoll, rollId: dice.def.rollId + 1, visible: true, color: defColor, at: [dx, dz], duration },
      },
    });

    const colors: [string, string] = [atkColor, defColor];
    const impactMs = HEX ? (brief ? BRIEF_CHARGE_MS : CHARGE_MS) : LUNGE_IMPACT_MS;
    const verdictMs = HEX ? (brief ? BRIEF_VERDICT_MS : VERDICT_MS) : 0;
    const mid: [number, number, number] = [(ax + dx) / 2, 0.55, (az + dz) / 2];
    if (HEX && !brief) {
      later(COMBAT_ROLL_MS + DIE_BREAK_MS, () => {
        const loser = result.attackerWins ? 'def' : 'atk';
        setDie(loser, { visible: false });
        set({ combat: { ...get().combat!, stage: 'rolled' } });
        fx.emit({ type: 'dieBreak', at: result.attackerWins ? [dx, dz] : [ax, az], color: result.attackerWins ? defColor : atkColor });
      });
    }

    // Beat 1: the dice have landed, the attacker charges.
    later(brief ? 60 : COMBAT_ROLL_MS + COMBAT_STRIKE_MS, () => {
      fx.emit({ type: 'attack', from, to, castle, arm, far, won: result.attackerWins, brief, impact: impactMs / 1000, verdict: verdictMs / 1000, colors });

      // Beat 2: the two sides meet.
      if (HEX) {
        clock.after(impactMs, () => {
          if (!brief) set({ dice: { ...get().dice, atk: { ...get().dice.atk, visible: false }, def: { ...get().dice.def, visible: false } } });
          fx.emit({ type: 'clash', at: mid, from, to, colors, brief, castle: isCastle, arm });
          if (!brief) fx.emit({ type: 'shake', strength: isCastle ? 0.45 : 0.75 });
        });
      }

      // Beat 3: it is settled, and the board changes.
      clock.after(impactMs + verdictMs, () => {
        if (HEX) {
          if (isCastle && result.attackerWins) fx.emit({ type: 'shake', strength: brief ? 0.6 : 0.95 });
        } else {
          fx.emit({ type: 'clash', at: mid });
          fx.emit({ type: 'burst', at: mid, color: '#fff1b8', count: 26, speed: 2.4, lift: 2.2, life: 0.5 });
          fx.emit({ type: 'shake', strength: isCastle && result.attackerWins ? 0.9 : 0.55 });
        }

        // Everything the losing kingdom owns disappears with its castle, so note it first.
        const doomed: Cell[] = [];
        if (isCastle && result.attackerWins && defender.castleHP === 1) {
          for (let y = 0; y < ROWS; y++)
            for (let x = 0; x < COLS; x++)
              if (grid[y][x].type === 'unit' && grid[y][x].ownerId === defenderId) doomed.push({ x, y });
        }

        const outcome = fight(grid, gs, from, to, result.attackerWins, attackerId);
        if (HEX && !SKIRMISH && isPerson(gs, attackerId) && gs.people?.length === 1) countBlow(arm, defenderId, outcome);
        if (HEX) fx.emit({ type: 'verdict', from, to, won: result.attackerWins });
        let line: string;

        if (outcome.missed) {
          if (!isCastle) fx.emit({ type: 'block', x: to.x, y: to.y });
          if (brief) fx.emit({ type: 'text', at: [dx, 2.9, dz], text: say('Missed', 'Iskaladı'), color: '#ff8a7a' });
          line = say(`${defShort} holds. The shot went wide.`, `${defShort} dayandı, atış boşa gitti.`);
        } else if (outcome.unitShot) {
          fx.emit({ type: 'unitDeath', x: to.x, y: to.y, color: defColor, dx: dx - ax, dz: dz - az });
          fx.emit({ type: 'text', at: [dx, 2.9, dz], text: say('Struck down', 'Vuruldu'), color: '#fff1b8' });
          line = say(`${atkShort} strikes the squad down.`, `${atkShort} birliği vurup düşürdü.`);
        } else if (outcome.attackerDestroyed) {
          fx.emit({ type: 'unitDeath', x: from.x, y: from.y, color: atkColor, dx: ax - dx, dz: az - dz });
          if (!isCastle) fx.emit({ type: 'block', x: to.x, y: to.y });
          // In the player's own fights the plate under the picture says so.
          if (!HEX || brief) fx.emit({ type: 'text', at: [ax, HEX ? 2.9 : 1.3, az], text: say('Repelled', 'Püskürtüldü'), color: '#ff8a7a' });
          line = result.isTie
            ? say(`A tie. ${defShort} holds.`, `Berabere. ${defShort} yerini korudu.`)
            : say(`${defShort} holds. The attacker is lost.`, `${defShort} dayandı, saldıran birlik düştü.`);
        } else if (outcome.unitCaptured) {
          fx.emit({ type: 'capture', x: to.x, y: to.y, fromColor: defColor, color: atkColor });
          if (!HEX) fx.emit({ type: 'burst', at: [dx, 0.4, dz], color: atkColor, count: 34, speed: 1.5, lift: 2.6, life: 0.7 });
          fx.emit({ type: 'text', at: [dx, HEX ? 2.9 : 1.3, dz], text: say('Captured', 'Ele geçirildi'), color: '#fff1b8' });
          line = say(`${atkShort} captures the unit.`, `${atkShort} birliği ele geçirdi.`);
        } else {
          const [cx, cz] = cellToWorld(defender.castlePosition.x, defender.castlePosition.y);
          const centre: [number, number, number] = [cx + 0.5, 1.2, cz + 0.5];
          if (!HEX) fx.emit({ type: 'burst', at: centre, color: '#e8dcc4', count: 60, speed: 2.6, lift: 3, life: 0.9 });
          fx.emit({ type: 'text', at: [centre[0], 3.6, centre[2]], text: '−1', color: '#ff6b5a' });
          if (outcome.eliminatedPlayer) {
            fx.emit({ type: 'castleFall', playerId: defenderId, x: defender.castlePosition.x, y: defender.castlePosition.y, color: defColor });
            fx.emit({ type: 'shake', strength: 1 });
            doomed.forEach((c, i) => {
              if (HEX) fx.emit({ type: 'unitDeath', x: c.x, y: c.y, color: defColor, dx: 0, dz: 0, delay: 0.5 + i * 0.06 });
              else
                later(120 + i * 35, () =>
                  fx.emit({ type: 'unitDeath', x: c.x, y: c.y, color: defColor, dx: Math.random() - 0.5, dz: Math.random() - 0.5 }),
                );
            });
            line = say(`${nameOf(defender.color)} has fallen!`, `${nameOf(defender.color)} düştü!`);
            if (brief) showBanner(line, atkColor, say(`Brought down by ${nameOf(attacker.color)}`, `${nameOf(attacker.color)} kaleyi aldı`));
          } else {
            fx.emit({ type: 'castleHit', playerId: defenderId, from });
            line = say(`${defShort}'s castle is hit: ${outcome.newCastleHP} of ${defender.castleMaxHP} left.`, `${defShort} kalesi vuruldu: ${defender.castleMaxHP} candan ${outcome.newCastleHP} kaldı.`);
          }
        }

        set({
          version: get().version + 1,
          attacksLeft: get().attacksLeft - 1,
          combat: brief ? null : { ...get().combat!, stage: result.attackerWins ? 'won' : 'lost', outcome: line },
        });

        // A castle takes a while to come down, and everybody watches.
        const wait = HEX && outcome.eliminatedPlayer ? 2900 : brief ? 420 : COMBAT_AFTERMATH_MS;
        later(wait, () => afterCombat(result.attackerWins, isCastle, outcome.eliminatedPlayer));
      });
    });
  };

  const afterCombat = (attackerWon: boolean, onCastle: boolean, eliminated?: string) => {
    const { gs } = get();
    const dice = get().dice;
    set({
      combat: null,
      dice: { ...dice, atk: { ...dice.atk, visible: false }, def: { ...dice.def, visible: false } },
    });

    const winner = checkVictory(gs.turnOrder);
    if (winner) {
      finish(winner, 'conquest');
      return;
    }
    // The match is the people's: it ends when the last of their castles does.
    if (eliminated && isPerson(gs, eliminated)) {
      if (HEX && !gs.turnOrder.some((p) => isPerson(gs, p))) {
        finish(currentId(), 'fallen');
        return;
      }
      if (!HEX || eliminated === gs.mine) showBanner(say('Your kingdom has fallen', 'Krallığın düştü'), colorOf(eliminated), say('The war goes on without you', 'Savaş sensiz sürüyor'));
    }

    const id = currentId();
    const next = determineNextPhaseAfterCombat(
      attackerWon,
      get().turnOption ?? 'B',
      // The walls stop a charge, so no castle falls in a single turn.
      HEX && onCastle ? 0 : get().attacksLeft,
      findAttackers(id).size > 0,
    );
    if (next === 'placing') {
      turnTo('waiting');
      later(350, startRoll);
    } else if (next === 'attacking') {
      if (isHuman()) enterAttackPhase();
      else {
        turnTo('waiting');
        later(HEX ? 120 : 500, aiAttack);
      }
    } else {
      turnTo('waiting');
      later(300, endTurn);
    }
  };

  // ── What people decide ───────────────────────────────────────────────
  /** Done at once, or, in a match shared with others, when it comes back in its place in the order. */
  const decide = (move: Move) => (wire ? wire.send(move) : carryOut(move));

  /** Nothing is taken on trust here: the move may come from another device. */
  const carryOut = (move: Move) => {
    const { asked, committed, gs, grid, placementsLeft, placementsTotal } = get();
    switch (move[0]) {
      case 'roll':
        if (asked === 'ready') startRoll();
        return;
      case 'choose': {
        const option = move[1];
        if (asked !== 'choosing' || !['A', 'B', 'C'].includes(option)) return;
        if (option === 'A') {
          set({ turnOption: 'A' });
          startRoll();
          return;
        }
        set({ turnOption: option, attacksLeft: strikesFor(option) });
        enterAttackPhase();
        return;
      }
      case 'back':
        if (asked !== 'attacking' || committed) return;
        clearAttackUi();
        turnTo('choosing', { turnOption: null, attacksLeft: 0 });
        return;
      case 'stop':
        if (asked === 'attacking' && committed) endTurn();
        return;
      case 'hit': {
        if (asked !== 'attacking') return;
        const [, fx, fy, tx, ty] = move;
        if (findAttackers(currentId()).get(`${fx},${fy}`)?.has(`${tx},${ty}`)) startCombat({ x: fx, y: fy }, { x: tx, y: ty });
        return;
      }
      case 'again':
        if (asked !== 'placing' || placementsLeft < placementsTotal || gs.rerolled || currentPlayer(gs).color !== 'yellow') return;
        gs.rerolled = true;
        set({ valid: NO_CELLS });
        startRoll();
        return;
      case 'put': {
        const [, x, y, kind] = move;
        if (asked !== 'placing' || !(COST[kind] <= placementsLeft) || !placementsFor(grid, currentId(), gs.reach).has(`${x},${y}`)) return;
        doPlace(x, y, kind);
        if (get().placementsLeft <= 0) {
          turnTo('waiting', { valid: NO_CELLS, tappable: NO_CELLS });
          later(650, endTurn);
        } else if (refreshValid().size === 0) {
          turnTo('waiting');
          later(650, endTurn);
        }
      }
    }
  };

  /** The computer takes over from where the turn stands, and gives it back with the next one. */
  const takeOver = () => {
    const { asked, committed, gs } = get();
    gs.auto = true;
    clearAttackUi();
    if (asked === 'attacking' && !committed) set({ turnOption: null, attacksLeft: 0 });
    turnTo('waiting', { valid: NO_CELLS });
    later(400, asked === 'placing' ? aiPlace : asked === 'attacking' && committed ? aiAttack : aiChoose);
  };

  // ── Computer kingdoms ────────────────────────────────────────────────
  const aiChoose = () => {
    const attackers = findAttackers(currentId());
    if (attackers.size === 0) {
      startRoll();
      return;
    }
    const { grid, gs } = get();
    if (HEX) {
      const option = chooseTurn(grid, gs, currentId(), temper(), rng);
      if (option === 'A') {
        startRoll();
        return;
      }
      set({ turnOption: option, attacksLeft: strikesFor(option) });
      aiAttack();
      return;
    }
    let pairs = 0;
    let castleInReach = false;
    for (const targets of attackers.values()) {
      pairs += targets.size;
      for (const t of targets) {
        const c = cellOf(t);
        if (grid[c.y][c.x].isCastle) castleInReach = true;
      }
    }
    // A castle in reach is always worth a swing; otherwise attack about half the time.
    const r = Math.random();
    let option: TurnOption = 'A';
    if (castleInReach) option = pairs >= 2 && r < 0.5 ? 'C' : 'B';
    else if (r < 0.45) option = 'B';
    else if (r < 0.6 && pairs >= 2) option = 'C';

    if (option === 'A') {
      startRoll();
      return;
    }
    set({ turnOption: option, attacksLeft: strikesFor(option) });
    aiAttack();
  };

  const aiAttack = () => {
    const attackers = findAttackers(currentId());
    if (attackers.size === 0) {
      if (get().turnOption === 'B') startRoll();
      else endTurn();
      return;
    }
    const { grid, gs } = get();
    if (HEX) {
      const strike = chooseStrike(grid, gs, currentId(), temper(), rng)!;
      // Midway through a charge it stops once the odds turn against it.
      if (get().committed && !worthStriking(strike, temper())) {
        endTurn();
        return;
      }
      startCombat(strike.from, strike.to);
      return;
    }
    let best: { from: Cell; to: Cell } | null = null;
    let bestScore = -Infinity;
    for (const [from, targets] of attackers) {
      for (const t of targets) {
        const to = cellOf(t);
        const cell = grid[to.y][to.x];
        let score = Math.random() * 2;
        if (cell.isCastle) score += 10 + (4 - gs.players[cell.ownerId!].castleHP) * 2;
        else score += 3;
        if (score > bestScore) {
          bestScore = score;
          best = { from: cellOf(from), to };
        }
      }
    }
    if (best) startCombat(best.from, best.to);
  };

  /** Pick the most useful cell for a computer-controlled kingdom. */
  const chooseAiCell = (valid: Set<string>): Cell => {
    const { grid, gs, terrain } = get();
    const chests = gs.chests.filter((c) => !c.isCollected);
    let best: Cell = { x: 0, y: 0 };
    let bestScore = -Infinity;
    for (const key of valid) {
      const { x, y } = cellOf(key);
      let score = Math.random() * 2.5;
      if (grid[y][x].type === 'chest') score += 100;
      if (terrain[y][x] === 'bridge') score += 4;
      const toCentre = Math.abs(x - (COLS - 1) / 2) + Math.abs(y - (ROWS - 1) / 2);
      score -= toCentre * 0.35;
      if (chests.length) {
        const d = Math.min(...chests.map((c) => Math.abs(c.x - x) + Math.abs(c.y - y)));
        score -= d * 0.6;
      }
      if (score > bestScore) {
        bestScore = score;
        best = { x, y };
      }
    }
    return best;
  };

  const aiPlace = () => {
    if (get().placementsLeft <= 0) {
      later(500, endTurn);
      return;
    }
    const valid = placementsFor(get().grid, currentId(), get().gs.reach);
    if (valid.size === 0) {
      later(400, endTurn);
      return;
    }
    const { grid, gs, placementsLeft } = get();
    const at = HEX ? choosePlacement(grid, gs, currentId(), temper(), rng, placementsLeft) : null;
    const { x, y } = at ?? chooseAiCell(valid);
    doPlace(x, y, at?.kind);
    later(300, aiPlace);
  };

  /** Dice at rest, with their throw counters kept, so they do not replay an old roll. */
  const freshDice = () => {
    const dice = initialDice();
    (Object.keys(dice) as DieId[]).forEach((id) => (dice[id].rollId = get().dice[id].rollId));
    return dice;
  };

  const initial = buildMatch();
  let started = false;

  const freshTurnState = {
    phase: 'waiting' as Phase,
    asked: null,
    turnColor: KINGDOMS.blue.color,
    placementsLeft: 0,
    placementsTotal: 0,
    valid: NO_CELLS,
    turnOption: null,
    attacksLeft: 0,
    committed: false,
    attackers: NO_CELLS,
    selected: null,
    targets: NO_CELLS,
    tappable: NO_CELLS,
    combat: null,
    winner: null,
    how: null,
    hover: null,
    banner: null,
    kind: 'rider' as UnitKind,
  };

  return {
    ...initial,
    version: 0,
    dice: initialDice(),
    level: 'normal',
    ...freshTurnState,

    roll: () => {
      if (get().phase === 'ready') decide(['roll']);
    },

    chooseOption: (option) => {
      if (get().phase === 'choosing') decide(['choose', option]);
    },

    cancelAttack: () => {
      if (get().phase === 'attacking' && !get().committed) decide(['back']);
    },

    stopAttack: () => {
      if (get().phase === 'attacking' && get().committed) decide(['stop']);
    },

    tapCell: (x, y) => {
      const s = get();
      const key = `${x},${y}`;

      if (s.phase === 'placing') {
        if (s.valid.has(key)) decide(['put', x, y, HEX ? s.kind : 'rider']);
        return;
      }

      if (s.phase === 'attacking') {
        if (s.selected && s.targets.has(key)) {
          const from = cellOf(s.selected);
          decide(['hit', from.x, from.y, x, y]);
          return;
        }
        if (s.attackers.has(key)) {
          const targets = findAttackers(currentId()).get(key) ?? NO_CELLS;
          set({ selected: key, targets, tappable: new Set([...s.attackers, ...targets]) });
          fx.emit({ type: 'cue', name: 'select' });
        }
      }
    },

    pickKind: (kind) => {
      const s = get();
      if (s.phase === 'placing' && COST[kind] <= s.placementsLeft) set({ kind });
    },

    reroll: () => {
      const s = get();
      if (s.phase !== 'placing' || s.placementsLeft < s.placementsTotal || s.gs.rerolled || currentPlayer(s.gs).color !== 'yellow') return;
      decide(['again']);
    },

    setHover: (key) => {
      if (get().hover !== key) set({ hover: key });
    },

    hurried: false,
    hurry: () => {
      if (get().hurried || isHuman() || get().combat || get().phase === 'over') return;
      set({ hurried: true });
      clock.hasten(0.28);
    },

    start: () => {
      if (started) return;
      started = true;
      later(350, beginTurn);
    },

    restart: (setup) => {
      wire = null;
      started = true;
      clock.clear();
      // Another match of the same kind, unless told otherwise.
      const was = get();
      const rivals = Object.values(was.gs.players).filter((p) => p.castleMaxHP > 0 && !isPerson(was.gs, p.id)).map((p) => p.id);
      const again = { level: was.level, people: was.gs.people ?? [HUMAN_ID], raid: !!was.gs.raid, rivals, quest: was.gs.quest, seed: questOf(was.gs.quest)?.seed };
      const now = setup ? { ...again, rivals: undefined, quest: null, seed: undefined, ...setup } : again;
      set({ ...buildMatch(now), version: get().version + 1, dice: freshDice(), ...freshTurnState, level: now.level });
      later(500, beginTurn);
    },

    load: () => {
      const saved = savedMatch();
      if (!saved || saved.map !== MAP.id) return false;
      wire = null;
      started = true;
      clock.clear();
      const { grid, terrain, level } = saved;
      set({ grid, terrain, level, gs: { ...saved.gs, grid }, version: get().version + 1, dice: freshDice(), ...freshTurnState });
      later(500, beginTurn);
      return true;
    },

    share: (setup, seat, through) => {
      wire = through;
      started = true;
      clock.clear();
      const match = buildMatch(setup);
      match.gs.mine = seat;
      set({ ...match, version: get().version + 1, dice: freshDice(), ...freshTurnState, asked: 'begin', level: setup.level, hurried: false });
    },

    take: ({ s: seat, m, r }) => {
      const { gs, asked } = get();
      if (asked === 'begin') {
        if (m[0] !== 'go') return;
        stir(gs, r);
        set({ asked: null });
        later(500, beginTurn);
        return;
      }
      if (!asked || seat !== currentId()) return;
      stir(gs, r);
      if (m[0] === 'auto') takeOver();
      else carryOut(m);
    },

    unshare: () => {
      wire = null;
      clock.clear();
      set({ ...freshTurnState });
    },
  };
});

// Development aid: inspect or nudge the match from the browser console.
if (import.meta.env.DEV && typeof window !== 'undefined') {
  Object.assign(window, { __game: useGame, __fx: fx });
}

export function currentPlayer(gs: GameState) {
  return gs.players[gs.raid?.acting ? REBEL : gs.turnOrder[gs.currentPlayerIndex]];
}
