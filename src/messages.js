'use strict';
// Everything our two pages can ask the main program, in one place.
const { app, clipboard, dialog, ipcMain, screen, shell } = require('electron');
const { homepage } = require('../package.json');
const { state, send, note, push } = require('./state');
const { checkUpdate } = require('./updates');
const windows = require('./windows');
const capture = require('./capture');
const player = require('./player');
const boxes = require('./find-boxes');
const sync = require('./plex-sync');
const recording = require('./recording');
const chat = require('./chat');
const watching = require('./watching');
const { PRESETS, PLATFORMS } = require('./presets');
const { DEFAULTS } = require('./settings');

let settings;
let shortcuts;

function displays() {
  const main = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d, i) => {
    const [w, h] = [d.size.width, d.size.height].map(n => Math.round(n * d.scaleFactor));
    const label = `Screen ${i + 1}: ${w} x ${h}${d.id === main ? ' (main)' : ''}`;
    return { id: d.id, main: d.id === main, w: d.bounds.width, h: d.bounds.height, label };
  });
}

// All a page needs to draw itself.
const publicState = () => ({
  version: app.getVersion(),
  cfg: settings.cfg,
  setups: settings.list(),
  presets: PRESETS,
  platforms: PLATFORMS,
  platform: watching.platform(),
  parts: watching.parts(),
  places: DEFAULTS.place,
  chat: state.chat,
  keys: shortcuts.list(),
  source: state.source,
  play: state.play,
  editing: state.editing,
  hidden: state.hidden,
  engine: state.engine,
  boxes: state.boxes,
  recording: state.recording,
  recordFolder: recording.folder(),
  newVersion: settings.cfg.updates ? state.newVersion : null,
  sync: sync.summary(),
  displays: displays(),
});

function set(patch) {
  settings.patch(patch);
  if (patch.crop) boxes.moved();
  if (patch.theme) windows.useTheme();
  if ('displayId' in patch) {
    windows.placeOverlay();
    windows.sendPreview();
  }
  if (patch.sync && settings.cfg.sync.auto) sync.start();
  if (patch.sync && 'win' in patch.sync) capture.watchPlex();
  push();
}
function reset(part, id) {
  settings.reset(part, id);
  push();
}
function setup({ c, name, ...who }) {
  if (c === 'use') return watching.useTemplate(name);
  if (c === 'drop') return drop(name);
  const result = c === 'new' ? settings.newSetup(who) : settings.renameSetup(who);
  if (c === 'new' && !result.error) boxes.moved();
  push();
  return result;
}
// Deleting the one in use goes on with what its preset was like.
function drop(name) {
  if (name === settings.cfg.setup) {
    const { preset, url, chat: from } = settings.cfg;
    settings.usePreset(preset);
    settings.patch({ url, chat: from });
  }
  settings.dropSetup(name);
  push();
  return {};
}
function useWindow({ id, name }) {
  state.source = { kind: 'window', id: String(id), name: String(name) };
  state.play = null;
  state.nudged = 0;
  boxes.newReaction();
  capture.startReaction();
  push();
}

async function pickRecordFolder() {
  const { filePaths } = await dialog.showOpenDialog(state.control, {
    title: 'Where should recordings go?',
    defaultPath: recording.folder(),
    properties: ['openDirectory', 'createDirectory'],
  });
  if (filePaths[0]) set({ record: { folder: filePaths[0] } });
}

let actions;
const HANDLERS = {
  state: publicState,

  // what is being watched
  begin: watching.begin,
  watch: watching.watch,
  openVideo: watching.openVideo,
  setChat: watching.setChat,
  chatAgain: chat.retry,
  chatSignIn: chat.signIn,

  // the reaction
  windows: capture.listWindows,
  useWindow,
  open: url => player.open(url, settings),
  usePlayer: () => player.use(),
  drive: ({ cmd, arg }) => {
    if (cmd === 'toggle') return player.toggle();
    if (cmd === 'seek') return actions.nudge(Number(arg) || 0);
    if (cmd === 'vol') return player.volume(arg);
    if (cmd === 'fill') return player.drive('fill');
  },

  // settings
  set,
  resetCrop: () => {
    boxes.moved();
    reset('crop');
  },
  findBoxes: on => (on ? boxes.look() : boxes.stop()),
  undoBoxes: boxes.undo,
  resetPlace: id => reset('place', id),
  setup,
  key: change => shortcuts.change(change),
  edit: on => actions.setEditing(on),
  hide: on => actions.setHidden(on),
  openApp: windows.openApp,

  // recording
  record: recording.toggle,
  recordPause: recording.pause,
  recorded: recording.piece,
  recordLevel: recording.level,
  recordSound: recording.moreSound,
  recordings: recording.list,
  recordingDo: recording.act,
  recordingEnded: recording.ended,
  showRecordings: recording.showFolder,
  pickRecordFolder,

  // help
  update: checkUpdate,
  getNew: () => shell.openExternal(homepage + '/releases/latest'),
  repo: () => shell.openExternal(homepage),
  details: () => clipboard.writeText(sync.details()),
  copyFlag: () => clipboard.writeText('--disable-features=CalculateNativeWinOcclusion'),

  // syncing
  syncNow: sync.syncNow,
  fine: d => sync.fineTune(Number(d)),
  precise: sync.connect,
  plexVol: v => sync.plex.command('vol', v),
  plexCmd: sync.command,
  reactCmd: player.follow,
  film: sync.pictures,
  syncSay: sync.say,
  syncStats: stats => {
    state.syncStats = stats;
    send(state.control, 'syncStats', stats);
  },
  plexSeen: seen => {
    state.plexSeen = Boolean(seen);
    push();
  },
  plexLost: capture.plexLost,

  // the overlay page
  hover: over => windows.catchClicks(state.editing && over),
  captured: boxes.pictureIsThere,
  boxesFound: boxes.found,
  captureLost: capture.reactionLost,
  engine: status => {
    state.engine = String(status);
    push();
  },
  note: text => note(String(text)),

  // small pictures from the overlay page for the app window, and what it wants to see
  want: ({ view }) => {
    state.view = view;
    send(state.overlay, 'want', { view });
  },
  thumb: picture => send(state.control, 'thumb', picture),
  piece: picture => send(state.control, 'piece', picture),
  plexThumb: picture => send(state.control, 'plexThumb', picture),
  pair: pictures => send(state.control, 'pair', pictures),
};

function listen(parts) {
  ({ settings, shortcuts, actions } = parts);
  for (const [channel, run] of Object.entries(HANDLERS))
    ipcMain.handle(channel, (event, value) => {
      // Only our own pages may ask, never a website in the built-in player.
      if (!event.senderFrame?.url.startsWith(windows.PAGE_URL)) throw new Error('blocked');
      return run(value);
    });
}

module.exports = { listen, publicState };
