/**
 * The rooms in which a match over the internet is played.
 *
 * The server does not know the rules. Every device plays the whole match
 * itself; the server puts the moves in one order, adds to each a number nobody
 * could have known before (the dice are thrown with it), and hands them out. A
 * move that is not allowed is passed over by every device alike. Nothing is
 * written down. The name and banner somebody may have chosen are shown to the
 * others in the room and forgotten with it.
 *
 * No sockets in here: whoever connects is two functions, `send` and `close`,
 * so a whole room can be tried in a test.
 */
import { randomBytes, randomInt } from 'node:crypto';

const SEATS = ['player1', 'player2', 'player3', 'player4'];
const ACROSS = { player1: 'player4', player4: 'player1', player2: 'player3', player3: 'player2' };
const LANDS = ['vale', 'frost', 'ash', 'steppe'];
const LEVELS = ['easy', 'normal', 'hard'];
const KINDS = ['rider', 'archer', 'guard', 'siege'];

const SECOND = 1000;
/** How long a person may think about one decision, and how long after having let the time run out once. */
const THINK = 60 * SECOND;
const THINK_IDLE = 20 * SECOND;
/** How long the others wait for somebody whose connection is gone. */
const COME_BACK = 15 * SECOND;
/** The match begins without a device that takes longer than this to open the land. */
const GATHER = 30 * SECOND;
/** Whoever opens a room leaves the game for a while to send the code to a friend. Another becomes the host only after this long. */
const HOST_AWAY = 60 * SECOND;
const SEAT_AWAY = 10 * 60 * SECOND;
const EMPTY_LOBBY = 30 * 60 * SECOND;
const EMPTY_MATCH = 60 * 60 * SECOND;
const MOST_MOVES = 6000;

const whole = (v, least, most) => Number.isInteger(v) && v >= least && v <= most;
/** A move as it may come from a device; anything else is none. */
function moveOf(m) {
  if (!Array.isArray(m)) return null;
  const [what, ...rest] = m;
  const tile = (x, y) => whole(x, 0, 40) && whole(y, 0, 40);
  const fine =
    (['roll', 'again', 'back', 'stop'].includes(what) && !rest.length) ||
    (what === 'choose' && rest.length === 1 && ['A', 'B', 'C'].includes(rest[0])) ||
    (what === 'put' && rest.length === 3 && tile(rest[0], rest[1]) && KINDS.includes(rest[2])) ||
    (what === 'hit' && rest.length === 4 && tile(rest[0], rest[1]) && tile(rest[2], rest[3]));
  return fine ? m : null;
}

/** What somebody calls themselves, and the six numbers of the banner they have made; anything else is left out. */
function personOf(who) {
  const name = typeof who?.name === 'string' ? [...who.name.slice(0, 80).normalize('NFC').replace(/[^\p{L}\p{N} .'-]/gu, '').replace(/\s+/g, ' ').trim()].slice(0, 14).join('') : '';
  const flag = typeof who?.flag === 'string' && /^\d{1,2}(\.\d{1,2}){5}$/.test(who.flag) ? who.flag : '';
  return name || flag ? { name, flag } : null;
}

/** So many of something per minute. */
function allowance(most) {
  const used = new Map();
  return {
    take(who, now = Date.now()) {
      const since = used.get(who);
      const fresh = !since || now - since.from > 60 * SECOND;
      const entry = fresh ? { from: now, n: 0 } : since;
      used.set(who, entry);
      return ++entry.n <= most;
    },
    forget(now = Date.now()) {
      for (const [who, e] of used) if (now - e.from > 60 * SECOND) used.delete(who);
    },
  };
}

export function createRooms({ mostRooms = 1000, log = () => {} } = {}) {
  const rooms = new Map();
  const opened = allowance(20);
  const missed = allowance(25);

  function newCode() {
    for (;;) {
      const code = String(randomInt(10000, 100000));
      if (!rooms.has(code)) return code;
    }
  }

  const say = (person, message) => person.line?.send(JSON.stringify(message));
  const sayAll = (room, message) => room.people.forEach((p) => say(p, message));
  const seated = (room, seat) => room.people.find((p) => p.seat === seat);

  /** The room as everybody in it sees it. */
  function show(room) {
    for (const p of room.people) {
      say(p, {
        t: 'room',
        code: room.code,
        you: p.seat,
        host: room.host.seat,
        state: room.state,
        g: room.g,
        over: room.over,
        ...room.setup,
        who: Object.fromEntries(room.people.filter((q) => q.who).map((q) => [q.seat, q.who])),
        seats: Object.fromEntries(room.people.map((q) => [q.seat, q.left ? 'left' : q.line ? 'here' : 'away'])),
      });
    }
  }
  const start = (room) => ({ t: 'start', g: room.g, seed: room.seed, people: room.order, ...room.setup, log: room.log });

  function drop(room) {
    clearTimeout(room.timer);
    clearTimeout(room.gather);
    for (const p of room.people) p.line?.close();
    rooms.delete(room.code);
  }

  /** Puts a move in its place, with the server's share in the dice, and tells everybody. */
  function append(room, seat, move) {
    if (room.log.length >= MOST_MOVES) return;
    clearTimeout(room.timer);
    room.timer = null;
    room.asked = null;
    const entry = { s: seat, m: move, r: randomInt(2 ** 32) };
    room.log.push(entry);
    sayAll(room, { t: 'move', g: room.g, n: room.log.length - 1, e: entry });
  }

  /** Once every device stands ready in the right land, the match begins. */
  function gather(room, late = false) {
    if (room.state !== 'play' || room.log.length) return;
    if (!late && room.people.some((p) => p.line && !p.left && !p.ready)) return;
    clearTimeout(room.gather);
    append(room, '', ['go']);
  }

  /** From now on the one whose decision it is has `ms`; then the computer finishes the turn. */
  function allow(room, person, ms, shown) {
    clearTimeout(room.timer);
    const at = room.log.length;
    room.asked = person;
    room.timer = setTimeout(() => {
      if (room.state !== 'play' || room.log.length !== at) return;
      if (person.line && !person.left) person.idle = true;
      append(room, person.seat, ['auto']);
    }, ms);
    sayAll(room, { t: 'clock', g: room.g, s: person.seat, ms: shown ? ms : 0 });
  }
  const patience = (person) => (person.left ? 400 : Math.max(400, COME_BACK - (Date.now() - person.awayAt)));

  function awaited(room, teller, { n, s, h }) {
    // The same board on every device at the same place in the order, or something has gone wrong.
    const known = room.sums.get(n);
    if (known === undefined) room.sums.set(n, h);
    else if (known !== h) {
      log('boards differ', room.g, n);
      room.sums.clear();
      if (++room.odd > 2) {
        room.over = true;
        clearTimeout(room.timer);
        sayAll(room, { t: 'no', why: 'odd' });
        show(room);
      } else sayAll(room, start(room));
      return;
    }
    if (n !== room.log.length) return;
    const person = seated(room, s);
    if (!person) return;
    if (!person.line || person.left) {
      if (room.asked !== person) allow(room, person, patience(person), false);
    } else if (teller === person) {
      // A connection that breaks and comes back does not win time.
      if (room.seen?.at !== n) room.seen = { at: n, since: Date.now() };
      allow(room, person, Math.max(8 * SECOND, (person.idle ? THINK_IDLE : THINK) - (Date.now() - room.seen.since)), true);
    }
    // Somebody else's device is ahead: the time begins when the one who has to decide sees it, but not never.
    else if (room.asked !== person) allow(room, person, THINK + GATHER, false);
  }

  function begin(room) {
    room.people = room.people.filter((p) => !p.left);
    room.state = 'play';
    room.over = false;
    room.g++;
    room.seed = randomInt(2 ** 31);
    room.log = [];
    room.sums = new Map();
    room.odd = 0;
    room.asked = room.seen = null;
    // Chance says who begins; the others follow round the board.
    const taken = SEATS.filter((s) => seated(room, s));
    const first = randomInt(taken.length);
    room.order = [...taken.slice(first), ...taken.slice(0, first)];
    for (const p of room.people) {
      p.ready = p.idle = false;
      say(p, start(room));
    }
    show(room);
    clearTimeout(room.gather);
    room.gather = setTimeout(() => gather(room, true), GATHER);
  }

  function setupOf(s, before) {
    return {
      map: LANDS.includes(s?.map) ? s.map : before.map,
      level: s && 'level' in s && (s.level === null || LEVELS.includes(s.level)) ? s.level : before.level,
      raid: typeof s?.raid === 'boolean' ? s.raid : before.raid,
    };
  }

  /** Somebody goes for good: a seat in the lobby is free again, one in a match is the computer's. */
  function leave(room, person) {
    const line = person.line;
    person.line = null;
    person.left = true;
    person.awayAt = 0;
    line?.close();
    if (room.state === 'lobby') room.people = room.people.filter((p) => p !== person);
    after(room, person);
  }
  function after(room, person) {
    if (!room.people.some((p) => !p.left)) {
      drop(room);
      return;
    }
    if (room.host === person && person.left) room.host = room.people.find((p) => p.line && !p.left) ?? room.people.find((p) => !p.left);
    if (!room.people.some((p) => p.line)) room.emptyAt = Date.now();
    if (room.state === 'play' && !room.over) {
      gather(room);
      if (room.asked === person) allow(room, person, patience(person), false);
    }
    show(room);
  }

  /** A device has connected. `who` is only there to keep one address from trying every code. */
  function connect(line, who) {
    let room = null;
    let person = null;
    const no = (why) => line.send(JSON.stringify({ t: 'no', why }));
    const enter = (r, p) => {
      room = r;
      person = p;
      // The same seat from another tab or after a broken connection: the newer one counts.
      if (p.line && p.line !== line) p.line.close(4001);
      p.line = line;
      line.send(JSON.stringify({ t: 'key', code: r.code, key: p.key }));
    };
    const join = (r, seat, who) => {
      const p = { seat, who: personOf(who), key: randomBytes(12).toString('hex'), line: null, left: false, awayAt: 0, ready: false, idle: false };
      r.people.push(p);
      enter(r, p);
      return p;
    };

    const hear = {
      create(m) {
        if (room || !whole(m.rules, 1, 1e6)) return;
        if (rooms.size >= mostRooms || !opened.take(who)) return no('busy');
        const r = { code: newCode(), rules: m.rules, state: 'lobby', over: false, setup: setupOf(m, { map: 'vale', level: 'normal', raid: false }), people: [], host: null, g: 0, log: [], sums: new Map(), odd: 0, asked: null, seen: null, timer: null, gather: null, emptyAt: 0 };
        rooms.set(r.code, r);
        r.host = join(r, SEATS.includes(m.seat) ? m.seat : 'player1', m.who);
        show(r);
      },
      join(m) {
        if (room) return;
        const r = rooms.get(String(m.code));
        if (!r) return no(missed.take(who) ? 'code' : 'busy');
        if (!missed.take(`ok ${who}`)) return no('busy');
        if (r.rules !== m.rules) return no(m.rules < r.rules ? 'old' : 'new');
        if (r.state !== 'lobby') return no('playing');
        const free = SEATS.filter((s) => !seated(r, s));
        if (!free.length) return no('full');
        join(r, free.includes(ACROSS[r.host.seat]) ? ACROSS[r.host.seat] : free[0], m.who);
        show(r);
      },
      /** The same person again, after a broken connection or a page opened anew. */
      back(m) {
        if (room) return;
        const r = rooms.get(String(m.code));
        const p = r?.people.find((q) => q.key === m.key && !q.left);
        if (!p) return no(missed.take(who) ? 'gone' : 'busy');
        if (r.rules !== m.rules) return no(m.rules < r.rules ? 'old' : 'new');
        enter(r, p);
        show(r);
        if (r.state !== 'play') return;
        if (m.g === r.g && whole(m.n, 0, r.log.length)) line.send(JSON.stringify({ t: 'more', g: r.g, n: m.n, log: r.log.slice(m.n) }));
        else line.send(JSON.stringify(start(r)));
      },
      leave() {
        if (room) leave(room, person);
      },
      who(m) {
        if (!room) return;
        person.who = personOf(m.who);
        show(room);
      },
      sit(m) {
        if (room?.state !== 'lobby' || !SEATS.includes(m.seat) || seated(room, m.seat)) return;
        person.seat = m.seat;
        show(room);
      },
      set(m) {
        if (room?.state !== 'lobby' || room.host !== person) return;
        room.setup = setupOf(m, room.setup);
        show(room);
      },
      begin() {
        if (room?.state === 'lobby' && room.host === person && room.people.length > 1) begin(room);
      },
      /** This device stands ready in the right land. */
      ready(m) {
        if (room?.state !== 'play' || m.g !== room.g) return;
        person.ready = true;
        gather(room);
      },
      move(m) {
        if (room?.state !== 'play' || room.over || m.g !== room.g || !room.log.length || !whole(m.n, 1, room.log.length)) return;
        const move = moveOf(m.m);
        // Decided on a board that has changed since, other than by the same hand: too late.
        if (!move || room.log.slice(m.n).some((e) => e.s !== person.seat || e.m[0] === 'auto')) return;
        person.idle = false;
        append(room, person.seat, move);
      },
      /** A device has done every move up to `n` and waits for the decision of `s`; `h` is the sum of its board. */
      wait(m) {
        if (room?.state !== 'play' || room.over || m.g !== room.g || !whole(m.n, 1, room.log.length) || !whole(m.h, 0, 2 ** 32)) return;
        awaited(room, person, m);
      },
      over(m) {
        if (room?.state !== 'play' || m.g !== room.g || room.over) return;
        room.over = true;
        clearTimeout(room.timer);
        show(room);
      },
      /** After a match: back to the room, to play another. */
      lobby() {
        if (room?.state !== 'play' || !room.over) return;
        room.state = 'lobby';
        room.people = room.people.filter((p) => !p.left);
        show(room);
      },
    };

    return {
      hear(text) {
        let m;
        try {
          m = JSON.parse(text);
        } catch {
          return;
        }
        if (m && typeof m === 'object' && typeof m.t === 'string' && Object.hasOwn(hear, m.t)) hear[m.t](m);
      },
      gone() {
        if (!person || person.line !== line) return;
        person.line = null;
        person.awayAt = Date.now();
        person.ready = false;
        after(room, person);
      },
    };
  }

  return {
    connect,
    /** Forgets the rooms nobody came back to. */
    tidy(now = Date.now()) {
      opened.forget(now);
      missed.forget(now);
      for (const room of [...rooms.values()]) {
        const here = room.people.filter((p) => p.line);
        if (!here.length) {
          if (now - room.emptyAt > (room.state === 'lobby' ? EMPTY_LOBBY : EMPTY_MATCH)) drop(room);
        } else if (room.state === 'lobby') {
          const stays = room.people.filter((p) => p.line || now - p.awayAt < SEAT_AWAY);
          const host = room.host.line || (now - room.host.awayAt < HOST_AWAY && stays.includes(room.host)) ? room.host : here[0];
          if (stays.length === room.people.length && host === room.host) continue;
          room.people = stays;
          room.host = host;
          show(room);
        }
      }
    },
    count: () => ({ rooms: rooms.size, people: [...rooms.values()].reduce((n, r) => n + r.people.filter((p) => p.line).length, 0) }),
  };
}
