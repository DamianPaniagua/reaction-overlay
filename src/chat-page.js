'use strict';
// A chat that is a web page, such as the one of Vimeo or YouTube. The page lies on the overlay itself, so it
// needs no window of its own and nothing has to be filmed.
const { BrowserWindow, WebContentsView } = require('electron');
const { state, events, alive, send } = require('./state');
const { ICON, overlayDisplay } = require('./windows');

const PARTITION = 'persist:player'; // the same sign-ins as the built-in player
const SAFE = { partition: PARTITION, contextIsolation: true, sandbox: true, nodeIntegration: false };
// Leave only the writing, in white with a shadow, so it can be read on any video.
const SEE_THROUGH = `
  html, body, body *, body *::before, body *::after { background-color: transparent !important; background-image: none !important;
    border-color: transparent !important; box-shadow: none !important; }
  body, body * { color: #fff !important; text-shadow: 0 1px 2px #000, 0 0 3px #000 !important; }`;
const ALWAYS = '::-webkit-scrollbar { display: none !important; }';

let settings;
let view = null;
let css = { key: '', id: null };

function init(s) {
  settings = s;
  events.on('change', arrange);
  setInterval(() => {
    const seen = alive(state.control) && state.control.isVisible() && !state.control.isMinimized();
    if (view?.getVisible() && seen && state.view !== 'cut') sendPicture();
  }, 1500);
}
// The page as a picture, for the app window, and for the overlay while things are being moved.
async function sendPicture() {
  const mine = view;
  const image = await mine?.webContents.capturePage().catch(() => null);
  if (!image || image.isEmpty() || view !== mine) return;
  const data = image.toPNG();
  send(state.control, 'chatPicture', data);
  send(state.overlay, 'chatPicture', data);
}
function hide() {
  if (!view) return;
  const old = view;
  view = null;
  if (alive(state.overlay)) state.overlay.contentView.removeChildView(old);
  old.webContents.close();
}
function show(url, { loaded, failed }) {
  hide();
  const mine = (view = new WebContentsView({ webPreferences: { ...SAFE, backgroundThrottling: false } }));
  const { webContents } = mine;
  css = { key: '', id: null };
  mine.setBackgroundColor('#00000000');
  mine.setVisible(false);
  webContents.setAudioMuted(true);
  webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  webContents.on('did-finish-load', () => {
    if (view !== mine) return;
    css = { key: '', id: null }; // a new page forgets it
    arrange();
    loaded();
  });
  webContents.on('did-fail-load', (_e, code, why, _url, main) => {
    if (main && code !== -3 && view === mine) failed(why || code);
  });
  state.overlay.contentView.addChildView(mine);
  webContents.loadURL(url).catch(() => {}); // told above
  arrange();
}

// Where it goes, how large the writing is, and what may be seen through.
function arrange() {
  if (!view || !alive(state.overlay)) return;
  const { place, look } = settings.cfg;
  const { width, height } = overlayDisplay().bounds;
  const at = place.live;
  view.setBounds({
    x: Math.round(at.x * width),
    y: Math.round(at.y * height),
    width: Math.round(at.w * width),
    height: Math.round(at.h * height),
  });
  view.setBorderRadius(10);
  // While things are being moved, the overlay shows a picture of it, because the page would take the mouse.
  const wanted = look.live.on && !state.hidden;
  const mine = view;
  if (wanted && state.editing && view.getVisible())
    sendPicture().finally(() => view === mine && state.editing && mine.setVisible(false));
  else if (!state.editing || !wanted) view.setVisible(wanted);
  const zoom = ((look.live.size / 15) * height) / 1080;
  if (Math.abs(view.webContents.getZoomFactor() - zoom) > 0.01) view.webContents.setZoomFactor(zoom);
  style(`${ALWAYS} html { opacity: ${look.live.opacity} } ${look.live.cut ? SEE_THROUGH : ''}`);
}
async function style(text) {
  if (css.key === text || view.webContents.isLoadingMainFrame()) return;
  const mine = (css = { key: text, id: css.id });
  const { webContents } = view;
  const old = mine.id;
  const id = await webContents.insertCSS(text).catch(() => null);
  if (css === mine) mine.id = id;
  else if (id) webContents.removeInsertedCSS(id).catch(() => {});
  if (old) webContents.removeInsertedCSS(old).catch(() => {});
}

// Signing in and choosing things happens in an ordinary window. The page on the overlay loads again after it.
let door = null;
function signIn() {
  if (!view) return;
  if (alive(door)) return door.focus();
  door = new BrowserWindow({
    width: 480,
    height: 760,
    autoHideMenuBar: true,
    icon: ICON,
    title: 'Chat page',
    webPreferences: SAFE,
  });
  door.loadURL(view.webContents.getURL()).catch(() => {});
  door.on('closed', () => view?.webContents.reload());
}

// Kick only tells the numbers of a channel to a real browser, so a hidden window asks for them.
async function findKick(name) {
  const win = new BrowserWindow({ show: false, webPreferences: SAFE });
  win.webContents.setAudioMuted(true);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  let status = 0;
  win.webContents.on('did-navigate', (_e, _url, code) => (status = code));
  const look = async slug => {
    const tooLong = new Promise((_ok, no) => setTimeout(no, 15000, new Error('no answer')));
    await Promise.race([
      win.loadURL(`https://kick.com/api/v2/channels/${encodeURIComponent(slug)}`),
      tooLong,
    ]);
    if (status === 404) return null;
    const text = await win.webContents.executeJavaScript('document.body.innerText');
    const { user_id: user, chatroom } = JSON.parse(text);
    return chatroom?.id && user ? { room: chatroom.id, user } : undefined;
  };
  try {
    // In addresses Kick writes a hyphen where a name has an underscore.
    const found = await look(name);
    return found === null && name.includes('_') ? await look(name.replaceAll('_', '-')) : found;
  } finally {
    if (alive(win)) win.destroy();
  }
}

module.exports = { init, show, hide, signIn, findKick };
