// Works out how far apart two pictures of the same film are, by comparing small grey copies of each.
// Every picture is stored with its own "film clock", which only runs while that film is moving.
export const W = 64,
  H = 36,
  N = W * H;
const DW = 24,
  DH = 14,
  DN = DW * DH;

export class Track {
  constructor(cap = 7200) {
    this.cap = cap;
    this.c = new Float64Array(cap);
    this.px = new Uint8Array(cap * N);
    this.clear();
  }
  clear() {
    this.n = 0;
    this.head = 0;
  }
  push(c, g) {
    if (this.n) {
      const l = this.last();
      if (c < l - 1 || c > l + 20) this.clear();
      else if (c <= l + 0.004) return;
    }
    this.c[this.head] = c;
    this.px.set(g, this.head * N);
    this.head = (this.head + 1) % this.cap;
    if (this.n < this.cap) this.n++;
  }
  idx(i) {
    return (this.head - this.n + i + this.cap) % this.cap;
  } // i = 0 is the oldest
  clock(i) {
    return this.c[this.idx(i)];
  }
  last() {
    return this.n ? this.clock(this.n - 1) : -Infinity;
  }
  first() {
    return this.n ? this.clock(0) : Infinity;
  }
  near(c) {
    let a = 0,
      b = this.n - 1;
    while (a < b) {
      const m = (a + b) >> 1;
      if (this.clock(m) < c) a = m + 1;
      else b = m;
    }
    return a > 0 && c - this.clock(a - 1) < this.clock(a) - c ? a - 1 : a;
  }
  // The part of the picture that changes over time. Black bars, washed-out bars and slivers of the room do not.
  box() {
    const row = new Float64Array(H),
      col = new Float64Array(W),
      step = Math.max(1, (this.n / 240) | 0);
    let prev = -1;
    for (let i = 0; i < this.n; i += step) {
      if (prev >= 0 && this.clock(i) - this.clock(prev) < 0.4) continue;
      if (prev >= 0) {
        const o = this.idx(i) * N,
          q = this.idx(prev) * N;
        for (let y = 0; y < H; y++)
          for (let x = 0; x < W; x++) {
            const d = Math.min(24, Math.abs(this.px[o + y * W + x] - this.px[q + y * W + x]));
            row[y] += d;
            col[x] += d;
          }
      }
      prev = i;
    }
    const cut = a => {
      const m = Array.from(a).sort((x, y) => x - y)[a.length >> 1] * 0.3;
      let s = 0,
        e = a.length - 1;
      while (s < e && a[s] <= m) s++;
      while (e > s && a[e] <= m) e--;
      return [s, e + 1];
    };
    let [y0, y1] = cut(row),
      [x0, x1] = cut(col);
    if (y1 - y0 < H * 0.5) {
      y0 = 0;
      y1 = H;
    }
    if (x1 - x0 < W * 0.5) {
      x0 = 0;
      x1 = W;
    }
    return [x0, y0, x1, y1];
  }
}
// Average down to 24x14 inside the box, then even out brightness and contrast.
function describe(px, o, b, out, k) {
  const [x0, y0, x1, y1] = b,
    sx = (x1 - x0) / DW,
    sy = (y1 - y0) / DH;
  let m = 0,
    p = k * DN;
  for (let y = 0; y < DH; y++)
    for (let x = 0; x < DW; x++) {
      const fy = Math.min(H - 1.001, Math.max(0, y0 + (y + 0.5) * sy - 0.5)),
        fx = Math.min(W - 1.001, Math.max(0, x0 + (x + 0.5) * sx - 0.5));
      const iy = fy | 0,
        ix = fx | 0,
        ay = fy - iy,
        ax = fx - ix,
        q = o + iy * W + ix;
      const v =
        (px[q] * (1 - ax) + px[q + 1] * ax) * (1 - ay) + (px[q + W] * (1 - ax) + px[q + W + 1] * ax) * ay;
      out[p++] = v;
      m += v;
    }
  m /= DN;
  let s = 0;
  for (let i = p - DN; i < p; i++) {
    out[i] -= m;
    s += out[i] * out[i];
  }
  s = Math.sqrt(s);
  const inv = s > 25 ? 1 / s : 0;
  for (let i = p - DN; i < p; i++) out[i] *= inv;
  return s;
}
const dot = (a, i, b, j) => {
  let s = 0;
  i *= DN;
  j *= DN;
  for (let k = 0; k < DN; k++) s += a[i + k] * b[j + k];
  return s;
};
function prep(t, b = t.box()) {
  const d = new Float32Array(t.n * DN);
  for (let i = 0; i < t.n; i++) describe(t.px, t.idx(i) * N, b, d, i);
  return { t, d };
}

// Slide the newest `secs` of A along all of B. Returns the shift D, where clock(B) = clock(A) + D.
function slide(A, B, secs) {
  const a = A.t,
    b = B.t,
    end = a.last(),
    i0 = a.near(end - secs),
    pick = [];
  if (end - a.first() < secs * 0.9) return null;
  for (let c = a.clock(i0); c <= end; c += 0.2) {
    const i = a.near(c);
    if (pick[pick.length - 1] !== i) pick.push(i);
  }
  const lo = b.first() - a.clock(i0),
    hi = b.last() - end,
    S = [];
  if (hi < lo) return null;
  const at = D => {
    let s = 0;
    for (const i of pick) s += dot(A.d, i, B.d, b.near(a.clock(i) + D));
    return s / pick.length;
  };
  for (let D = lo; D <= hi + 1e-9; D += 0.08) S.push([D, at(D)]);
  if (!S.length) return null;
  const top = S.reduce((x, y) => (y[1] > x[1] ? y : x));
  let rival = 0;
  for (const [D, s] of S) if (Math.abs(D - top[0]) > 0.8 && s > rival) rival = s;

  // Fine step: look only at what changes over time, which pins the shift to a fraction of a frame.
  const all = [];
  for (let i = i0; i < a.n; i++) all.push(i);
  const mx = new Float32Array(DN);
  for (const i of all) for (let k = 0; k < DN; k++) mx[k] += A.d[i * DN + k] / all.length;
  let ex = 0;
  const X = new Float32Array(all.length * DN);
  all.forEach((i, r) => {
    for (let k = 0; k < DN; k++) {
      const v = A.d[i * DN + k] - mx[k];
      X[r * DN + k] = v;
      ex += v * v;
    }
  });
  const my = new Float32Array(DN);
  const fine = D => {
    my.fill(0);
    const js = all.map(i => b.near(a.clock(i) + D));
    for (const j of js) for (let k = 0; k < DN; k++) my[k] += B.d[j * DN + k] / js.length;
    let xy = 0,
      yy = 0;
    js.forEach((j, r) => {
      for (let k = 0; k < DN; k++) {
        const y = B.d[j * DN + k] - my[k];
        xy += X[r * DN + k] * y;
        yy += y * y;
      }
    });
    return xy / (Math.sqrt(ex * yy) + 1e-6);
  };
  let best = [top[0], -1];
  const F = [];
  for (let D = top[0] - 0.24; D <= top[0] + 0.2401; D += 0.01) {
    if (D < lo - 0.05 || D > hi + 0.05) continue;
    const s = fine(D);
    F.push([D, s]);
    if (s > best[1]) best = [D, s];
  }
  // Centre of the peak, steadier than its single highest point.
  const floor = best[1] - 0.25 * (best[1] - Math.min(...F.map(f => f[1])));
  let sw = 0,
    sd = 0;
  for (const [D, s] of F)
    if (s > floor && Math.abs(D - best[0]) < 0.1) {
      sw += s - floor;
      sd += (s - floor) * D;
    }
  const D = sw ? sd / sw : best[0],
    side = Math.max(fine(D - 0.2), fine(D + 0.2));
  return {
    D,
    look: top[1],
    move: best[1],
    energy: Math.sqrt(ex / all.length),
    margin: top[1] - rival,
    sharp: best[1] - side,
    secs,
    edge: D > hi - 0.02,
  };
}
const sure = r => r && r.look > 0.72 && r.move > 0.55 && r.energy > 0.1 && r.sharp > 0.035 && r.margin > 0.03;
export function match(react, plex, spans = [4, 8, 16], fit = null, near = false) {
  // near: the spot was already picked out of the file, so a slow, calm shot that agrees almost perfectly is good enough.
  const calm = r =>
    near && r && r.look > 0.94 && r.move > 0.94 && r.energy > 0.1 && r.sharp > 0.005 && r.margin > 0.035;
  if (react.n < 20 || plex.n < 20) return { ok: false, why: 'warming' };
  const R = prep(react),
    P = prep(plex, fit || undefined);
  let best = null;
  for (const secs of spans) {
    const x = slide(R, P, secs),
      y0 = slide(P, R, secs),
      y = y0 && { ...y0, D: -y0.D };
    const pair = [x, y]
      .filter(r => sure(r) || calm(r))
      .sort((a, b) => b.look + b.move - (a.look + a.move))[0];
    if (pair) return { ok: true, ...pair };
    for (const r of [x, y]) if (r && (!best || r.look + r.move > best.look + best.move)) best = r;
  }
  return { ok: false, why: best && best.look > 0.72 ? 'still' : 'none', best };
}

// Notices when a film stops moving, e.g. the reactor paused it to talk.
export class Motion {
  constructor() {
    this.q = [];
    this.still = 0;
    this.moved = 0;
    this.level = 0;
  }
  push(t, g) {
    const q = this.q;
    let old = null;
    for (const e of q)
      if (t - e.t >= 0.2) old = e;
      else break;
    if (old) {
      let s = 0;
      for (let i = 0; i < N; i++) s += Math.abs(g[i] - old.g[i]);
      this.level = s / N;
      if (this.level > 0.28) this.moved = t;
    } else if (!q.length) this.moved = t;
    q.push({ t, g: g.slice() });
    while (q.length && t - q[0].t > 0.45) q.shift();
  }
  stillFor(t) {
    return t - this.moved;
  }
}

// Is the reactor's film stuck on an older moment while Plex has moved on? Compares its latest picture with
// Plex at the moment it went still and Plex at the moment it should be on by now.
const one = new Float32Array(DN),
  two = new Float32Array(DN),
  three = new Float32Array(DN);
let boxes = null,
  boxAt = 0;
export function stuck(react, g, plex, cThen, cNow, t, fit = null) {
  if (plex.n < 20 || cThen < plex.first() || cNow > plex.last() + 0.3) return null;
  if (!boxes || t - boxAt > 5 || t < boxAt) {
    boxes = [react.box(), plex.box()];
    boxAt = t;
  }
  describe(g, 0, boxes[0], one, 0);
  const frame = (c, out) => describe(plex.px, plex.idx(plex.near(c)) * N, fit || boxes[1], out, 0);
  frame(cThen, two);
  frame(cNow, three);
  return dot(one, 0, two, 0) - dot(one, 0, three, 0);
}

/* ---- finding the scene inside the video file ---- */
const bent = new Uint8Array(256); // HDR brightness -> roughly what an ordinary screen shows
for (let i = 0; i < 256; i++) {
  const e = Math.pow(i / 255, 1 / 78.84),
    L = 10000 * Math.pow(Math.max(e - 0.8359, 0) / (18.8516 - 18.6875 * e), 1 / 0.1593);
  bent[i] = Math.min(255, 255 * Math.pow(Math.min(1, (1.6 * L) / (L + 150)), 1 / 2.2));
}
export function toTrack(f, hdr) {
  const t = new Track(Math.max(2, f.n));
  for (let i = 0; i < f.n; i++) {
    const g = f.px.subarray(i * N, i * N + N);
    t.push(f.t[i], hdr ? g.map(v => bent[v]) : g);
  }
  return t;
}

// react: the reaction's last moments. keys: loose pictures from the file. Returns the best few shifts to check closely.
export function locate(react, keys, fit = null) {
  if (react.n < 20 || keys.n < 1) return [];
  const R = prep(react),
    K = prep(keys, fit || undefined),
    end = react.last(),
    start = Math.max(react.first(), end - 45),
    all = [];
  for (let D = keys.first() - end; D <= keys.last() - start; D += 0.1) {
    let s = 0,
      n = 0;
    for (let j = 0; j < keys.n; j++) {
      const c = keys.clock(j) - D;
      if (c < start || c > end) continue;
      const i = react.near(c);
      if (Math.abs(react.clock(i) - c) > 0.3) continue;
      s += Math.max(-0.2, dot(R.d, i, K.d, j));
      n++;
    }
    if (n) all.push([D, s / n - 0.22 / n, n]);
  }
  all.sort((a, b) => b[1] - a[1]);
  const out = [];
  for (const c of all) {
    if (c[1] < 0.32 || out.length >= 6) break;
    if (!out.some(o => Math.abs(o[0] - c[0]) < 1)) out.push(c);
  }
  return out.map(([D, score]) => ({ D, score }));
}

// The Movie box may cut off part of the movie. Given a likely shift, work out which part of the
// film the box really shows, by nudging the edges until the pictures agree best.
export function fitBox(react, film, D) {
  const end = react.last(),
    rb = react.box(),
    pick = [],
    one = new Float32Array(DN),
    two = new Float32Array(DN);
  for (let c = end - 8; c <= end; c += 0.55) {
    const i = react.near(c),
      k = react.clock(i) + D;
    if (c >= react.first() && k >= film.first() && k <= film.last()) {
      const d = new Float32Array(DN);
      describe(react.px, react.idx(i) * N, rb, d, 0);
      pick.push([d, react.clock(i)]);
    }
  }
  if (pick.length < 5) return null;
  const score = (b, D) => {
    let s = 0;
    for (const [d, c] of pick) {
      describe(film.px, film.idx(film.near(c + D)) * N, b, two, 0);
      s += dot(d, 0, two, 0);
    }
    return s / pick.length;
  };
  let best = null;
  for (const dd of [-0.15, 0, 0.15]) {
    let b = film.box(),
      s = score(b, D + dd);
    for (const step of [5, 2.5, 1.2, 0.6])
      for (let again = true, n = 0; again && n < 6; n++) {
        again = false;
        for (let e = 0; e < 4; e++)
          for (const q of [-step, step]) {
            const c = b.slice();
            c[e] += q;
            if (
              c[0] < 0 ||
              c[1] < 0 ||
              c[2] > W ||
              c[3] > H ||
              c[2] - c[0] < W * 0.45 ||
              c[3] - c[1] < H * 0.35
            )
              continue;
            const v = score(c, D + dd);
            if (v > s + 0.001) {
              s = v;
              b = c;
              again = true;
            }
          }
      }
    if (!best || s > best.look) best = { box: b, look: s };
  }
  return best;
}
