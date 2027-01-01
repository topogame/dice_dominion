import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { choosePlacement, chooseStrike, chooseTurn, worthStriking } from '../core/HexAi';
import { TURN_LIMIT, hexSymbol, hexTiles } from '../core/HexGrid';
import type { savedMatch as Saved, useGame as Store } from './game';

/** Whole matches on the hex map, through the real turn flow on a fast clock, the player's seat taken by the computer's own thinking. */
let useGame: typeof Store;
let savedMatch: typeof Saved;
const shelf = new Map<string, string>();

beforeAll(async () => {
  vi.useFakeTimers();
  vi.stubGlobal('window', { location: { search: '' } });
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => shelf.get(k) ?? null,
    setItem: (k: string, v: string) => void shelf.set(k, v),
    removeItem: (k: string) => void shelf.delete(k),
  });
  ({ useGame, savedMatch } = await import('./game'));
});
afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const s = () => useGame.getState();

/** One decision for the player, if there is one to make. */
function act() {
  const { grid, gs, phase } = s();
  if (phase === 'ready') s().roll();
  else if (phase === 'choosing') s().chooseOption(chooseTurn(grid, gs, 'player1', 'normal'));
  else if (phase === 'placing') {
    const p = choosePlacement(grid, gs, 'player1', 'normal')!;
    s().tapCell(p.x, p.y);
  } else if (phase === 'attacking') {
    const a = chooseStrike(grid, gs, 'player1', 'normal')!;
    if (s().committed && !worthStriking(a, 'normal')) s().stopAttack();
    else {
      if (s().selected !== `${a.from.x},${a.from.y}`) s().tapCell(a.from.x, a.from.y);
      s().tapCell(a.to.x, a.to.y);
    }
  }
}
function play(until: () => boolean) {
  for (let i = 0; i < 30000 && s().phase !== 'over' && !until(); i++) {
    act();
    vi.advanceTimersByTime(100);
  }
}
/** The board and the books agree, and nobody stands where nobody can. */
function check() {
  const { grid, gs } = s();
  const cells = grid.flat();
  for (const p of Object.values(gs.players)) {
    const units = cells.filter((c) => c.type === 'unit' && c.ownerId === p.id).length;
    const castle = cells.filter((c) => c.isCastle && c.ownerId === p.id).length;
    expect([units, castle]).toEqual(p.isAlive ? [p.unitCount, p.castleMaxHP ? 3 : 0] : [0, 0]);
  }
  for (const c of cells) if ('~ftm '.includes(hexSymbol(c.x, c.y))) expect(c.ownerId).toBeNull();
}

describe('a match on the hex map', () => {
  it('always comes to an end within the turn limit', () => {
    const endings = new Set<string>();
    for (let n = 0; n < 24; n++) {
      s().restart({ level: 'normal' });
      play(() => false);
      expect(s().phase).toBe('over');
      expect(s().gs.currentTurn).toBeLessThanOrEqual(TURN_LIMIT + 1);
      endings.add(s().how!);
      const winner = s().gs.players[s().winner!];
      expect(winner.isAlive).toBe(true);
      if (s().how === 'fallen') expect(s().gs.players.player1.isAlive).toBe(false);
      if (s().how === 'time') for (const p of Object.values(s().gs.players)) expect(hexTiles(winner)).toBeGreaterThanOrEqual(hexTiles(p));
      check();
      expect(savedMatch()).toBeNull();
    }
    expect(endings.size).toBeGreaterThan(1);
  }, 40000);

  it('can be put down and picked up again', () => {
    s().restart({ level: 'hard' });
    play(() => s().gs.currentTurn >= 6 && (s().phase === 'ready' || s().phase === 'choosing'));
    if (s().phase === 'over') return;
    const board = JSON.stringify(s().grid);
    const books = JSON.stringify(s().gs.players);
    // Another match is begun over it, then the kept one is fetched back.
    const kept = new Map(shelf);
    s().restart({ level: 'easy' });
    kept.forEach((v, k) => shelf.set(k, v));
    expect(s().load()).toBe(true);
    expect(JSON.stringify(s().grid)).toBe(board);
    expect(JSON.stringify(s().gs.players)).toBe(books);
    expect(s().level).toBe('hard');
    expect(s().gs.grid).toBe(s().grid);
    vi.advanceTimersByTime(1000);
    expect(['ready', 'choosing']).toContain(s().phase);
    play(() => false);
    expect(s().phase).toBe('over');
    check();
  }, 20000);

  it('stands still while paused', async () => {
    const { clock } = await import('./clock');
    s().restart({ level: 'easy' });
    clock.pause();
    vi.advanceTimersByTime(60000);
    expect(s().phase).toBe('waiting');
    clock.resume();
    vi.advanceTimersByTime(600);
    expect(s().phase).toBe('ready');
  });
});
