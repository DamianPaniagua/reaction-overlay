'use strict';
// Starts the real app and checks the parts that only exist on a real machine: windows, capture, the cutout
// engine, the video reader, the Plex control channel and the Windows media controls. Run with: npm run smoke
const { app } = require('electron');
const fs = require('fs'),
  os = require('os'),
  path = require('path'),
  net = require('net');
const { spawn, execFileSync } = require('child_process');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ro-smoke-')),
  out = process.env.SMOKE_OUT || dir,
  win = process.platform === 'win32';
fs.mkdirSync(out, { recursive: true });
app.setPath('userData', path.join(dir, 'user'));
process.env.LOCALAPPDATA = dir;
fs.mkdirSync(path.join(dir, 'Plex'));
fs.writeFileSync(path.join(dir, 'Plex', 'mpv.conf'), '[demo]\r\nvolume=50\r\n');
const problems = [];
app.on('web-contents-created', (_e, w) =>
  w.on('console-message', m => {
    if (m.level === 'error') problems.push(`${m.message} (${m.sourceId}:${m.lineNumber})`);
  }),
);
const R = require('../../src/main.js'),
  sleep = ms => new Promise(r => setTimeout(r, ms));
let failed = 0;
const until = async (f, s) => {
  for (const end = Date.now() + s * 1000; Date.now() < end; await sleep(200)) {
    const v = await f();
    if (v) return v;
  }
  return null;
};
async function check(name, f) {
  try {
    const v = await f();
    if (v === false || v == null) throw new Error('no result');
    console.log(`ok    ${name}${typeof v === 'string' ? '  ' + v : ''}`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${name}  ${e.message}`);
  }
}
const shot = async (w, n) => fs.writeFileSync(path.join(out, n), (await w.webContents.capturePage()).toPNG());

app
  .whenReady()
  .then(async () => {
    const g = R.get,
      ui = c => g().control.webContents.executeJavaScript(c);
    await check('both windows open', () =>
      until(
        () =>
          g().control &&
          g().overlay &&
          !g().control.webContents.isLoading() &&
          !g().overlay.webContents.isLoading(),
        30,
      ),
    );
    await check('cutout engine starts', async () => {
      const e = await until(() => g().engine !== 'starting' && g().engine, 120);
      if (!/^(gpu|cpu)$/.test(e)) throw new Error(String(e));
      return e;
    });
    await check('open windows can be listed', async () =>
      Array.isArray(await ui(`ro.call('windows', { thumbs: true })`)),
    );
    await check('Plex settings line is added and removed cleanly', () => {
      const f = path.join(dir, 'Plex', 'mpv.conf');
      R.plex.enable();
      const a = fs.readFileSync(f, 'utf8');
      R.plex.disable();
      const b = fs.readFileSync(f, 'utf8');
      R.plex.enable();
      return (
        a.startsWith('input-ipc-server=reaction-overlay-plex') &&
        a.includes('[demo]') &&
        !b.includes('input-ipc-server') &&
        b.includes('volume=50')
      );
    });
    await check('video reader downloads and starts', async () => {
      await R.film().tool();
      return execFileSync(R.film().exe, ['-version']).toString().split('\n')[0].slice(0, 40);
    });
    const clip = path.join(dir, 'clip.mp4');
    await check('video reader reads pictures at the right times', async () => {
      execFileSync(R.film().exe, [
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'testsrc2=s=1280x720:r=24',
        '-t',
        '12',
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-pix_fmt',
        'yuv420p',
        clip,
      ]);
      await R.film().open({ path: clip, 'time-pos': 1 });
      if (!R.film().state.ready) throw new Error(R.film().state.text);
      const f = await R.film().frames('dense', 5, 6);
      if (f.n < 23 || Math.abs(f.t[0] - 5) > 0.05) throw new Error(`${f.n} pictures from ${f.t[0]}`);
      return `${f.n} pictures`;
    });

    // A stand-in for the player inside Plex, speaking the same language on the same pipe.
    const heard = [],
      pipe = win ? '\\\\.\\pipe\\reaction-overlay-plex' : '/tmp/reaction-overlay-plex';
    if (!win) fs.rmSync(pipe, { force: true });
    const fake = net
      .createServer(s => {
        s.setEncoding('utf8');
        s.on('error', () => {});
        s.on('data', d =>
          heard.push(
            ...d
              .trim()
              .split('\n')
              .map(l => JSON.parse(l).command),
          ),
        );
        const say = (name, data) => s.write(JSON.stringify({ event: 'property-change', name, data }) + '\n');
        say('path', clip);
        say('pause', false);
        say('core-idle', false);
        say('volume', 80);
        say('time-pos', 3.5);
      })
      .listen(pipe);
    await check('connects to Plex and sees it playing', async () => {
      R.plex.start();
      return until(() => R.plex.st.kind === 'mpv' && R.plex.st.playing && R.plex.st.pos === 3.5, 15);
    });
    await check('can jump and pause Plex', async () => {
      R.plex.command('seek', 7.25);
      R.plex.command('pause');
      return until(
        () =>
          heard.some(c => c[0] === 'seek' && c[1] === 7.25 && c[2] === 'absolute+exact') &&
          heard.some(c => c[0] === 'set_property' && c[1] === 'pause' && c[2] === true),
        5,
      );
    });
    await check('can read and set the Plex volume', async () => {
      if (R.plex.st.vol !== 80) throw new Error('read ' + R.plex.st.vol);
      await ui(`ro.call('plexVol', 35)`);
      return until(() => heard.some(c => c[1] === 'volume' && c[2] === 35), 5);
    });
    await check('fine-tuning moves Plex and is remembered', async () => {
      await ui(`ro.call('useWindow', { id: 'window:0:0', name: 'none' })`);
      await ui(`ro.call('fine', .25)`);
      const ok =
        (await until(() => heard.some(c => c[0] === 'seek' && c[1] >= 3.75), 5)) &&
        g().cfg.sync.trim === 0.25;
      await ui(`ro.call('fine', -.25)`);
      return ok && g().cfg.sync.trim === 0;
    });
    await check('each setup keeps its own layout', () => {
      const first = g().cfg.setup,
        x = g().cfg.place.face.x;
      if (R.setup.new('Second').error || !R.setup.new('Second').error) throw new Error('making one');
      g().cfg.place.face.x = 0.5;
      R.setup.use(first);
      if (g().cfg.place.face.x !== x) throw new Error('first one changed');
      R.setup.use('Second');
      if (g().cfg.place.face.x !== 0.5) throw new Error('second one lost');
      R.setup.rename('Third');
      R.setup.drop();
      return R.setup.list().join() === first && g().cfg.place.face.x === x;
    });
    await check('shortcuts can be changed', () => {
      if (
        !R.pickKey({ id: 'sync', key: 'S' }).error ||
        !R.pickKey({ id: 'sync', key: 'Control+Alt+H' }).error
      )
        throw new Error('took a bad one');
      const r = R.pickKey({ id: 'sync', key: 'Control+Shift+F9' });
      R.pickKey({ id: 'sync' });
      if (r.error && !/Another app/.test(r.error)) throw new Error(r.error);
      return true;
    });
    await check('moving things on the real screen', async () => {
      R.setEditing(true);
      const on = await until(
        () =>
          g().overlay.webContents.executeJavaScript(
            `getComputedStyle(document.querySelector('#bar')).display === 'flex'`,
          ),
        10,
      );
      R.setEditing(false);
      return (
        on &&
        until(
          () =>
            g().overlay.webContents.executeJavaScript(
              `getComputedStyle(document.querySelector('#bar')).display === 'none'`,
            ),
          10,
        )
      );
    });
    fake.close();
    if (win)
      await check(
        'Windows media controls answer',
        () =>
          new Promise((ok, no) => {
            const p = spawn(
              'powershell.exe',
              [
                '-NoProfile',
                '-ExecutionPolicy',
                'Bypass',
                '-File',
                path.join(__dirname, '../../src/plex-session.ps1'),
              ],
              { stdio: ['pipe', 'pipe', 'inherit'] },
            );
            let b = '';
            const t = setTimeout(() => {
              p.kill();
              no(new Error('no answer'));
            }, 30000);
            p.stdout.on('data', d => {
              b += d;
              const l = b.split('\n')[0].trim();
              if (!b.includes('\n')) return;
              clearTimeout(t);
              p.stdin.end();
              const m = JSON.parse(l);
              m.error ? no(new Error(m.error)) : ok(l);
            });
          }),
      );

    const http = require('http')
      .createServer((q, s) => {
        if (q.url !== '/v') {
          s.setHeader('content-type', 'text/html');
          return s.end(
            '<title>Smoke reaction</title><body style="margin:0"><video src="/v" muted autoplay loop style="width:100vw"></video>',
          );
        }
        const size = fs.statSync(clip).size,
          m = /bytes=(\d+)-(\d*)/.exec(q.headers.range || ''),
          a = m ? +m[1] : 0,
          b = m && m[2] ? +m[2] : size - 1;
        s.writeHead(m ? 206 : 200, {
          'content-type': 'video/mp4',
          'accept-ranges': 'bytes',
          'content-length': b - a + 1,
          ...(m ? { 'content-range': `bytes ${a}-${b}/${size}` } : {}),
        });
        fs.createReadStream(clip, { start: a, end: b })
          .on('error', () => {})
          .pipe(s);
      })
      .listen(0);
    await until(() => http.address(), 5);
    const seen = () =>
      g().overlay.webContents.executeJavaScript(
        `(() => { const v = document.querySelector('#v'), t = v.srcObject && v.srcObject.getVideoTracks()[0]; return JSON.stringify({ frames: stats.frames, cut: stats.cut, ms: Math.round(stats.ms), state: v.readyState, paused: v.paused, size: v.videoWidth + 'x' + v.videoHeight, time: v.currentTime, track: t && [t.readyState, t.muted, t.getSettings().width, t.getSettings().frameRate], page: document.visibilityState }); })()`,
      );
    const frames = async () => JSON.parse(await seen()).frames;
    async function pictures(from) {
      const ok = await until(async () => (await frames()) > from + 5, 30);
      if (!ok) throw new Error((await seen()) + ' overlay visible: ' + g().overlay.isVisible());
      return seen();
    }
    await check('captures a reaction opened as a link', async () => {
      const n = await frames();
      R.openPlayer(`http://localhost:${http.address().port}/`);
      return pictures(n);
    });
    await check('plays and pauses that reaction', async () => {
      await until(() => g().play && g().play.t > 0, 20);
      const a = g().play;
      await R.toggle();
      const b = g().play;
      if (!a || !b || a.paused === b.paused) throw new Error(JSON.stringify([a, b]));
      await R.toggle();
      return true;
    });
    await sleep(2000);
    await shot(g().control, 'app.png');
    if (win)
      await check('captures a separate window', async () => {
        const p = spawn('powershell.exe', [
          '-NoProfile',
          '-Command',
          `Add-Type -AssemblyName System.Windows.Forms; $f = New-Object Windows.Forms.Form; $f.Text = 'Smoke window'; $f.Width = 640; $f.Height = 400; $f.TopMost = $true; $t = New-Object Windows.Forms.Timer; $t.Interval = 60; $script:i = 0; $t.Add_Tick({ $script:i += 9; $f.BackColor = [Drawing.Color]::FromArgb(($script:i % 255), 90, 160) }); $t.Start(); [void]$f.ShowDialog()`,
        ]);
        try {
          const w = await until(
            async () => (await ui(`ro.call('windows')`)).find(x => x.name === 'Smoke window'),
            30,
          );
          if (!w) throw new Error('window not listed');
          const n = await frames();
          await ui(`ro.call('useWindow', ${JSON.stringify(w)})`);
          return await pictures(n);
        } finally {
          p.kill();
        }
      });
    await check('no errors on any page', () => {
      const p = problems.filter(x => !/favicon|DevTools|ERR_ABORTED/.test(x));
      if (p.length) throw new Error(p.join(' | '));
      return true;
    });
    console.log(failed ? `${failed} failed` : 'All good');
    app.exit(failed ? 1 : 0);
  })
  .catch(e => {
    console.log('FAIL ', e);
    app.exit(1);
  });
