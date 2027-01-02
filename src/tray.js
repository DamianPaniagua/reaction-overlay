'use strict';
// The icon by the clock, with the quick controls.
const { app, Menu, Tray, nativeImage } = require('electron');
const { state } = require('./state');
const { preset } = require('./presets');

let tray = null;
let drawn = '';

function makeTray(icon, openApp) {
  try {
    tray = new Tray(nativeImage.createFromPath(icon).resize({ width: 32, height: 32, quality: 'best' }));
    tray.setToolTip('Reaction Overlay');
    tray.on('click', openApp);
  } catch (e) {
    console.warn('no tray icon:', e.message);
  }
}

// Rebuilt only when something in it changed, because Windows closes an open menu when it is replaced.
function drawTray({ settings, shortcuts, actions }) {
  if (!tray) return;
  const setups = [...settings.setups.keys()];
  const now = settings.cfg.setup;
  const { plex } = preset(settings.cfg.preset);
  const sum = JSON.stringify([
    state.hidden,
    state.editing,
    state.recording?.phase,
    !!state.source,
    state.recording?.paused,
    plex,
    now,
    setups,
    shortcuts.list(),
  ]);
  if (sum === drawn) return;
  drawn = sum;
  const shown = id => ({ accelerator: shortcuts.key(id), registerAccelerator: false });
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open Reaction Overlay', click: actions.openApp },
      { type: 'separator' },
      { label: 'Sync now', ...shown('sync'), enabled: !!state.source && plex, click: actions.syncNow },
      {
        label: state.hidden ? 'Show the overlay' : 'Hide the overlay',
        ...shown('hide'),
        click: () => actions.setHidden(!state.hidden),
      },
      {
        label: state.editing ? 'Done moving' : 'Move things on the screen',
        ...shown('edit'),
        enabled: !!state.source,
        click: () => actions.setEditing(!state.editing),
      },
      {
        label: state.recording ? 'Stop recording' : 'Record',
        ...shown('record'),
        enabled: state.recording ? state.recording.phase !== 'finishing' : !!state.source,
        click: actions.record,
      },
      {
        label: state.recording?.paused ? 'Resume recording' : 'Pause recording',
        ...shown('pause'),
        enabled: state.recording?.phase === 'on',
        click: actions.pauseRecording,
      },
      {
        label: 'Template',
        submenu: setups.map(name => ({
          label: name.replace(/&/g, '&&'),
          type: 'radio',
          checked: name === now,
          click: () => actions.useSetup(name),
        })),
      },
      { type: 'separator' },
      { label: 'Quit', click: () => app.quit() },
    ]),
  );
}

module.exports = { makeTray, drawTray };
