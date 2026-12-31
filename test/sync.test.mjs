import test from 'node:test';
import assert from 'node:assert/strict';
import { film } from './film.mjs';
import { SIZE } from '../src/ui/track.js';
import { Sync } from '../src/ui/sync.js';

// Plays a reaction and Plex side by side on a made-up clock. at(T) is where the reactor's film is after T
// seconds. during(sync, T) runs before each step.
// screen: whether the Plex window can be seen as well, a few times a second and a little late.
async function play({
  seconds,
  at,
  plexFrom,
  screen = false,
  broken = () => false,
  before = () => {},
  during = () => {},
}) {
  const begin = 1e6;
  const plex = { pos: plexFrom, playing: true, speed: 1 };
  const sent = [];
  const said = [];
  const reads = [];
  let later = [];
  let now = begin;
  const after = (delay, run) => later.push({ at: now + delay, run });
  const obey = (command, value) => {
    if (command === 'seek') plex.pos = value;
    if (command === 'speed') plex.speed = value;
    if (command === 'pause' || command === 'play') plex.playing = command === 'play';
  };
  const readFilm = (kind, from, to) => {
    reads.push({ kind, from, to, at: now - begin });
    if (broken(now - begin)) return { n: 0, err: 'the connection was lost' };
    const step = { dense: 1 / 24, light: 1 / 12 }[kind] || 2.1;
    const t = [];
    for (let x = Math.ceil(Math.max(0, from) / step) * step; x < Math.min(to, 900); x += step) t.push(x);
    const px = new Uint8Array(t.length * SIZE);
    t.forEach((x, i) => px.set(film(x), i * SIZE));
    return { n: t.length, t: Float64Array.from(t), px };
  };
  const sync = new Sync({
    react() {},
    trim() {},
    pair() {},
    say: m => said.push(m.text),
    plex: (command, value) => {
      sent.push(command);
      after(0.15, () => obey(command, value));
    },
    film: (...ask) => new Promise(done => after(0.5, () => done(readFilm(...ask)))),
  });
  sync.time = now;
  sync.setSource('window');
  sync.setFilm({ ready: true });
  before(sync);

  let pictureAt = 0;
  let screenAt = 0;
  let tickAt = 0;
  while (now - begin < seconds) {
    now += 0.02;
    const T = now - begin;
    during(sync, T, plex);
    const due = later.filter(l => l.at <= now);
    later = later.filter(l => l.at > now);
    for (const { run } of due) run();
    if (plex.playing) plex.pos += 0.02 * plex.speed;
    const { pos, playing, speed } = plex;
    sync.setPlex(
      { kind: 'mpv', playing, paused: !playing, pos, at: now, canSeek: true, canSpeed: true, speed },
      now,
    );
    if (now >= pictureAt) {
      pictureAt = now + 1 / 25;
      sync.onReact(now, film(at(T - 0.045), { washed: true }));
    }
    if (screen && now >= screenAt) {
      screenAt = now + 0.2 + 0.03 * Math.sin(now * 7);
      sync.onPlex(now, film(plex.pos - 0.08));
    }
    if (now >= tickAt) {
      tickAt = now + 0.04;
      sync.tick(now);
      for (let i = 0; i < 20; i++) await null; // let answers arrive
    }
  }
  return { sync, sent, said, reads, off: at(seconds) - plex.pos };
}
const seeks = sent => sent.filter(c => c === 'seek').length;

test('jumps Plex to the scene once, checks twice and follows a pause', async () => {
  const paused = T => (T < 45 ? 60 + T : T < 53 ? 105 : 52 + T); // for 8 seconds
  const { sent, said, off } = await play({
    seconds: 75,
    plexFrom: 5,
    at: paused,
    before: s => s.setAuto(true),
  });
  assert.equal(seeks(sent), 1, sent.join());
  assert.ok(sent.includes('pause') && sent.includes('play'), sent.join());
  assert.ok(said.includes('In sync, checked twice'), said.join('; '));
  assert.ok(Math.abs(off) < 0.08, String(off));
});
test('one press of Sync now is enough, and it leaves Plex alone afterwards', async () => {
  const { sent, said, sync } = await play({
    seconds: 45,
    plexFrom: 100,
    at: T => 60 + T,
    before: s => s.now(),
  });
  assert.equal(seeks(sent), 1, sent.join());
  assert.equal(said.at(-1), 'In sync, checked twice');
  assert.equal(sync.want, null);
});
test('a search for the last reaction does not count for the next one', async () => {
  let shiftAfter;
  await play({
    seconds: 9,
    plexFrom: 5,
    at: T => 60 + T,
    before: s => s.now(),
    during: (s, T) => {
      if (s.searching && s.source === 'window') s.setSource('player'); // picked while it was looking
      if (T > 8.9) shiftAfter = s.shift;
    },
  });
  assert.equal(shiftAfter, null);
});
test('looking again does not read the same part of the file again', async () => {
  // For 20 seconds the reaction shows something that is not in the file.
  const at = T => (T < 20 ? 5000 + T : 60 + T);
  const { reads, said } = await play({ seconds: 45, plexFrom: 100, at, before: s => s.now() });
  const parts = reads.filter(r => r.kind === 'keys').sort((a, b) => a.from - b.from);
  assert.ok(parts.length > 2);
  for (let i = 1; i < parts.length; i++)
    assert.ok(parts[i].from >= parts[i - 1].to - 1e-6, JSON.stringify(parts));
  assert.equal(said.at(-1), 'In sync, checked twice');
});
test('a part that could not be read is read again', async () => {
  const at = T => (T < 20 ? 5000 + T : 60 + T);
  const { reads, said } = await play({
    seconds: 45,
    plexFrom: 100,
    at,
    broken: T => T < 12,
    before: s => s.now(),
  });
  assert.ok(reads.filter(r => r.kind === 'keys').length > 6);
  assert.equal(said.at(-1), 'In sync, checked twice');
});

const videoRead = reads => reads.reduce((sum, r) => sum + (r.kind === 'keys' ? 0 : r.to - r.from), 0);
const auto = s => s.setAuto(true);
test('a skip in Plex by accident is put right soon', async () => {
  let done = false;
  const { off } = await play({
    seconds: 85,
    plexFrom: 60,
    at: T => 60 + T,
    screen: true,
    before: auto,
    during: (s, T, plex) => {
      if (T < 60 || done) return;
      done = true;
      plex.pos += 30;
    },
  });
  assert.ok(Math.abs(off) < 0.1, String(off));
});
test('while nothing changes, looking at the screen saves reading the file', async () => {
  const run = screen => play({ seconds: 240, plexFrom: 60, at: T => 60 + T, screen, before: auto });
  const [seen, unseen] = [await run(true), await run(false)];
  const late = ({ reads }) => videoRead(reads.filter(r => r.at > 40));
  assert.equal(late(seen), 0, JSON.stringify(seen.reads.filter(r => r.at > 40)));
  assert.ok(late(unseen) > 0 && late(unseen) < 30, String(late(unseen)));
  for (const { off } of [seen, unseen]) assert.ok(Math.abs(off) < 0.08, String(off));
});
for (const jump of [0.4, -0.6, 3, -20, 45])
  test(`a jump of ${jump} s in the reaction is noticed and followed soon`, async () => {
    let since = null;
    const at = T => 100 + T + (T < 60 ? 0 : jump);
    const { off, sync } = await play({
      seconds: 110,
      plexFrom: 100,
      at,
      screen: true,
      before: auto,
      during: (s, T) => {
        const near = s.plex.pos != null && Math.abs(at(T) - s.plex.pos) < 0.12;
        if (T > 60.5 && !near) since = T;
      },
    });
    assert.ok(Math.abs(off) < 0.1, `${off} ${sync.text}`);
    assert.ok(since - 60 < 32, `took ${(since - 60).toFixed(1)} s`);
    console.log(`jump ${jump}: together again after ${(since - 60).toFixed(1)} s, off ${off.toFixed(3)}`);
  });
test('the two pictures are compared, also when the file could be read only later', async () => {
  let clear = 0;
  await play({
    seconds: 70,
    plexFrom: 60,
    at: T => 60 + T,
    screen: true,
    before: s => {
      s.setFilm({ ready: false, text: 'Opening the video' });
      auto(s);
      const compare = s.compareScreens.bind(s);
      s.compareScreens = (...tracks) => {
        const found = compare(...tracks);
        if (found.ok) clear++;
        return found;
      };
    },
    during: (s, T) => {
      if (T > 6 && !s.film.ready) s.setFilm({ ready: true });
    },
  });
  assert.ok(clear >= 4, `only ${clear} clear answers`);
});
test('the next episode is found by itself', async () => {
  let started = false;
  const at = T => (T < 50 ? 60 + T : 300 + T);
  const { off, sync } = await play({
    seconds: 80,
    plexFrom: 60,
    at,
    screen: true,
    before: auto,
    during: (s, T, plex) => {
      if (T < 50 || started) return;
      started = true;
      plex.pos = at(T) - 5;
      s.setPlex({ file: 'one', pos: plex.pos }, 1e6 + T);
      s.setPlex({ file: 'two', pos: plex.pos }, 1e6 + T);
      s.setFilm({ ready: false, text: 'Opening the video' });
      s.setFilm({ ready: true });
    },
  });
  assert.ok(Math.abs(off) < 0.15, `${off} ${sync.text}`);
});
test('a movie that is not there does not keep the PC busy', async () => {
  const { reads, said } = await play({ seconds: 180, plexFrom: 60, at: T => 5000 + 3 * T, before: auto });
  assert.ok(videoRead(reads) < 260, `read ${videoRead(reads).toFixed(0)} s of video`);
  assert.ok(!said.some(s => s.startsWith('In sync')), said.join(' | '));
});
