'use strict';
// Smaller parts of the main program that work without a window.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'ro-parts-'));
const conf = path.join(temp, 'Plex', 'mpv.conf');
process.env.LOCALAPPDATA = temp;
fs.mkdirSync(path.dirname(conf));

const { Film, clean } = require('../src/film');
const { Plex } = require('../src/plex');
const plexConf = require('../src/plex-conf');
const { allowed } = require('../src/shortcut-rules');
const { newer } = require('../src/version');

test('newer versions', () => {
  for (const [a, b] of [
    ['v1.0.1', '1.0.0'],
    ['1.10.0', '1.9.9'],
    ['2.0.0', '1.9.9'],
  ])
    assert.ok(newer(a, b), a);
  for (const [a, b] of [
    ['v1.0.0', '1.0.0'],
    ['1.0.0', '1.0.1'],
    ['nonsense', '1.0.0'],
  ])
    assert.ok(!newer(a, b), a);
});
test('shortcuts need two held keys, or a function key', () => {
  for (const k of ['Control+Alt+S', 'Control+Shift+F9', 'F13', 'Control+Alt+Shift+Left'])
    assert.ok(allowed(k), k);
  for (const k of ['S', 'Control+S', 'Control+Control+S', 'Alt+F4+S', '', null])
    assert.ok(!allowed(k), String(k));
});
test('addresses and sign-ins never reach the screen', () => {
  const text = clean('HTTP error http://192.168.1.5:32400/library/1?X-Plex-Token=abc X-Plex-Token: abc');
  assert.ok(!/192|abc/.test(text), text);
});

test('the line in mpv.conf goes in first and comes out again', () => {
  fs.writeFileSync(conf, '[demo]\r\nvolume=50\r\n');
  assert.deepEqual(plexConf.enable(), { ok: true });
  assert.match(fs.readFileSync(conf, 'utf8'), /^input-ipc-server=reaction-overlay-plex\r\n\[demo]/);
  assert.deepEqual(plexConf.setup(), { found: true, on: true });
  assert.deepEqual(plexConf.disable(), { ok: true });
  assert.equal(fs.readFileSync(conf, 'utf8'), '[demo]\r\nvolume=50\r\n');
  assert.equal(plexConf.setup().on, false);
});
test('a control line the user already had is used and left alone', () => {
  fs.writeFileSync(conf, 'input-ipc-server=mine\r\n');
  plexConf.enable();
  assert.deepEqual(plexConf.channels(), ['mine', 'reaction-overlay-plex']);
  assert.ok(plexConf.disable().error);
  assert.equal(fs.readFileSync(conf, 'utf8'), 'input-ipc-server=mine\r\n');
});

test(
  'two requests share one download of the video reader',
  { skip: process.platform !== 'win32' },
  async () => {
    let asked = 0;
    const film = new Film(path.join(temp, 'none'), async () => {
      asked++;
      return { ok: false, status: 503 };
    });
    const results = await Promise.allSettled([film.tool(), film.tool()]);
    assert.equal(asked, 1);
    assert.ok(results.every(r => r.status === 'rejected'));
    await film.tool().catch(() => {});
    assert.equal(asked, 2, 'it can be tried again after a failure');
  },
);
test('a video that could not be read is tried again, but never twice at once', async () => {
  const film = new Film(temp, null);
  film.tool = async () => {};
  film.frames = async () => ({ n: film.works ? 5 : 0, err: 'the connection was lost' });
  const v = { path: __filename, 'time-pos': 3 };
  await film.open(v);
  assert.match(film.state.text, /connection was lost/);
  film.works = true;
  film.retry(v);
  const { opening } = film;
  film.retry(v);
  assert.equal(film.opening, opening);
  await new Promise(r => film.on('state', s => s.ready && r()));
  film.retry(v);
  assert.equal(film.opening, null);
});

test('Plex closed and opened again on the same episode is read again', async () => {
  const name = `ro-test-${process.pid}`;
  const address = process.platform === 'win32' ? `\\\\.\\pipe\\${name}` : `/tmp/${name}`;
  fs.writeFileSync(conf, `input-ipc-server=${name}\r\n`);
  plexConf.enable();
  await new Promise(r => setTimeout(r, 2100)); // the answer from before is kept for two seconds
  let socket;
  const say = (n, data) => socket.write(JSON.stringify({ event: 'property-change', name: n, data }) + '\n');
  const server = net.createServer(s => {
    socket = s.resume();
    s.on('error', () => {});
    say('path', 'C:\\episode.mkv');
    say('core-idle', false);
    say('time-pos', 12.5);
  });
  await new Promise(r => server.listen(address, r));
  const plex = new Plex();
  const files = [];
  plex.on('file', v => files.push(v.path || null));
  const until = async n => {
    for (let i = 0; files.length < n && i < 100; i++) await new Promise(r => setTimeout(r, 50));
  };
  plex.start(true);
  await until(1);
  assert.equal(plex.st.kind, 'mpv');
  assert.equal(plex.st.playing, true);
  assert.equal(plex.st.pos, 12.5);
  socket.destroy();
  await until(3);
  plex.stop();
  server.close();
  assert.deepEqual(files.slice(0, 3), ['C:\\episode.mkv', null, 'C:\\episode.mkv']);
});
