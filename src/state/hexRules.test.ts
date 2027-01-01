import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GridCell, UnitKind } from '../types/GameTypes';

/** The squads, gifts, barbarians, lands, seats and battles that came with the larger map, each checked through the real turn flow. */
const shelf = new Map<string, string>();
beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  shelf.clear();
  vi.stubGlobal('window', { location: { search: '' } });
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => shelf.get(k) ?? null,
    setItem: (k: string, v: string) => void shelf.set(k, v),
    removeItem: (k: string) => void shelf.delete(k),
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function open(map = 'vale') {
  shelf.set('dice-dominion.map', map);
  const H = await import('../core/HexGrid');
  const A = await import('../core/HexAi');
  const R = await import('../core/Raid');
  const G = await import('./game');
  const s = () => G.useGame.getState();
  /** One decision for whoever is a person, the way the computer would take it. */
  const act = (rng: () => number = Math.random) => {
    const { grid, gs, phase } = s();
    const me = G.currentPlayer(gs).id;
    if (phase === 'ready') s().roll();
    else if (phase === 'choosing') s().chooseOption(A.chooseTurn(grid, gs, me, 'normal', rng));
    else if (phase === 'placing') {
      const p = A.choosePlacement(grid, gs, me, 'normal', rng, s().placementsLeft)!;
      s().pickKind(p.kind);
      s().tapCell(p.x, p.y);
    } else if (phase === 'attacking') {
      const a = A.chooseStrike(grid, gs, me, 'normal', rng)!;
      if (s().committed && !A.worthStriking(a, 'normal')) return s().stopAttack();
      if (s().selected !== `${a.from.x},${a.from.y}`) s().tapCell(a.from.x, a.from.y);
      const aim = s().targets.has(`${a.to.x},${a.to.y}`) ? a.to : [...s().targets].map((t) => ({ x: +t.split(',')[0], y: +t.split(',')[1] })).find((t) => grid[t.y][t.x].isCastle)!;
      s().tapCell(aim.x, aim.y);
    }
  };
  const play = (each: () => void = () => {}, rng?: () => number) => {
    for (let i = 0; i < 60000 && s().phase !== 'over'; i++) {
      act(rng);
      vi.advanceTimersByTime(200);
      each();
    }
    expect(s().phase).toBe('over');
  };
  return { H, A, R, G, s, play };
}
const set = (grid: GridCell[][], x: number, y: number, ownerId: string, kind?: UnitKind) => Object.assign(grid[y][x], { type: 'unit', ownerId, kind });

describe('squads', () => {
  it('archers reach squads and engines reach castles two tiles away; riders neither', async () => {
    const { H } = await open();
    const { grid } = H.createHexGameState();
    const from = { x: 3, y: 4 };
    const far = H.hexFar(from.x, from.y).find((p) => grid[p.y]?.[p.x]?.type === 'empty')!;
    set(grid, far.x, far.y, 'player2');
    const sees = (kind: UnitKind) => {
      set(grid, from.x, from.y, 'player1', kind);
      return H.hexAttackable(grid, from.x, from.y, 'player1').has(`${far.x},${far.y}`);
    };
    expect([sees('rider'), sees('guard'), sees('archer'), sees('siege')]).toEqual([false, false, true, false]);
    Object.assign(grid[far.y][far.x], { type: 'castle', isCastle: true });
    expect([sees('rider'), sees('archer'), sees('siege')]).toEqual([false, false, true]);
  });

  it('a shot from afar risks nobody and takes nobody', async () => {
    const { H } = await open();
    const { grid, gameState } = H.createHexGameState();
    set(grid, 3, 4, 'player1', 'archer');
    const to = H.hexFar(3, 4).find((p) => grid[p.y]?.[p.x]?.type === 'empty')!;
    set(grid, to.x, to.y, 'player2', 'rider');
    gameState.players.player1.unitCount = gameState.players.player2.unitCount = 1;
    expect(H.hexCombat(grid, gameState, { x: 3, y: 4 }, to, false, 'player1')).toEqual({ missed: true });
    expect(grid[4][3].ownerId).toBe('player1');
    expect(H.hexCombat(grid, gameState, { x: 3, y: 4 }, to, true, 'player1')).toEqual({ unitShot: true });
    expect([grid[to.y][to.x].ownerId, grid[4][3].ownerId, gameState.players.player2.unitCount]).toEqual([null, 'player1', 0]);
  });

  it('guards hold better, engines hit walls harder, and each kingdom has its gift', async () => {
    const { H } = await open();
    const { grid, gameState: gs } = H.createHexGameState();
    gs.struck = true;
    set(grid, 9, 5, 'player2');
    set(grid, 10, 5, 'player4', 'rider');
    const plain = H.hexDefence(grid, gs, { x: 10, y: 5 });
    grid[5][10].kind = 'guard';
    expect(H.hexDefence(grid, gs, { x: 10, y: 5 }) - plain).toBe(H.GUARD_POWER);
    // Blue walls are one harder than the others.
    const wall = (owner: string) => H.hexDefence(grid, gs, grid.flat().find((c) => c.isCastle && c.ownerId === owner)!);
    expect(wall('player1') - wall('player4')).toBe(1);
    // Red's first blow of a turn.
    const red = () => H.hexPower(grid, gs, { x: 10, y: 5 }, { x: 9, y: 5 }, 'player4');
    const later = red();
    gs.struck = false;
    expect(red() - later).toBe(1);
    const gate = grid.flat().find((c) => c.isCastle && c.ownerId === 'player4')!;
    const by = H.hexNeighbours(gate.x, gate.y).find((n) => grid[n.y]?.[n.x]?.type === 'empty')!;
    set(grid, by.x, by.y, 'player2', 'rider');
    const rider = H.hexPower(grid, gs, by, gate, 'player2');
    grid[by.y][by.x].kind = 'siege';
    expect(H.hexPower(grid, gs, by, gate, 'player2') - rider).toBe(H.SIEGE_POWER);
  });

  it('nobody marches further than three tiles from what was held when the turn began', async () => {
    const { H, s } = await open();
    s().restart({ level: 'normal', seed: 5 });
    vi.advanceTimersByTime(1000);
    s().roll();
    for (let i = 0; i < 40 && s().phase !== 'placing'; i++) vi.advanceTimersByTime(200);
    const castle = H.hexCastleCells(0);
    while (s().phase === 'placing') {
      // Always the tile furthest from home.
      const far = (k: string) => Math.min(...castle.map((c) => H.hexDistance(c, { x: +k.split(',')[0], y: +k.split(',')[1] })));
      const key = [...s().valid].sort((a, b) => far(b) - far(a))[0];
      expect(far(key)).toBeLessThanOrEqual(H.MARCH);
      s().tapCell(+key.split(',')[0], +key.split(',')[1]);
      vi.advanceTimersByTime(100);
    }
  });
});

describe('each land', () => {
  it.each(['vale', 'frost', 'ash', 'steppe'])('%s: matches with barbarians end, the books agree, and the land strikes only where it said', async (map) => {
    const { H, s, play } = await open(map);
    let struck = 0;
    let bands = 0;
    for (let n = 0; n < 3; n++) {
      s().restart({ level: 'normal', raid: true });
      let told = '';
      play(() => {
        const { grid, gs } = s();
        const cells = gs.hazard?.cells ?? [];
        if (cells.length) {
          told = JSON.stringify(cells);
          for (const c of cells) {
            expect('.=i').toContain(H.hexSymbol(c.x, c.y));
            expect(H.hexNeighbours(c.x, c.y).some((q) => grid[q.y]?.[q.x]?.isCastle)).toBe(false);
          }
        } else if (told) {
          struck++;
          told = '';
        }
        bands = Math.max(bands, gs.raid!.bands);
      });
      const { grid, gs } = s();
      for (const p of Object.values(gs.players)) expect(grid.flat().filter((c) => c.type === 'unit' && c.ownerId === p.id).length).toBe(p.isAlive ? p.unitCount : 0);
      // Barbarians never win the realms; they can only end the match by taking the player's castle.
      if (s().winner === H.REBEL) expect(s().how).toBe('fallen');
    }
    expect(bands).toBeGreaterThan(0);
    if (map === 'vale') expect(struck).toBe(0);
    else expect(struck).toBeGreaterThan(0);
  }, 30000);
});

describe('seats', () => {
  it('two people share one screen: both get their own turns, the computer plays the rest', async () => {
    const { G, s } = await open();
    s().restart({ level: 'normal', people: ['player2', 'player3'] });
    const asked = new Set<string>();
    for (let i = 0; i < 600 && asked.size < 2; i++) {
      if (s().phase === 'ready') {
        asked.add(G.currentPlayer(s().gs).id);
        s().roll();
      } else if (s().phase === 'placing' && G.isPerson(s().gs, G.currentPlayer(s().gs).id)) {
        const k = [...s().valid][0].split(',');
        s().tapCell(+k[0], +k[1]);
      }
      vi.advanceTimersByTime(200);
    }
    expect([...asked]).toEqual(['player2', 'player3']);
  });

  it('a kept match comes back with its people, land, squads and dice', async () => {
    const first = await open('ash');
    first.s().restart({ level: 'hard', people: ['player3'], raid: true, seed: 77 });
    for (let i = 0; i < 900; i++) {
      if (first.s().gs.currentTurn === 3 && ['ready', 'choosing'].includes(first.s().phase)) break;
      if (first.s().phase === 'ready') first.s().roll();
      else if (first.s().phase === 'placing') {
        first.s().pickKind(first.s().placementsLeft >= 2 ? 'archer' : 'rider');
        const k = [...first.s().valid][0].split(',');
        first.s().tapCell(+k[0], +k[1]);
      } else if (first.s().phase === 'choosing') first.s().chooseOption('A');
      vi.advanceTimersByTime(200);
    }
    const before = first.s().gs;
    expect(before.currentTurn).toBe(3);
    const kept = [...shelf].map(([k, v]) => [k, v] as const);
    vi.resetModules();
    for (const [k, v] of kept) shelf.set(k, v);
    const again = await open('ash');
    const saved = again.G.savedMatch()!;
    expect(saved).toBeTruthy();
    expect(again.s().load()).toBe(true);
    const { gs, grid } = again.s();
    expect([gs.currentTurn, gs.people, gs.seed, gs.raid?.turn, gs.hazard?.turn]).toEqual([3, ['player3'], before.seed, before.raid?.turn, before.hazard?.turn]);
    expect(grid.flat().filter((c) => c.kind === 'archer').length).toBe(before.grid.flat().filter((c) => c.kind === 'archer').length);
  });
});

describe('the campaign', () => {
  it('every battle seats whom it names; the other castles are ruins', async () => {
    const { s } = await open();
    const { QUESTS } = await import('../core/Campaign');
    expect(QUESTS).toHaveLength(12);
    for (const q of QUESTS) {
      s().restart({ level: q.level, people: [q.you], rivals: q.rivals, raid: q.raid, quest: q.id });
      const alive = Object.values(s().gs.players).filter((p) => p.isAlive && p.castleMaxHP).map((p) => p.id);
      expect(alive.sort()).toEqual([q.you, ...q.rivals].sort());
      expect(s().gs.turnOrder[0]).toBe(q.you);
    }
  });

  it('a day makes the same battle for everybody, and another day another', async () => {
    const { dailyQuest, dayBefore } = await import('../core/Campaign');
    expect(dailyQuest('2027-01-01')).toEqual(dailyQuest('2027-01-01'));
    const seen = new Set(Array.from({ length: 30 }, (_, i) => JSON.stringify({ ...dailyQuest(`2027-01-${String(i + 1).padStart(2, '0')}`), id: '' })));
    expect(seen.size).toBe(30);
    expect([dayBefore('2027-01-01'), dayBefore('2027-03-01')]).toEqual(['2026-12-31', '2027-02-28']);
  });

  it('stars are for winning, for speed and for a castle that still stands', async () => {
    const { s } = await open();
    const { QUESTS, starsOf } = await import('../core/Campaign');
    const q = QUESTS[0];
    s().restart({ level: q.level, people: [q.you], rivals: q.rivals, quest: q.id });
    const gs = structuredClone(s().gs);
    gs.currentTurn = q.turns;
    expect(starsOf(q, gs, q.you)).toEqual([true, true, true]);
    gs.currentTurn++;
    gs.players[q.you].castleHP = q.castle - 1;
    expect(starsOf(q, gs, q.you)).toEqual([true, false, false]);
    gs.currentTurn = 3;
    expect(starsOf(q, gs, q.rivals[0])).toEqual([false, false, false]);
  });

  it('a battle won is remembered with its best stars', async () => {
    const { s } = await open();
    const { useProgress, countEnd, nextQuest } = await import('./progress');
    const { QUESTS } = await import('../core/Campaign');
    const q = QUESTS[0];
    s().restart({ level: q.level, people: [q.you], rivals: q.rivals, quest: q.id });
    const gs = structuredClone(s().gs);
    gs.currentTurn = 39;
    countEnd(gs, q.you, q.level);
    expect(useProgress.getState().stars['1']).toBe(2);
    gs.currentTurn = 5;
    countEnd(gs, q.you, q.level);
    gs.currentTurn = 39;
    countEnd(gs, q.you, q.level);
    expect(useProgress.getState().stars['1']).toBe(3);
    expect(nextQuest(useProgress.getState().stars)).toBe(1);
    expect(useProgress.getState().counts.first).toBeGreaterThan(0);
  });
});

describe('chance', () => {
  /** What playing over a network will rest on: nothing but the match's own dice decides anything. */
  it('the same dice and the same choices make the same match', async () => {
    const run = async () => {
      vi.resetModules();
      const { s, play } = await open('steppe');
      let n = 1;
      const rng = () => (n = (n * 48271) % 2147483647) / 2147483647;
      s().restart({ level: 'normal', raid: true, seed: 4242 });
      play(undefined, rng);
      const { gs, grid, winner } = s();
      return JSON.stringify([gs.seed, gs.currentTurn, winner, grid.flat().map((c) => [c.ownerId, c.kind])]);
    };
    expect(await run()).toBe(await run());
  }, 20000);
});
