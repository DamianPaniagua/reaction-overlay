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
  told = [];
  webContents = {
    setWindowOpenHandler() {},
    on() {},
    send: (what, value) => {
      this.told.push([what, value]);
      if (what === 'stopRecording') this.asked?.();
    },
  };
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
const awake = [];
const film = { copyVideo: (from, to) => fs.promises.copyFile(from, to) };
const instead = {
  electron: {
    app: { getPath: () => dir },
    BrowserWindow: Page,
    shell: { trashItem: async f => fs.rmSync(f), openPath: async () => '' },
    powerMonitor: { on() {} },
    powerSaveBlocker: { start: () => awake.push(1), stop: () => awake.pop() },
  },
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

async function recordingNow() {
  film.copyVideo = (from, to) => fs.promises.copyFile(from, to);
  await recording.start();
  page.asked = recording.ended;
  await piece(500);
}
test('a pause does not count, and the PC stays awake only while recording', async () => {
  await recordingNow();
  assert.equal(awake.length, 1);
  recording.pause();
  assert.deepEqual(page.told, [['pauseRecording', true]]);
  const { paused, before } = state.recording;
  assert.ok(paused && before >= 0 && before < 1000);
  await wait(300);
  recording.pause();
  await wait(2100);
  assert.deepEqual(page.told.at(-1), ['pauseRecording', false]);
  assert.equal(state.recording.paused, false);
  assert.equal(state.recording.before, before, 'the time in between is not in it');
  await recording.stop();
  assert.equal(awake.length, 0);
});
test('can be stopped while it is paused, also just before it goes on', async () => {
  await recordingNow();
  recording.pause();
  recording.pause();
  await recording.stop();
  await wait(2100);
  assert.equal(state.recording, null);
  assert.deepEqual(files(), [['.mp4', 500]]);
});
test('says when no sound comes in, and when it does again', async t => {
  await recordingNow();
  recording.level(0.2);
  assert.equal(state.recording.silent, false);
  const real = Date.now;
  t.mock.method(Date, 'now', () => real() + 20000);
  recording.level(0);
  assert.equal(state.recording.silent, true);
  recording.level(0.1);
  assert.equal(state.recording.silent, false);
  t.mock.restoreAll();
  await recording.stop();
});
test('lists the recordings, newest first, and only touches those', async () => {
  for (const [name, at] of [
    ['a.mp4', 1000],
    ['b.webm', 2000],
    ['c.tidy.mp4', 3000],
    ['notes.txt', 4000],
    ['d.mp4.part', 5000],
  ]) {
    fs.writeFileSync(path.join(dir, name), name);
    fs.utimesSync(path.join(dir, name), at, at);
  }
  assert.deepEqual(
    (await recording.list()).map(r => r.name),
    ['b.webm', 'a.mp4'],
  );
  assert.ok((await recording.act({ c: 'delete', name: 'notes.txt' })).error);
  assert.ok((await recording.act({ c: 'delete', name: '../a.mp4' })).error);
  assert.deepEqual(await recording.act({ c: 'delete', name: 'a.mp4' }), {});
  assert.deepEqual(
    (await recording.list()).map(r => r.name),
    ['b.webm'],
  );
});
