// The matcher is tested on a film made of moving shapes and hard cuts, so no video files are needed.
import test from 'node:test';
import assert from 'node:assert/strict';
const { Track, Motion, match, locate, fitBox, N, W, H } = await import('../src/ui/sync-core.js');
const { Sync } = await import('../src/ui/sync.js');

const rnd = n => {
  const x = Math.sin(n * 91.7 + 3.1) * 43758.5453;
  return x - Math.floor(x);
};
// One picture of the made-up film at time t, with black bars top and bottom.
function film(t, { washed = false, cut = 0 } = {}) {
  const f = Math.floor(t * 24) / 24,
    shot = Math.floor(f / 3.7),
    g = new Uint8Array(N),
    s = k => rnd(shot * 13 + k);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const yy = y + cut,
        u = x / W,
        v = yy / H;
      let p = 0;
      if (v > 0.12 && v < 0.88) {
        p =
          40 +
          60 * s(1) +
          50 *
            Math.sin(u * (4 + 6 * s(2)) + f * (0.6 + s(3)) + s(4) * 6) *
            Math.cos(v * (5 + 5 * s(5)) - f * 0.5);
        for (let b = 0; b < 3; b++) {
          const bx = 0.5 + 0.4 * Math.sin(f * (0.5 + s(6 + b)) + b * 2 + s(9) * 6),
            by = 0.5 + 0.25 * Math.cos(f * (0.7 + s(10 + b)) + b);
          if (Math.hypot((u - bx) * 1.7, v - by) < 0.13) p = 90 + 160 * s(14 + b);
        }
      }
      if (washed) p = p * 0.75 + 26;
      g[y * W + x] = Math.max(0, Math.min(255, p));
    }
  return g;
}
const record = (from, to, step, shift = 0, opt) => {
  const t = new Track();
  for (let x = from; x < to; x += step) t.push(x + shift, film(x, opt));
  return t;
};

test('finds the shift between a washed-out reaction and the film to within a frame', () => {
  const r = match(record(20, 40, 1 / 30, 500, { washed: true }), record(5, 45, 1 / 31));
  assert.ok(r.ok);
  assert.ok(Math.abs(r.D + 500) < 0.042, String(r.D));
});
test('finds a scene from loose key pictures', () => {
  const spots = locate(record(130, 150, 1 / 30, 900, { washed: true }), record(0, 260, 2.1));
  assert.ok(spots.length);
  assert.ok(Math.abs(spots[0].D + 900) < 0.3, JSON.stringify(spots));
});
test('does not match a different film', () => {
  const other = new Track();
  for (let x = 0; x < 20; x += 1 / 30) other.push(x, film(x + 5000));
  assert.equal(match(other, record(0, 40, 1 / 24)).ok, false);
});
test('copes with a Movie box that cuts off part of the picture', () => {
  const a = record(20, 40, 1 / 30, 0, { washed: true, cut: 7 }),
    b = record(28, 42, 1 / 24),
    f = fitBox(a, b, 0);
  assert.ok(f && f.look > 0.8, JSON.stringify(f));
  const r = match(a, b, [4, 8], f.box, true);
  assert.ok(r.ok);
  assert.ok(Math.abs(r.D) < 0.06, String(r.D));
});
test('notices when the film stops', () => {
  const m = new Motion();
  let t = 0;
  for (; t < 5; t += 1 / 30) m.push(t, film(t));
  const g = film(5);
  for (; t < 7; t += 1 / 30) m.push(t, g);
  assert.ok(m.stillFor(t) > 1.5 && m.stillFor(t) < 2.3, String(m.stillFor(t)));
});
test('jumps Plex to the scene once, checks twice and follows a pause', async () => {
  let t = 1e6,
    plex = 5,
    playing = true,
    speed = 1;
  const t0 = t,
    q = [],
    sent = [],
    said = [],
    later = (d, f) => q.push([t + d, f]);
  const at = T => (T < 45 ? 60 + T : T < 53 ? 105 : 60 + T - 8); // the reactor pauses for 8 seconds
  const s = new Sync({
    react() {},
    trim() {},
    pair() {},
    say: m => said.push(m.text),
    plex: (c, a) => {
      sent.push(c);
      later(0.15, () => {
        if (c === 'seek') plex = a;
        if (c === 'pause') playing = false;
        if (c === 'play') playing = true;
        if (c === 'speed') speed = a;
      });
    },
    film: (kind, a, b) =>
      new Promise(ok =>
        later(0.5, () => {
          const T = [],
            st = kind === 'dense' ? 1 / 24 : 2.1;
          for (let x = Math.ceil(Math.max(0, a) / st) * st; x < Math.min(b, 260); x += st) T.push(x);
          const px = new Uint8Array(T.length * N);
          T.forEach((x, i) => px.set(film(x), i * N));
          ok({ n: T.length, t: Float64Array.from(T), px });
        }),
      ),
  });
  s.T = t;
  s.setSource('window');
  s.setFilm({ ready: true });
  s.setAuto(true, 30);
  let shot = 0,
    tick = 0;
  while (t - t0 < 75) {
    t += 0.02;
    const T = t - t0;
    for (let i = q.length - 1; i >= 0; i--) if (q[i][0] <= t) q.splice(i, 1)[0][1]();
    if (playing) plex += 0.02 * speed;
    s.setPlex(
      { kind: 'mpv', playing, paused: !playing, pos: plex, at: t, canSeek: true, canSpeed: true, speed },
      t,
    );
    if (t >= shot) {
      shot = t + 1 / 25;
      s.onReact(t, film(at(T - 0.045), { washed: true }));
    }
    if (t >= tick) {
      tick = t + 0.04;
      s.tick(t);
      for (let i = 0; i < 12; i++) await null;
    }
  }
  assert.equal(sent.filter(c => c === 'seek').length, 1, sent.join());
  assert.ok(sent.includes('pause') && sent.includes('play'), sent.join());
  assert.ok(said.includes('In sync, checked twice'), said.join('; '));
  assert.ok(Math.abs(at(75) - plex) < 0.08, String(at(75) - plex));
});
