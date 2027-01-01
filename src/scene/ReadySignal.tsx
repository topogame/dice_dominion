import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';

/**
 * Reports once the scene is really on screen. The GPU compiles shaders in the
 * background for several seconds after the first draw calls, and until a
 * program is linked its objects are simply missing, so counting frames is not enough.
 */
export function ReadySignal({ onReady }: { onReady: () => void }) {
  const frames = useRef(0);
  const settled = useRef(0);
  const done = useRef(false);

  useFrame(({ gl }) => {
    if (done.current) return;
    frames.current++;
    // `isReady` exists on three's program wrapper but is missing from its type definitions.
    const programs = (gl.info.programs ?? []) as unknown as { isReady(): boolean }[];
    const compiled = frames.current > 3 && programs.length > 0 && programs.every((p) => p.isReady());
    settled.current = compiled ? settled.current + 1 : 0;
    // A few steady frames after the last program links, or a generous timeout.
    if (settled.current >= 4 || frames.current > 900) {
      done.current = true;
      onReady();
    }
  });
  return null;
}
