'use strict';
// Records the screen Plex plays on, with the reactor and the chat where they were put, and the PC's sound.
// A hidden page does the recording, so the overlay stays smooth and a problem in one cannot stop the other.
const { app, BrowserWindow, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const { state, alive, toast, note, push } = require('./state');
const { PAGE, PAGE_URL } = require('./windows');
const capture = require('./capture');
const { film } = require('./plex-sync');

const GB = 1024 ** 3;
const LEAST = 0.5 * GB; // stop before the disk is full
const QUALITY = {
  small: { height: 720, fps: 30, rate: 4e6 },
  good: { height: 1080, fps: 30, rate: 8e6 },
  best: { height: 2160, fps: 60, rate: 20e6 },
};

let settings;
let page = null;
let file = null; // { part, handle, size }
let saving = null; // resolves once the file is saved
let pageEnded = null; // tells `stop` that the page has sent everything
let checkedAt = 0;

const folder = () => settings.cfg.record.folder || path.join(app.getPath('videos'), 'Reaction Overlay');
const wait = ms => new Promise(r => setTimeout(r, ms));
async function free(dir) {
  const { bavail, bsize } = await fs.promises.statfs(dir);
  return bavail * bsize;
}
// "Juno 2026-12-29 21.30", with a number when that is taken.
function fileName(dir, ending) {
  const two = n => String(n).padStart(2, '0');
  const d = new Date();
  const day = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  const setup = settings.cfg.setup.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'Reaction';
  const name = `${setup} ${day} ${two(d.getHours())}.${two(d.getMinutes())}`;
  for (let i = 1; ; i++) {
    const full = path.join(dir, `${name}${i > 1 ? ` ${i}` : ''}.${ending}`);
    if (!fs.existsSync(full)) return full;
  }
}
function set(recording) {
  state.recording = recording;
  push();
}

/* ---- start and stop ---- */
async function start() {
  if (state.recording) return;
  if (!state.source) return toast('Pick the reaction first');
  const mine = { phase: 'starting' };
  const stopped = () => state.recording !== mine;
  set(mine);
  try {
    const dir = folder();
    await fs.promises.mkdir(dir, { recursive: true });
    if ((await free(dir)) < 2 * GB) throw new Error('there is less than 2 GB free on that disk');
    toast('Recording starts');
    await wait(2000); // so the message above is not in the recording
    if (stopped()) return;
    const opened = await openPage();
    if (stopped()) return opened.destroy();
    page = opened;
    const { height, fps, rate } = QUALITY[settings.cfg.record.quality] || QUALITY.good;
    const answer = await capture.askFor('screen', `record(${JSON.stringify({ height, fps, rate })})`, page);
    if (stopped()) return;
    if (!answer || answer.error) throw new Error(answer?.error || 'the screen could not be captured');
    set({ phase: 'on', since: answer.since });
    if (!answer.sound) note('Recording without sound, because Windows did not offer it.');
  } catch (e) {
    if (stopped()) return;
    await drop();
    note(`Could not record: ${e.message}.`);
    toast('Could not record');
  }
}
async function openPage() {
  const win = new BrowserWindow({ show: false, webPreferences: PAGE });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('render-process-gone', () => win === page && save());
  await win.loadURL(PAGE_URL + 'recorder.html');
  return win;
}
// Resolves once the file is saved.
function stop() {
  const phase = state.recording?.phase;
  if (phase === 'starting') return drop();
  if (phase !== 'on') return saving || Promise.resolve();
  set({ ...state.recording, phase: 'finishing' });
  const answered = new Promise(r => (pageEnded = r));
  if (alive(page)) page.webContents.send('stopRecording');
  return save(Promise.race([answered, wait(8000)])); // it sends its last pieces first
}
const toggle = () => (state.recording ? stop() : start());

/* ---- what the page sends ---- */
// The first piece says what kind of file it is. Pieces are written as they come, in order.
let writing = Promise.resolve();
function piece({ data, ending }) {
  writing = writing.then(() => write(data, ending)).catch(e => failed(e));
  return writing;
}
async function write(data, ending) {
  if (!state.recording) return;
  if (!file) {
    const part = fileName(folder(), ending) + '.part';
    file = { part, size: 0, handle: await fs.promises.open(part, 'w') };
  }
  const bytes = Buffer.from(data);
  await file.handle.write(bytes);
  file.size += bytes.length;
  if (Date.now() - checkedAt < 15000) return;
  checkedAt = Date.now();
  if ((await free(folder())) < LEAST) {
    note('The disk is almost full, so the recording was stopped and saved.');
    stop();
  }
}
// The page has sent everything: we asked it to stop, or the screen went away.
function ended() {
  if (state.recording?.phase === 'finishing') pageEnded?.();
  else save();
}
function failed(e) {
  note(`The recording stopped: ${e.message}.`);
  save();
}

/* ---- saving ---- */
function save(ready = Promise.resolve()) {
  saving ||= ready
    .then(() => writing)
    .then(finish)
    .finally(() => (saving = null));
  return saving;
}
async function finish() {
  if (alive(page)) page.destroy();
  page = null;
  const done = file;
  file = null;
  if (done) {
    set({ ...state.recording, phase: 'finishing' });
    await done.handle.close().catch(() => {});
    const saved = done.part.slice(0, -'.part'.length);
    await tidy(done, saved);
    state.lastRecording = saved;
    toast('Recording saved');
    note(`Saved "${path.basename(saved)}" in ${folder()}.`);
  }
  set(null);
}
// A recording written piece by piece has no length and cannot be searched well. FFmpeg copies it into a
// proper file, without changing the picture. When that is not possible the recording is kept as it is.
async function tidy({ part, size }, saved) {
  const proper = saved.replace(/(\.\w+)$/, '.tidy$1');
  try {
    if ((await free(path.dirname(saved))) < size * 1.1 + LEAST) throw new Error('not enough room for a copy');
    await film().copyVideo(part, proper);
    await fs.promises.rename(proper, saved);
    await fs.promises.unlink(part);
  } catch (e) {
    console.warn('recording kept as it was written:', e.message);
    await fs.promises.rm(proper, { force: true });
    await fs.promises.rename(part, saved);
  }
}
async function drop() {
  if (alive(page)) page.destroy();
  page = null;
  await file?.handle.close().catch(() => {});
  if (file) await fs.promises.rm(file.part, { force: true });
  file = null;
  set(null);
}

async function showFolder() {
  if (state.lastRecording && fs.existsSync(state.lastRecording))
    return shell.showItemInFolder(state.lastRecording);
  await fs.promises.mkdir(folder(), { recursive: true });
  shell.openPath(folder());
}

module.exports = {
  init: s => (settings = s),
  start,
  stop,
  toggle,
  piece,
  ended,
  folder,
  showFolder,
  QUALITY,
};
