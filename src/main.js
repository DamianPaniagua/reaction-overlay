'use strict';
// Starts the app and connects its parts. Each part is a file of its own next to this one.
const { app, net, screen, protocol, powerMonitor, globalShortcut, Menu } = require('electron');
const plexConf = require('./plex-conf');

// The uninstaller starts the app this way. Nothing else may run then.
if (process.argv.includes('--clean-up')) {
  plexConf.cleanUp();
  process.exit(0);
}

const fs = require('fs');
const path = require('path');
const { state, events, alive, send, toast, note, push } = require('./state');
const { Settings } = require('./settings');
const { Shortcuts } = require('./shortcuts');
const windows = require('./windows');
const capture = require('./capture');
const player = require('./player');
const boxes = require('./find-boxes');
const sync = require('./plex-sync');
const recording = require('./recording');
const chat = require('./chat');
const watching = require('./watching');
const { mayLoad } = require('./emotes');
const { makeTray, drawTray } = require('./tray');
const { listen, publicState } = require('./messages');
const { watchUpdates } = require('./updates');

const UI = path.join(__dirname, 'ui');
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
};

// Our pages may only load what comes with the app.
const ONLY_OURS = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
].join('; ');

app.setName('Reaction Overlay');
// Keep the player drawing while Plex covers it.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
if (!app.requestSingleInstanceLock()) app.quit();
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

let settings;
let shortcuts;

/* ---- what the buttons, shortcuts and tray icon do ---- */
function setEditing(on) {
  const was = state.editing;
  state.editing = Boolean(on);
  if (state.editing && state.hidden) setHidden(false);
  windows.catchClicks(false);
  windows.sendPreview();
  push();
  if (was && !state.editing && !state.hidden)
    toast(`Press ${shortcuts.key('edit').replace('Control', 'Ctrl')} to move things again`);
}
function setHidden(on) {
  state.hidden = Boolean(on);
  if (state.hidden) state.editing = false;
  if (alive(state.overlay)) {
    if (state.hidden) state.overlay.hide();
    else state.overlay.showInactive();
  }
  push();
}
// Move the reaction by hand. A window from another app cannot be moved, so there Plex moves the other way.
async function nudge(seconds) {
  const small = Math.abs(seconds) < 1;
  if (state.source?.kind === 'screen') return toast('That works only with a reaction');
  if (small && state.source?.kind !== 'player') return sync.fineTune(-seconds);
  if (!(await player.drive('seek', seconds))) return;
  if (small) send(state.overlay, 'sync', { nudge: seconds });
  state.nudged += seconds;
  const total = `${state.nudged >= 0 ? '+' : ''}${state.nudged.toFixed(2)}s`;
  toast(`Reaction ${seconds > 0 ? 'ahead' : 'back'} ${Math.abs(seconds)}s   (total ${total})`);
}
const louder = by => player.volume((state.play ? state.play.vol : 1) + by);
const actions = {
  openApp: windows.openApp,
  syncNow: sync.syncNow,
  setHidden,
  setEditing,
  nudge,
  useSetup: watching.useTemplate,
  record: recording.toggle,
  pauseRecording: recording.pause,
};

const SHORTCUTS = [
  { id: 'sync', key: 'Control+Alt+S', run: sync.syncNow },
  { id: 'edit', key: 'Control+Alt+E', run: () => setEditing(!state.editing) },
  { id: 'hide', key: 'Control+Alt+H', run: () => setHidden(!state.hidden) },
  { id: 'record', key: 'Control+Alt+R', run: recording.toggle },
  { id: 'pause', key: 'Control+Alt+Shift+R', run: recording.pause },
  { id: 'play', key: 'Control+Alt+P', run: player.toggle },
  { id: 'later', key: 'Control+Alt+Left', run: () => nudge(-0.25) },
  { id: 'sooner', key: 'Control+Alt+Right', run: () => nudge(0.25) },
  { id: 'back', key: 'Control+Alt+Shift+Left', run: () => nudge(-5) },
  { id: 'ahead', key: 'Control+Alt+Shift+Right', run: () => nudge(5) },
  { id: 'louder', key: 'Control+Alt+Up', run: () => louder(0.05) },
  { id: 'quieter', key: 'Control+Alt+Down', run: () => louder(-0.05) },
];

/* ---- start and stop ---- */
// Our own pages come from app://ui, so they never touch the web or the rest of the disk.
async function servePage(request) {
  const missing = () => new Response('not found', { status: 404 });
  const url = new URL(request.url);
  if (url.host === 'ui' && url.pathname === '/emote')
    return (await emote(url.searchParams.get('u')).catch(() => null)) || missing();
  const file = path.normalize(path.join(UI, decodeURIComponent(url.pathname)));
  if (url.host !== 'ui' || !file.startsWith(UI + path.sep)) return missing();
  try {
    return new Response(await fs.promises.readFile(file), {
      headers: {
        'content-type': TYPES[path.extname(file)] || 'application/octet-stream',
        'content-security-policy': ONLY_OURS,
        // Lets the cutout use several processor cores.
        'cross-origin-opener-policy': 'same-origin',
        'cross-origin-embedder-policy': 'require-corp',
        'cross-origin-resource-policy': 'same-origin',
      },
    });
  } catch {
    return missing();
  }
}

// The one thing from the web on our pages: pictures of emotes, from the services in emotes.js.
async function emote(address) {
  if (!mayLoad(address)) return null;
  const answer = await net.fetch(address);
  const type = answer.headers.get('content-type') || '';
  if (!answer.ok || !type.startsWith('image/')) return null;
  return new Response(answer.body, {
    headers: {
      'content-type': type,
      'cache-control': 'max-age=86400',
      'cross-origin-resource-policy': 'same-origin',
    },
  });
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  protocol.handle('app', servePage);

  settings = new Settings(path.join(app.getPath('userData'), 'settings.json'));
  const undamaged = settings.load();
  shortcuts = new Shortcuts(SHORTCUTS, settings);
  for (const part of [windows, capture, player, boxes, sync, recording, chat, watching]) part.init(settings);
  listen({ settings, shortcuts, actions });
  events.on('change', () => {
    const s = publicState();
    send(state.control, 'state', s);
    send(state.overlay, 'state', s);
    drawTray({ settings, shortcuts, actions });
  });

  windows.createOverlay();
  windows.createControl(() => app.quit());
  state.control.webContents.once('did-finish-load', () => {
    if (!undamaged)
      note('Your settings file was damaged, so the app starts fresh. A copy of the old one was kept.');
    recording.recover();
  });
  shortcuts.register();
  makeTray(windows.ICON, windows.openApp);
  watchUpdates(settings);
  push();

  for (const e of ['display-added', 'display-removed', 'display-metrics-changed'])
    screen.on(e, () => {
      windows.placeOverlay();
      push();
    });
  // Captures can come back frozen after the PC slept.
  powerMonitor.on('resume', () =>
    setTimeout(() => {
      capture.startReaction();
      capture.watchPlex();
    }, 2000),
  );
});
app.on('second-instance', windows.openApp);
app.on('window-all-closed', () => app.quit());
// Save a running recording before the app goes away.
app.on('before-quit', e => {
  if (!state.recording) return;
  e.preventDefault();
  recording.stop().finally(() => setImmediate(() => app.quit()));
});
app.on('will-quit', () => {
  if (!settings) return;
  globalShortcut.unregisterAll();
  sync.stop();
  settings.saveNow();
});

// For the tests.
module.exports = {
  state,
  sync,
  player,
  recording,
  chat,
  watching,
  actions,
  settings: () => settings,
  shortcuts: () => shortcuts,
};
