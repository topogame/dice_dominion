import { spawn, type ChildProcess } from 'node:child_process';
import { connect } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/** The server of the rooms as it runs, spoken to over real connections. */
const PORT = 18787;
let server: ChildProcess;
beforeAll(async () => {
  server = spawn(process.execPath, ['server/server.mjs'], { env: { ...process.env, PORT: String(PORT) } });
  await new Promise<void>((up) => server.stdout!.once('data', () => up()));
});
afterAll(() => void server.kill());

async function device() {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}`);
  const heard: Record<string, unknown>[] = [];
  let shut: number | null = null;
  ws.onmessage = (e) => void heard.push(JSON.parse(String(e.data)) as Record<string, unknown>);
  ws.onclose = (e) => void (shut = e.code);
  await new Promise((open) => (ws.onopen = open));
  const until = async (ok: () => unknown) => {
    for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 15));
    expect(ok()).toBeTruthy();
  };
  return {
    ws,
    tell: (m: object) => ws.send(JSON.stringify(m)),
    /** The newest word of this kind, once there is one. */
    async word(t: string) {
      await until(() => heard.some((m) => m.t === t));
      const at = heard.map((m) => m.t).lastIndexOf(t);
      return heard.splice(at, 1)[0];
    },
    async closed() {
      await until(() => shut !== null);
      return shut;
    },
  };
}
/** Bytes straight into the connection, in pieces of the given sizes. */
async function raw(head: string, pieces: Buffer[]) {
  const socket = connect(PORT, '127.0.0.1');
  let got = Buffer.alloc(0);
  let ended = false;
  socket.on('data', (d: Buffer) => void (got = Buffer.concat([got, d])));
  socket.on('close', () => void (ended = true));
  socket.on('error', () => {});
  socket.write(head);
  for (const p of pieces) {
    await new Promise((r) => setTimeout(r, 25));
    socket.write(p);
  }
  await new Promise((r) => setTimeout(r, 120));
  socket.destroy();
  return { got, ended };
}
const HELLO = 'GET / HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n';
const frame = (first: number, text: string, mask = [1, 2, 3, 4]) => Buffer.from([first, 0x80 | text.length, ...mask, ...[...Buffer.from(text)].map((b, i) => b ^ mask[i & 3])]);

describe('the server', () => {
  it('brings two devices into one match and passes their moves on', async () => {
    const a = await device();
    const b = await device();
    a.tell({ t: 'create', rules: 1, seat: 'player1', map: 'frost', level: null, raid: false });
    const { code } = await a.word('room');
    b.tell({ t: 'join', rules: 1, code });
    expect(await b.word('room')).toMatchObject({ you: 'player4', host: 'player1', map: 'frost' });
    expect((await (await fetch(`http://127.0.0.1:${PORT}/health`)).json())).toMatchObject({ rooms: 1, people: 2 });
    a.tell({ t: 'begin' });
    const [one, two] = [await a.word('start'), await b.word('start')];
    expect(one).toEqual(two);
    expect(one.people).toHaveLength(2);
    for (const d of [a, b]) d.tell({ t: 'ready', g: 1 });
    expect(await a.word('move')).toMatchObject({ n: 0, e: { s: '', m: ['go'] } });
    await b.word('move');
    b.tell({ t: 'move', g: 1, n: 1, m: ['put', 3, 4, 'archer'] });
    const [x, y] = [await a.word('move'), await b.word('move')];
    expect(x).toEqual(y);
    expect(x).toMatchObject({ n: 1, e: { s: 'player4', m: ['put', 3, 4, 'archer'] } });
    a.ws.close();
    let seats: unknown;
    while (JSON.stringify(seats) !== '{"player1":"away","player4":"here"}') ({ seats } = await b.word('room'));
    b.tell({ t: 'leave' });
    expect(await b.closed()).toBe(1000);
  });

  it('understands frames however they are cut, and refuses what is none', async () => {
    const create = frame(0x81, '{"t":"join","rules":1,"code":"1"}');
    const ok = await raw(HELLO, [create.subarray(0, 1), create.subarray(1, 9), create.subarray(9)]);
    expect(ok.got.toString('latin1')).toContain('Sec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo=');
    expect(ok.got.toString('latin1')).toContain('{"t":"no","why":"code"}');
    // One text in two parts, with a ping in between.
    const parts = await raw(HELLO, [frame(0x01, '{"t":"join","rul'), frame(0x89, 'hi'), frame(0x80, 'es":1,"code":"2"}')]);
    expect(parts.got.toString('latin1')).toContain('{"t":"no","why":"code"}');
    expect(parts.got.includes(Buffer.from([0x8a, 2, 104, 105]))).toBe(true);
    // Unmasked, far too long, binary.
    expect((await raw(HELLO, [Buffer.from([0x81, 2, 104, 105])])).got.includes(Buffer.from([0x88, 2, 1002 >> 8, 1002 & 255]))).toBe(true);
    expect((await raw(HELLO, [Buffer.from([0x81, 0xff, 0, 0, 0, 1, 0, 0, 0, 0])])).got.includes(Buffer.from([0x88, 2, 1009 >> 8, 1009 & 255]))).toBe(true);
    expect((await raw(HELLO, [frame(0x82, 'x')])).got.includes(Buffer.from([0x88, 2, 1003 >> 8, 1003 & 255]))).toBe(true);
    expect((await raw(HELLO.replace('Version: 13', 'Version: 8'), [])).got.toString()).toContain('400');
    expect((await fetch(`http://127.0.0.1:${PORT}/etc`)).status).toBe(404);
  });

  it('cuts off whoever talks without end', async () => {
    const d = await device();
    for (let i = 0; i < 400; i++) d.tell({ t: 'sit', seat: 'player1' });
    expect(await d.closed()).toBe(1006);
    const big = await device();
    big.ws.send('x'.repeat(5000));
    expect(await big.closed()).toBe(1009);
  });
});
