/** The server of the matches over the internet. `node server.mjs`; the port comes from PORT. */
import { createServer } from 'node:http';
import { createRooms } from './rooms.mjs';
import { accept } from './socket.mjs';

const PORT = Number(process.env.PORT ?? 8787);
const MOST_LINES = 3000;
/** From one address. Many phones share one with others of the same network. */
const MOST_FROM_ONE = 60;
/** Messages a device may send between two beats; a match needs a few. */
const MOST_TALK = 200;
const BEAT = 15000;

const rooms = createRooms({ log: (...words) => console.log(...words) });
const lines = new Set();
const from = new Map();

const server = createServer((req, res) => {
  // For a look from outside, and for the host to see that the server is up.
  res.writeHead(req.url === '/' || req.url === '/health' ? 200 : 404, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify({ game: 'Dice Dominion', ...rooms.count() }));
});
server.requestTimeout = 10000;

server.on('upgrade', (req, socket, head) => {
  socket.on('error', () => socket.destroy());
  // Behind the host's own front door the address of the visitor comes in a header.
  if (process.env.RAILWAY_ENVIRONMENT_ID && !req.headers['x-real-ip']) console.log('no address in the header: everybody counts as one');
  const who = String(req.headers['x-real-ip'] ?? socket.remoteAddress ?? '');
  const n = from.get(who) ?? 0;
  if (lines.size >= MOST_LINES || n >= MOST_FROM_ONE) {
    socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
    return;
  }
  let person = null;
  let talk = 0;
  const early = [];
  const line = accept(req, socket, head, {
    hear(text) {
      if (++talk > MOST_TALK) line?.destroy();
      else if (person) person.hear(text);
      else early.push(text);
    },
    gone() {
      if (!lines.delete(entry)) return;
      const left = from.get(who) - 1;
      if (left) from.set(who, left);
      else from.delete(who);
      person?.gone();
    },
  });
  const entry = { line, calm: () => (talk = 0) };
  if (!line) return;
  lines.add(entry);
  from.set(who, n + 1);
  person = rooms.connect(line, who);
  early.forEach((t) => person.hear(t));
});

// A connection that has broken without a word is noticed by its silence; `tick` lets the other side notice the same.
let beat = 0;
setInterval(() => {
  for (const { line, calm } of lines) {
    calm();
    if (!line.alive) {
      line.destroy();
      continue;
    }
    line.alive = false;
    line.ping();
    line.send('{"t":"tick"}');
  }
  if (++beat % 2 === 0) rooms.tidy();
}, BEAT).unref();

process.on('SIGTERM', () => {
  for (const { line } of lines) line.close(1012);
  setTimeout(() => process.exit(0), 300);
});
process.on('uncaughtException', (e) => console.error(e));

server.listen(PORT, () => console.log(`Dice Dominion rooms on port ${PORT}`));
