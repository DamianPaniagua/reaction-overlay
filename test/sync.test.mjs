import test from 'node:test';
import assert from 'node:assert/strict';
import { film } from './film.mjs';
import { SIZE } from '../src/ui/track.js';
import { Sync } from '../src/ui/sync.js';

// Plays a reaction and Plex side by side on a made-up clock. at(T) is where the reactor's film is after T
// seconds. during(sync, T) runs before each step.
async function play({ seconds, at, plexFrom, broken = () => false, before = () => {}, during = () => {} }) {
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
    reads.push({ kind, from, to });
    if (broken(now - begin)) return { n: 0, err: 'the connection was lost' };
    const step = kind === 'dense' ? 1 / 24 : 2.1;
    const t = [];
    for (let x = Math.ceil(Math.max(0, from) / step) * step; x < Math.min(to, 260); x += step) t.push(x);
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
  let tickAt = 0;
  while (now - begin < seconds) {
    now += 0.02;
    const T = now - begin;
    during(sync, T);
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
    before: s => s.setAuto(true, 30),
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
