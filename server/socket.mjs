/** The little of the WebSocket protocol (RFC 6455) the game needs: short texts both ways, no compression. Nothing but Node itself. */
import { createHash } from 'node:crypto';

const TEXT = 1;
const CLOSE = 8;
const PING = 9;
const PONG = 10;

/** Header and payload of one frame, as a server sends it: whole and unmasked. */
function frame(kind, payload) {
  const n = payload.length;
  const head = n < 126 ? Buffer.from([0x80 | kind, n]) : n < 65536 ? Buffer.from([0x80 | kind, 126, n >> 8, n & 255]) : Buffer.alloc(10);
  if (n >= 65536) {
    head[0] = 0x80 | kind;
    head[1] = 127;
    head.writeBigUInt64BE(BigInt(n), 2);
  }
  return Buffer.concat([head, payload]);
}

/**
 * Takes an upgrade request and answers it. `hear` gets every text, `gone` is
 * called once when the connection has ended, whoever ended it. Returns null if
 * it was no proper request.
 */
export function accept(req, socket, head, { most = 2048, hear, gone }) {
  const key = req.headers['sec-websocket-key'];
  if (req.headers.upgrade?.toLowerCase() !== 'websocket' || req.headers['sec-websocket-version'] !== '13' || !/^[+/0-9A-Za-z]{22}==$/.test(key ?? '')) {
    socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    return null;
  }
  const answer = createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${answer}\r\n\r\n`);
  socket.setNoDelay(true);
  socket.setTimeout(0);

  let buffer = Buffer.alloc(0);
  let parts = [];
  let length = 0;
  let open = true;
  const line = {
    /** Cleared by every check, set again by whatever comes from the other side. */
    alive: true,
    send(text) {
      if (!open) return;
      // Somebody who takes nothing in any more would fill the memory.
      if (socket.writableLength > 1 << 20) socket.destroy();
      else socket.write(frame(TEXT, Buffer.from(text)));
    },
    ping() {
      if (open) socket.write(frame(PING, Buffer.alloc(0)));
    },
    close(code = 1000) {
      if (!open) return;
      open = false;
      socket.end(frame(CLOSE, Buffer.from([code >> 8, code & 255])));
      setTimeout(() => socket.destroy(), 2000).unref();
    },
    destroy: () => socket.destroy(),
  };

  function take(data) {
    buffer = buffer.length ? Buffer.concat([buffer, data]) : data;
    while (open && buffer.length >= 2) {
      const last = buffer[0] & 0x80;
      const kind = buffer[0] & 0x0f;
      let n = buffer[1] & 0x7f;
      let at = 2;
      // A browser masks everything; nobody has a reason to send more than `most`.
      if (buffer[0] & 0x70 || !(buffer[1] & 0x80)) return line.close(1002);
      if (n === 127) return line.close(1009);
      if (n === 126) {
        if (buffer.length < 4) return;
        n = buffer.readUInt16BE(2);
        at = 4;
      }
      if (length + n > most || (kind > 7 && (n > 125 || !last))) return line.close(1009);
      if (buffer.length < at + 4 + n) return;
      const mask = buffer.subarray(at, at + 4);
      const payload = Buffer.from(buffer.subarray(at + 4, at + 4 + n));
      for (let i = 0; i < n; i++) payload[i] ^= mask[i & 3];
      buffer = buffer.subarray(at + 4 + n);
      line.alive = true;
      if (kind === CLOSE) return line.close(1000);
      if (kind === PING) socket.write(frame(PONG, payload));
      else if (kind === PONG) continue;
      else if (kind === TEXT ? parts.length : kind || !parts.length) return line.close(1003);
      else {
        parts.push(payload);
        length += n;
        if (!last) continue;
        const text = Buffer.concat(parts).toString('utf8');
        parts = [];
        length = 0;
        hear(text);
      }
    }
  }

  socket.on('data', take);
  socket.on('error', () => socket.destroy());
  socket.on('end', () => socket.end());
  socket.on('close', () => {
    open = false;
    gone();
  });
  if (head?.length) take(head);
  return line;
}
