/** How many pixels the map is drawn with, per CSS pixel. The HUD is always as sharp as the screen. */
import { COARSE_POINTER } from '../scene/view';

const STEPS = [0.8, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5];
const most = (touch: boolean) => Math.min(typeof window === 'undefined' ? 1 : window.devicePixelRatio, touch ? 2.5 : 1.75);

/** What has been found out about the device so far. */
export interface Judgement {
  smooth: number;
  rough: number;
  /** A step that proved too much is not tried again. */
  cap: number;
  /** The last step down: what was given up, and how long a frame took then. */
  tried: { sharpness: number; ms: number } | null;
  /** Milliseconds a frame takes whatever is drawn: a phone saving its battery shows thirty pictures a second, no more. */
  pace: number;
}
export const newJudgement = (): Judgement => ({ smooth: 0, rough: 0, cap: Infinity, tried: null, pace: 0 });

/**
 * How slow a frame may be before sharpness is given up for speed. On a phone a
 * blurred map is worse than a few frames less, the more so the blurrier it gets.
 */
const patience = (sharpness: number, touch: boolean) => (!touch ? 23 : sharpness > 1.75 ? 26 : sharpness > 1.5 ? 36 : 48);

/** Looks at one measurement and answers how sharp to draw from now on. `sparing`: nothing is left to give up but the shadows. */
export function judge(j: Judgement, sharpness: number, ms: number, touch: boolean, top = most(touch)): { sharpness: number; sparing?: boolean } {
  if (j.tried) {
    const { tried } = j;
    j.tried = null;
    // Fewer pixels and yet no faster: it is not the drawing that takes the time. Take the sharpness back and leave it.
    if (ms > tried.ms * 0.88) {
      j.pace = Math.max(j.pace, tried.ms, ms);
      j.cap = Infinity;
      return { sharpness: tried.sharpness };
    }
  }
  const slow = Math.max(patience(sharpness, touch), j.pace * 1.25);
  j.smooth = ms < Math.max(18, j.pace * 1.04) ? j.smooth + 1 : 0;
  j.rough = ms > slow ? j.rough + 1 : 0;
  if (j.rough >= 2) {
    j.rough = 0;
    const lower = STEPS.filter((x) => x < sharpness - 0.01).pop();
    if (lower === undefined) return { sharpness, sparing: true };
    j.cap = lower;
    j.tried = { sharpness, ms };
    return { sharpness: lower };
  }
  if (j.smooth >= 4) {
    j.smooth = 0;
    const higher = STEPS.find((x) => x > sharpness + 0.01 && x <= Math.min(top, j.cap) + 0.001);
    if (higher !== undefined) return { sharpness: higher };
  }
  return { sharpness };
}

// ── Remembered from one visit to the next ──────────────────────────────
const KEY = 'dice-dominion.sharpness';
export function keepSharpness(sharpness: number) {
  try {
    localStorage.setItem(KEY, String(sharpness));
  } catch {
    // Then it is found out again next time.
  }
}
/** Where a device begins: where it ended up last time, but never so low that one bad day would stay. */
export const FIRST_SHARPNESS = (() => {
  let kept = NaN;
  try {
    kept = Number(localStorage.getItem(KEY) ?? NaN);
  } catch {
    // No storage.
  }
  const low = COARSE_POINTER ? 1.5 : 1;
  const usual = COARSE_POINTER ? 2 : 1.75;
  return Math.min(most(COARSE_POINTER), Number.isFinite(kept) ? Math.max(low, kept) : usual);
})();
