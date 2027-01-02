'use strict';
// A small WebSocket server for the chat tests. heard(text, say) gets what the app sends; say answers.
const http = require('node:http');
const { createHash } = require('node:crypto');

function frame(text) {
  const data = Buffer.from(text);
  const head =
    data.length < 126
      ? Buffer.from([0x81, data.length])
      : Buffer.from([0x81, 126, data.length >> 8, data.length & 255]);
  return Buffer.concat([head, data]);
}
function socketServer({ opened = () => {}, heard = () => {} } = {}) {
  const sockets = new Set();
  const server = http.createServer();
  server.on('upgrade', (q, s) => {
    const key = createHash('sha1')
      .update(q.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
      .digest('base64');
    s.write(
      `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${key}\r\n\r\n`,
    );
    sockets.add(s);
    const say = text => s.writable && s.write(frame(text));
    let rest = Buffer.alloc(0);
    s.on('error', () => {});
    s.on('close', () => sockets.delete(s));
    s.on('data', d => {
      rest = Buffer.concat([rest, d]);
      while (rest.length >= 6) {
        const short = rest[1] & 127;
        const at = short === 126 ? 8 : 6;
        if (rest.length < at) return;
        const size = short === 126 ? rest.readUInt16BE(2) : short;
        if (rest.length < at + size) return;
        const mask = rest.subarray(at - 4, at);
        const text = Buffer.from(rest.subarray(at, at + size).map((b, i) => b ^ mask[i % 4])).toString();
        const kind = rest[0] & 15;
        rest = rest.subarray(at + size);
        if (kind === 1) heard(text, say);
        else if (kind === 8) s.end();
      }
    });
    opened(say);
  });
  return new Promise(done =>
    server.listen(0, '127.0.0.1', () =>
      done({
        url: `ws://127.0.0.1:${server.address().port}/`,
        say: text => sockets.forEach(s => s.write(frame(text))),
        drop: () => sockets.forEach(s => s.destroy()),
        close: () => {
          sockets.forEach(s => s.destroy());
          server.close();
        },
      }),
    ),
  );
}
module.exports = { socketServer };
