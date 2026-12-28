import { Sync } from './sync.js';
let asks = 0;
const waiting = new Map();
const s = new Sync({
  plex: (c, a) => postMessage({ plex: c, a }),
  react: (c, a) => postMessage({ react: c, a }),
  say: m => postMessage({ say: m }),
  trim: x => postMessage({ trim: x }),
  pair: (a, b) => postMessage({ pair: [a, b] }),
  film: (kind, from, to) =>
    new Promise(done => {
      const id = ++asks;
      waiting.set(id, done);
      postMessage({ film: { id, kind, from, to } });
    }),
});
const T = () => Date.now() / 1000;
s.T = T();
onmessage = ({ data: d }) => {
  if (d.r) s.onReact(d.t, d.r);
  else if (d.p) s.onPlex(d.t, d.p);
  else if ('play' in d) s.setPlay(d.play, T());
  else if (d.plexState) s.setPlex(d.plexState, T());
  else if (d.filmState) s.setFilm(d.filmState);
  else if (d.filmGot) {
    const f = waiting.get(d.filmGot.id);
    waiting.delete(d.filmGot.id);
    if (f) f(d.filmGot);
  } else if (d.now) {
    s.T = Math.max(s.T, T());
    s.now();
  } else if ('nudge' in d) s.nudge(d.nudge);
  else if (d.forget) s.forget();
  else if (d.cfg) {
    if (s.box !== d.cfg.box) {
      s.box = d.cfg.box;
      s.fit = null;
      s.A.clear();
    }
    s.trim = d.cfg.trim;
    s.setSource(d.cfg.source);
    s.setAuto(d.cfg.auto, d.cfg.every);
  }
};
setInterval(() => s.tick(T()), 40);
setInterval(
  () =>
    postMessage({
      pos: s.plexClock(T()),
      playing: s.plex.playing,
      gap: s.gap(T()),
      frozen: s.frozen,
      held: !!s.held,
      D: s.D,
      still: +s.mr.stillFor(T()).toFixed(1),
      his: s.A.n,
      spots: s.spots,
      why: s.why,
    }),
  500,
);
