import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { COARSE_POINTER } from '../scene/view';
import { judge, keepSharpness, newJudgement } from './sharpness';

/** Frames in one measurement. */
const WINDOW = 80;

/** Finds the sharpest picture the device can draw without stuttering; see `judge`. */
export function Quality({ sharpness, onChange }: { sharpness: number; onChange: (sharpness: number) => void }) {
  const gl = useThree((s) => s.gl);
  const m = useRef({ frames: 0, time: 0, skip: 60, judgement: newJudgement() });
  // Somebody else decides from now on: the shadows move with everything again.
  useEffect(() => () => void (gl.shadowMap.autoUpdate = true), [gl]);
  useFrame((_, delta) => {
    const s = m.current;
    // The slowest devices renew the shadows less often.
    if (!gl.shadowMap.autoUpdate) gl.shadowMap.needsUpdate = s.frames % 3 === 0;
    // Not while starting, nor when the page was away.
    if (s.skip > 0 || delta > 0.4) {
      s.skip = Math.max(0, s.skip - 1);
      return;
    }
    s.time += delta;
    if (++s.frames < WINDOW) return;
    const ms = (s.time / s.frames) * 1000;
    s.frames = s.time = 0;
    const verdict = judge(s.judgement, sharpness, ms, COARSE_POINTER);
    if (verdict.sparing) gl.shadowMap.autoUpdate = false;
    if (verdict.sharpness === sharpness) return;
    s.skip = 30;
    keepSharpness(verdict.sharpness);
    onChange(verdict.sharpness);
  });
  return null;
}
