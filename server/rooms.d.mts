/** For the tests, which are written in TypeScript. */
export interface Line {
  send(text: string): void;
  close(code?: number): void;
}
export function createRooms(options?: { mostRooms?: number; log?: (...words: unknown[]) => void }): {
  connect(line: Line, who: string): { hear(text: string): void; gone(): void };
  tidy(now?: number): void;
  count(): { rooms: number; people: number };
};
