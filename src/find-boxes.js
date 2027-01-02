'use strict';
// Finding the three boxes: when a reaction is new and nobody placed them yet, or when asked.
const { DEFAULTS } = require('./settings');
const { preset } = require('./presets');
const { state, send, note, push } = require('./state');

const NAMES = { face: 'reactor', chat: 'chat', film: 'movie' };
let settings;
let before = null; // the boxes as they were, for undo
let tried = false; // once for each reaction that is picked

const list = names => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]);
const untouched = () => JSON.stringify(settings.cfg.crop) === JSON.stringify(DEFAULTS.crop);

function look(patient) {
  before = null;
  state.boxes = { looking: true, patient, text: '', undo: false };
  send(state.overlay, 'findBoxes', { on: true, patient });
  push();
}
function stop() {
  if (!state.boxes.looking) return;
  state.boxes = { looking: false, text: '', undo: false };
  send(state.overlay, 'findBoxes', { on: false });
  push();
}
// A reaction was picked, or its picture is there.
const newReaction = () => (tried = false);
function pictureIsThere() {
  if (state.boxes.looking) return look(state.boxes.patient);
  if (tried || !untouched()) return;
  tried = true;
  look(true);
}

function found({ boxes = {}, failed }) {
  if (!state.boxes.looking) return;
  if (failed) note('Finding the boxes did not work. Drag them yourself.');
  const { plex } = preset(settings.cfg.preset);
  const needed = { face: true, chat: settings.cfg.chatFrom === 'picture', film: plex };
  const names = Object.keys(NAMES).filter(k => needed[k] && boxes[k]);
  const missing = Object.keys(NAMES).filter(k => needed[k] && !boxes[k]);
  let text = 'Could not find the boxes. Drag them to fit.';
  if (names.length) {
    before = JSON.parse(JSON.stringify(settings.cfg.crop));
    settings.patch({ crop: Object.fromEntries(names.map(k => [k, boxes[k]])) });
    text = `Found the ${list(names.map(k => NAMES[k]))}.`;
    if (missing.length) text += ` Drag the ${list(missing.map(k => NAMES[k]))} box yourself.`;
  }
  state.boxes = { looking: false, text, undo: names.length > 0 };
  push();
}
function undo() {
  if (before) settings.patch({ crop: before });
  moved();
}
// Someone placed a box by hand, or chose another setup, so leave the boxes alone from now on.
function moved() {
  tried = true;
  before = null;
  stop();
  state.boxes = { looking: false, text: '', undo: false };
  push();
}
// The video now fills the player, or no longer does. Boxes that were found before are in the wrong place.
function layoutChanged() {
  if (state.boxes.looking) look(state.boxes.patient);
  else if (before) look(true);
}

module.exports = {
  init: s => (settings = s),
  look: () => look(false),
  stop: () => {
    tried = true;
    stop();
  },
  newReaction,
  pictureIsThere,
  found,
  undo,
  moved,
  layoutChanged,
};
