import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRooms } from '../../server/rooms.mjs';
import { choosePlacement, chooseStrike, chooseTurn, worthStriking } from '../core/HexAi';
import type * as Net from './room';
import type * as Game from '../state/game';
import type * as Settings from '../settings';

/**
 * Whole matches over a pretended internet: the real rooms of the server, and
 * for every device a copy of the game of its own, all on one fast clock.
 */
let rooms: ReturnType<typeof createRooms>;
/** Everything one device sent, and how to cut its line. */
let wires: { sent: string[]; cut: () => void }[] = [];
let slow = () => 30;

class FakeSocket {
  readyState = 0;
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  onclose?: (e: { code: number }) => void;
  private person?: ReturnType<ReturnType<typeof createRooms>['connect']>;
  private sent: string[] = [];
  /** Nothing overtakes anything else. */
  private up = 0;
  private down = 0;
  constructor() {
    const end = (code: number) => {
      if (this.readyState === 3) return;
      this.readyState = 3;
      this.person?.gone();
      setTimeout(() => this.onclose?.({ code }), slow());
    };
    const record = { sent: this.sent, cut: () => end(1006) };
    wires.push(record);
    setTimeout(() => {
      if (offline) return end(1006);
      if (this.readyState) return;
      this.readyState = 1;
      this.person = rooms.connect(
        {
          send: (text) => {
            this.down = Math.max(this.down, Date.now() + slow());
            setTimeout(() => this.readyState === 1 && this.onmessage?.({ data: text }), this.down - Date.now());
          },
          close: (code = 1000) => setTimeout(() => end(code), slow()),
        },
        'test',
      );
      this.onopen?.();
      const tick = () => {
        if (this.readyState !== 1) return;
        this.onmessage?.({ data: '{"t":"tick"}' });
        setTimeout(tick, 15000);
      };
      setTimeout(tick, 15000);
    }, slow());
  }
  send(text: string) {
    // A page that was closed does not come back by itself; the one opened anew knows of no match yet.
    if (closed && /"t":"back".*"g":[1-9]/.test(text)) return;
    this.sent.push(text);
    this.up = Math.max(this.up, Date.now() + slow());
    setTimeout(() => this.person!.hear(text), this.up - Date.now());
  }
  close() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    // What was said before is still heard.
    setTimeout(() => this.person?.gone(), Math.max(0, this.up - Date.now()) + 1);
  }
}
let offline = false;
let closed = false;
/** What the server had to complain about. */
let trouble: unknown[][] = [];
const shelf = new Map<string, string>();

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', { location: { search: '' } });
  vi.stubGlobal('localStorage', { getItem: (k: string) => shelf.get(k) ?? null, setItem: (k: string, v: string) => void shelf.set(k, v), removeItem: (k: string) => void shelf.delete(k) });
  vi.stubGlobal('WebSocket', FakeSocket);
  trouble = [];
  rooms = createRooms({ log: (...words) => void trouble.push(words) });
  wires = [];
  slow = () => 20 + Math.random() * 90;
  offline = closed = false;
  shelf.clear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

interface Device {
  net: typeof Net;
  game: typeof Game;
  choose: typeof Settings.choose;
  /** Plays for its own seat; switched off, it just watches. */
  plays: boolean;
}
async function device(): Promise<Device> {
  vi.resetModules();
  const game = await import('../state/game');
  const net = await import('./room');
  const { choose } = await import('../settings');
  return { net, game, choose, plays: true };
}
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const roomOf = (d: Device) => d.net.useRoom.getState();
const s = (d: Device) => d.game.useGame.getState();

/** One decision of the person at the device, if its screen asks for one. */
function act(d: Device) {
  const { grid, gs, phase, placementsLeft } = s(d);
  const id = gs.mine!;
  if (!d.plays || !roomOf(d).match) return;
  if (phase === 'ready') s(d).roll();
  else if (phase === 'choosing') s(d).chooseOption(chooseTurn(grid, gs, id, 'normal'));
  else if (phase === 'placing') {
    const p = choosePlacement(grid, gs, id, 'normal', Math.random, placementsLeft)!;
    s(d).pickKind(p.kind);
    s(d).tapCell(p.x, p.y);
  } else if (phase === 'attacking') {
    const a = chooseStrike(grid, gs, id, 'normal')!;
    if (s(d).committed && !worthStriking(a, 'normal')) s(d).stopAttack();
    else {
      if (s(d).selected !== `${a.from.x},${a.from.y}`) s(d).tapCell(a.from.x, a.from.y);
      s(d).tapCell(a.to.x, a.to.y);
    }
  }
}
async function play(devices: Device[], until: () => boolean, most = 40000) {
  for (let i = 0; i < most && !until(); i++) {
    for (const d of devices) if (Math.random() < 0.5) act(d);
    await pass(100);
  }
}
const over = (devices: Device[]) => () => devices.every((d) => s(d).phase === 'over');
/** What has to be the same everywhere. */
function books(d: Device) {
  const { grid, gs } = s(d);
  const players = Object.values(gs.players).map(({ displayName: _, ...p }) => p);
  return JSON.stringify({ grid, players, seed: gs.seed, turn: gs.currentTurn, at: gs.currentPlayerIndex, raid: gs.raid, hazard: gs.hazard, chests: gs.chests });
}
/** Every device waits for the same decision with every move made: then their boards must be alike. */
async function alike(devices: Device[]) {
  for (const d of devices) d.plays = false;
  const still = () => over(devices)() || (devices.every((d) => s(d).asked) && new Set(devices.map((d) => s(d).gs.seed)).size === 1);
  for (let i = 0; i < 600 && !still(); i++) await pass(100);
  expect(trouble).toEqual([]);
  for (const d of devices.slice(1)) expect(JSON.parse(books(d))).toEqual(JSON.parse(books(devices[0])));
  for (const d of devices) d.plays = true;
}
async function table(n: number, setup: Partial<Net.RoomSetup> = {}) {
  const host = await device();
  host.net.room.create({ map: 'vale', level: 'normal', raid: false, ...setup }, 'player2');
  await pass(500);
  const code = roomOf(host).room!.code;
  const all = [host];
  for (let i = 1; i < n; i++) {
    const guest = await device();
    guest.net.room.join(code);
    await pass(500);
    all.push(guest);
  }
  return { all, host, guest: all[1], code };
}

describe('a room', () => {
  it('fills up, lets people change seats, and turns others away', async () => {
    const { all, host, guest, code } = await table(3);
    expect(code).toMatch(/^[1-9]\d{4}$/);
    expect(roomOf(host).room).toMatchObject({ you: 'player2', host: 'player2', state: 'lobby', map: 'vale', seats: { player2: 'here', player3: 'here', player1: 'here' } });
    // The first guest sits across from the host.
    expect(roomOf(guest).room!.you).toBe('player3');
    guest.net.room.sit('player4');
    guest.net.room.sit('player2');
    guest.net.room.set({ map: 'ash' });
    host.net.room.set({ level: null, raid: true });
    await pass(500);
    for (const d of all) expect(roomOf(d).room).toMatchObject({ map: 'vale', level: null, raid: true, seats: { player2: 'here', player4: 'here', player1: 'here' } });
    guest.net.room.begin();
    await pass(500);
    expect(roomOf(host).room!.state).toBe('lobby');

    const fourth = await device();
    fourth.net.room.join(code);
    await pass(500);
    const fifth = await device();
    fifth.net.room.join(code);
    await pass(500);
    expect(roomOf(fifth)).toMatchObject({ link: 'off', room: null, trouble: 'full' });
    fifth.net.room.join('10000' === code ? '10001' : '10000');
    await pass(500);
    expect(roomOf(fifth).trouble).toBe('code');

    // The host goes: the room passes to another, and a seat is free.
    host.net.room.leave();
    await pass(500);
    expect(roomOf(host)).toMatchObject({ link: 'off', room: null, trouble: null });
    expect(roomOf(guest).room!.host).not.toBe('player2');
    expect(Object.keys(roomOf(guest).room!.seats)).toHaveLength(3);
    for (const d of [...all.slice(1), fourth]) d.net.room.leave();
    await pass(500);
    expect(rooms.count()).toEqual({ rooms: 0, people: 0 });
  });

  it('shows everybody the names and banners of the others, and the match is the same for it', async () => {
    const { all, host, guest } = await table(3);
    expect(roomOf(host).room!.who).toEqual({});
    guest.choose({ name: 'Belgütey', flag: '2.8.3.7.9.3' });
    await pass(500);
    for (const d of all) expect(roomOf(d).room!.who).toEqual({ player3: { name: 'Belgütey', flag: '2.8.3.7.9.3' } });
    host.net.room.begin();
    await pass(3000);
    for (const d of all) {
      expect(d.game.nameOf('green')).toBe('Belgütey');
      expect(d.game.personOf('yellow')).toBeNull();
      expect(d.game.nameOf('yellow')).toBe(d.game.kingdomName('yellow'));
    }
    // In the middle of a match as well.
    host.choose({ name: 'Murat' });
    await pass(500);
    for (const d of all) expect(d.game.shortOf('yellow')).toBe('Murat');
    await play(all, over(all), 200);
    await alike(all);
  }, 60000);

  it('lets nobody send anything else for a name or a banner', async () => {
    const heard: { t: string; who?: object }[] = [];
    const person = rooms.connect({ send: (text) => void heard.push(JSON.parse(text)), close: () => {} }, 'x');
    const shown = (who: unknown) => {
      person.hear(JSON.stringify({ t: 'who', who }));
      return heard.filter((m) => m.t === 'room').at(-1)!.who;
    };
    person.hear(JSON.stringify({ t: 'create', rules: 1, seat: 'player1', who: { name: `<img src=x>${'a'.repeat(3000)}`, flag: 'x' } }));
    expect(heard.filter((m) => m.t === 'room').at(-1)!.who).toEqual({ player1: { name: 'img srcxaaaaaa', flag: '' } });
    expect(shown({ name: 5, flag: '1.2.3.4.5.6' })).toEqual({ player1: { name: '', flag: '1.2.3.4.5.6' } });
    for (const none of [null, 7, 'x', {}, { name: ' \u200b\n ', flag: '1.2.3' }, { name: { a: 1 }, flag: ['1.2.3.4.5.6'] }]) expect(shown(none)).toEqual({});
  });

  it('says so when it cannot be reached, or another version is playing', async () => {
    const { code } = await table(1);
    const old = await device();
    const say = (m: object) => new Promise<string>((done) => {
      const person = rooms.connect({ send: done, close: () => {} }, 'x');
      person.hear(JSON.stringify(m));
    });
    expect(JSON.parse(await say({ t: 'join', rules: 0, code }))).toEqual({ t: 'no', why: 'old' });
    expect(JSON.parse(await say({ t: 'join', rules: 99, code }))).toEqual({ t: 'no', why: 'new' });
    offline = true;
    old.net.room.join(code);
    await pass(2000);
    expect(roomOf(old)).toMatchObject({ link: 'off', trouble: 'offline' });
  });
});

describe('a match over the internet', () => {
  it('is the same on every device, to the end', async () => {
    for (const [n, setup] of [[2, { level: 'hard', raid: true }], [3, { level: 'easy' }], [4, {}], [2, { level: null }]] as const) {
      const { all, host } = await table(n, setup);
      host.net.room.begin();
      await pass(3000);
      for (const d of all) expect(s(d).gs.mine).toBe(roomOf(d).room!.you);
      expect(Object.values(s(host).gs.players).filter((p) => p.castleMaxHP > 0 && p.isAlive)).toHaveLength(setup.level === null ? n : 4);
      for (let i = 0; i < 4; i++) {
        await play(all, over(all), 400);
        await alike(all);
      }
      await play(all, over(all));
      expect(over(all)()).toBe(true);
      await alike(all);
      expect(new Set(all.map((d) => `${s(d).winner} ${s(d).how}`)).size).toBe(1);
      // And again, in the same room.
      all[1].net.room.lobby();
      await pass(1000);
      expect(roomOf(host).room!.state).toBe('lobby');
      host.net.room.begin();
      await pass(3000);
      expect(all.map((d) => roomOf(d).match)).toEqual(all.map(() => 2));
      await play(all, over(all), 100);
      await alike(all);
    }
  }, 120000);

  it('goes on after a broken connection and after the page was opened anew', async () => {
    const { all, host, guest } = await table(2, { raid: true });
    // The last to have taken a seat in this pretended browser.
    const guestTicket = shelf.get('dice-dominion.room')!;
    host.net.room.begin();
    await pass(3000);
    for (let i = 0; i < 6; i++) {
      await play(all, over(all), 150);
      wires.at(-1 - (i % 2))!.cut();
      await play(all, over(all), 30);
    }
    await alike(all);
    if (over(all)()) return;

    // The guest's page is closed; while it is away the computer plays for it, without waiting a minute each time.
    const turn = s(host).gs.currentTurn;
    const { code, you } = roomOf(guest).room!;
    shelf.set('dice-dominion.room', guestTicket);
    closed = true;
    const last = wires.filter((w) => w.sent.some((t) => t.includes('"join"') || t.includes(JSON.parse(guestTicket).key))).at(-1)!;
    last.cut();
    await play([host], () => s(host).gs.currentTurn > turn + 1 || over([host])());
    if (over([host])()) return;
    expect(roomOf(host).room!.seats[you]).toBe('away');

    const again = await device();
    again.net.room.resume();
    await pass(1500);
    expect(roomOf(again).room).toMatchObject({ code, you });
    await alike([again, host]);
    await play([again, host], over([again, host]));
    await alike([again, host]);
    expect(s(again).winner).toBe(s(host).winner);
  }, 60000);

  it('does not wait for ever for somebody who is slow, or gone', async () => {
    const { all, host, guest } = await table(2, { level: null });
    host.net.room.begin();
    await pass(3000);
    guest.plays = false;
    const before = Date.now();
    await play(all, () => s(host).gs.currentTurn >= 4);
    // A minute the first time, twenty seconds after that.
    expect(Date.now() - before).toBeGreaterThan(80000);
    expect(Date.now() - before).toBeLessThan(200000);
    guest.net.room.leave();
    await pass(1000);
    expect(roomOf(host).room!.seats[s(host).gs.people!.find((p) => p !== 'player2')!]).toBe('left');
    const left = Date.now();
    const turn = s(host).gs.currentTurn;
    await play([host], () => s(host).gs.currentTurn >= turn + 3 || over([host])());
    expect(Date.now() - left).toBeLessThan(90000);
    expect(s(host).gs.players.player3.unitCount).toBeGreaterThan(0);
  }, 60000);

  it('takes no move that is not allowed', async () => {
    const { all, host, guest } = await table(2, { level: null });
    host.net.room.begin();
    await pass(3000);
    await alike(all);
    for (const d of all) d.plays = false;
    const before = books(host);
    // Straight to the server, past the game on the device.
    const line = { send: () => {}, close: () => {} };
    const cheat = rooms.connect(line, 'x');
    const { code, key } = JSON.parse(shelf.get('dice-dominion.room')!) as { code: string; key: string };
    cheat.hear(JSON.stringify({ t: 'back', rules: host.net.RULES, code, key, g: 1, n: 1 }));
    const turn = s(host).gs.turnOrder[s(host).gs.currentPlayerIndex];
    const own = roomOf(guest).room!.you;
    for (const m of [['auto'], ['go'], ['roll', 1], ['put', 1, 1, 'dragon'], ['put', -1, 0, 'rider'], ['hit', 0, 0, 0], ['choose', 'D'], 'roll', null, { length: 1 }]) cheat.hear(JSON.stringify({ t: 'move', g: 1, n: 1, m }));
    cheat.hear('{');
    cheat.hear('null');
    cheat.hear('{"t":"constructor"}');
    cheat.hear(JSON.stringify({ t: 'set', map: 'ash' }));
    await pass(500);
    expect(books(host)).toBe(before);
    // Well-formed, but not theirs to make: every device passes it over.
    if (turn !== own) {
      cheat.hear(JSON.stringify({ t: 'move', g: 1, n: 1, m: ['roll'] }));
      await pass(500);
      expect(books(host)).toBe(before);
      expect(s(host).asked).toBeTruthy();
    }
  });
});
