'use strict';
// The built-in browser window for reactions opened as a link, and the video inside it.
const { BrowserWindow, screen, session } = require('electron');
const { state, alive, send, toast, note, push } = require('./state');
const { ICON } = require('./windows');
const capture = require('./capture');
const boxes = require('./find-boxes');

const PARTITION = 'persist:player';
const isWeb = u => {
  try {
    return ['http:', 'https:'].includes(new URL(u).protocol);
  } catch {
    return false;
  }
};

function init() {
  // Websites in the player get full screen and playback, nothing else.
  session
    .fromPartition(PARTITION)
    .setPermissionRequestHandler((_wc, what, reply) =>
      reply(['fullscreen', 'mediaKeySystem'].includes(what)),
    );
  setInterval(refresh, 1000);
}

function createPlayer() {
  const near = alive(state.control)
    ? screen.getDisplayMatching(state.control.getBounds())
    : screen.getPrimaryDisplay();
  const { width, height } = near.workArea;
  const w = Math.min(1600, Math.floor(width * 0.9), Math.floor(((height - 40) * 0.92 * 16) / 9));
  const player = new BrowserWindow({
    width: w,
    height: Math.round((w * 9) / 16),
    useContentSize: true,
    minimizable: false,
    autoHideMenuBar: true,
    backgroundColor: '#000000',
    icon: ICON,
    title: 'Reaction player',
    webPreferences: {
      partition: PARTITION,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      disableHtmlFullscreenWindowResize: true,
    },
  });
  player.setAspectRatio(16 / 9);
  player.on('page-title-updated', (e, title) => {
    e.preventDefault();
    player.setTitle(`Keep this open. Plex can cover it. ${title}`);
  });
  player.webContents.setWindowOpenHandler(({ url }) => ({
    action: isWeb(url) || url === 'about:blank' ? 'allow' : 'deny',
  }));
  player.webContents.on('will-navigate', (e, url) => {
    if (!isWeb(url)) e.preventDefault();
  });
  player.on('closed', () => {
    state.player = null;
    state.play = null;
    if (state.source?.kind === 'player') {
      state.source = null;
      send(state.overlay, 'stop');
    }
    push();
  });
  state.player = player;
}

// Not close(), because a website can refuse that.
function close() {
  if (alive(state.player)) state.player.destroy();
}

function open(raw, settings) {
  let url = String(raw || '').trim();
  if (!url) return { error: 'Paste a link first.' };
  if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) url = 'https://' + url;
  if (!isWeb(url)) return { error: 'That does not look like a web link.' };
  settings.patch({ url });
  if (!alive(state.player)) createPlayer();
  state.player.loadURL(url).catch(e => {
    if (e.code !== 'ERR_ABORTED') note(`That page did not load (${e.code || e.message}).`);
  });
  use({ restart: true });
  return {};
}

// Make the built-in player the reaction, or just bring it forward if it already is.
function use({ restart = false } = {}) {
  if (!alive(state.player)) return;
  if (state.source?.kind === 'player' && !restart) return state.player.show();
  state.source = { kind: 'player' };
  state.nudged = 0;
  boxes.newReaction();
  state.player.show();
  capture.startReaction();
  push();
}

/* ---- the video on the page ---- */
// Runs inside the website: finds the biggest video, does one thing to it, and reports back.
const FIND = `
  const all = [];
  const walk = root => { for (const e of root.querySelectorAll('*')) { if (e.tagName === 'VIDEO') all.push(e); if (e.shadowRoot) walk(e.shadowRoot); } };
  walk(document);
  const area = v => { const b = v.getBoundingClientRect(); return b.width * b.height; };
  const bySize = l => l.sort((a, b) => area(b) - area(a))[0];
  const v = bySize(all.filter(v => v.readyState > 0 || !v.paused)) || bySize(all);`;
const REPORT = `v ? {
    paused: v.paused, t: v.currentTime, d: isFinite(v.duration) ? v.duration : null,
    end: v.seekable.length ? v.seekable.end(v.seekable.length - 1) : null,
    vol: v.muted ? 0 : v.volume, area: area(v), err: v.error ? v.error.code : 0, filled: !!document.fullscreenElement
  } : null`;
const between = (x, low, high, otherwise) => Math.min(high, Math.max(low, Number(x) || otherwise));
const DO = {
  status: () => '',
  toggle: () => 'if (v) { if (v.paused) await v.play().catch(() => {}); else v.pause(); }',
  seek: s => `if (v) { const r = v.seekable; let t = v.currentTime + (${Number(s) || 0});
    if (r.length) t = Math.min(Math.max(t, r.start(0)), r.end(r.length - 1)); v.currentTime = t; }`,
  vol: x => `if (v) { v.muted = false; v.volume = ${between(x, 0, 1, 0)}; }`,
  rate: x => `if (v) { v.preservesPitch = true; v.playbackRate = ${between(x, 0.9, 1.1, 1)}; }`,
  pause: () => 'if (v) v.pause();',
  play: () => 'if (v) await v.play().catch(() => {});',
  fill: () => `if (document.fullscreenElement) await document.exitFullscreen();
    else if (v) await v.requestFullscreen().catch(() => {});`,
};

// The video may sit in a frame of another site, so every frame is asked.
async function inPage(command, value) {
  if (!alive(state.player)) return null;
  const frames = state.player.webContents.mainFrame.framesInSubtree;
  const run = (frame, body) =>
    Promise.race([
      frame
        .executeJavaScript(`(async () => { ${FIND} ${body}; return ${REPORT}; })()`, true)
        .catch(() => null),
      new Promise(r => setTimeout(r, 1500, null)),
    ]);
  const found = await Promise.all(frames.map(f => run(f, '')));
  let best = -1;
  found.forEach((s, i) => {
    if (s && (best < 0 || s.area > found[best].area)) best = i;
  });
  if (best < 0) return null;
  return command === 'status' ? found[best] : run(frames[best], DO[command](value));
}

function tellPlay(play) {
  const was = state.play;
  state.play = play;
  if (was && play && was.filled !== play.filled) boxes.layoutChanged();
  send(state.control, 'play', play);
  send(state.overlay, 'play', play);
}

let asking = false;
async function refresh() {
  if (asking || state.source?.kind !== 'player' || !alive(state.player)) return;
  asking = true;
  const now = await inPage('status').catch(() => null);
  asking = false;
  if (state.source?.kind === 'player' && JSON.stringify(now) !== JSON.stringify(state.play)) tellPlay(now);
}

// For the buttons and shortcuts. Says so when there is nothing to control.
async function drive(command, value) {
  if (state.source?.kind !== 'player') {
    toast('That works only with the built-in player');
    return null;
  }
  const now = await inPage(command, value);
  if (now) tellPlay(now);
  else toast('No video found in the player yet');
  return now;
}
async function toggle() {
  const now = await drive('toggle');
  if (now) toast(now.paused ? 'Reaction paused' : 'Reaction playing');
}
async function volume(v) {
  const now = await drive('vol', v);
  if (now) toast(`Reaction volume ${Math.round(now.vol * 100)}%`);
}

// For the sync. Quiet, and only what it needs.
async function follow({ c, a }) {
  if (state.source?.kind !== 'player' || !['seek', 'rate', 'pause', 'play'].includes(c)) return;
  const now = await inPage(c, a);
  if (now) tellPlay(now);
}

module.exports = { init, open, close, use, drive, toggle, volume, follow };
