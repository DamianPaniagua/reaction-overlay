'use strict';
// Talks to Plex two ways. Best: the control channel of mpv, the player inside Plex (exact position and seeking).
// Otherwise: the media controls Windows itself offers (play and pause, sometimes seeking).
const net = require('net'),
  fs = require('fs'),
  path = require('path');
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const crypto = require('crypto');
const win = process.platform === 'win32';
const NAME = 'reaction-overlay-plex';
const LINE = `input-ipc-server=${NAME}`;
const pipe = n => (win ? (/^\\\\/.test(n) ? n : `\\\\.\\pipe\\${n}`) : `/tmp/${n}`);
const folders = () => {
  const b = process.env.LOCALAPPDATA || process.env.RO_TEST_LOCAL;
  return b ? ['Plex', 'Plex HTPC'].map(d => path.join(b, d)).filter(d => fs.existsSync(d)) : [];
};
const channel = txt => {
  const m = txt.match(/^[ \t]*input-ipc-server[ \t]*=[ \t]*"?([^"\r\n#]+?)"?[ \t]*(?:#.*)?$/m);
  return m && m[1];
};
const read = f => {
  try {
    return fs.readFileSync(f, 'utf8');
  } catch {
    return '';
  }
};

class Plex extends EventEmitter {
  constructor() {
    super();
    this.st = this.none();
    this.sock = null;
    this.helper = null;
    this.on_ = false;
    this.v = {};
  }
  none() {
    return {
      kind: null,
      playing: false,
      paused: false,
      pos: null,
      at: 0,
      canSeek: false,
      speed: 1,
      file: null,
      vol: null,
    };
  }
  set(p) {
    const j = JSON.stringify(this.st);
    this.st = { ...this.st, ...p };
    if (JSON.stringify(this.st) !== j) this.emit('state', this.st);
  }

  /* one line in Plex's own mpv.conf; the original is kept beside it */
  setup() {
    const d = folders();
    return { found: d.length > 0, on: d.length > 0 && d.every(x => channel(read(path.join(x, 'mpv.conf')))) };
  }
  enable() {
    const d = folders();
    if (!d.length)
      return {
        error: 'The Plex app was not found on this PC. Precise control needs Plex for Windows or Plex HTPC.',
      };
    for (const x of d) {
      const f = path.join(x, 'mpv.conf'),
        old = read(f);
      if (channel(old)) continue;
      if (fs.existsSync(f)) fs.copyFileSync(f, f + '.before-reaction-overlay');
      // Options after a [profile] header belong to that profile, so ours goes first.
      fs.writeFileSync(f, `${LINE}\r\n${old}`);
    }
    return { ok: true };
  }
  disable() {
    for (const x of folders()) {
      const f = path.join(x, 'mpv.conf'),
        old = read(f);
      if (!old.includes(LINE)) continue;
      const left = old
        .split(/\r?\n/)
        .filter(l => l.trim() !== LINE)
        .join('\r\n');
      if (left.trim()) fs.writeFileSync(f, left);
      else fs.unlinkSync(f);
    }
    return { ok: true };
  }

  // quiet: only wait for the good connection, leave Windows' own controls alone
  start(quiet) {
    this.quiet = !!quiet;
    if (this.on_) return;
    this.on_ = true;
    this.dial();
    this.timer = setInterval(() => {
      if (!this.sock) this.dial();
    }, 2000);
  }
  stop() {
    this.on_ = false;
    if (this.sock && this.st.speed !== 1) this.mpv('set_property', 'speed', 1);
    clearInterval(this.timer);
    if (this.sock) this.sock.end();
    this.sock = null;
    this.killHelper();
    this.set(this.none());
  }

  dial() {
    if (this.dialing) return;
    this.dialing = true;
    const names = [
      ...new Set([
        ...folders()
          .map(d => channel(read(path.join(d, 'mpv.conf'))))
          .filter(Boolean),
        NAME,
      ]),
    ];
    const next = () => {
      const n = names.shift();
      if (!n) {
        this.dialing = false;
        if (this.on_ && !this.sock && !this.quiet) this.startHelper();
        return;
      }
      const s = net.connect(pipe(n));
      s.setEncoding('utf8');
      s.once('error', () => {
        s.destroy();
        next();
      });
      s.once('connect', () => {
        this.dialing = false;
        if (!this.on_) return s.destroy();
        this.useMpv(s);
      });
    };
    next();
  }
  useMpv(s) {
    this.sock = s;
    this.killHelper();
    let buf = '';
    const v = (this.v = {});
    s.removeAllListeners('error');
    s.on('error', () => {});
    s.on('close', () => {
      if (this.sock === s) {
        this.sock = null;
        this.v = {};
        this.set(this.none());
        this.emit('file', this.v);
      }
    });
    s.on('data', d => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        let m;
        try {
          m = JSON.parse(line);
        } catch {
          continue;
        }
        if (m.event !== 'property-change') continue;
        v[m.name] = m.data;
        const has = v['time-pos'] != null;
        const p = {
          kind: 'mpv',
          playing: has && v['core-idle'] === false,
          paused: !!v.pause,
          canSeek: has,
          canSpeed: !/spdif/.test(v['audio-out-params/format'] || ''),
          speed: v.speed || 1,
          vol: typeof v.volume === 'number' ? Math.round(v.volume) : null,
          file: v.path ? crypto.createHash('sha1').update(v.path).digest('hex').slice(0, 10) : null,
          idle: !has,
        };
        if (has && v.path !== this.told) {
          this.told = v.path;
          setTimeout(() => this.emit('file', this.v), 300);
        }
        if (m.name === 'path' && !v.path) {
          this.told = null;
          this.emit('file', this.v);
        }
        if (m.name === 'time-pos' || p.playing !== this.st.playing) {
          p.pos = v['time-pos'] ?? null;
          p.at = Date.now() / 1000;
        }
        this.set(p);
      }
    });
    [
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
    ].forEach((n, i) => this.mpv('observe_property', i + 1, n));
  }
  mpv(...command) {
    if (this.sock) this.sock.write(JSON.stringify({ command }) + '\n');
  }

  startHelper() {
    if (this.helper || !win) return;
    const h = (this.helper = spawn(
      'powershell.exe',
      [
        '-NoProfile',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        path.join(__dirname, 'plex-session.ps1').replace('app.asar', 'app.asar.unpacked'),
      ],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] },
    ));
    let buf = '';
    h.stdout.setEncoding('utf8');
    h.stdin.on('error', () => {});
    h.stderr.on('data', d => console.error('helper', String(d).slice(0, 300)));
    h.stdout.on('data', d => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const l = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (this.sock || this.helper !== h) continue;
        let m;
        try {
          m = JSON.parse(l);
        } catch {
          continue;
        }
        if (m.error) {
          this.helperError = m.error;
          continue;
        }
        if (!m.found) {
          if (this.st.kind) this.set(this.none());
          continue;
        }
        const now = Date.now() / 1000,
          o = this.st,
          pos = m.canSeek ? m.pos : null;
        const jumped =
          o.kind === 'windows' &&
          o.pos != null &&
          pos != null &&
          Math.abs(pos - (o.pos + (o.playing ? now - o.at : 0))) > 2.5;
        this.set({
          kind: 'windows',
          playing: m.status === 4,
          paused: m.status === 5,
          canSeek: !!m.canSeek,
          pos,
          at: now,
          speed: 1,
          file: m.title || null,
          idle: false,
          jumped,
        });
      }
    });
    h.on('error', () => {
      if (this.helper === h) this.helper = null;
    });
    h.on('exit', () => {
      if (this.helper === h) {
        this.helper = null;
        if (this.st.kind === 'windows') this.set(this.none());
      }
    });
  }
  killHelper() {
    const h = this.helper;
    this.helper = null;
    if (h) {
      try {
        h.stdin.end();
      } catch {
        /* gone */
      }
      setTimeout(() => {
        try {
          h.kill();
        } catch {
          /* gone */
        }
      }, 500);
    }
  }

  command(c, a) {
    if (this.sock) {
      if (c === 'seek') this.mpv('seek', Number(a), 'absolute+exact');
      else if (c === 'vol') this.mpv('set_property', 'volume', Math.min(100, Math.max(0, Number(a) || 0)));
      else if (c === 'speed')
        this.mpv('set_property', 'speed', Math.min(1.06, Math.max(0.94, Number(a) || 1)));
      else this.mpv('set_property', 'pause', c === 'pause');
    } else if (!['speed', 'vol'].includes(c) && this.helper && this.helper.stdin.writable)
      this.helper.stdin.write(`${c}${c === 'seek' ? ' ' + Number(a).toFixed(3) : ''}\n`);
  }
}
module.exports = { Plex };
