'use strict';
// A connection that comes back by itself, for the chats. The PC may sleep and the internet may drop.
const { EventEmitter } = require('events');

const QUIET = 75; // seconds without a word before asking whether anyone is there
const ANSWER = 15; // and how long to wait for that answer
const LONGEST = 30; // seconds between two tries, at most

// Emits 'open', 'text' (a message) and 'lost' (the connection dropped, it is trying again).
class Socket extends EventEmitter {
  constructor(url, { hello, unit = 1000 } = {}) {
    super();
    Object.assign(this, { url, hello, unit, tries: 0, stopped: true });
  }
  start() {
    this.stopped = false;
    this.connect();
    return this;
  }
  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    clearTimeout(this.quiet);
    this.ws?.close();
    this.ws = null;
  }
  send(text) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(text);
  }
  connect() {
    clearTimeout(this.timer);
    const ws = (this.ws = new WebSocket(this.url));
    const mine = run => e => this.ws === ws && !this.stopped && run(e);
    ws.onopen = mine(() => {
      this.listen();
      this.emit('open');
    });
    ws.onmessage = mine(({ data }) => {
      this.tries = 0;
      this.listen();
      this.emit('text', String(data));
    });
    ws.onclose = ws.onerror = mine(() => this.again());
    this.listen(); // also when it never opens
  }
  listen() {
    clearTimeout(this.quiet);
    this.quiet = setTimeout(() => {
      if (this.ws?.readyState === WebSocket.OPEN && this.hello) this.send(this.hello);
      this.quiet = setTimeout(() => this.again(), ANSWER * this.unit);
    }, QUIET * this.unit);
  }
  again() {
    const old = this.ws;
    this.ws = null;
    old?.close();
    clearTimeout(this.quiet);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.connect(), Math.min(LONGEST, 2 ** this.tries) * this.unit);
    this.tries++;
    this.emit('lost');
  }
}
module.exports = { Socket };
