// A made-up film of moving shapes and hard cuts, so the tests need no video files.
import { Track, SIZE, W, H } from '../src/ui/track.js';

const rnd = n => {
  const x = Math.sin(n * 91.7 + 3.1) * 43758.5453;
  return x - Math.floor(x);
};
// One picture of the made-up film at time t, with black bars top and bottom.
export function film(t, { washed = false, cut = 0 } = {}) {
  const f = Math.floor(t * 24) / 24;
  const shot = Math.floor(f / 3.7);
  const g = new Uint8Array(SIZE);
  const s = k => rnd(shot * 13 + k);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const yy = y + cut;
      const u = x / W;
      const v = yy / H;
      let p = 0;
      if (v > 0.12 && v < 0.88) {
        p =
          40 +
          60 * s(1) +
          50 *
            Math.sin(u * (4 + 6 * s(2)) + f * (0.6 + s(3)) + s(4) * 6) *
            Math.cos(v * (5 + 5 * s(5)) - f * 0.5);
        for (let b = 0; b < 3; b++) {
          const bx = 0.5 + 0.4 * Math.sin(f * (0.5 + s(6 + b)) + b * 2 + s(9) * 6);
          const by = 0.5 + 0.25 * Math.cos(f * (0.7 + s(10 + b)) + b);
          if (Math.hypot((u - bx) * 1.7, v - by) < 0.13) p = 90 + 160 * s(14 + b);
        }
      }
      if (washed) p = p * 0.75 + 26;
      g[y * W + x] = Math.max(0, Math.min(255, p));
    }
  return g;
}
export const record = (from, to, step, shift = 0, opt) => {
  const t = new Track();
  for (let x = from; x < to; x += step) t.push(x + shift, film(x, opt));
  return t;
};
