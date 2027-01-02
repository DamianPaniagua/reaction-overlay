'use strict';
// What is going on right now, shared by the parts of the main program. Nothing here is saved.
const { EventEmitter } = require('events');

const events = new EventEmitter();
const state = {
  control: null, // the app window
  overlay: null, // the see-through window over Plex
  player: null, // the built-in browser window, when a link is open
  // { kind: 'player' }, { kind: 'window', id, name }, or { kind: 'screen' } when only the chat is ours
  source: null,
  play: null, // last known playback status of the built-in player
  editing: false,
  hidden: false,
  nudged: 0, // seconds the reaction was moved by hand
  badKeys: [], // shortcuts another app already uses
  engine: 'starting', // cutout: starting, gpu, cpu, or a failure
  syncOn: false,
  syncMsg: { phase: 'off', text: '' },
  syncStats: null,
  plexSeen: false,
  boxes: { looking: false, text: '', undo: false }, // finding the boxes
  chat: { phase: 'off', text: '' }, // the live chat
  view: 'side', // what the app window shows
  recording: null, // { phase: 'starting', 'on' or 'finishing', since, before, paused }
  lastRecording: null, // the file
  newVersion: null, // a version that is newer than this one
};

const alive = w => Boolean(w && !w.isDestroyed());
const send = (w, channel, value) => {
  if (alive(w)) w.webContents.send(channel, value);
};
const toast = text => send(state.overlay, 'toast', text);
const note = text => send(state.control, 'note', text);
const ownWindows = () => [state.control, state.overlay, state.player].filter(alive);

// Tell both pages that something changed. Several changes in a row are sent once.
let queued = false;
function push() {
  if (queued) return;
  queued = true;
  setImmediate(() => {
    queued = false;
    events.emit('change');
  });
}

module.exports = { state, events, alive, send, toast, note, ownWindows, push };
