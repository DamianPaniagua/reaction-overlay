'use strict';
const {
  net,
  clipboard,
  shell,
  app,
  BrowserWindow,
  ipcMain,
  globalShortcut,
  screen,
  session,
  desktopCapturer,
  protocol,
  Menu,
  Tray,
  nativeImage,
} = require('electron');
const path = require('path');
const fs = require('fs');
const { Plex } = require('./plex');
const { Film } = require('./film');
const plex = new Plex();
let film = null;

app.setName('Reaction Overlay');
// Keep the player drawing while Plex covers it.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-renderer-backgrounding');

if (!app.requestSingleInstanceLock()) app.quit();

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

const UI = path.join(__dirname, 'ui');
const REPO = require('../package.json').homepage;
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.onnx': 'application/octet-stream',
};

/* ---------- settings ---------- */
const DEFAULTS = {
  url: '',
  displayId: null,
  // Crop boxes, as fractions of the video picture.
  crop: {
    face: { x: 0.125, y: 0.225, w: 0.39, h: 0.775 },
    chat: { x: 0.662, y: 0.0, w: 0.338, h: 0.514 },
    film: { x: 0.5165, y: 0.516, w: 0.449, h: 0.448 },
  },
  // Where each piece sits on the screen, as fractions of the screen.
  place: {
    face: { x: 0.012, y: 0.605, w: 0.21 },
    chat: { x: 0.765, y: 0.03, w: 0.225 },
  },
  look: {
    face: { on: true, cut: true, opacity: 1, flip: false },
    chat: { on: true, cut: true, opacity: 0.95, backdrop: 0.35 },
  },
  theme: 'dark',
  // Each setup keeps its own boxes, arrangement and look. The one in use is always the live crop, place and look above.
  setup: 'My setup',
  // Keeping Plex and the reactor's movie together. win: the Plex window to watch, '' finds it by name.
  sync: { auto: false, every: 60, trim: 0, win: '' },
};
const clone = o => JSON.parse(JSON.stringify(o));
let setups = {},
  keys = {}; // name: { crop, place, look }   and   action: shortcut the user picked
const PARTS = ['crop', 'place', 'look'];
const parts = () => clone(Object.fromEntries(PARTS.map(k => [k, cfg[k]])));
const cleanName = n =>
  String(n || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);
const file = () => path.join(app.getPath('userData'), 'settings.json');
let cfg = clone(DEFAULTS);

function merge(base, extra) {
  for (const k of Object.keys(base)) {
    if (!extra || !(k in extra)) continue;
    const b = base[k],
      e = extra[k];
    if (b && typeof b === 'object') {
      if (e && typeof e === 'object') merge(b, e);
    } else if (b === null || typeof b === typeof e) base[k] = e;
  }
  return base;
}
function loadCfg() {
  try {
    const o = JSON.parse(fs.readFileSync(file(), 'utf8'));
    cfg = merge(clone(DEFAULTS), o);
    for (const [n, v] of Object.entries(o.setups || {}))
      if (cleanName(n) && v && typeof v === 'object')
        setups[cleanName(n)] = merge(clone(Object.fromEntries(PARTS.map(k => [k, DEFAULTS[k]]))), v);
    for (const [id, k] of Object.entries(o.keys || {}))
      if (KEYS.some(a => a.id === id) && okKey(k)) keys[id] = k;
  } catch {
    /* first run */
  }
  cfg.setup = cleanName(cfg.setup) || DEFAULTS.setup;
  setups[cfg.setup] = parts();
}
let saveT;
function saveNow() {
  clearTimeout(saveT);
  try {
    setups[cfg.setup] = parts();
    fs.writeFileSync(file(), JSON.stringify({ ...cfg, setups, keys }, null, 2));
  } catch (e) {
    console.error(e);
  }
}
function saveSoon() {
  clearTimeout(saveT);
  saveT = setTimeout(saveNow, 400);
}

/* ---------- state ---------- */
let control, overlay, player;
let source = null; // {kind:'player'} | {kind:'window', id, name}
let editing = false,
  hidden = false,
  nudged = 0;
let badKeys = [];
let play = null; // last known playback status
let engine = 'starting'; // cutout engine status
let syncMsg = { phase: 'off', text: '' },
  plexSeen = false,
  syncOn = false;

const alive = w => w && !w.isDestroyed();
const send = (w, ch, v) => {
  if (alive(w)) w.webContents.send(ch, v);
};
const toast = t => send(overlay, 'toast', t);
function publicState() {
  return {
    version: app.getVersion(),
    cfg,
    setups: Object.keys(setups),
    keys: KEYS.map(k => ({ id: k.id, key: keyOf(k), own: !!keys[k.id], bad: badKeys.includes(k.id) })),
    source,
    editing,
    hidden,
    badKeys,
    play,
    engine,
    playerOpen: !!alive(player),
    sync: {
      watching: syncOn,
      film: film ? film.state : {},
      msg: syncMsg,
      seen: plexSeen,
      kind: plex.st.kind,
      idle: plex.st.idle,
      canSeek: plex.st.canSeek,
      vol: plex.st.vol,
      setup: plex.setup(),
    },
    displays: screen
      .getAllDisplays()
      .map((d, i) => ({
        id: d.id,
        main: d.id === screen.getPrimaryDisplay().id,
        w: d.bounds.width,
        h: d.bounds.height,
        label: `Screen ${i + 1}: ${Math.round(d.size.width * d.scaleFactor)} x ${Math.round(d.size.height * d.scaleFactor)}${d.id === screen.getPrimaryDisplay().id ? ' (main)' : ''}`,
      })),
  };
}
function push() {
  const s = publicState();
  send(control, 'state', s);
  send(overlay, 'state', s);
  drawTray();
}

/* ---------- windows ---------- */
const ICON = path.join(UI, 'icon.png');
const uiPrefs = extra => ({
  preload: path.join(__dirname, 'preload.js'),
  contextIsolation: true,
  sandbox: true,
  backgroundThrottling: false,
  ...extra,
});
const lockDown = w => {
  w.webContents.on('will-navigate', e => e.preventDefault());
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
};

function targetDisplay() {
  return screen.getAllDisplays().find(d => d.id === cfg.displayId) || screen.getPrimaryDisplay();
}
function placeOverlay() {
  if (!alive(overlay)) return;
  const b = targetDisplay().bounds;
  // One pixel short, so Windows does not treat it as a full-screen app.
  overlay.setBounds({ x: b.x, y: b.y, width: b.width, height: b.height - 1 });
}
function createOverlay() {
  overlay = new BrowserWindow({
    show: false,
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    focusable: false,
    skipTaskbar: true,
    title: 'Reaction Overlay (on screen)',
    webPreferences: uiPrefs(),
  });
  lockDown(overlay);
  overlay.setAlwaysOnTop(true, 'screen-saver');
  overlay.setIgnoreMouseEvents(true, { forward: true });
  placeOverlay();
  overlay.loadURL('app://ui/overlay.html');
  overlay.once('ready-to-show', () => {
    placeOverlay();
    if (!hidden) overlay.showInactive();
  });
  setInterval(() => {
    if (alive(overlay) && overlay.isVisible() && source) overlay.moveTop();
  }, 3000);
}
const THEMES = {
  dark: { color: '#0f0f10', symbolColor: '#e5e5ea', height: 53 },
  light: { color: '#f5f5f7', symbolColor: '#3a3a3c', height: 53 },
};
function createControl() {
  const wa = screen.getPrimaryDisplay().workArea;
  control = new BrowserWindow({
    width: Math.min(1440, wa.width),
    height: Math.min(900, wa.height),
    minWidth: 1080,
    minHeight: 680,
    backgroundColor: THEMES[cfg.theme].color,
    title: 'Reaction Overlay',
    icon: ICON,
    autoHideMenuBar: true,
    show: false,
    titleBarStyle: 'hidden',
    titleBarOverlay: THEMES[cfg.theme],
    webPreferences: uiPrefs(),
  });
  lockDown(control);
  control.once('ready-to-show', () => control.show());
  control.loadURL('app://ui/control.html');
  const vis = () => send(overlay, 'preview', alive(control) && control.isVisible() && !control.isMinimized());
  for (const e of ['show', 'hide', 'minimize', 'restore']) control.on(e, vis);
  control.webContents.on('did-finish-load', () => {
    push();
    vis();
  });
  control.on('closed', () => app.quit());
}

const okUrl = u => {
  try {
    return ['http:', 'https:'].includes(new URL(u).protocol);
  } catch {
    return false;
  }
};
function openPlayer(raw) {
  let u = String(raw || '').trim();
  if (!u) return { error: 'Paste a link first.' };
  if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) u = 'https://' + u;
  if (!okUrl(u)) return { error: 'That does not look like a web link.' };
  cfg.url = u;
  saveSoon();
  if (!alive(player)) {
    const wa = (alive(control) ? screen.getDisplayMatching(control.getBounds()) : screen.getPrimaryDisplay())
      .workArea;
    const w = Math.min(1600, Math.floor(wa.width * 0.9), Math.floor(((wa.height - 40) * 0.92 * 16) / 9));
    player = new BrowserWindow({
      width: w,
      height: Math.round((w * 9) / 16),
      useContentSize: true,
      minimizable: false,
      autoHideMenuBar: true,
      backgroundColor: '#000000',
      icon: ICON,
      title: 'Reaction player',
      webPreferences: {
        partition: 'persist:player',
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        backgroundThrottling: false,
        disableHtmlFullscreenWindowResize: true,
      },
    });
    player.setAspectRatio(16 / 9);
    player.on('page-title-updated', (e, t) => {
      e.preventDefault();
      player.setTitle(`Keep this open. Plex can cover it. ${t}`);
    });
    player.webContents.setWindowOpenHandler(({ url }) => ({
      action: okUrl(url) || url === 'about:blank' ? 'allow' : 'deny',
    }));
    player.webContents.on('will-navigate', (e, url) => {
      if (!okUrl(url)) e.preventDefault();
    });
    player.on('closed', () => {
      player = null;
      play = null;
      if (source && source.kind === 'player') {
        source = null;
        send(overlay, 'stop');
      }
      push();
    });
  }
  player.loadURL(u).catch(e => {
    if (e.code !== 'ERR_ABORTED') send(control, 'note', `That page did not load (${e.code || e.message}).`);
  });
  player.show();
  source = { kind: 'player' };
  nudged = 0;
  startCapture();
  push();
  return {};
}
let capT;
function startCapture() {
  clearTimeout(capT);
  if (!alive(overlay) || !source) return;
  if (overlay.webContents.isLoading()) {
    capT = setTimeout(startCapture, 300);
    return;
  }
  capture('source', `startCapture(${source.kind === 'player'})`);
}
// One request at a time, so each gets the picture it asked for.
let capFor = null,
  capQueue = Promise.resolve();
function capture(what, js) {
  capQueue = capQueue.then(async () => {
    if (!alive(overlay)) return;
    capFor = what;
    try {
      await Promise.race([
        overlay.webContents.executeJavaScript(js, true),
        new Promise(r => setTimeout(r, 8000)),
      ]);
    } catch (e) {
      console.error('capture', e.message);
    }
    capFor = null;
  });
  return capQueue;
}

/* ---------- sync with Plex ---------- */
let plexWin = null;
async function findPlex() {
  const mine = [control, overlay, player].filter(alive).map(w => w.getMediaSourceId());
  const l = (
    await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 0, height: 0 } })
  ).filter(s => s.name && !mine.includes(s.id));
  return (
    (cfg.sync.win && l.find(s => s.name === cfg.sync.win)) ||
    l.find(s => /^plex( htpc| for windows)?$/i.test(s.name)) ||
    l.find(s => /^plex\b/i.test(s.name) && !/media server|plexamp/i.test(s.name)) ||
    null
  );
}
let lookT;
async function watchPlex() {
  clearTimeout(lookT);
  if (!syncOn) return;
  plexWin = await findPlex();
  if (!plexWin) {
    plexSeen = false;
    push();
    lookT = setTimeout(watchPlex, 3000);
    return;
  }
  await capture('plex', 'startPlex()');
  push();
}
const log = [];
const note = t => {
  log.push(`${new Date().toTimeString().slice(0, 8)} ${t}`);
  if (log.length > 60) log.shift();
};
function makeFilm() {
  film = new Film(path.join(app.getPath('userData'), 'scene-finder'), (u, o) => net.fetch(u, o));
  film.on('state', s => {
    if (s.text || s.ready) note('film: ' + (s.ready ? 'ready' : s.text));
    send(overlay, 'filmState', { ...s, hdr: /pq|hlg/.test(plex.v['video-params/gamma'] || '') });
    push();
  });
  plex.on('file', v => {
    if (syncOn || !v.path) film.open(v);
  });
}
function details() {
  const d = lastStats || {},
    p = plex.st;
  return [
    'Reaction Overlay ' + app.getVersion(),
    `source: ${source ? source.kind : 'none'}   video: ${play ? (play.paused ? 'paused' : 'playing') + (play.d ? '' : ' live') : 'n/a'}`,
    `plex: ${p.kind || 'not connected'}${p.idle ? ' (nothing playing)' : ''} ${p.playing ? 'playing' : 'not playing'} at ${p.pos == null ? '?' : p.pos.toFixed(1)} can jump: ${p.canSeek}`,
    `playing from: ${/^https?:/i.test(plex.v.path || '') ? 'web' + (/transcode/.test(plex.v.path) ? ' (converted)' : '') : plex.v.path ? (plex.v.path.split(':')[0].length > 1 ? plex.v.path.split(':')[0] : 'file') : 'nothing'}   picture type: ${plex.v['video-params/gamma'] || '?'}`,
    `film: ${film.state.ready ? 'ready' : film.state.text || 'not open'}`,
    `movie window: ${d.his || 0} pictures, still for ${d.still}s, paused: ${d.frozen}, box ${Object.values(
      cfg.crop.film,
    )
      .map(n => n.toFixed(3))
      .join(' ')}`,
    `match: gap ${d.gap == null ? '?' : d.gap.toFixed(2)} spots ${d.spots || '-'} last ${d.why || '-'}`,
    `cutout: ${engine}`,
    '',
    ...log,
  ]
    .map(l => l.replace(/https?:\/\/\S+/gi, '(address)'))
    .join('\n');
}
let lastStats = null;
function syncStart() {
  if (syncOn) return;
  syncOn = true;
  plex.start();
  if (plex.v.path) film.open(plex.v);
  watchPlex();
}
function syncNow() {
  if (!source) {
    toast('Pick the reaction first');
    return;
  }
  note('sync now pressed');
  syncStart();
  send(overlay, 'sync', { now: true });
}
plex.on('state', st => {
  send(overlay, 'plexState', st);
  const now = [st.kind, st.idle, st.vol].join();
  if (now !== plex.last) {
    plex.last = now;
    push();
  }
});

/* ---------- driving the video in the built-in player ---------- */
const FIND = `
  const all=[]; const walk=r=>{ for(const e of r.querySelectorAll('*')){ if(e.tagName==='VIDEO') all.push(e); if(e.shadowRoot) walk(e.shadowRoot);} }; walk(document);
  const area=v=>{const b=v.getBoundingClientRect(); return b.width*b.height}; 
  const v=all.filter(v=>v.readyState>0||!v.paused).sort((a,b)=>area(b)-area(a))[0]||all.sort((a,b)=>area(b)-area(a))[0];`;
const STATUS = `v?{paused:v.paused,t:v.currentTime,d:isFinite(v.duration)?v.duration:null,end:v.seekable.length?v.seekable.end(v.seekable.length-1):null,vol:v.muted?0:v.volume,area:area(v),err:v.error?v.error.code:0,filled:!!document.fullscreenElement}:null`;
const CMDS = {
  status: () => '',
  toggle: () => 'if(v){ if(v.paused) await v.play().catch(()=>{}); else v.pause(); }',
  seek: s =>
    `if(v){ const r=v.seekable; let t=v.currentTime+(${Number(s) || 0}); if(r.length) t=Math.min(Math.max(t,r.start(0)),r.end(r.length-1)); v.currentTime=t; }`,
  vol: x => `if(v){ v.muted=false; v.volume=${Math.min(1, Math.max(0, Number(x) || 0))}; }`,
  rate: r =>
    `if(v){ v.preservesPitch=true; v.playbackRate=${Math.min(1.1, Math.max(0.9, Number(r) || 1))}; }`,
  pause: () => 'if(v) v.pause();',
  play: () => 'if(v) await v.play().catch(()=>{});',
  fill: () =>
    'if(document.fullscreenElement) await document.exitFullscreen(); else if(v) await v.requestFullscreen().catch(()=>{});',
};
async function inPlayer(cmd, arg) {
  if (!alive(player)) return null;
  const frames = player.webContents.mainFrame.framesInSubtree;
  const run = (f, body) =>
    Promise.race([
      f.executeJavaScript(`(async()=>{${FIND}${body}; return ${STATUS}; })()`, true).catch(() => null),
      new Promise(r => setTimeout(r, 1500, null)),
    ]);
  const st = await Promise.all(frames.map(f => run(f, '')));
  let best = -1;
  st.forEach((s, i) => {
    if (s && (best < 0 || s.area > st[best].area)) best = i;
  });
  if (best < 0) return null;
  return cmd === 'status' ? st[best] : run(frames[best], CMDS[cmd](arg));
}
async function drive(cmd, arg) {
  if (!source || source.kind !== 'player') {
    toast('That works only with the built-in player');
    return null;
  }
  const s = await inPlayer(cmd, arg);
  if (!s) {
    toast('No video found in the player yet');
    return null;
  }
  play = s;
  push();
  return s;
}
async function toggle() {
  const s = await drive('toggle');
  if (s) toast(s.paused ? 'Reaction paused' : 'Reaction playing');
}
// Shift Plex a touch against the reaction, and remember it.
function fine(d) {
  const p = plex.st;
  if (!source || !isFinite(d)) return;
  cfg.sync.trim = Math.max(-5, Math.min(5, Math.round((cfg.sync.trim + d) * 100) / 100));
  saveSoon();
  if (p.kind === 'mpv' && p.pos != null)
    plex.command('seek', Math.max(0, p.pos + (p.playing ? Date.now() / 1000 - p.at : 0) + d));
  toast(
    `Plex ${d > 0 ? 'ahead' : 'back'} ${Math.abs(d)}s   (total ${cfg.sync.trim > 0 ? '+' : ''}${cfg.sync.trim.toFixed(2)}s)`,
  );
  push();
}
async function nudge(d) {
  if (Math.abs(d) < 1 && (!source || source.kind === 'window')) return fine(-d);
  const s = await drive('seek', d);
  if (!s) return;
  if (Math.abs(d) < 1) send(overlay, 'sync', { nudge: d });
  nudged += d;
  toast(
    `Reaction ${d > 0 ? 'ahead' : 'back'} ${Math.abs(d)}s   (total ${nudged >= 0 ? '+' : ''}${nudged.toFixed(2)}s)`,
  );
}
async function volume(v) {
  const s = await drive('vol', v);
  if (s) toast(`Reaction volume ${Math.round(s.vol * 100)}%`);
}
setInterval(async () => {
  if (!source || source.kind !== 'player' || !alive(player)) return;
  const s = await inPlayer('status');
  if (JSON.stringify(s) !== JSON.stringify(play)) {
    play = s;
    send(control, 'play', s);
    send(overlay, 'play', s);
  }
}, 1000);

/* ---------- actions ---------- */
function setEditing(on) {
  const was = editing;
  editing = !!on;
  if (editing && hidden) setHidden(false);
  if (alive(overlay)) overlay.setIgnoreMouseEvents(true, { forward: true });
  push();
  if (was && !editing && !hidden)
    toast(`Press ${keyOf(KEYS.find(k => k.id === 'edit')).replace('Control', 'Ctrl')} to move things again`);
}
function setHidden(on) {
  hidden = !!on;
  if (hidden) editing = false;
  if (alive(overlay)) hidden ? overlay.hide() : overlay.showInactive();
  push();
}
const KEYS = [
  { id: 'sync', key: 'Control+Alt+S', run: () => syncNow() },
  { id: 'edit', key: 'Control+Alt+E', run: () => setEditing(!editing) },
  { id: 'hide', key: 'Control+Alt+H', run: () => setHidden(!hidden) },
  { id: 'play', key: 'Control+Alt+P', run: () => toggle() },
  { id: 'later', key: 'Control+Alt+Left', run: () => nudge(-0.25) },
  { id: 'sooner', key: 'Control+Alt+Right', run: () => nudge(0.25) },
  { id: 'back', key: 'Control+Alt+Shift+Left', run: () => nudge(-5) },
  { id: 'ahead', key: 'Control+Alt+Shift+Right', run: () => nudge(5) },
  { id: 'louder', key: 'Control+Alt+Up', run: () => volume((play ? play.vol : 1) + 0.05) },
  { id: 'quieter', key: 'Control+Alt+Down', run: () => volume((play ? play.vol : 1) - 0.05) },
];
const keyOf = k => keys[k.id] || k.key;
// A shortcut works everywhere, so it needs two held keys, or a function key.
const okKey = k =>
  typeof k === 'string' &&
  (/^((Control|Alt|Shift)\+){2,3}([A-Z0-9]|F([1-9]|1\d|2[0-4])|Left|Right|Up|Down|Space|PageUp|PageDown|Home|End|Insert|Delete|num\d)$/.test(
    k,
  ) ||
    /^((Control|Alt|Shift)\+)*F([1-9]|1\d|2[0-4])$/.test(k)) &&
  new Set(k.split('+')).size === k.split('+').length;
function setKeys() {
  globalShortcut.unregisterAll();
  badKeys = KEYS.filter(k => {
    try {
      return !globalShortcut.register(keyOf(k), k.run);
    } catch {
      return true;
    }
  }).map(k => k.id);
}
function pickKey({ id, key }) {
  const k = KEYS.find(a => a.id === id);
  if (!k) return {};
  if (!key) delete keys[id];
  else if (!okKey(key))
    return {
      error: 'Hold at least two of Ctrl, Alt and Shift, then press a key. A function key works by itself.',
    };
  else if (KEYS.some(a => a.id !== id && keyOf(a) === key))
    return { error: 'That one is already used for something else in this app.' };
  else keys[id] = key;
  setKeys();
  saveSoon();
  push();
  return badKeys.includes(id) ? { error: 'Another app is using that shortcut.' } : {};
}

/* ---------- setups: one for each streamer ---------- */
function useSetup(n) {
  if (!setups[n] || n === cfg.setup) return;
  setups[cfg.setup] = parts();
  for (const k of PARTS) cfg[k] = clone(setups[n][k]);
  cfg.setup = n;
  saveSoon();
  push();
  toast(n);
}
function newSetup(raw) {
  const n = cleanName(raw);
  if (!n) return { error: 'Give it a name first.' };
  if (setups[n]) return { error: 'You already have a setup with that name.' };
  setups[cfg.setup] = parts();
  setups[n] = parts();
  cfg.setup = n;
  saveSoon();
  push();
  return {};
}
function renameSetup(raw) {
  const n = cleanName(raw);
  if (!n) return { error: 'Give it a name first.' };
  if (n === cfg.setup) return {};
  if (setups[n]) return { error: 'You already have a setup with that name.' };
  const old = cfg.setup;
  setups = Object.fromEntries(Object.entries(setups).map(([k, v]) => [k === old ? n : k, v]));
  cfg.setup = n;
  saveSoon();
  push();
  return {};
}
function dropSetup() {
  const l = Object.keys(setups);
  if (l.length < 2) return;
  const gone = cfg.setup,
    next = l[l.indexOf(gone) ? l.indexOf(gone) - 1 : 1];
  useSetup(next);
  delete setups[gone];
  saveSoon();
  push();
}

/* ---------- the icon by the clock ---------- */
let tray = null,
  trayWas = '';
function openApp() {
  if (!alive(control)) return;
  if (control.isMinimized()) control.restore();
  control.show();
  control.focus();
}
function makeTray() {
  try {
    tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 32, height: 32, quality: 'best' }));
    tray.setToolTip('Reaction Overlay');
    tray.on('click', openApp);
    drawTray();
  } catch (e) {
    console.warn('no tray', e.message);
  }
}
function drawTray() {
  if (!tray) return;
  const now = [hidden, editing, !!source, cfg.setup, ...Object.keys(setups), ...KEYS.map(keyOf)].join('|');
  if (now === trayWas) return;
  trayWas = now;
  const key = id => keyOf(KEYS.find(k => k.id === id));
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open Reaction Overlay', click: openApp },
      { type: 'separator' },
      {
        label: 'Sync now',
        accelerator: key('sync'),
        registerAccelerator: false,
        enabled: !!source,
        click: syncNow,
      },
      {
        label: hidden ? 'Show the overlay' : 'Hide the overlay',
        accelerator: key('hide'),
        registerAccelerator: false,
        click: () => setHidden(!hidden),
      },
      {
        label: editing ? 'Done moving' : 'Move things on the screen',
        accelerator: key('edit'),
        registerAccelerator: false,
        enabled: !!source,
        click: () => setEditing(!editing),
      },
      {
        label: 'Setup',
        submenu: Object.keys(setups).map(n => ({
          label: n.replace(/&/g, '&&'),
          type: 'radio',
          checked: n === cfg.setup,
          click: () => useSetup(n),
        })),
      },
      { type: 'separator' },
      { label: 'Quit', click: () => app.quit() },
    ]),
  );
}

/* ---------- new versions, only when asked ---------- */
async function checkUpdate() {
  try {
    const q = await net.fetch(REPO.replace('github.com', 'api.github.com/repos') + '/releases/latest', {
      headers: { accept: 'application/vnd.github+json' },
    });
    if (!q.ok) throw new Error(q.status);
    const n = v => String(v).replace(/^v/, '').split('.').map(Number),
      a = n((await q.json()).tag_name),
      b = n(app.getVersion()),
      d = [0, 1, 2].map(i => (a[i] || 0) - (b[i] || 0)).find(x => x) || 0;
    return d > 0
      ? { text: `Version ${a.join('.')} is out.`, newer: true }
      : { text: 'You have the newest version.' };
  } catch {
    return { text: 'Could not reach GitHub. Try again later.' };
  }
}

/* ---------- messages from our own two pages ---------- */
const ours = e => e.senderFrame && e.senderFrame.url.startsWith('app://ui/');
const on = (ch, fn) =>
  ipcMain.handle(ch, (e, a) => {
    if (!ours(e)) throw new Error('blocked');
    return fn(a);
  });
on('state', () => publicState());
on('open', openPlayer);
on('windows', async (opt = {}) => {
  const mine = [control, overlay, player].filter(alive).map(w => w.getMediaSourceId());
  const big = opt && opt.thumbs,
    list = await desktopCapturer.getSources({
      types: ['window'],
      thumbnailSize: big ? { width: 420, height: 260 } : { width: 0, height: 0 },
    });
  const rank = n => (/patreon/i.test(n) ? 0 : /chrome|edge|firefox|brave|opera/i.test(n) ? 1 : 2);
  return list
    .filter(s => s.name && !mine.includes(s.id))
    .filter(s => !big || !/^plex( htpc)?$/i.test(s.name))
    .map(s => ({
      id: s.id,
      name: s.name,
      ...(big && !s.thumbnail.isEmpty()
        ? { thumb: 'data:image/jpeg;base64,' + s.thumbnail.toJPEG(78).toString('base64') }
        : {}),
    }))
    .sort((a, b) => rank(a.name) - rank(b.name));
});
on('useWindow', ({ id, name }) => {
  source = { kind: 'window', id: String(id), name: String(name) };
  play = null;
  startCapture();
  push();
});
on('usePlayer', () => {
  if (alive(player)) {
    source = { kind: 'player' };
    startCapture();
    player.show();
    push();
  }
});
on('nav', a => {
  if (!alive(player)) return;
  const h = player.webContents.navigationHistory;
  if (a === 'back' && h.canGoBack()) h.goBack();
  if (a === 'reload') player.webContents.reload();
  if (a === 'show') player.show();
});
on('drive', ({ cmd, arg }) =>
  cmd === 'toggle'
    ? toggle()
    : cmd === 'seek'
      ? nudge(Number(arg) || 0)
      : cmd === 'vol'
        ? volume(arg)
        : cmd === 'fill'
          ? drive('fill')
          : null,
);
on('set', patch => {
  merge(cfg, patch);
  if (patch && patch.theme) {
    cfg.theme = THEMES[cfg.theme] ? cfg.theme : 'dark';
    if (alive(control)) {
      control.setBackgroundColor(THEMES[cfg.theme].color);
      try {
        control.setTitleBarOverlay(THEMES[cfg.theme]);
      } catch {
        /* not on this system */
      }
    }
  }
  if (patch && 'displayId' in patch) placeOverlay();
  if (patch && patch.sync) {
    if (cfg.sync.auto) syncStart();
    if ('win' in patch.sync && syncOn) watchPlex();
  }
  saveSoon();
  push();
});
on('resetCrop', () => {
  cfg.crop = clone(DEFAULTS.crop);
  saveSoon();
  push();
});
on('resetPlace', () => {
  cfg.place = clone(DEFAULTS.place);
  saveSoon();
  push();
});
on(
  'setup',
  ({ c, name }) => ({ use: useSetup, new: newSetup, rename: renameSetup, drop: dropSetup })[c]?.(name) || {},
);
on('key', pickKey);
on('update', checkUpdate);
on('getNew', () => shell.openExternal(REPO + '/releases/latest'));
on('openApp', openApp);
on('plexVol', v => plex.command('vol', v));
on('plexThumb', buf => send(control, 'plexThumb', buf));
on('edit', setEditing);
on('hide', setHidden);
on('syncNow', syncNow);
on('fine', d => fine(Number(d)));
on('plexCmd', ({ c, a }) => {
  if (['pause', 'play', 'seek', 'speed'].includes(c)) {
    note(`plex ${c} ${a == null ? '' : a.toFixed(2)}`);
    plex.command(c, a);
  }
});
on('film', async ({ kind, from, to }) =>
  ['keys', 'dense', 'fps'].includes(kind) && isFinite(from) && isFinite(to)
    ? film.frames(kind, +from, Math.min(+to, +from + 700))
    : { n: 0 },
);
on('pair', p => send(control, 'pair', p));
on('syncStats', d => {
  lastStats = d;
  send(control, 'syncStats', d);
});
on('want', w => send(overlay, 'want', w));
on('piece', p => send(control, 'piece', p));
on('repo', () => shell.openExternal(REPO));
on('details', () => {
  clipboard.writeText(details());
  return true;
});
on('reactCmd', async ({ c, a }) => {
  if (source && source.kind === 'player' && ['seek', 'rate', 'pause', 'play'].includes(c)) {
    const s = await inPlayer(c, a);
    if (s) {
      play = s;
      send(overlay, 'play', s);
      send(control, 'play', s);
    }
  }
});
on('syncSay', m => {
  note('sync: ' + m.text);
  syncMsg = { phase: String(m.phase), text: String(m.text) };
  if (m.toast && m.text) toast(m.text);
  push();
});
on('plexSeen', v => {
  plexSeen = !!v;
  push();
});
on('plexLost', () => {
  plexSeen = false;
  push();
  lookT = setTimeout(watchPlex, 1500);
});
on('precise', v => {
  try {
    const r = v ? plex.enable() : plex.disable();
    push();
    return r;
  } catch (e) {
    return { error: 'Could not change the Plex setting: ' + e.message };
  }
});
on('hover', h => {
  if (alive(overlay))
    editing && h
      ? overlay.setIgnoreMouseEvents(false)
      : overlay.setIgnoreMouseEvents(true, { forward: true });
});
on('thumb', buf => send(control, 'thumb', buf));
on('engine', s => {
  engine = String(s);
  push();
});
on('captureLost', () => {
  clearTimeout(capT);
  capT = setTimeout(startCapture, 1500);
});
on('note', t => send(control, 'note', String(t)));

/* ---------- start ---------- */
app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  loadCfg();
  protocol.handle('app', async req => {
    const u = new URL(req.url);
    const f = path.normalize(path.join(UI, decodeURIComponent(u.pathname)));
    if (u.host !== 'ui' || !f.startsWith(UI + path.sep)) return new Response('no', { status: 404 });
    try {
      return new Response(await fs.promises.readFile(f), {
        headers: {
          'content-type': TYPES[path.extname(f)] || 'application/octet-stream',
          'cross-origin-opener-policy': 'same-origin',
          'cross-origin-embedder-policy': 'require-corp',
          'cross-origin-resource-policy': 'same-origin',
        },
      });
    } catch {
      return new Response('no', { status: 404 });
    }
  });
  // Our overlay page may capture only the source picked in the control window.
  session.defaultSession.setPermissionRequestHandler((wc, p, cb) =>
    cb(alive(overlay) && wc === overlay.webContents && ['media', 'display-capture'].includes(p)),
  );
  session.defaultSession.setDisplayMediaRequestHandler((req, cb) => {
    try {
      if (capFor === 'plex') plexWin ? cb({ video: { id: plexWin.id, name: plexWin.name } }) : cb({});
      else if (source && source.kind === 'player' && alive(player))
        cb({ video: player.webContents.mainFrame });
      else if (source && source.kind === 'window') cb({ video: { id: source.id, name: source.name } });
      else cb({});
    } catch (e) {
      console.error(e);
    }
  });
  // Websites in the player get full screen and playback, nothing else.
  session
    .fromPartition('persist:player')
    .setPermissionRequestHandler((wc, p, cb) => cb(['fullscreen', 'mediaKeySystem'].includes(p)));

  makeFilm();
  createOverlay();
  createControl();
  if (plex.setup().on) plex.start(true);
  if (cfg.sync.auto) overlay.webContents.once('did-finish-load', syncStart);
  setKeys();
  makeTray();
  for (const e of ['display-added', 'display-removed', 'display-metrics-changed'])
    screen.on(e, () => {
      placeOverlay();
      push();
    });
});
app.on('second-instance', openApp);
app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  plex.stop();
  if (film) film.stopJobs();
  saveNow();
});
app.on('window-all-closed', () => app.quit());

module.exports = {
  get: () => ({ control, overlay, player, source, cfg, play, engine, editing, hidden, badKeys, nudged }),
  openPlayer,
  setEditing,
  setHidden,
  toggle,
  nudge,
  volume,
  drive,
  syncNow,
  plex,
  details,
  film: () => film,
  setup: {
    use: useSetup,
    new: newSetup,
    rename: renameSetup,
    drop: dropSetup,
    list: () => Object.keys(setups),
  },
  pickKey,
  setEngine: e => {
    engine = e;
    push();
  },
};
