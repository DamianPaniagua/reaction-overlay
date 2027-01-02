'use strict';
// Connects the three sides of the sync: Plex, the video file it plays, and the overlay page that compares.
const { app, net } = require('electron');
const path = require('path');
const { Film } = require('./film');
const { Plex } = require('./plex');
const { state, events, send, toast, push } = require('./state');
const capture = require('./capture');
const { preset } = require('./presets');

const plex = new Plex();
let film;
let settings;

/* ---- a short log for the copied details ---- */
const log = [];
function note(text) {
  log.push(`${new Date().toTimeString().slice(0, 8)} ${text}`);
  if (log.length > 60) log.shift();
}

function init(s) {
  settings = s;
  film = new Film(path.join(app.getPath('userData'), 'scene-finder'), (u, o) => net.fetch(u, o));
  film.on('state', f => {
    if (f.text || f.ready) note('film: ' + (f.ready ? 'ready' : f.text));
    sendFilm();
    push();
  });
  plex.on('file', v => {
    if (state.syncOn || !v.path) film.open(v);
  });
  let shown = '';
  plex.on('state', st => {
    send(state.overlay, 'plexState', st);
    const now = [st.kind, st.idle, st.vol].join(); // what the app window shows
    if (now === shown) return;
    shown = now;
    push();
  });
  events.on('overlay-loaded', () => {
    send(state.overlay, 'plexState', plex.st);
    sendFilm();
    capture.startReaction();
    if (state.syncOn) capture.watchPlex();
    else if (settings.cfg.sync.auto) start();
  });
  if (plex.setup().on) plex.start(true);
}
function sendFilm() {
  const hdr = /pq|hlg/.test(plex.v['video-params/gamma'] || '');
  send(state.overlay, 'filmState', { ...film.state, hdr });
}
function stop() {
  plex.stop();
  film?.stopJobs();
}

/* ---- syncing ---- */
const inUse = () => preset(settings.cfg.preset).plex;
function start() {
  if (state.syncOn || !inUse()) return;
  state.syncOn = true;
  plex.start();
  if (plex.v.path) film.open(plex.v);
  capture.watchPlex();
}
// Something without Plex is being watched now.
function rest() {
  if (!state.syncOn) return;
  state.syncOn = false;
  state.syncMsg = { phase: 'off', text: '' };
  send(state.overlay, 'sync', { off: true });
  capture.watchPlex(); // stops looking for it
}
function syncNow() {
  if (!inUse()) return toast('There is nothing to sync in this preset');
  if (!state.source) return toast('Pick the reaction first');
  note('sync now pressed');
  start();
  film.retry(plex.v);
  send(state.overlay, 'sync', { now: true });
}
function say({ phase, text, toast: loud }) {
  note('sync: ' + text);
  state.syncMsg = { phase: String(phase), text: String(text) };
  if (loud && text) toast(text);
  push();
}

// What the sync asks Plex to do.
function command({ c, a }) {
  if (!['pause', 'play', 'seek', 'speed'].includes(c)) return;
  note(`plex ${c} ${a == null ? '' : a.toFixed(2)}`);
  plex.command(c, a);
}
// Pictures out of the file Plex is playing, never more than 700 seconds at once.
function pictures({ kind, from, to }) {
  if (!['keys', 'light', 'dense', 'fps'].includes(kind) || !Number.isFinite(from) || !Number.isFinite(to))
    return { n: 0, err: 'not a part of the film' };
  return film.frames(kind, from, Math.min(to, from + 700));
}

// Shift Plex a touch against the reaction, and remember it.
function fineTune(d) {
  if (!inUse()) return toast('That works only with the built-in player');
  if (!state.source || !Number.isFinite(d)) return;
  const trim = Math.max(-5, Math.min(5, Math.round((settings.cfg.sync.trim + d) * 100) / 100));
  settings.patch({ sync: { trim } });
  const { kind, pos, playing, at } = plex.st;
  if (kind === 'mpv' && pos != null)
    plex.command('seek', Math.max(0, pos + (playing ? Date.now() / 1000 - at : 0) + d));
  toast(
    `Plex ${d > 0 ? 'ahead' : 'back'} ${Math.abs(d)}s   (total ${trim > 0 ? '+' : ''}${trim.toFixed(2)}s)`,
  );
  push();
}

function connect(on) {
  try {
    const r = on ? plex.enable() : plex.disable();
    push();
    return r;
  } catch (e) {
    return { error: 'Could not change the Plex setting: ' + e.message };
  }
}

/* ---- what the app window shows, and the copied details ---- */
const summary = () => ({
  watching: state.syncOn,
  film: film ? film.state : {},
  msg: state.syncMsg,
  seen: state.plexSeen,
  kind: plex.st.kind,
  idle: plex.st.idle,
  canSeek: plex.st.canSeek,
  vol: plex.st.vol,
  setup: plex.setup(),
});

// Where Plex reads from, without saying what it is.
function playingFrom() {
  const file = plex.v.path || '';
  if (!file) return 'nothing';
  if (/^https?:/i.test(file)) return /transcode/.test(file) ? 'web (converted)' : 'web';
  const scheme = file.split(':')[0];
  return scheme.length > 1 && file.includes('://') ? scheme : 'file';
}
function details() {
  const { source, play, engine } = state;
  const d = state.syncStats || {};
  const p = plex.st;
  const video = play ? (play.paused ? 'paused' : 'playing') + (play.d ? '' : ' live') : 'n/a';
  const box = Object.values(settings.cfg.crop.film).map(n => n.toFixed(3));
  return [
    'Reaction Overlay ' + app.getVersion(),
    `source: ${source ? source.kind : 'none'}   video: ${video}`,
    `plex: ${p.kind || 'not connected'}${p.idle ? ' (nothing playing)' : ''} ${p.playing ? 'playing' : 'not playing'}` +
      ` at ${p.pos == null ? '?' : p.pos.toFixed(1)} can jump: ${p.canSeek}`,
    `playing from: ${playingFrom()}   picture type: ${plex.v['video-params/gamma'] || '?'}`,
    `film: ${film.state.ready ? 'ready' : film.state.text || 'not open'}`,
    `movie window: ${d.his || 0} pictures, still for ${d.still}s, paused: ${d.frozen}, box ${box.join(' ')}`,
    `match: gap ${d.gap == null ? '?' : d.gap.toFixed(2)} spots ${d.spots || '-'} last ${d.why || '-'}`,
    `cutout: ${engine}`,
    '',
    ...log,
  ]
    .map(l => l.replace(/https?:\/\/\S+/gi, '(address)'))
    .join('\n');
}

module.exports = {
  plex,
  film: () => film,
  init,
  start,
  rest,
  stop,
  syncNow,
  say,
  command,
  pictures,
  fineTune,
  connect,
  summary,
  details,
};
