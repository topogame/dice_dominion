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

function arm(entry: Entry) {
  entry.due = Date.now() + entry.left;
  entry.handle = setTimeout(() => {
    waiting.delete(entry);
    entry.run();
  }, entry.left);
}

export const clock = {
  after(ms: number, run: () => void) {
    const entry: Entry = { run, left: ms, due: 0, handle: undefined };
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
  clear() {
    for (const e of waiting) clearTimeout(e.handle);
    waiting.clear();
  },
};
