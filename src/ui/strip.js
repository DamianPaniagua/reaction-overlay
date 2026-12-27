// Two film strips: the reactor's on top, Plex below. Each cell is one second of the film and has its own
// shade, the same in both strips, so when the two are in sync the shades line up under the needle.
const shade = n => { const x = Math.sin(n * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };
const mix = (a, b, k) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * k)).join(',')})`;
const GOLD = [255, 206, 90], CREAM = [246, 240, 224], DARK = [30, 66, 69], calm = matchMedia('(prefers-reduced-motion: reduce)');
export class Strip {
  constructor(cv) { this.cv = cv; this.g = cv.getContext('2d'); this.pos = 100; this.gap = null; this.shown = null; this.play = false; this.at = performance.now(); this.phase = 'off'; this.span = 14; const loop = t => { this.draw(t); calm.matches ? setTimeout(() => loop(performance.now()), 400) : requestAnimationFrame(loop); }; requestAnimationFrame(loop); }
  update(d) { if (d.pos != null) { this.pos = d.pos; this.at = performance.now(); } this.gap = d.gap; this.play = !!d.playing; this.frozen = !!d.frozen; }
  set(phase, kind) { this.phase = phase; this.kind = kind; }
  draw(t) {
    const cv = this.cv, r = cv.getBoundingClientRect(); if (!r.width) return; const k = devicePixelRatio, W = Math.round(r.width * k), H = Math.round(r.height * k); if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const g = this.g, known = this.gap != null, dt = Math.min(.1, (t - (this.last || t)) / 1000); this.last = t;
    if (known) this.shown = this.shown == null ? this.gap : this.shown + (this.gap - this.shown) * Math.min(1, dt * 7); else this.shown = null;
    const want = Math.min(420, Math.max(14, Math.abs(this.shown || 0) * 2.8)); this.span += (want - this.span) * Math.min(1, dt * 3.500);
    const now = this.pos + (this.play ? (t - this.at) / 1000 : 0), px = W / this.span, step = this.span > 200 ? 30 : this.span > 70 ? 10 : this.span > 30 ? 4 : 1, mid = W / 2;
    g.clearRect(0, 0, W, H); const pad = 9 * k, rowH = (H - pad * 2 - 6 * k) / 2, locked = known && Math.abs(this.shown) < .12 && !this.frozen;
    const row = (y, pos, base, dim, live) => {
      for (let n = Math.floor((pos - this.span / 2) / step) - 1; n * step < pos + this.span / 2 + step; n++) {
        const x = mid + (n * step - pos) * px, w = step * px - 2 * k; if (w < 1) continue; const a = shade(n + (live ? 0 : 977)); g.globalAlpha = dim; g.fillStyle = mix(DARK, base, .12 + a * a * .88); g.beginPath(); g.roundRect(x, y, w, rowH, 3 * k); g.fill();
      } g.globalAlpha = 1; };
    const drift = calm.matches ? 0 : t / 1000;
    if (this.phase === 'find' && !known) row(pad, now + Math.sin(drift * 1.300) * 5 + 3, GOLD, .8, false); else row(pad, known ? now + this.shown : 40 + (this.phase === 'off' ? 0 : drift), GOLD, known ? 1 : .35, known);
    row(pad + rowH + 6 * k, now, CREAM, this.kind ? (known ? 1 : .7) : .35, true);
    g.fillStyle = locked ? '#ff8d69' : '#0d2224'; g.fillRect(mid - 3 * k, 0, 6 * k, H); g.fillStyle = locked ? '#f6f0e0' : '#abc5c2'; g.fillRect(mid - 1 * k, 0, 2 * k, H);
  }
}
