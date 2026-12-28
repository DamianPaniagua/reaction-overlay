// Two film strips: the reactor's on top, Plex below. Each cell is one second of the film and has its own
// shade, the same in both strips, so when the two are in sync the shades line up under the needle.
import { app } from './page.js';

const BLUE = [10, 132, 255];
const GREEN = '#30d158';
const COLORS = {
  dark: { plex: [235, 235, 240], cell: [44, 44, 46], needle: '#fff', edge: '#1c1c1e' },
  light: { plex: [72, 72, 76], cell: [229, 229, 234], needle: '#1d1d1f', edge: '#fff' },
};
const calm = matchMedia('(prefers-reduced-motion: reduce)');

const shade = n => {
  const x = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return x - Math.floor(x);
};
const mix = (a, b, part) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * part)).join(',')})`;
const secondsPerCell = span => (span > 200 ? 30 : span > 70 ? 10 : span > 30 ? 4 : 1);

export class Strip {
  constructor(canvas) {
    this.canvas = canvas;
    this.gap = null; // seconds between the two, null while it is not known
    this.shown = null; // the gap as drawn, which follows smoothly
    this.span = 14; // seconds from one end to the other
    this.position = 100;
    this.playing = false;
    this.frozen = false;
    this.phase = 'off';
    this.at = this.last = performance.now();
    this.colors();
    this.loop();
  }
  // Smooth while the window is in use, slow while Plex is.
  loop() {
    this.draw(performance.now());
    if (calm.matches || app.preview < 2) setTimeout(() => this.loop(), 500);
    else requestAnimationFrame(() => this.loop());
  }
  colors() {
    this.color = COLORS[document.documentElement.dataset.theme] || COLORS.dark;
  }
  update({ pos, gap, playing, frozen }) {
    if (pos != null) {
      this.position = pos;
      this.at = performance.now();
    }
    this.gap = gap ?? null;
    this.playing = Boolean(playing);
    this.frozen = Boolean(frozen);
  }
  set(phase, connected) {
    this.phase = phase;
    this.connected = Boolean(connected);
  }

  draw(t) {
    const box = this.canvas.getBoundingClientRect();
    if (!box.width || !app.preview) return;
    const k = devicePixelRatio;
    const [W, H] = [box.width, box.height].map(n => Math.round(n * k));
    if (this.canvas.width !== W || this.canvas.height !== H)
      Object.assign(this.canvas, { width: W, height: H });
    const g = this.canvas.getContext('2d');
    g.clearRect(0, 0, W, H);

    const known = this.gap !== null;
    const passed = Math.min(0.1, (t - this.last) / 1000);
    this.last = t;
    if (!known) this.shown = null;
    else if (this.shown === null || app.preview < 2) this.shown = this.gap;
    else this.shown += (this.gap - this.shown) * Math.min(1, passed * 7);
    const wanted = Math.min(420, Math.max(14, Math.abs(this.shown || 0) * 2.8));
    this.span += (wanted - this.span) * Math.min(1, passed * 3.5);

    const plexAt = this.position + (this.playing ? (t - this.at) / 1000 : 0);
    const drift = calm.matches ? 0 : t / 1000;
    const pad = 3 * k;
    const height = (H - pad * 2 - 4 * k) / 2;
    const top = { y: pad, height, color: BLUE };
    if (known) this.row(g, { ...top, at: plexAt + this.shown, strength: 1, match: true });
    else if (this.phase === 'find')
      this.row(g, { ...top, at: plexAt + 3 + Math.sin(drift * 1.3) * 5, strength: 0.8 });
    else this.row(g, { ...top, at: 40 + (this.phase === 'off' ? 0 : drift), strength: 0.35 });
    this.row(g, {
      y: pad + height + 4 * k,
      height,
      color: this.color.plex,
      at: plexAt,
      strength: this.connected ? (known ? 1 : 0.7) : 0.35,
      match: true,
    });

    const together = known && Math.abs(this.shown) < 0.12 && !this.frozen;
    g.fillStyle = this.color.edge;
    g.fillRect(W / 2 - 3 * k, 0, 6 * k, H);
    g.fillStyle = together ? GREEN : this.color.needle;
    g.fillRect(W / 2 - 1.5 * k, 0, 3 * k, H);
  }
  // One strip with second `at` under the needle. Without `match` its shades never line up with the other one.
  row(g, { y, height, color, at, strength, match = false }) {
    const k = devicePixelRatio;
    const pixels = this.canvas.width / this.span; // per second
    const cell = secondsPerCell(this.span);
    const width = cell * pixels - 2 * k;
    if (width < 1) return;
    g.globalAlpha = strength;
    for (let n = Math.floor((at - this.span / 2) / cell) - 1; n * cell < at + this.span / 2 + cell; n++) {
      const light = shade(match ? n : n + 977) ** 2;
      g.fillStyle = mix(this.color.cell, color, 0.12 + light * 0.88);
      g.beginPath();
      g.roundRect(this.canvas.width / 2 + (n * cell - at) * pixels, y, width, height, 3 * k);
      g.fill();
    }
    g.globalAlpha = 1;
  }
}
