'use strict';
// Talks to Plex two ways. Best: the control channel of mpv, the player inside Plex, with the exact position
// and exact jumps. Otherwise: the media controls Windows itself offers, play and pause and sometimes jumps.
const { spawn } = require('child_process');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const net = require('net');
const path = require('path');
const conf = require('./plex-conf');

const onWindows = process.platform === 'win32';
const HELPER = path.join(__dirname, 'plex-session.ps1').replace('app.asar', 'app.asar.unpacked');
const WATCHED = [
  'time-pos',
  'pause',
  'core-idle',
  'speed',
  'http-header-fields',
  'user-agent',
  'stream-open-filename',
  'video-params/gamma',
  'audio-out-params/format',
  'path',
  'volume',
];
const NOTHING = {
  kind: null, // 'mpv', 'windows' or null
  playing: false,
  paused: false,
  pos: null, // seconds into the film, as it was `at` that moment
  at: 0,
  canSeek: false,
  speed: 1,
  file: null, // changes when another file plays
  vol: null,
};

const seconds = () => Date.now() / 1000;
const between = (x, low, high) => Math.min(high, Math.max(low, x));
const address = name => {
  if (!onWindows) return `/tmp/${name}`;
  return name.startsWith('\\\\') ? name : `\\\\.\\pipe\\${name}`;
};

// Calls `use` with each line of JSON a stream sends.
function readLines(stream, use) {
  let rest = '';
  stream.setEncoding('utf8');
  stream.on('data', d => {
    const lines = (rest + d).split('\n');
    rest = lines.pop();
    for (const line of lines) {
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        continue;
      }
      use(message);
    }
  });
}

// Events: 'state' when anything in `st` changes, 'file' with mpv's own values when another file plays.
class Plex extends EventEmitter {
  constructor() {
    super();
    this.st = NOTHING;
    this.v = {}; // mpv's own values, by name
    this.socket = null;
    this.helper = null;
    this.running = false;
    this.opened = null; // the file that was announced last
  }
  set(changes) {
    const next = { ...this.st, ...changes };
    if (Object.keys(next).every(k => next[k] === this.st[k])) return;
    this.st = next;
    this.emit('state', this.st);
  }

  setup() {
    return conf.setup();
  }
  enable() {
    return conf.enable();
  }
  disable() {
    return conf.disable();
  }

  // quiet: only wait for the good connection, leave Windows' own controls alone
  start(quiet = false) {
    this.quiet = quiet;
    if (this.running) return;
    this.running = true;
    this.connect();
    this.timer = setInterval(() => this.connect(), 2000);
  }
  stop() {
    this.running = false;
    clearInterval(this.timer);
    if (this.st.speed !== 1) this.command('speed', 1);
    this.socket?.end();
    this.socket = null;
    this.stopHelper();
    this.set(NOTHING);
  }

  /* ---- mpv ---- */
  connect() {
    if (this.connecting || this.socket) return;
    this.connecting = true;
    const names = conf.channels();
    const next = () => {
      const name = names.shift();
      if (!name) {
        this.connecting = false;
        if (this.running && !this.quiet) this.startHelper();
        return;
      }
      const s = net.connect(address(name));
      const failed = () => {
        s.destroy();
        next();
      };
      s.once('error', failed);
      s.once('connect', () => {
        this.connecting = false;
        s.off('error', failed);
        s.on('error', () => {}); // 'close' follows
        if (this.running) this.useSocket(s);
        else s.destroy();
      });
    };
    next();
  }
  useSocket(s) {
    this.socket = s;
    this.stopHelper();
    this.v = {};
    readLines(s, m => {
      if (this.socket === s && m.event === 'property-change') this.heard(m.name, m.data);
    });
    s.on('close', () => {
      if (this.socket !== s) return;
      this.socket = null;
      this.v = {};
      this.set(NOTHING);
      this.announce(null);
    });
    WATCHED.forEach((name, i) => this.tell('observe_property', i + 1, name));
  }
  tell(...command) {
    this.socket?.write(JSON.stringify({ command }) + '\n');
  }
  heard(name, value) {
    const v = this.v;
    v[name] = value;
    if (name === 'path')
      this.file = value ? crypto.createHash('sha1').update(value).digest('hex').slice(0, 10) : null;
    const loaded = v['time-pos'] != null;
    const now = {
      kind: 'mpv',
      playing: loaded && v['core-idle'] === false,
      paused: Boolean(v.pause),
      canSeek: loaded,
      canSpeed: !/spdif/.test(v['audio-out-params/format'] || ''),
      speed: v.speed || 1,
      vol: typeof v.volume === 'number' ? Math.round(v.volume) : null,
      file: v.path ? this.file : null,
      idle: !loaded,
    };
    if (name === 'time-pos' || now.playing !== this.st.playing) {
      now.pos = v['time-pos'] ?? null;
      now.at = seconds();
    }
    this.set(now);
    if (loaded && v.path) this.announce(v.path);
    else if (name === 'path' && !value) this.announce(null);
  }
  // Another file, or none. Its other values follow within a moment, so wait for them.
  announce(file) {
    if (file === this.opened) return;
    this.opened = file;
    clearTimeout(this.announcing);
    this.announcing = setTimeout(() => this.emit('file', this.v), file ? 300 : 0);
  }

  /* ---- Windows' own controls ---- */
  startHelper() {
    if (this.helper || !onWindows || Date.now() < (this.helperAfter || 0)) return;
    const h = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', HELPER], {
      windowsHide: true,
    });
    this.helper = h;
    h.stdin.on('error', () => {});
    h.stderr.on('data', d => console.error('helper', String(d).slice(0, 300)));
    readLines(h.stdout, m => {
      if (!this.socket && this.helper === h) this.helperSaid(m);
    });
    const ended = () => {
      if (this.helper !== h) return;
      this.helper = null;
      this.helperAfter = Date.now() + 30000; // it does not work here, so do not start it over and over
      if (this.st.kind === 'windows') this.set(NOTHING);
    };
    h.on('error', ended);
    h.on('exit', ended);
  }
  helperSaid(m) {
    if (m.error) return console.error('helper', m.error);
    if (!m.found) return this.set(NOTHING);
    const { kind, pos: last, playing, at } = this.st;
    const now = seconds();
    const pos = m.canSeek ? m.pos : null;
    const expected = last + (playing ? now - at : 0);
    this.set({
      kind: 'windows',
      playing: m.status === 4,
      paused: m.status === 5,
      canSeek: Boolean(m.canSeek),
      pos,
      at: now,
      speed: 1,
      idle: false,
      jumped: kind === 'windows' && last != null && pos != null && Math.abs(pos - expected) > 2.5,
    });
  }
  stopHelper() {
    const h = this.helper;
    this.helper = null;
    if (!h) return;
    h.stdin.end();
    setTimeout(() => h.kill(), 500);
  }

  // seek (to a second), pause, play, speed (a touch faster or slower) and vol (0 to 100)
  command(what, value) {
    const n = Number(value) || 0;
    if (this.socket) {
      if (what === 'seek') this.tell('seek', n, 'absolute+exact');
      else if (what === 'vol') this.tell('set_property', 'volume', between(n, 0, 100));
      else if (what === 'speed') this.tell('set_property', 'speed', between(n || 1, 0.94, 1.06));
      else this.tell('set_property', 'pause', what === 'pause');
    } else if (this.helper && ['seek', 'pause', 'play'].includes(what))
      this.helper.stdin.write(what === 'seek' ? `seek ${n.toFixed(3)}\n` : `${what}\n`);
  }
}

module.exports = { Plex };
