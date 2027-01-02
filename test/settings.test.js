'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Settings, DEFAULTS } = require('../src/settings');

function open(content) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ro-settings-')), 'settings.json');
  if (content !== undefined) fs.writeFileSync(file, content);
  const s = new Settings(file);
  return { s, file, fine: s.load() };
}

test('starts with the defaults and remembers changes', () => {
  const { s, file, fine } = open();
  assert.ok(fine);
  s.patch({ theme: 'light', place: { face: { x: 0.5 } } });
  s.saveNow();
  const { s: again } = open(fs.readFileSync(file, 'utf8'));
  assert.equal(again.cfg.theme, 'light');
  assert.equal(again.cfg.place.face.x, 0.5);
  assert.equal(again.cfg.place.face.w, DEFAULTS.place.face.w);
  assert.ok(!fs.existsSync(file + '.new'));
});
test('keeps a copy of a damaged file and starts fresh', () => {
  const { s, file, fine } = open('{"theme":"light","setu');
  assert.equal(fine, false);
  assert.equal(s.cfg.theme, 'dark');
  s.saveNow();
  assert.equal(fs.readFileSync(file + '.damaged', 'utf8'), '{"theme":"light","setu');
  assert.ok(JSON.parse(fs.readFileSync(file, 'utf8')).crop);
});
test('ignores settings of the wrong kind', () => {
  const { s } = open('{"theme":5,"crop":{"face":{"x":"left"}},"sync":null,"extra":1}');
  assert.equal(s.cfg.theme, 'dark');
  assert.equal(s.cfg.crop.face.x, DEFAULTS.crop.face.x);
  assert.equal(s.cfg.sync.auto, false);
  assert.ok(!('extra' in s.cfg));
});
test('reads the file version 1.0.0 wrote', () => {
  const { s } = open(
    '{"setup":"Juno","crop":{"face":{"x":0.3}},"setups":{"Juno":{},"Max":{"place":{"face":{"x":0.7}}}},"keys":{"sync":"F9"}}',
  );
  assert.deepEqual([...s.setups.keys()], ['Juno', 'Max']);
  assert.equal(s.setups.get('Juno').crop.face.x, 0.3);
  assert.equal(s.keys.sync, 'F9');
  s.useSetup('Max');
  assert.equal(s.cfg.place.face.x, 0.7);
});
test('each setup keeps its own layout', () => {
  const { s } = open();
  const [first, x] = [s.cfg.setup, s.cfg.place.face.x];
  assert.deepEqual(s.newSetup({ reactor: '  Second   one ' }), {});
  assert.ok(s.newSetup({ reactor: 'Second one' }).error);
  assert.ok(s.newSetup({ reactor: '   ' }).error);
  s.patch({ place: { face: { x: 0.5 } } });
  s.useSetup(first);
  assert.equal(s.cfg.place.face.x, x);
  s.useSetup('Second one');
  assert.equal(s.cfg.place.face.x, 0.5);
  s.renameSetup({ reactor: 'Third' });
  s.dropSetup('Third'); // not the one in use
  assert.ok(s.setups.has('Third'));
  s.useSetup(first);
  s.dropSetup('Third');
  assert.deepEqual([...s.setups.keys()], [first]);
});
test('a streamer can have any name', () => {
  const { s } = open();
  assert.deepEqual(s.newSetup({ reactor: 'constructor' }), {});
  assert.equal(s.cfg.setup, 'constructor');
});
test('one piece can go back to where it started', () => {
  const { s } = open();
  s.patch({ place: { face: { x: 0.5 }, chat: { x: 0.5 } } });
  s.reset('place', 'chat');
  assert.deepEqual(s.cfg.place.chat, DEFAULTS.place.chat);
  assert.equal(s.cfg.place.face.x, 0.5);
  s.reset('place');
  assert.deepEqual(s.cfg.place, DEFAULTS.place);
});
