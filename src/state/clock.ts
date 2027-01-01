/**
 * The match's own timers. They stop while the game is paused, and a new
 * match drops whatever the old one still had under way.
 */
interface Entry {
  run: () => void;
  left: number;
  due: number;
  handle: ReturnType<typeof setTimeout> | undefined;
}

const waiting = new Set<Entry>();
let paused = false;
/** The time in a rush, when minutes go by at once. */
let rushed: number | null = null;

function arm(entry: Entry) {
  entry.due = Date.now() + entry.left;
  entry.handle = setTimeout(() => {
    waiting.delete(entry);
    entry.run();
  }, entry.left);
}

export const clock = {
  after(ms: number, run: () => void) {
    const entry: Entry = { run, left: ms, due: (rushed ?? 0) + ms, handle: undefined };
    waiting.add(entry);
    if (!paused) arm(entry);
  },
  pause() {
    if (paused) return;
    paused = true;
    for (const e of waiting) {
      clearTimeout(e.handle);
      e.left = Math.max(0, e.due - Date.now());
    }
  },
  resume() {
    if (!paused) return;
    paused = false;
    for (const e of waiting) arm(e);
  },
  /** What is already waiting comes sooner: a fraction of the time it had left. */
  hasten(share: number) {
    for (const e of waiting) {
      if (!paused) {
        clearTimeout(e.handle);
        e.left = Math.max(0, e.due - Date.now());
      }
      e.left *= share;
      if (!paused) arm(e);
    }
  },
  /** Everything that is waiting happens now, in the order it would have, and what follows from it too, until `done` says it is enough. */
  rush(done: () => boolean) {
    if (rushed !== null) return;
    const was = paused;
    clock.pause();
    rushed = 0;
    for (const e of waiting) e.due = e.left;
    try {
      while (!done()) {
        let next: Entry | undefined;
        for (const e of waiting) if (!next || e.due < next.due) next = e;
        if (!next) break;
        waiting.delete(next);
        rushed = next.due;
        next.run();
      }
    } finally {
      for (const e of waiting) e.left = Math.max(0, e.due - rushed);
      rushed = null;
      if (!was) clock.resume();
    }
  },
  clear() {
    for (const e of waiting) clearTimeout(e.handle);
    waiting.clear();
  },
};
