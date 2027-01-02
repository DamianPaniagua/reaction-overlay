'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const boxes = require('../src/find-boxes');
const { Settings } = require('../src/settings');
const { state } = require('../src/state');

const FOUND = { film: { x: 0.1, y: 0.1, w: 0.3, h: 0.3 } };
const settings = new Settings('');
settings.save = () => {};
settings.keep();
boxes.init(settings);
const at = () => settings.cfg.crop.film.x;

test('found boxes can be undone, but not in another setup', () => {
  const start = at();
  boxes.look();
  boxes.found({ boxes: FOUND });
  assert.equal(at(), 0.1);
  boxes.undo();
  assert.equal(at(), start);

  boxes.look();
  boxes.found({ boxes: FOUND });
  settings.newSetup({ reactor: 'Another' });
  settings.patch({ crop: { film: { x: 0.2 } } });
  boxes.moved(); // what the app does when the setup changes
  assert.equal(state.boxes.undo, false);
  boxes.undo();
  assert.equal(at(), 0.2);
});
test('looks again when the video fills the window, unless the boxes were placed by hand', () => {
  boxes.look();
  boxes.found({ boxes: FOUND });
  boxes.layoutChanged();
  assert.ok(state.boxes.looking);
  boxes.moved();
  boxes.layoutChanged();
  assert.ok(!state.boxes.looking);
});
