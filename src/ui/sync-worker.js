// Runs the sync apart from the drawing, so the overlay stays smooth while it compares pictures.
import { Sync } from './sync.js';

const now = () => Date.now() / 1000;
const waiting = new Map(); // questions about the film -> who is waiting for the answer
let questions = 0;

const sync = new Sync({
  plex: (command, a) => postMessage({ plex: command, a }),
  react: (command, a) => postMessage({ react: command, a }),
  say: say => postMessage({ say }),
  trim: trim => postMessage({ trim }),
  pair: (his, plex) => postMessage({ pair: [his, plex] }),
  film: (kind, from, to) =>
    new Promise(answer => {
      const id = ++questions;
      waiting.set(id, answer);
      postMessage({ film: { id, kind, from, to } });
    }),
});
sync.time = now();

onmessage = ({ data: m }) => {
  if (m.r) sync.onReact(m.t, m.r);
  else if (m.p) sync.onPlex(m.t, m.p);
  else if (m.plexState) sync.setPlex(m.plexState, now());
  else if (m.filmState) sync.setFilm(m.filmState);
  else if ('play' in m) sync.setPlay(m.play, now());
  else if ('nudge' in m) sync.nudge(m.nudge);
  else if (m.filmGot) {
    waiting.get(m.filmGot.id)?.(m.filmGot);
    waiting.delete(m.filmGot.id);
  } else if (m.now) {
    sync.time = now();
    sync.now();
  } else if (m.cfg) {
    const { box, auto, every, trim, source } = m.cfg;
    sync.setBox(box);
    sync.trim = trim;
    sync.setSource(source);
    sync.setAuto(auto, every);
  }
};
setInterval(() => sync.tick(now()), 40);
setInterval(() => postMessage(sync.stats(now())), 500);
