'use strict';
// Recording with unlucky timing. Electron and the page that records are stand-ins.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ro-recording-'));
const wait = ms => new Promise(r => setTimeout(r, ms));
let page;
class Page {
  webContents = { setWindowOpenHandler() {}, on() {}, send: () => this.asked?.() };
  constructor() {
    page = this;
  }
  async loadURL() {}
  isDestroyed() {
    return Boolean(this.gone);
  }
  destroy() {
    this.gone = true;
  }
}
const film = { copyVideo: (from, to) => fs.promises.copyFile(from, to) };
const instead = {
  electron: { app: { getPath: () => dir }, BrowserWindow: Page, shell: {} },
  './windows': { PAGE: {}, PAGE_URL: '' },
  './capture': { askFor: async () => ({ since: Date.now(), sound: true }) },
  './plex-sync': { film: () => film },
};
const load = Module._load;
Module._load = (name, ...rest) => instead[name] || load(name, ...rest);
const recording = require('../src/recording');
const { state } = require('../src/state');
Module._load = load;

recording.init({ cfg: { record: { folder: dir, quality: 'good' }, setup: 'Juno' } });
state.source = { kind: 'window' };
const piece = size => recording.piece({ data: new Uint8Array(size).buffer, ending: 'mp4' });
const files = () => fs.readdirSync(dir).map(f => [path.extname(f), fs.statSync(path.join(dir, f)).size]);
const empty = () => fs.readdirSync(dir).forEach(f => fs.rmSync(path.join(dir, f)));
test.beforeEach(empty);
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('pieces that come too late do not spoil the next recording', async () => {
  film.copyVideo = async (from, to) => {
    await wait(60);
    await fs.promises.copyFile(from, to);
  };
  await recording.start();
  await piece(1000);
  page.asked = () => {
    recording.ended();
    for (let i = 0; i < 12; i++) setTimeout(() => piece(100), i * 6);
  };
  await recording.stop();
  await wait(100);
  empty();
  film.copyVideo = (from, to) => fs.promises.copyFile(from, to);
  await recording.start();
  await piece(5000);
  page.asked = recording.ended;
  await recording.stop();
  assert.deepEqual(files(), [['.mp4', 5000]]);
  assert.equal(state.recording, null);
});
test('a recording that was cut off is saved at the next start', async () => {
  fs.writeFileSync(path.join(dir, 'Juno 2026-12-30 20.00.mp4.part'), Buffer.alloc(3000));
  fs.writeFileSync(path.join(dir, 'Juno 2026-12-30 20.05.mp4.part'), '');
  fs.writeFileSync(path.join(dir, 'something else.part'), 'x');
  await recording.recover();
  assert.deepEqual(files(), [
    ['.mp4', 3000],
    ['.part', 1],
  ]);
});
test('keeps the recording as it is when it cannot be copied', async () => {
  film.copyVideo = async () => {
    throw new Error('no video reader');
  };
  await recording.start();
  await piece(700);
  page.asked = recording.ended;
  await recording.stop();
  assert.deepEqual(files(), [['.mp4', 700]]);
});
test('a disk that refuses does not leave the button stuck', async t => {
  t.mock.method(fs.promises, 'open', async () => {
    throw new Error('disk gone');
  });
  await recording.start();
  await piece(10);
  await wait(30);
  assert.equal(state.recording, null);
});
