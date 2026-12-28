'use strict';
// Decides which window the overlay page may capture, and finds windows again after they were closed.
const { desktopCapturer, session } = require('electron');
const { state, alive, ownWindows, push } = require('./state');

let settings;
let plexWindow = null;
let retryReaction;
let retryPlex;

/* ---- the open windows ---- */
async function windows(thumbnailSize = { width: 0, height: 0 }) {
  const mine = ownWindows().map(w => w.getMediaSourceId());
  const all = await desktopCapturer.getSources({ types: ['window'], thumbnailSize });
  return all.filter(s => s.name && !mine.includes(s.id));
}

// The likeliest places for a reaction come first.
const rank = name => (/patreon/i.test(name) ? 0 : /chrome|edge|firefox|brave|opera/i.test(name) ? 1 : 2);
async function listWindows({ thumbs = false } = {}) {
  let list = await windows(thumbs ? { width: 420, height: 260 } : undefined);
  if (thumbs) list = list.filter(s => !/^plex( htpc)?$/i.test(s.name));
  const picture = s => 'data:image/jpeg;base64,' + s.thumbnail.toJPEG(78).toString('base64');
  return list
    .map(s => ({
      id: s.id,
      name: s.name,
      ...(thumbs && !s.thumbnail.isEmpty() ? { thumb: picture(s) } : {}),
    }))
    .sort((a, b) => rank(a.name) - rank(b.name));
}

async function findPlex() {
  const list = await windows();
  const named = test => list.find(s => test(s.name));
  return (
    (settings.cfg.sync.win && named(n => n === settings.cfg.sync.win)) ||
    named(n => /^plex( htpc| for windows)?$/i.test(n)) ||
    named(n => /^plex\b/i.test(n) && !/media server|plexamp/i.test(n)) ||
    null
  );
}

// The same window, or one with the same title if it was closed and opened again. "(3) Title" is "Title".
const title = n => n.replace(/^\(\d+\)\s*/, '');
async function findAgain({ id, name }) {
  const list = await windows();
  return list.find(s => s.id === id) || list.find(s => title(s.name) === title(name)) || null;
}

/* ---- capturing ---- */
// The page asks for a picture with getDisplayMedia, and the answer is given below in `answer`.
// One request at a time, so each gets the picture it asked for.
let asking = null;
let queue = Promise.resolve();
function ask(what, js) {
  queue = queue.then(async () => {
    if (!alive(state.overlay)) return;
    asking = what;
    try {
      const tooLong = new Promise(r => setTimeout(r, 8000));
      await Promise.race([state.overlay.webContents.executeJavaScript(js, true), tooLong]);
    } catch (e) {
      console.error('capture', e.message);
    }
    asking = null;
  });
  return queue;
}

function answer(_request, reply) {
  const { source, player } = state;
  try {
    if (asking === 'plex') reply(plexWindow ? { video: { id: plexWindow.id, name: plexWindow.name } } : {});
    else if (source?.kind === 'player' && alive(player)) reply({ video: player.webContents.mainFrame });
    else if (source?.kind === 'window') reply({ video: { id: source.id, name: source.name } });
    else reply({});
  } catch (e) {
    console.error('capture', e.message);
  }
}

async function startReaction() {
  clearTimeout(retryReaction);
  const { overlay, source } = state;
  if (!alive(overlay) || !source) return;
  const again = ms => {
    clearTimeout(retryReaction);
    retryReaction = setTimeout(startReaction, ms);
  };
  if (overlay.webContents.isLoading()) return again(300);
  if (source.kind === 'window') {
    const found = await findAgain(source).catch(() => null);
    if (state.source !== source) return; // something else was picked meanwhile
    if (!found) return again(3000);
    if (found.id !== source.id) {
      Object.assign(source, { id: found.id, name: found.name });
      push();
    }
  }
  return ask('reaction', `startCapture(${source.kind === 'player'})`);
}

// Watches the Plex window. It is only looked for while syncing is on.
let looking = null;
async function watchPlex() {
  clearTimeout(retryPlex);
  if (!state.syncOn) return;
  const mine = (looking = {});
  const found = await findPlex().catch(() => null);
  if (looking !== mine) return; // asked again meanwhile, that one takes over
  plexWindow = found;
  if (found) await ask('plex', 'startPlex()');
  else {
    state.plexSeen = false;
    retryPlex = setTimeout(watchPlex, 3000);
  }
  push();
}

function reactionLost() {
  clearTimeout(retryReaction);
  retryReaction = setTimeout(startReaction, 1500);
}
function plexLost() {
  state.plexSeen = false;
  clearTimeout(retryPlex);
  retryPlex = setTimeout(watchPlex, 1500);
  push();
}

function init(s) {
  settings = s;
  // Only our overlay page may capture, and only the window picked in the app.
  session.defaultSession.setPermissionRequestHandler((wc, what, reply) =>
    reply(
      alive(state.overlay) && wc === state.overlay.webContents && ['media', 'display-capture'].includes(what),
    ),
  );
  session.defaultSession.setDisplayMediaRequestHandler(answer);
}

module.exports = { init, listWindows, startReaction, watchPlex, reactionLost, plexLost };
