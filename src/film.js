'use strict';
// Reads small grey pictures straight from the video Plex is playing, so the scene can be found even if Plex
// has not reached it yet. Uses FFmpeg, downloaded once. The pictures are never written to disk.
const crypto = require('crypto');
const { execFile, spawn } = require('child_process');
const { EventEmitter } = require('events');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fileURLToPath } = require('url');
const { promisify } = require('util');
const gunzip = promisify(require('zlib').gunzip);

const FFMPEG = 'https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffmpeg-win32-x64.gz';
const SHA256 = '8883a3dffbd0a16cf4ef95206ea05283f78908dbfb118f73c83f4951dcc06d77';
const PICTURE = 64 * 36; // bytes in one picture
const onWindows = process.platform === 'win32';
const isWeb = u => /^https?:/i.test(u);

// Never let an address or access token reach the screen or the copied details.
const clean = s =>
  String(s || '')
    .replace(/https?:\/\/\S+/gi, '(address)')
    .replace(/X-Plex-Token[=:]\s*\S+/gi, '(hidden)')
    .slice(0, 160);

// The value of one "Name: value" header.
function header(headers, name) {
  const h = headers.find(x => x.toLowerCase().startsWith(name.toLowerCase() + ':'));
  return h ? h.slice(h.indexOf(':') + 1).trim() : null;
}

class Film extends EventEmitter {
  constructor(dir, fetch) {
    super();
    this.dir = dir;
    this.fetch = fetch;
    this.exe = onWindows ? path.join(dir, 'ffmpeg.exe') : 'ffmpeg';
    this.source = null; // { url, headers, agent, note }
    this.jobs = new Set();
    this.opening = null;
    this.state = { ready: false, text: '', note: '' };
  }
  set(s) {
    this.state = { ready: false, text: '', note: '', ...s };
    this.emit('state', this.state);
  }

  /* ---- FFmpeg ---- */
  // Asking twice while it downloads gives the same download.
  tool() {
    if (!onWindows || fs.existsSync(this.exe)) return Promise.resolve();
    this.download ||= this.getTool().finally(() => (this.download = null));
    return this.download;
  }
  async getTool() {
    this.set({ text: 'Getting the scene finder (30 MB, only once)' });
    const r = await this.fetch(FFMPEG, { signal: AbortSignal.timeout(300000) });
    if (!r.ok) throw new Error(`the scene finder download failed (${r.status})`);
    const packed = Buffer.from(await r.arrayBuffer());
    if (crypto.createHash('sha256').update(packed).digest('hex') !== SHA256)
      throw new Error('the scene finder download was damaged');
    const part = this.exe + '.part';
    await fs.promises.mkdir(this.dir, { recursive: true });
    await fs.promises.writeFile(part, await gunzip(packed));
    await fs.promises.rename(part, this.exe);
  }

  // Copies a video into a new file that has a length and can be searched. Picture and sound stay the same.
  async copyVideo(from, to) {
    await this.tool();
    const args = ['-hide_banner', '-nostdin', '-v', 'error', '-y', '-i', from, '-map', '0', '-c', 'copy', to];
    await promisify(execFile)(this.exe, args, { windowsHide: true, maxBuffer: 1e7 });
  }

  /* ---- finding the file ---- */
  // Turns what the player inside Plex says it is playing into something FFmpeg can open.
  async resolve(v) {
    let url = [v['stream-open-filename'], v.path].find(x => typeof x === 'string' && x) || '';
    const headers = [v['http-header-fields'] || []]
      .flat()
      .filter(h => typeof h === 'string' && h.includes(':'));
    if (/^file:/i.test(url)) return { url: fileURLToPath(url), headers: [], note: '' };
    if (!/^[a-z][a-z0-9+.-]+:\/\//i.test(url)) {
      if (fs.existsSync(url)) return { url, headers: [], note: '' };
      throw new Error('Plex is not playing something this app can read');
    }
    if (!isWeb(url)) {
      const inside = url.match(/https?:\/\/[^\s;,%]+/i);
      if (!inside) throw new Error(`Plex is playing in a form this app cannot read (${url.split(':')[0]})`);
      url = inside[0];
    }
    const agent = v['user-agent'];
    if (!/\/transcode\//i.test(new URL(url).pathname)) return { url, headers, agent, note: '' };
    return {
      url: await this.original(new URL(url), headers),
      headers,
      agent,
      note: 'Plex is converting this video. Set its quality to Original for the best sync.',
    };
  }
  // While Plex converts a video, ask the server where the original file is.
  async original(playing, headers) {
    const query = playing.searchParams;
    const key = query.get('path');
    const token = query.get('X-Plex-Token') || header(headers, 'X-Plex-Token');
    if (!key) throw new Error('Plex is converting this video and hides the original');
    const r = await this.fetch(playing.origin + new URL(key, playing.origin).pathname, {
      headers: { accept: 'application/json', ...(token ? { 'X-Plex-Token': token } : {}) },
      signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) throw new Error(`the Plex server said ${r.status}`);
    const item = (await r.json()).MediaContainer?.Metadata?.[0];
    const part = item?.Media?.[+query.get('mediaIndex') || 0]?.Part?.[+query.get('partIndex') || 0];
    if (!part?.key) throw new Error('the Plex server did not say where the original is');
    const file = new URL(part.key, playing.origin);
    if (token) file.searchParams.set('X-Plex-Token', token);
    return file.href;
  }

  async open(v) {
    const mine = (this.opening = {});
    const stale = () => this.opening !== mine;
    this.source = null;
    this.stopJobs();
    if (!v.path) return this.finish(mine, {});
    try {
      await this.tool();
      if (stale()) return;
      this.set({ text: 'Opening the video Plex is playing' });
      const source = await this.resolve(v);
      if (stale()) return;
      this.source = source;
      const at = Math.max(0, v['time-pos'] || 0);
      const test = await this.frames('dense', at, at + 1.5);
      if (stale()) return;
      if (!test.n) throw new Error(test.err || 'no pictures came back');
      this.finish(mine, { ready: true, note: source.note });
    } catch (e) {
      if (stale()) return;
      this.source = null;
      this.finish(mine, { text: 'Cannot read the video: ' + clean(e.message) });
    }
  }
  finish(mine, s) {
    if (this.opening === mine) this.opening = null;
    this.set(s);
  }
  // Try again after a failure, a lost connection for example.
  retry(v) {
    if (!this.state.ready && !this.opening && v.path) this.open(v);
  }
  stopJobs() {
    for (const p of this.jobs) p.kill();
    this.jobs.clear();
  }

  /* ---- reading pictures ---- */
  // No pictures and no error means there is nothing there, past the end for example.
  // kind: 'keys' only the pictures that are quick to read, 'fps' two a second, 'dense' every one,
  // 'light' about half of them, for much less work.
  frames(kind, from, to) {
    if (!this.source) return Promise.resolve({ n: 0, err: 'nothing open' });
    const { url, headers, agent } = this.source;
    from = Math.max(0, from);
    const web = isWeb(url);
    const args = [
      ...['-hide_banner', '-nostdin', '-threads', '4'],
      ...(kind === 'keys' ? ['-skip_frame', 'nokey'] : []),
      ...(kind === 'light' ? ['-skip_frame', 'noref'] : []),
      ...['-skip_loop_filter', 'all'], // it smooths details that are gone at this size
      ...(web && headers.length ? ['-headers', headers.join('\r\n') + '\r\n'] : []),
      ...(web && agent ? ['-user_agent', agent] : []),
      ...(web ? ['-rw_timeout', '15000000'] : []),
      ...['-ss', from.toFixed(3), '-t', Math.max(0.1, to - from).toFixed(3), '-i', url],
      ...['-map', '0:v:0', '-an', '-sn', '-dn'],
      ...['-vf', `${kind === 'fps' ? 'fps=2,' : ''}scale=64:36:flags=area,format=gray,showinfo`],
      ...['-fps_mode', 'passthrough', '-f', 'rawvideo', '-'],
    ];
    return new Promise(done => {
      const p = spawn(this.exe, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      const pictures = [];
      const times = [];
      let err = '';
      let rest = '';
      this.jobs.add(p);
      const tooLong = setTimeout(() => {
        err = 'it took too long';
        p.kill();
      }, 45000);
      try {
        os.setPriority(p.pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
      } catch {
        /* it already ended */
      }
      p.stdout.on('data', d => pictures.push(d));
      p.stderr.setEncoding('utf8');
      p.stderr.on('data', d => {
        const lines = (rest + d).split(/\r?\n/);
        rest = lines.pop();
        for (const line of lines) {
          const time = /Parsed_showinfo.*\bpts_time:\s*(-?[\d.]+)/.exec(line);
          if (time) times.push(from + parseFloat(time[1]));
          else if (/error|fail|denied|HTTP|Invalid|No such/i.test(line) && !/showinfo/.test(line)) err = line;
        }
      });
      const end = () => {
        clearTimeout(tooLong);
        this.jobs.delete(p);
        const all = Buffer.concat(pictures);
        const n = Math.min(times.length, Math.floor(all.length / PICTURE));
        done({
          n,
          t: Float64Array.from(times.slice(0, n)),
          px: new Uint8Array(all.subarray(0, n * PICTURE)),
          err: n ? '' : clean(err.replaceAll(url, '(the video)')),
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

module.exports = { Film, clean };
