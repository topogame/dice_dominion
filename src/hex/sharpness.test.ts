import { describe, expect, it } from 'vitest';
import { judge, newJudgement } from './sharpness';

/** Runs a device for a while; `frame` says how long a frame takes at a given sharpness. */
function settle(frame: (sharpness: number) => number, from: number, top = 2.5, rounds = 60) {
  const j = newJudgement();
  let s = from;
  let low = s;
  for (let i = 0; i < rounds; i++) {
    s = judge(j, s, frame(s), true, top).sharpness;
    low = Math.min(low, s);
  }
  return { s, low };
}

describe('sharpness on phones', () => {
  it('goes up to the finest step on a fast phone', () => {
    expect(settle(() => 16.7, 2).s).toBe(2.5);
    expect(settle(() => 16.7, 2, 2).s).toBe(2);
  });
  it('stays sharp when the phone saves its battery and shows thirty pictures a second', () => {
    const r = settle(() => 33.3, 2);
    expect(r.s).toBeGreaterThanOrEqual(2);
    expect(r.low).toBeGreaterThanOrEqual(1.75);
  });
  it('gives up some sharpness where the drawing itself is slow, but no more than needed', () => {
    const r = settle((s) => 9 * s * s, 2.5);
    expect(r.s).toBe(2);
    expect(r.low).toBe(2);
  });
  it('goes as low as it must on a very slow one', () => {
    expect(settle((s) => 45 * s * s, 2).s).toBeLessThanOrEqual(1.25);
  });
});
