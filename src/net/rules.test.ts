import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/**
 * Two devices with different versions of the game must not meet in one match:
 * they would make something different of the same moves. So here one match is
 * played in every land, always with the same dice, and summed up.
 *
 * When this fails the rules have changed, or the way the computer thinks. If
 * that was meant, raise RULES in room.ts by one and put the new sums here.
 */
const KNOWN = { rules: 1, vale: 3790496989, frost: 2366526012, ash: 879154016, steppe: 321683469 };

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function matchIn(land: string): Promise<number> {
  vi.resetModules();
  vi.stubGlobal('window', { location: { search: `?harita=${land}` } });
  const { useGame } = await import('../state/game');
  const { clock } = await import('../state/clock');
  const { choosePlacement, chooseStrike, chooseTurn, worthStriking } = await import('../core/HexAi');
  const { MAP } = await import('../core/maps');
  expect(MAP.id).toBe(land);
  let dice = 7;
  const rng = () => (dice = (Math.imul(dice, 48271) >>> 0) % 2147483647) / 2147483647;
  const s = () => useGame.getState();
  s().share({ level: 'hard', people: ['player1', 'player4'], raid: true, seed: 20270101 }, 'player1', { send: () => {}, behind: () => 0 });
  let n = 0;
  const take = (who: string, m: Parameters<ReturnType<typeof s>['take']>[0]['m']) => s().take({ s: who, m, r: Math.imul(++n, 2654435761) >>> 0 });
  take('', ['go']);
  for (let i = 0; i < 2000 && s().phase !== 'over'; i++) {
    clock.rush(() => !!s().asked);
    const { grid, gs, asked, committed, placementsLeft } = s();
    if (!asked) break;
    const who = gs.turnOrder[gs.currentPlayerIndex];
    if (asked === 'ready') take(who, gs.currentTurn % 5 ? ['roll'] : ['auto']);
    else if (asked === 'choosing') take(who, ['choose', chooseTurn(grid, gs, who, 'normal', rng)]);
    else if (asked === 'placing') {
      const p = choosePlacement(grid, gs, who, 'normal', rng, placementsLeft)!;
      take(who, ['put', p.x, p.y, p.kind]);
    } else {
      const a = chooseStrike(grid, gs, who, 'normal', rng)!;
      take(who, committed && !worthStriking(a, 'normal') ? ['stop'] : ['hit', a.from.x, a.from.y, a.to.x, a.to.y]);
    }
  }
  expect(s().phase).toBe('over');
  const { grid, gs, winner, how } = s();
  let h = 2166136261;
  for (const c of JSON.stringify([grid.map((row) => row.map((t) => [t.type, t.ownerId, t.kind])), gs.seed, gs.currentTurn, winner, how, n])) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

it('plays the same match as ever', async () => {
  const { RULES } = await import('./room');
  const sums: Record<string, number> = { rules: RULES };
  for (const land of ['vale', 'frost', 'ash', 'steppe']) sums[land] = await matchIn(land);
  expect(sums).toEqual(KNOWN);
});
