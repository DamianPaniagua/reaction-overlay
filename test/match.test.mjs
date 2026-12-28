import test from 'node:test';
import assert from 'node:assert/strict';
import { film, record } from './film.mjs';
import { Track, Motion } from '../src/ui/track.js';
import { match, locate, fitBox, stuck } from '../src/ui/match.js';

const about = (value, wanted, off) =>
  assert.ok(Math.abs(value - wanted) < off, `${value} is not within ${off} of ${wanted}`);

test('finds the shift between a washed-out reaction and the film to within a frame', () => {
  const r = match(record(20, 40, 1 / 30, 500, { washed: true }), record(5, 45, 1 / 31));
  assert.ok(r.ok);
  about(r.shift, -500, 0.042);
});
test('gives the same answer from only the last seconds of a long recording', () => {
  const long = record(0, 100, 1 / 30, 500, { washed: true });
  const part = record(88, 101, 1 / 24);
  const whole = match(long, part, [4, 8], null, true);
  const recent = match(long.tail(60), part, [4, 8], null, true);
  assert.ok(whole.ok && recent.ok);
  about(recent.shift, whole.shift, 0.001);
});
test('finds a scene from loose key pictures', () => {
  const places = locate(record(130, 150, 1 / 30, 900, { washed: true }), record(0, 260, 2.1));
  assert.ok(places.length);
  about(places[0].shift, -900, 0.3);
});
test('does not match a different film', () => {
  const other = new Track();
  for (let x = 0; x < 20; x += 1 / 30) other.push(x, film(x + 5000));
  assert.equal(match(other, record(0, 40, 1 / 24)).ok, false);
});
test('copes with a Movie box that cuts off part of the picture', () => {
  const reaction = record(20, 40, 1 / 30, 0, { washed: true, cut: 7 });
  const part = record(28, 42, 1 / 24);
  const cut = fitBox(reaction, part, 0);
  assert.ok(cut.look > 0.8, JSON.stringify(cut));
  const r = match(reaction, part, [4, 8], cut.box, true);
  assert.ok(r.ok);
  about(r.shift, 0, 0.06);
});
test('tells a paused film from one that plays on', () => {
  const reaction = record(20, 40, 1 / 30);
  const plex = record(20, 50, 1 / 24);
  assert.ok(stuck(reaction, film(40), plex, 40, 48) > 0.02); // still on 40 while Plex is on 48
  assert.ok(stuck(reaction, film(48), plex, 40, 48) < 0.02);
});
test('notices when the film stops', () => {
  const m = new Motion();
  let t = 0;
  for (; t < 5; t += 1 / 30) m.push(t, film(t));
  const last = film(5);
  for (; t < 7; t += 1 / 30) m.push(t, last);
  about(m.stillFor(t), 1.9, 0.4);
});
test('a full recording drops its oldest pictures', () => {
  const t = new Track(10);
  for (let i = 0; i < 25; i++) t.push(i / 10, film(i / 10));
  assert.equal(t.n, 10);
  about(t.first(), 1.5, 1e-9);
  assert.equal(t.near(1.94), 4);
  assert.deepEqual(t.picture(2), film(2));
});
