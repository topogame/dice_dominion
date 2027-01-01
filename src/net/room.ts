/**
 * A match over the internet, seen from this device: the way to the server, the
 * room, and the moves coming back from it.
 *
 * Every device plays the whole match itself. Whatever a person decides goes to
 * the server, which puts all moves in one order and adds its share of the
 * dice; here they are made one by one whenever the match has come to where a
 * decision is needed. A device that was away makes the moves it missed at once.
 */
import { create } from 'zustand';
import type { Level } from '../core/HexAi';
import { MAP, type MapId } from '../core/maps';
import { travel } from '../hex/journey';
import { clock } from '../state/clock';
import { useSettings } from '../settings';
import { currentPlayer, fx, useGame, type Entry, type Move, type Wire } from '../state/game';
import { ownPerson, usePeople, type Person } from '../state/people';

/**
 * Two devices can only play together if they make the same of every move. Goes
 * up with every change to the rules, the lands, the order of events or the way
 * the computer thinks; room.test.ts notices when it has been forgotten.
 */
export const RULES = 1;

/** Where the rooms are. */
const SERVER = 'wss://rooms-production-9fd827d6.up.railway.app';
const address = () => (import.meta.env.DEV && typeof location !== 'undefined' ? (new URLSearchParams(location.search).get('server') ?? `ws://${location.hostname}:8787`) : SERVER);

export type Seat = 'here' | 'away' | 'left';
export interface RoomSetup {
  map: MapId;
  /** How the computer plays the seats nobody took; null leaves them out. */
  level: Level | null;
  raid: boolean;
}
export interface Room extends RoomSetup {
  code: string;
  you: string;
  host: string;
  state: 'lobby' | 'play';
  /** The number of the match in this room, and whether it is over. */
  g: number;
  over: boolean;
  seats: Record<string, Seat>;
  /** What the people call themselves, and their banners; missing for those who have not said. */
  who?: Record<string, Person>;
}
/** What can go wrong, as the server calls it, and three things noticed here. */
export type Trouble = 'code' | 'full' | 'playing' | 'old' | 'new' | 'gone' | 'busy' | 'odd' | 'elsewhere' | 'offline';

interface Online {
  link: 'off' | 'opening' | 'open' | 'lost';
  room: Room | null;
  /** The number of the match on this screen; 0 while there is none. */
  match: number;
  trouble: Trouble | null;
  /** Whose decision the others wait for, and until when. */
  limit: { seat: string; until: number } | null;
}
export const useRoom = create<Online>(() => ({ link: 'off', room: null, match: 0, trouble: null, limit: null }));

// ── The seat, kept for a page opened again ─────────────────────────────
const KEY = 'dice-dominion.room';
const KEPT_FOR = 60 * 60 * 1000;
interface Ticket {
  code: string;
  key: string;
  at: number;
}
let ticket: Ticket | null = null;
const shelves = () => (typeof sessionStorage === 'undefined' ? [localStorage] : [sessionStorage, localStorage]);
function keep(t: Ticket | null) {
  ticket = t;
  // Another tab may have a seat of its own: what this tab keeps comes first.
  for (const shelf of shelves()) {
    try {
      // Not removed: the phone's shell would put an older copy back in its place.
      shelf.setItem(KEY, JSON.stringify(t));
    } catch {
      // Then the seat lasts until the page is closed.
    }
  }
}
/** The room this device was last in, if it may still be there. */
export function keptRoom(): Ticket | null {
  if (ticket) return ticket;
  for (const shelf of shelves()) {
    try {
      const t = JSON.parse(shelf.getItem(KEY) ?? 'null') as Ticket | null;
      if (t && Date.now() - t.at < KEPT_FOR) return t;
    } catch {
      // Nothing of use there.
    }
  }
  return null;
}

// ── The match ──────────────────────────────────────────────────────────
/** Moves that have arrived and not been made yet; how many were made, and how many arrived. */
let queue: Entry[] = [];
let done = 0;
let arrived = 0;
/** The last place in the order at which this device said it was waiting. */
let told = -1;
/** When a decision went out that has not come back. */
let flying = 0;
const game = () => useGame.getState();

const wire: Wire = {
  send(move: Move) {
    // One at a time, lest a second press be taken for the next decision. Squads are set down as fast as one likes.
    if (useRoom.getState().link !== 'open' || (move[0] !== 'put' && Date.now() - flying < 2500)) return;
    flying = Date.now();
    tell({ t: 'move', g: useRoom.getState().match, n: done, m: move });
  },
  behind: () => queue.length,
};

/** A sum of everything that matters on the board, the same on every device at the same place in the order. */
function sum(): number {
  const { grid, gs, placementsLeft } = game();
  let h = 2166136261;
  const add = (text: string) => {
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  };
  for (const row of grid) for (const c of row) add(`${c.type}${c.ownerId ?? ''}${c.kind ?? ''}|`);
  for (const p of Object.values(gs.players)) add(`${p.id}${p.castleHP}${p.unitCount}${p.isAlive}${p.conquests}${p.activeBonuses.length}|`);
  add(`${gs.seed} ${gs.currentTurn} ${gs.currentPlayerIndex} ${placementsLeft}`);
  return h >>> 0;
}

/** Makes the moves that are here, as far as the match has got. */
function settle() {
  while (queue.length && game().asked) {
    const entry = queue.shift()!;
    done++;
    if (entry.s === useRoom.getState().room?.you) flying = 0;
    game().take(entry);
  }
  const { asked, gs } = game();
  if (queue.length || !asked || asked === 'begin' || told === done || line?.readyState !== 1) return;
  told = done;
  tell({ t: 'wait', g: useRoom.getState().match, n: done, s: currentPlayer(gs).id, h: sum() });
}

/** Lives through what was missed, all at once, up to the next decision somebody has to make. */
function catchUp() {
  fx.hush = true;
  try {
    clock.rush(() => {
      settle();
      return !queue.length && !!game().asked;
    });
  } finally {
    fx.hush = false;
  }
  useGame.setState({ banner: null, version: game().version + 1 });
}

useGame.subscribe((s, before) => {
  const { match } = useRoom.getState();
  if (!match) return;
  if (s.asked && s.asked !== before.asked) queueMicrotask(settle);
  if (s.phase === 'over' && before.phase !== 'over') {
    useRoom.setState({ limit: null });
    tell({ t: 'over', g: match });
  }
});

interface Start extends RoomSetup {
  g: number;
  seed: number;
  people: string[];
  log: Entry[];
}
function begin(m: Start) {
  // The scene is built for one land: elsewhere the page opens again, and comes back here.
  if (travel({ map: m.map, online: true })) return;
  const { room } = useRoom.getState();
  if (!room) return;
  queue = [...m.log];
  arrived = queue.length;
  done = 0;
  told = -1;
  flying = 0;
  useRoom.setState({ match: m.g, limit: null, trouble: null });
  game().share({ level: m.level ?? 'normal', people: m.people, rivals: m.level ? undefined : [], raid: m.raid, seed: m.seed, quest: null }, room.you, wire);
  tell({ t: 'ready', g: m.g });
  if (queue.length > 1) catchUp();
  else settle();
}

// ── The way to the server ──────────────────────────────────────────────
let line: WebSocket | null = null;
let retry: ReturnType<typeof setTimeout> | undefined;
let silence: ReturnType<typeof setTimeout> | undefined;
let tries = 0;

function tell(message: object) {
  if (line?.readyState === 1) line.send(JSON.stringify(message));
}

/** Opens a connection whose first words are `hello`. */
function open(hello: object) {
  hangUp();
  let it: WebSocket;
  try {
    it = new WebSocket(address());
  } catch {
    lost(0);
    return;
  }
  line = it;
  listen(9000);
  it.onopen = () => it.send(JSON.stringify(hello));
  it.onmessage = (e) => {
    if (line !== it) return;
    listen(40000);
    hear(JSON.parse(String(e.data)));
  };
  it.onclose = (e) => {
    if (line !== it) return;
    line = null;
    lost(e.code);
  };
}
/** The server speaks every few seconds. Without a word for so long, the connection is dead. */
function listen(ms: number) {
  clearTimeout(silence);
  silence = setTimeout(() => {
    if (!line) return;
    hangUp();
    lost(0);
  }, ms);
}
function hangUp() {
  clearTimeout(retry);
  clearTimeout(silence);
  const it = line;
  line = null;
  it?.close();
}
function lost(code: number) {
  clearTimeout(silence);
  if (code === 4001) {
    // Opened in another tab: that one has the seat now.
    forget('elsewhere', false);
    return;
  }
  if (!ticket) {
    forget('offline');
    return;
  }
  useRoom.setState({ link: 'lost', limit: null });
  clearTimeout(retry);
  retry = setTimeout(back, [300, 1000, 2000, 3500][tries++] ?? 5000);
}
/** The same seat again; the server sends what was missed. */
function back() {
  if (!ticket) return;
  told = -1;
  flying = 0;
  open({ t: 'back', rules: RULES, code: ticket.code, key: ticket.key, g: useRoom.getState().match, n: arrived });
}
function forget(trouble: Trouble | null, seat = true) {
  hangUp();
  if (seat) keep(null);
  ticket = null;
  if (useRoom.getState().match) game().unshare();
  useRoom.setState({ link: 'off', room: null, match: 0, limit: null, trouble });
}

type Word =
  | { t: 'key'; code: string; key: string }
  | ({ t: 'room' } & Room)
  | ({ t: 'start' } & Start)
  | { t: 'more'; g: number; n: number; log: Entry[] }
  | { t: 'move'; g: number; n: number; e: Entry }
  | { t: 'clock'; g: number; s: string; ms: number }
  | { t: 'no'; why: Trouble }
  | { t: 'tick' };

function hear(m: Word) {
  const { match } = useRoom.getState();
  switch (m.t) {
    case 'key':
      tries = 0;
      keep({ code: m.code, key: m.key, at: Date.now() });
      return;
    case 'room': {
      const { t: _, ...room } = m;
      usePeople.setState(room.who ?? {}, true);
      useRoom.setState({ room, link: 'open', trouble: null });
      return;
    }
    case 'start':
      begin(m);
      return;
    case 'more':
      if (m.g !== match) return;
      queue.push(...m.log.slice(arrived - m.n));
      arrived = m.n + m.log.length;
      if (queue.length > 2) catchUp();
      else settle();
      return;
    case 'move':
      if (m.g !== match || m.n < arrived) return;
      // One is missing: ask for all since then.
      if (m.n > arrived) {
        back();
        return;
      }
      queue.push(m.e);
      arrived++;
      useRoom.setState({ limit: null });
      if (queue.length > 14 && !hidden()) catchUp();
      else settle();
      return;
    case 'clock':
      if (m.g === match) useRoom.setState({ limit: m.ms ? { seat: m.s, until: Date.now() + m.ms } : null });
      return;
    case 'no':
      if (m.why === 'odd') useRoom.setState({ trouble: 'odd' });
      else if (m.why === 'busy' && ticket) {
        hangUp();
        lost(0);
      } else forget(m.why);
  }
}

// A phone that comes back from elsewhere often has a connection that only looks alive, and a match that stood still.
const hidden = () => typeof document !== 'undefined' && document.hidden;
let hiddenAt = 0;
if (typeof document !== 'undefined' && document.addEventListener) {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      hiddenAt = Date.now();
      return;
    }
    if (!ticket || useRoom.getState().link === 'off' || Date.now() - hiddenAt < 4000) return;
    tries = 0;
    back();
    if (useRoom.getState().match) catchUp();
  });
  window.addEventListener('online', () => {
    if (useRoom.getState().link === 'lost') back();
  });
}

/** The code in the address of a link somebody sent. It counts once, not each time the page is opened anew. */
export const invited = (() => {
  if (typeof location === 'undefined') return null;
  const here = new URL(location.href);
  const code = here.searchParams.get('oda');
  if (!code) return null;
  here.searchParams.delete('oda');
  history.replaceState(null, '', here);
  return /^\d{5}$/.test(code) ? code : null;
})();

let followed = false;

// A new name or banner goes to the others at once.
useSettings.subscribe((s, before) => {
  if (s.name !== before.name || s.flag !== before.flag) tell({ t: 'who', who: ownPerson() });
});

// ── What the pages of the menu can do ──────────────────────────────────
export const room = {
  create(setup: RoomSetup, seat: string) {
    keep(null);
    useRoom.setState({ link: 'opening', trouble: null });
    open({ t: 'create', rules: RULES, seat, ...setup, who: ownPerson() });
  },
  join(code: string) {
    keep(null);
    useRoom.setState({ link: 'opening', trouble: null });
    open({ t: 'join', rules: RULES, code, who: ownPerson() });
  },
  /** Back to the room this device was in. */
  resume() {
    ticket = keptRoom();
    if (!ticket) {
      useRoom.setState({ trouble: 'gone' });
      return;
    }
    tries = 0;
    useRoom.setState({ link: 'opening', trouble: null });
    back();
  },
  /** Into the room of the link the page was opened with; once. */
  follow() {
    if (!invited || followed) return;
    followed = true;
    room.join(invited);
  },
  sit: (seat: string) => tell({ t: 'sit', seat }),
  set: (patch: Partial<RoomSetup>) => tell({ t: 'set', ...patch }),
  begin: () => tell({ t: 'begin' }),
  /** From a finished match back to the room. */
  lobby() {
    game().unshare();
    useRoom.setState({ match: 0, limit: null, trouble: null });
    tell({ t: 'lobby' });
  },
  leave() {
    tell({ t: 'leave' });
    forget(null);
  },
  hush: () => useRoom.setState({ trouble: null }),
};
