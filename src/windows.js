'use strict';
// The app window and the see-through overlay on top of Plex.
const { BrowserWindow, screen } = require('electron');
const path = require('path');
const { state, events, alive, send, note, push } = require('./state');

const ICON = path.join(__dirname, 'ui', 'icon.png');
const THEMES = {
  dark: { color: '#0f0f10', symbolColor: '#e5e5ea', height: 53 },
  light: { color: '#f5f5f7', symbolColor: '#3a3a3c', height: 53 },
};
const PAGE = {
  preload: path.join(__dirname, 'preload.js'),
  contextIsolation: true,
  sandbox: true,
  backgroundThrottling: false,
};
const PAGE_URL = 'app://ui/';
const MIN = { width: 1080, height: 680 };

let settings;

function stayOnPage(w) {
  w.webContents.on('will-navigate', e => e.preventDefault());
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

/* ---- the overlay ---- */
const overlayDisplay = () =>
  screen.getAllDisplays().find(d => d.id === settings.cfg.displayId) || screen.getPrimaryDisplay();

function placeOverlay() {
  if (!alive(state.overlay)) return;
  const { x, y, width, height } = overlayDisplay().bounds;
  // One pixel short, so Windows does not treat it as a full-screen app.
  state.overlay.setBounds({ x, y, width, height: height - 1 });
}

// Clicks pass through to Plex, except on something that can be dragged.
function catchClicks(on) {
  if (!alive(state.overlay)) return;
  if (on) state.overlay.setIgnoreMouseEvents(false);
  else state.overlay.setIgnoreMouseEvents(true, { forward: true });
}

function createOverlay() {
  const overlay = new BrowserWindow({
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
    webPreferences: PAGE,
  });
  state.overlay = overlay;
  stayOnPage(overlay);
  overlay.setAlwaysOnTop(true, 'screen-saver');
  catchClicks(false);
  placeOverlay();
  overlay.loadURL('app://ui/overlay.html');
  overlay.once('ready-to-show', () => {
    placeOverlay();
    if (!state.hidden) overlay.showInactive();
  });
  overlay.webContents.on('did-finish-load', () => {
    sendPreview();
    events.emit('overlay-loaded');
  });
  // If the page crashes, load it again. The capture starts again by itself after that.
  let crashes = [];
  overlay.webContents.on('render-process-gone', (_e, { reason }) => {
    if (reason === 'clean-exit') return;
    crashes = [...crashes.filter(t => Date.now() - t < 60000), Date.now()];
    if (crashes.length > 3) return note('The overlay keeps stopping. Restart the app.');
    state.engine = 'starting';
    overlay.reload();
  });
  // Other apps can climb on top of an always-on-top window, so take the top spot back.
  setInterval(() => {
    if (alive(overlay) && overlay.isVisible() && state.source) overlay.moveTop();
  }, 3000);
}

/* ---- the app window ---- */
// Where it was last time, if that spot still exists.
function controlBounds() {
  const { width, height } = screen.getPrimaryDisplay().workArea;
  const first = { width: Math.min(1440, width), height: Math.min(900, height) };
  const last = settings.cfg.window;
  if (!last || ![last.x, last.y, last.width, last.height].every(Number.isFinite)) return first;
  const visible = screen.getAllDisplays().some(({ workArea: a }) => {
    const wide = Math.min(last.x + last.width, a.x + a.width) - Math.max(last.x, a.x);
    return wide > 200 && last.y >= a.y - 10 && last.y < a.y + a.height - 100;
  });
  return visible ? { x: last.x, y: last.y, width: last.width, height: last.height } : first;
}

function createControl(onClosed) {
  const { theme } = settings.cfg;
  const control = new BrowserWindow({
    ...controlBounds(),
    minWidth: MIN.width,
    minHeight: MIN.height,
    backgroundColor: THEMES[theme].color,
    title: 'Reaction Overlay',
    icon: ICON,
    autoHideMenuBar: true,
    show: false,
    titleBarStyle: 'hidden',
    titleBarOverlay: THEMES[theme],
    webPreferences: PAGE,
  });
  state.control = control;
  stayOnPage(control);
  control.once('ready-to-show', () => {
    if (settings.cfg.window?.max) control.maximize();
    control.show();
  });
  control.loadURL('app://ui/control.html');
  control.webContents.on('did-finish-load', () => {
    push();
    sendPreview();
  });
  for (const e of ['show', 'hide', 'minimize', 'restore', 'focus', 'blur', 'moved'])
    control.on(e, sendPreview);
  const remember = () => {
    if (control.isMinimized()) return;
    settings.cfg.window = { ...control.getNormalBounds(), max: control.isMaximized() };
    settings.save();
  };
  for (const e of ['resized', 'moved', 'maximize', 'unmaximize']) control.on(e, remember);
  control.on('closed', onClosed);
}

// How live the pictures in the app window have to be. 2: all of it. 1: now and then, because the window is
// not in use and Plex probably covers it. 0: not at all, it is minimized.
function previewLevel() {
  const w = state.control;
  if (!alive(w) || !w.isVisible() || w.isMinimized()) return 0;
  const besidePlex = screen.getDisplayMatching(w.getBounds()).id !== overlayDisplay().id;
  return w.isFocused() || besidePlex || state.editing ? 2 : 1;
}
function sendPreview() {
  const level = previewLevel();
  send(state.overlay, 'preview', level);
  send(state.control, 'preview', level);
}

function openApp() {
  const w = state.control;
  if (!alive(w)) return;
  if (w.isMinimized()) w.restore();
  w.show();
  w.focus();
}

function useTheme() {
  const w = state.control;
  const look = THEMES[settings.cfg.theme];
  if (!alive(w)) return;
  w.setBackgroundColor(look.color);
  try {
    w.setTitleBarOverlay(look);
  } catch {
    /* only Windows has it */
  }
}

module.exports = {
  ICON,
  PAGE,
  PAGE_URL,
  overlayDisplay,
  init: s => (settings = s),
  createOverlay,
  createControl,
  placeOverlay,
  catchClicks,
  sendPreview,
  openApp,
  useTheme,
};
