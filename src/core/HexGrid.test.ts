import { describe, expect, it } from 'vitest';
import {
  HEX_COLS,
  HEX_MAP,
  HEX_ROWS,
  createHexGameState,
  hexAttackable,
  hexCastleCells,
  hexCombat,
  hexNeighbours,
  hexPlacements,
  hexSymbol,
} from './HexGrid';

const key = (c: { x: number; y: number }) => `${c.x},${c.y}`;

describe('hex map', () => {
  it('has rows of seventeen and sixteen tiles in turn', () => {
    expect(HEX_MAP).toHaveLength(HEX_ROWS);
    HEX_MAP.forEach((row, y) => expect(row).toHaveLength(y % 2 ? HEX_COLS - 1 : HEX_COLS));
  });

  it('neighbours are mutual', () => {
    for (let y = 0; y < HEX_ROWS; y++)
      for (let x = 0; x < HEX_COLS; x++)
        for (const n of hexNeighbours(x, y)) expect(hexNeighbours(n.x, n.y).map(key)).toContain(`${x},${y}`);
  });

  it('gives every kingdom three castle tiles that touch each other', () => {
    for (let i = 0; i < 4; i++) {
      const cells = hexCastleCells(i);
      expect(cells).toHaveLength(3);
      for (const a of cells) {
        const near = hexNeighbours(a.x, a.y).map(key);
        for (const b of cells) if (a !== b) expect(near).toContain(key(b));
      }
    }
  });

  it('has a river that runs unbroken from the back edge to the front, with four bridges', () => {
    const wet = HEX_MAP.map((row) => [...row].map((s, x) => ('~='.includes(s) ? x : -1)).filter((x) => x >= 0));
    wet.forEach((xs) => expect(xs).toHaveLength(1));
    for (let y = 1; y < HEX_ROWS; y++) {
      expect(hexNeighbours(wet[y - 1][0], y - 1).map(key)).toContain(`${wet[y][0]},${y}`);
    }
    expect(HEX_MAP.join('').match(/=/g)).toHaveLength(4);
  });

  it('lets every castle reach every open tile', () => {
    const open = (x: number, y: number) => '.=1234'.includes(hexSymbol(x, y)) && hexSymbol(x, y) !== ' ';
    const seen = new Set(['0,0']);
    const queue = [{ x: 0, y: 0 }];
    while (queue.length) {
      const c = queue.pop()!;
      for (const n of hexNeighbours(c.x, c.y)) {
        if (!open(n.x, n.y) || seen.has(key(n))) continue;
        seen.add(key(n));
        queue.push(n);
      }
    }
    expect(seen.size).toBe(HEX_MAP.join('').match(/[.=1234]/g)!.length);
  });
});

describe('hex rules', () => {
  it('starts each kingdom with open ground beside its castle and nothing off the board', () => {
    const { grid, gameState } = createHexGameState();
    for (const id of gameState.turnOrder) {
      const valid = hexPlacements(grid, id);
      expect(valid.size).toBeGreaterThanOrEqual(3);
      for (const k of valid) {
        const [x, y] = k.split(',').map(Number);
        expect(['empty', 'bridge']).toContain(grid[y][x].type);
        expect(hexSymbol(x, y)).not.toBe(' ');
      }
    }
  });

  it('strikes only neighbouring enemies', () => {
    const { grid } = createHexGameState();
    Object.assign(grid[4][4], { type: 'unit', ownerId: 'player1' });
    Object.assign(grid[4][5], { type: 'unit', ownerId: 'player2' });
    Object.assign(grid[3][4], { type: 'unit', ownerId: 'player1' });
    Object.assign(grid[2][4], { type: 'unit', ownerId: 'player3' });
    expect([...hexAttackable(grid, 4, 4, 'player1')]).toEqual(['5,4']);
  });

  it('puts a bridge back when the unit on it falls', () => {
    const { grid, gameState } = createHexGameState();
    Object.assign(grid[4][9], { type: 'unit', ownerId: 'player1' });
    Object.assign(grid[4][10], { type: 'unit', ownerId: 'player2' });
    hexCombat(grid, gameState, { x: 9, y: 4 }, { x: 10, y: 4 }, false, 'player1');
    expect(grid[4][9]).toMatchObject({ type: 'bridge', ownerId: null });
  });

  it('clears a fallen kingdom without touching anyone else', () => {
    const { grid, gameState } = createHexGameState();
    Object.assign(grid[0][14], { type: 'unit', ownerId: 'player1' });
    Object.assign(grid[2][12], { type: 'unit', ownerId: 'player2' });
    Object.assign(grid[8][11], { type: 'unit', ownerId: 'player3' });
    gameState.players.player2.castleHP = 1;
    const outcome = hexCombat(grid, gameState, { x: 14, y: 0 }, { x: 15, y: 0 }, true, 'player1');
    expect(outcome.eliminatedPlayer).toBe('player2');
    for (const c of hexCastleCells(1)) expect(grid[c.y][c.x]).toMatchObject({ type: 'empty', ownerId: null, isCastle: false });
    expect(grid[2][12].type).toBe('empty');
    expect(grid[0][14].ownerId).toBe('player1');
    expect(grid[8][11].ownerId).toBe('player3');
    // The tile beyond the short row stays off the board.
    expect(grid[1][16].type).toBe('mountain');
    expect(gameState.turnOrder).not.toContain('player2');
  });
});
