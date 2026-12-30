'use strict';
// Starts the real app and checks the parts that only exist on a real machine: windows, capture, the cutout
// engine, the video reader, the Plex control channel and the Windows media controls. Run with: npm run smoke
const { app } = require('electron');
const { spawn, spawnSync, execFileSync } = require('child_process');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');

const onWindows = process.platform === 'win32';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ro-smoke-'));
const out = process.env.SMOKE_OUT || dir;
const conf = path.join(dir, 'Plex', 'mpv.conf');
const clip = path.join(dir, 'clip.mp4');
const pipe = onWindows ? '\\\\.\\pipe\\reaction-overlay-plex' : '/tmp/reaction-overlay-plex';
fs.mkdirSync(out, { recursive: true });
fs.mkdirSync(path.dirname(conf));
fs.writeFileSync(conf, '[demo]\r\nvolume=50\r\n');
app.setPath('userData', path.join(dir, 'user'));
process.env.LOCALAPPDATA = dir;

const problems = [];
app.on('web-contents-created', (_e, w) =>
  w.on('console-message', m => {
    if (m.level === 'error') problems.push(`${m.message} (${m.sourceId}:${m.lineNumber})`);
  }),
);
const { state, sync, player, actions, settings } = require('../../src/main.js');
const { DEFAULTS } = require('../../src/settings');

/* ---- helpers ---- */
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(test, seconds) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(200)) {
    const v = await test();
    if (v) return v;
  }
  return null;
}
let failed = 0;
async function check(name, run) {
  try {
    const v = await run();
    if (v === false || v == null) throw new Error('no result');
    console.log(`ok    ${name}${typeof v === 'string' ? '  ' + v : ''}`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${name}  ${e.message}`);
  }
}
const inApp = js => state.control.webContents.executeJavaScript(js);
const onScreen = js => state.overlay.webContents.executeJavaScript(js);
const ask = (channel, value) => inApp(`ro.call('${channel}', ${JSON.stringify(value)})`);
async function picture(w, name) {
  fs.writeFileSync(path.join(out, name), (await w.webContents.capturePage()).toPNG());
}
const stats = async () =>
  JSON.parse(
    await onScreen(`(() => {
      const v = document.querySelector('#v');
      return JSON.stringify({ ...stats, size: v.videoWidth + 'x' + v.videoHeight, page: document.visibilityState });
    })()`),
  );
async function newPictures() {
  const { frames } = await stats();
  const came = await until(async () => (await stats()).frames > frames + 5, 30);
  const now = JSON.stringify(await stats());
  if (!came) throw new Error(`${now} overlay visible: ${state.overlay.isVisible()}`);
  return now;
}

/* ---- the checks ---- */
async function windowsAndEngine() {
  await check('both windows open', () =>
    until(() => [state.control, state.overlay].every(w => w && !w.webContents.isLoading()), 30),
  );
  await check('cutout engine starts', async () => {
    await until(() => state.engine !== 'starting', 120);
    if (!['gpu', 'cpu'].includes(state.engine)) throw new Error(state.engine);
    return state.engine;
  });
  await check('open windows can be listed', async () =>
    Array.isArray(await ask('windows', { thumbs: true })),
  );
}

async function videoReader() {
  const film = sync.film();
  await check('video reader downloads and starts', async () => {
    await film.tool();
    return execFileSync(film.exe, ['-version']).toString().split('\n')[0].slice(0, 40);
  });
  await check('video reader reads pictures at the right times', async () => {
    const source = ['-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=24', '-t', '12'];
    const code = ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p'];
    execFileSync(film.exe, ['-v', 'error', ...source, ...code, clip]);
    await film.open({ path: clip, 'time-pos': 1 });
    if (!film.state.ready) throw new Error(film.state.text);
    const { n, t } = await film.frames('dense', 5, 6);
    if (n < 23 || Math.abs(t[0] - 5) > 0.05) throw new Error(`${n} pictures from ${t[0]}`);
    const past = await film.frames('keys', 60, 90);
    if (past.n || past.err) throw new Error('past the end: ' + JSON.stringify(past.err));
    return `${n} pictures`;
  });
}

// A stand-in for the player inside Plex, speaking the same language on the same pipe.
async function plexChannel() {
  const heard = [];
  const got = test => until(() => heard.some(test), 5);
  if (!onWindows) fs.rmSync(pipe, { force: true });
  const server = net.createServer(s => {
    const say = (name, data) => s.write(JSON.stringify({ event: 'property-change', name, data }) + '\n');
    s.setEncoding('utf8');
    s.on('error', () => {});
    s.on('data', d => {
      for (const line of d.trim().split('\n')) heard.push(JSON.parse(line).command);
    });
    say('path', clip);
    say('pause', false);
    say('core-idle', false);
    say('volume', 80);
    say('time-pos', 3.5);
  });
  server.listen(pipe);
  const { plex } = sync;
  await check('connects to Plex and sees it playing', async () => {
    if (!plex.enable().ok) throw new Error('the line could not be added');
    plex.start();
    return until(() => plex.st.kind === 'mpv' && plex.st.playing && plex.st.pos === 3.5, 15);
  });
  await check('can jump and pause Plex', async () => {
    plex.command('seek', 7.25);
    plex.command('pause');
    const jumped = await got(([c, to, how]) => c === 'seek' && to === 7.25 && how === 'absolute+exact');
    return jumped && got(([c, name, value]) => c === 'set_property' && name === 'pause' && value === true);
  });
  await check('can read and set the Plex volume', async () => {
    if (plex.st.vol !== 80) throw new Error('read ' + plex.st.vol);
    await ask('plexVol', 35);
    return got(([, name, value]) => name === 'volume' && value === 35);
  });
  await check('fine-tuning moves Plex and is remembered', async () => {
    const { cfg } = settings();
    await ask('useWindow', { id: 'window:0:0', name: 'none' });
    await ask('fine', 0.25);
    const moved = await got(([c, to]) => c === 'seek' && to >= 3.75 && to !== 7.25);
    const kept = cfg.sync.trim === 0.25;
    await ask('fine', -0.25);
    return Boolean(moved && kept && cfg.sync.trim === 0);
  });
  server.close();
}

async function controls() {
  await check('setups can be made, used and deleted from the app', async () => {
    const { cfg } = settings();
    const first = cfg.setup;
    await ask('setup', { c: 'new', name: 'Second' });
    await ask('set', { place: { face: { x: 0.5 } } });
    await ask('setup', { c: 'use', name: first });
    if (cfg.place.face.x === 0.5) throw new Error('first one changed');
    await ask('setup', { c: 'use', name: 'Second' });
    if (cfg.place.face.x !== 0.5) throw new Error('second one lost');
    await ask('setup', { c: 'drop' });
    return (
      cfg.setup === first && (await until(() => inApp(`document.querySelector('#setupname').textContent`), 5))
    );
  });
  await check('shortcuts can be changed', async () => {
    for (const key of ['S', 'Control+Alt+H'])
      if (!(await ask('key', { id: 'sync', key })).error) throw new Error('took ' + key);
    const r = await ask('key', { id: 'sync', key: 'Control+Shift+F9' });
    await ask('key', { id: 'sync' });
    if (r.error && !/Another app/.test(r.error)) throw new Error(r.error);
    return true;
  });
  await check('a new version is announced, unless that is turned off', async () => {
    const shown = yes => inApp(`document.querySelector('#newversion').hidden === ${!yes}`);
    state.newVersion = '99.0.0';
    await ask('set', { updates: true });
    const announced = await until(() => shown(true), 5);
    await ask('set', { updates: false });
    const quiet = await until(() => shown(false), 5);
    await ask('set', { updates: true });
    state.newVersion = null;
    return announced && quiet;
  });
  await check('moving things on the real screen', async () => {
    const bar = shown =>
      onScreen(`(getComputedStyle(document.querySelector('#bar')).display === 'flex') === ${shown}`);
    actions.setEditing(true);
    const opened = await until(() => bar(true), 10);
    actions.setEditing(false);
    return opened && until(() => bar(false), 10);
  });
}

const helperAnswers = () =>
  new Promise((ok, no) => {
    const script = path.join(__dirname, '../../src/plex-session.ps1');
    const p = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script]);
    let said = '';
    const tooLong = setTimeout(() => {
      p.kill();
      no(new Error('no answer'));
    }, 30000);
    p.stdout.on('data', d => {
      said += d;
      if (!said.includes('\n')) return;
      clearTimeout(tooLong);
      p.stdin.end();
      const line = said.split('\n')[0].trim();
      const { error } = JSON.parse(line);
      if (error) no(new Error(error));
      else ok(line);
    });
  });

// A small web page with a video on it.
function website() {
  const page = `<title>Smoke reaction</title><body style="margin:0">
    <video src="/v" muted autoplay loop style="width:100vw"></video>`;
  // Something that cuts like a movie, in the lower right corner.
  const movie = `<title>Smoke movie</title><body style="margin:0;background:#222">
    <video src="/v" muted autoplay loop style="width:100vw;height:100vh;opacity:.01"></video>
    <div id="m" style="position:fixed;left:50vw;top:50vh;width:40vw;height:40vh"></div>
    <script>let i=0;setInterval(()=>m.style.background=['#ddd','#111','#7a7','#335'][i++%4],1200)</script>`;
  const server = http.createServer((q, s) => {
    if (q.url !== '/v')
      return s.setHeader('content-type', 'text/html').end(q.url === '/movie' ? movie : page);
    const { size } = fs.statSync(clip);
    const [, from, to] = /bytes=(\d+)-(\d*)/.exec(q.headers.range || '') || [];
    const start = Number(from || 0);
    const end = Number(to || size - 1);
    s.writeHead(from ? 206 : 200, {
      'content-type': 'video/mp4',
      'accept-ranges': 'bytes',
      'content-length': end - start + 1,
      ...(from ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}),
    });
    fs.createReadStream(clip, { start, end })
      .on('error', () => {})
      .pipe(s);
  });
  return new Promise(r => server.listen(0, () => r(server)));
}

async function reactions() {
  const { port } = (await website()).address();
  await check('captures a reaction opened as a link', async () => {
    const result = player.open(`http://localhost:${port}/`, settings());
    if (result.error) throw new Error(result.error);
    return newPictures();
  });
  await check('plays and pauses that reaction', async () => {
    await until(() => state.play?.t > 0, 20);
    const before = state.play;
    await player.toggle();
    const after = state.play;
    await player.toggle();
    if (!before || !after || before.paused === after.paused) throw new Error(JSON.stringify([before, after]));
    return true;
  });
  await check('cuts out nothing while the overlay is hidden', async () => {
    actions.setHidden(true);
    await sleep(1500);
    const { cut } = await stats();
    await sleep(2000);
    const after = (await stats()).cut;
    actions.setHidden(false);
    if (after !== cut) throw new Error(`${after - cut} cutouts`);
    return Boolean(await until(async () => (await stats()).cut > after, 20));
  });
  await check('keeps drawing after the graphics driver restarts', () =>
    onScreen(`(async () => {
      const gl = document.querySelector('#chat canvas').getContext('webgl2');
      const driver = gl.getExtension('WEBGL_lose_context');
      const wait = ms => new Promise(r => setTimeout(r, ms));
      driver.loseContext();
      await wait(500);
      driver.restoreContext();
      await wait(1500);
      return !gl.isContextLost() && Boolean(gl.getParameter(gl.CURRENT_PROGRAM));
    })()`),
  );
  await check('records the screen into a file that plays', record);
  await check('comes back after the overlay page crashes', async () => {
    const loaded = new Promise(r => state.overlay.webContents.once('did-finish-load', r));
    state.overlay.webContents.forcefullyCrashRenderer();
    await loaded;
    await until(() => state.engine !== 'starting', 120);
    return newPictures();
  });
  await picture(state.control, 'app.png');
  await check('finds the movie box by itself', () => findsBoxes(port));
  if (onWindows) await check('captures a window, also after it was closed and opened again', separateWindow);
}

async function record() {
  settings().patch({ record: { quality: 'small', folder: path.join(dir, 'videos') } });
  await ask('record');
  if (!(await until(() => state.recording?.phase === 'on', 30))) throw new Error('did not start');
  await sleep(4000);
  await ask('record');
  if (!(await until(() => !state.recording, 40))) throw new Error('did not stop');
  // FFmpeg tells what is in the file, and then complains that it has nothing to do.
  const { stderr } = spawnSync(sync.film().exe, ['-hide_banner', '-i', state.lastRecording]);
  const [, seconds] = /Duration: 00:00:([\d.]+)/.exec(stderr) || [];
  if (!(seconds > 3 && seconds < 12)) throw new Error(`length ${seconds}: ${stderr}`);
  const kinds = [...String(stderr).matchAll(/(?:Video|Audio): (\w+)/g)].map(m => m[1]).join(' and ');
  const left = fs.readdirSync(path.dirname(state.lastRecording));
  if (left.length !== 1) throw new Error('left behind: ' + left);
  return `${seconds} s of ${kinds}, ${path.extname(state.lastRecording)}`;
}

async function findsBoxes(port) {
  settings().patch({ crop: structuredClone(DEFAULTS.crop) });
  player.open(`http://localhost:${port}/movie`, settings());
  await newPictures();
  await ask('findBoxes', true);
  if (!(await until(() => !state.boxes.looking, 90))) throw new Error('did not finish');
  const { x, y, w, h } = settings().cfg.crop.film;
  const text = [x, y, w, h].map(n => n.toFixed(2)).join(' ');
  if ([x - 0.5, y - 0.5, w - 0.4, h - 0.4].some(n => Math.abs(n) > 0.04))
    throw new Error(`${state.boxes.text} ${text}`);
  const found = state.boxes.text;
  await ask('undoBoxes');
  if (Math.abs(settings().cfg.crop.film.x - DEFAULTS.crop.film.x) > 1e-6) throw new Error('undo did nothing');
  return `${found} ${text}`;
}

async function separateWindow() {
  const script = `Add-Type -AssemblyName System.Windows.Forms
    $f = New-Object Windows.Forms.Form; $f.Text = 'Smoke window'; $f.Width = 640; $f.Height = 400; $f.TopMost = $true
    $t = New-Object Windows.Forms.Timer; $t.Interval = 60; $script:i = 0
    $t.Add_Tick({ $script:i += 9; $f.BackColor = [Drawing.Color]::FromArgb(($script:i % 255), 90, 160) })
    $t.Start(); [void]$f.ShowDialog()`;
  const open = () => spawn('powershell.exe', ['-NoProfile', '-Command', script]);
  let p = open();
  try {
    const w = await until(async () => (await ask('windows')).find(x => x.name === 'Smoke window'), 30);
    if (!w) throw new Error('window not listed');
    await ask('useWindow', w);
    await newPictures();
    p.kill();
    await sleep(3000);
    p = open();
    await until(() => state.source.id !== w.id, 40);
    if (state.source.id === w.id) throw new Error('the new window was not found');
    return await newPictures();
  } finally {
    p.kill();
  }
}

app
  .whenReady()
  .then(async () => {
    await windowsAndEngine();
    await videoReader();
    await plexChannel();
    await controls();
    if (onWindows) await check('Windows media controls answer', helperAnswers);
    await reactions();
    await check('no errors on any page', () => {
      const real = problems.filter(x => !/favicon|DevTools|ERR_ABORTED/.test(x));
      if (real.length) throw new Error(real.join(' | '));
      return true;
    });
    console.log(failed ? `${failed} failed` : 'All good');
    app.exit(failed ? 1 : 0);
  })
  .catch(e => {
    console.log('FAIL ', e);
    app.exit(1);
  });
