// Two film strips: the reactor's on top, Plex below. Each cell is one second of the film and has its own
// shade, the same in both strips, so when the two are in sync the shades line up under the needle.
let PLEX, DARK, LINE, EDGE;
const shade = n => {
  const x = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return x - Math.floor(x);
};
const mix = (a, b, k) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * k)).join(',')})`;
const HIS = [10, 132, 255],
  calm = matchMedia('(prefers-reduced-motion: reduce)');
export class Strip {
  constructor(cv) {
    this.colors();
    this.cv = cv;
    this.g = cv.getContext('2d');
    this.pos = 100;
    this.gap = null;
    this.shown = null;
    this.play = false;
    this.at = performance.now();
    this.phase = 'off';
    this.span = 14;
    const loop = t => {
      this.draw(t);
      calm.matches ? setTimeout(() => loop(performance.now()), 400) : requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
  colors() {
    const l = document.documentElement.dataset.theme === 'light';
    PLEX = l ? [72, 72, 76] : [235, 235, 240];
    DARK = l ? [229, 229, 234] : [44, 44, 46];
    LINE = l ? '#1d1d1f' : '#fff';
    EDGE = l ? '#fff' : '#1c1c1e';
  }
  update(d) {
    if (d.pos != null) {
      this.pos = d.pos;
      this.at = performance.now();
    }
    this.gap = d.gap;
    this.play = !!d.playing;
    this.frozen = !!d.frozen;
  }
  set(phase, kind) {
    this.phase = phase;
    this.kind = kind;
  }
  draw(t) {
    const cv = this.cv,
      r = cv.getBoundingClientRect();
    if (!r.width) return;
    const k = devicePixelRatio,
      W = Math.round(r.width * k),
      H = Math.round(r.height * k);
    if (cv.width !== W || cv.height !== H) {
      cv.width = W;
      cv.height = H;
    }
    const g = this.g,
      known = this.gap != null,
      dt = Math.min(0.1, (t - (this.last || t)) / 1000);
    this.last = t;
    if (known)
      this.shown = this.shown == null ? this.gap : this.shown + (this.gap - this.shown) * Math.min(1, dt * 7);
    else this.shown = null;
    const want = Math.min(420, Math.max(14, Math.abs(this.shown || 0) * 2.8));
    this.span += (want - this.span) * Math.min(1, dt * 3.5);
    const now = this.pos + (this.play ? (t - this.at) / 1000 : 0),
      px = W / this.span,
      step = this.span > 200 ? 30 : this.span > 70 ? 10 : this.span > 30 ? 4 : 1,
      mid = W / 2;
    g.clearRect(0, 0, W, H);
    const pad = 3 * k,
      rowH = (H - pad * 2 - 4 * k) / 2,
      locked = known && Math.abs(this.shown) < 0.12 && !this.frozen;
    const row = (y, pos, base, dim, live) => {
      for (let n = Math.floor((pos - this.span / 2) / step) - 1; n * step < pos + this.span / 2 + step; n++) {
        const x = mid + (n * step - pos) * px,
          w = step * px - 2 * k;
        if (w < 1) continue;
        const a = shade(n + (live ? 0 : 977));
        g.globalAlpha = dim;
        g.fillStyle = mix(DARK, base, 0.12 + a * a * 0.88);
        g.beginPath();
        g.roundRect(x, y, w, rowH, 3 * k);
        g.fill();
      }
      g.globalAlpha = 1;
    };
    const drift = calm.matches ? 0 : t / 1000;
    if (this.phase === 'find' && !known) row(pad, now + Math.sin(drift * 1.3) * 5 + 3, HIS, 0.8, false);
    else
      row(
        pad,
        known ? now + this.shown : 40 + (this.phase === 'off' ? 0 : drift),
        HIS,
        known ? 1 : 0.35,
        known,
      );
    row(pad + rowH + 4 * k, now, PLEX, this.kind ? (known ? 1 : 0.7) : 0.35, true);
    g.fillStyle = EDGE;
    g.fillRect(mid - 3 * k, 0, 6 * k, H);
    g.fillStyle = locked ? '#30d158' : LINE;
    g.fillRect(mid - 1.5 * k, 0, 3 * k, H);
  }
}
