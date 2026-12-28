'use strict';
// Reads small grey pictures straight from the video Plex is playing, so the scene can be found
// even if Plex has not reached it yet. Uses ffmpeg, downloaded once. Nothing is kept on disk.
const fs = require('fs'),
  path = require('path'),
  os = require('os'),
  zlib = require('zlib'),
  crypto = require('crypto');
const { spawn } = require('child_process');
const { fileURLToPath } = require('url');
const { EventEmitter } = require('events');
const URL_ = 'https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffmpeg-win32-x64.gz';
const HASH = '8883a3dffbd0a16cf4ef95206ea05283f78908dbfb118f73c83f4951dcc06d77';
const N = 64 * 36;

class Film extends EventEmitter {
  constructor(dir, fetch) {
    super();
    this.dir = dir;
    this.fetch = fetch;
    this.exe = process.platform === 'win32' ? path.join(dir, 'ffmpeg.exe') : 'ffmpeg';
    this.src = null;
    this.jobs = new Set();
    this.state = { ready: false, text: '', note: '' };
  }
  set(s) {
    this.state = { ready: false, text: '', note: '', ...s };
    this.emit('state', this.state);
  }

  async tool() {
    if (process.platform !== 'win32' || fs.existsSync(this.exe)) return;
    this.set({ text: 'Getting the scene finder (30 MB, only once)' });
    const r = await this.fetch(URL_);
    if (!r.ok) throw new Error('the scene finder download failed (' + r.status + ')');
    const gz = Buffer.from(await r.arrayBuffer());
    if (crypto.createHash('sha256').update(gz).digest('hex') !== HASH)
      throw new Error('the scene finder download was damaged');
    fs.mkdirSync(this.dir, { recursive: true });
    const tmp = this.exe + '.part';
    fs.writeFileSync(tmp, await new Promise((ok, no) => zlib.gunzip(gz, (e, b) => (e ? no(e) : ok(b)))));
    fs.renameSync(tmp, this.exe);
  }

  // What mpv says it is playing -> something ffmpeg can open.
  async resolve(v) {
    const raw = [v['stream-open-filename'], v.path].find(x => typeof x === 'string' && x) || '';
    let u = raw,
      note = '';
    const headers = []
      .concat(v['http-header-fields'] || [])
      .filter(h => typeof h === 'string' && h.includes(':'));
    if (/^file:/i.test(u)) return { url: fileURLToPath(u), headers: [], note };
    if (!/^[a-z][a-z0-9+.-]+:\/\//i.test(u)) {
      if (fs.existsSync(u)) return { url: u, headers: [], note };
      throw new Error('Plex is not playing something this app can read');
    }
    if (!/^https?:/i.test(u)) {
      const m = u.match(/https?:\/\/[^\s;,%]+/i);
      if (!m) throw new Error('Plex is playing in a form this app cannot read (' + u.split(':')[0] + ')');
      u = m[0];
    }
    const q = new URL(u),
      head = n => {
        const h = headers.find(x => x.toLowerCase().startsWith(n.toLowerCase() + ':'));
        return h ? h.slice(h.indexOf(':') + 1).trim() : null;
      };
    if (/\/transcode\//i.test(q.pathname)) {
      const key = q.searchParams.get('path'),
        token = q.searchParams.get('X-Plex-Token') || head('X-Plex-Token');
      if (!key) throw new Error('Plex is converting this video and hides the original');
      const at = new URL(key, q.origin),
        r = await this.fetch(q.origin + at.pathname, {
          headers: { accept: 'application/json', ...(token ? { 'X-Plex-Token': token } : {}) },
        });
      if (!r.ok) throw new Error('the Plex server said ' + r.status);
      const m = (await r.json()).MediaContainer.Metadata[0],
        part = m.Media[+q.searchParams.get('mediaIndex') || 0].Part[+q.searchParams.get('partIndex') || 0];
      const d = new URL(part.key, q.origin);
      if (token) d.searchParams.set('X-Plex-Token', token);
      u = d.href;
      note = 'Plex is converting this video. Set its quality to Original for the best sync.';
    }
    return { url: u, headers, ua: v['user-agent'], note };
  }
  async open(v) {
    const mine = (this.token = {});
    this.src = null;
    this.stopJobs();
    if (!v.path) {
      this.set({});
      return;
    }
    try {
      await this.tool();
      if (this.token !== mine) return;
      this.set({ text: 'Opening the video Plex is playing' });
      const src = await this.resolve(v);
      if (this.token !== mine) return;
      this.src = src;
      const at = Math.max(0, v['time-pos'] || 0),
        f = await this.frames('dense', at, at + 1.5);
      if (this.token !== mine) return;
      if (!f.n) throw new Error(f.err || 'no pictures came back');
      this.set({ ready: true, note: src.note });
    } catch (e) {
      if (this.token === mine) {
        this.src = null;
        this.set({ text: 'Cannot read the video: ' + clean(e.message) });
      }
    }
  }
  stopJobs() {
    for (const p of this.jobs)
      try {
        p.kill();
      } catch {
        /* gone */
      }
    this.jobs.clear();
  }

  // kind: 'keys' = only the easy-to-read key pictures, 'dense' = every picture
  frames(kind, from, to) {
    const s = this.src;
    if (!s) return Promise.resolve({ n: 0, err: 'nothing open' });
    from = Math.max(0, from);
    const web = /^https?:/i.test(s.url);
    const a = [
      '-hide_banner',
      '-nostdin',
      '-threads',
      '4',
      ...(kind === 'keys' ? ['-skip_frame', 'nokey'] : []),
      ...(web && s.headers.length ? ['-headers', s.headers.join('\r\n') + '\r\n'] : []),
      ...(web && s.ua ? ['-user_agent', s.ua] : []),
      ...(web ? ['-rw_timeout', '15000000'] : []),
      '-ss',
      from.toFixed(3),
      '-t',
      Math.max(0.1, to - from).toFixed(3),
      '-i',
      s.url,
      '-map',
      '0:v:0',
      '-an',
      '-sn',
      '-dn',
      '-vf',
      `${kind === 'fps' ? 'fps=2,' : ''}scale=64:36:flags=area,format=gray,showinfo`,
      '-fps_mode',
      'passthrough',
      '-f',
      'rawvideo',
      '-',
    ];
    return new Promise(done => {
      let out = [],
        err = '',
        t = [],
        tail = '';
      const p = spawn(this.exe, a, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      this.jobs.add(p);
      const kill = setTimeout(() => p.kill(), 45000);
      try {
        os.setPriority(p.pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
      } catch {
        /* fine */
      }
      p.stdout.on('data', d => out.push(d));
      p.stderr.on('data', d => {
        tail += d;
        const L = tail.split(/\r?\n/);
        tail = L.pop();
        for (const l of L) {
          const m = /Parsed_showinfo.*\bpts_time:\s*(-?[\d.]+)/.exec(l);
          if (m) t.push(from + parseFloat(m[1]));
          else if (/error|fail|denied|HTTP|Invalid|No such/i.test(l) && !/showinfo/.test(l)) err = l;
        }
      });
      const end = () => {
        clearTimeout(kill);
        this.jobs.delete(p);
        const px = Buffer.concat(out),
          n = Math.min(t.length, (px.length / N) | 0);
        done({
          n,
          t: Float64Array.from(t.slice(0, n)),
          px: new Uint8Array(px.subarray(0, n * N)),
          err: n ? '' : clean(err),
        });
      };
      p.on('error', e => {
        err = e.message;
        end();
      });
      p.on('close', end);
    });
  }
}
// Never let an address or access token reach the screen or the copied details.
const clean = s =>
  String(s || '')
    .replace(/https?:\/\/\S+/gi, '(address)')
    .replace(/X-Plex-Token[=:]\s*\S+/gi, '(hidden)')
    .slice(0, 160);
module.exports = { Film, clean };
