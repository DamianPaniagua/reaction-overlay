'use strict';
// Records the screen Plex plays on, with the reactor and the chat where they were put, and the PC's sound.
// A hidden page does the recording, so the overlay stays smooth and a problem in one cannot stop the other.
const { app, powerMonitor, powerSaveBlocker, BrowserWindow, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const { state, alive, send, toast, note, push } = require('./state');
const { PAGE, PAGE_URL } = require('./windows');
const capture = require('./capture');
const { film } = require('./plex-sync');

const GB = 1024 ** 3;
const PART = '.part'; // a recording that is not finished
const LEAST = 0.5 * GB; // stop before the disk is full
const SILENT = 15000; // milliseconds without any sound before we say so
const A_FILE = /\.(mp4|webm)$/;
const QUALITY = {
  small: { height: 720, fps: 30, rate: 4e6 },
  good: { height: 1080, fps: 30, rate: 8e6 },
  best: { height: 2160, fps: 60, rate: 20e6 },
};

let settings;
let page = null;
let file = null; // { part, handle, size }
let taking = false; // pieces that come after a recording ended do not belong to the next one
let saving = null; // resolves once the file is saved
let pageEnded = null; // tells `stop` that the page has sent everything
let checkedAt = 0;
let heardAt = 0; // when there was sound last
let awake = null; // keeps the PC from going to sleep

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
    if (!fs.existsSync(full) && !fs.existsSync(full + PART)) return full;
  }
}
function set(recording) {
  state.recording = recording;
  const busy = recording && recording.phase !== 'finishing';
  if (busy && awake === null) awake = powerSaveBlocker.start('prevent-display-sleep');
  else if (!busy && awake !== null) {
    powerSaveBlocker.stop(awake);
    awake = null;
  }
  push();
}
const change = more => set({ ...state.recording, ...more });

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
    taking = true;
    const { height, fps, rate } = QUALITY[settings.cfg.record.quality] || QUALITY.good;
    const answer = await capture.askFor('screen', `record(${JSON.stringify({ height, fps, rate })})`, page);
    if (stopped()) return;
    if (!answer || answer.error) throw new Error(answer?.error || 'the screen could not be captured');
    heardAt = Date.now();
    // before: milliseconds recorded before the last pause
    set({ phase: 'on', since: answer.since, before: 0, paused: false, silent: false });
    if (!answer.sound) note('Recording without sound for now, because Windows did not offer it.');
  } catch (e) {
    if (stopped()) return;
    await drop();
    note(`Could not record: ${e.message}.`);
    toast('Could not record');
  }
}
async function openPage() {
  const win = new BrowserWindow({
    show: false,
    webPreferences: { ...PAGE, autoplayPolicy: 'no-user-gesture-required' },
  });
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
  change({ phase: 'finishing', part: 0 });
  const answered = new Promise(r => (pageEnded = r));
  if (alive(page)) page.webContents.send('stopRecording');
  return save(Promise.race([answered, wait(8000)])); // it sends its last pieces first
}
const toggle = () => (state.recording ? stop() : start());

// The message goes away before the recording goes on, so it is not in it.
let resuming = null;
function pause() {
  const { phase, paused, since, before } = state.recording || {};
  if (phase !== 'on') return toast('Nothing is being recorded');
  clearTimeout(resuming);
  if (!paused) {
    page.webContents.send('pauseRecording', true);
    change({ paused: true, before: before + Date.now() - since });
    return toast('Recording paused');
  }
  toast('Recording goes on');
  resuming = setTimeout(() => {
    if (state.recording?.phase !== 'on' || !state.recording.paused) return;
    page.webContents.send('pauseRecording', false);
    heardAt = Date.now();
    change({ paused: false, since: Date.now() });
  }, 2000);
}

/* ---- the sound ---- */
// The page tells how loud it is, a few times a second.
function level(loud) {
  const now = state.recording;
  if (now?.phase !== 'on') return;
  send(state.control, 'recordLevel', loud);
  if (loud > 0.0005 || now.paused) heardAt = Date.now();
  const silent = Date.now() - heardAt > SILENT;
  if (silent === now.silent) return;
  change({ silent });
  if (silent) note('The recording hears no sound. Check that the movie plays and is not muted in Windows.');
}
// The sound goes to other speakers now.
const moreSound = () => capture.askFor('screen', 'newSound()', page);

/* ---- what the page sends ---- */
// The first piece says what kind of file it is. Pieces are written as they come, in order.
let writing = Promise.resolve();
function piece({ data, ending }) {
  writing = writing.then(() => write(data, ending)).catch(e => failed(e));
  return writing;
}
async function write(data, ending) {
  if (!taking) return;
  if (!file) {
    const part = fileName(folder(), ending) + PART;
    file = { part, size: 0, handle: await fs.promises.open(part, 'w') };
  }
  const bytes = Buffer.from(data);
  await file.handle.write(bytes);
  file.size += bytes.length;
  if (Date.now() - checkedAt < 15000) return;
  checkedAt = Date.now();
  if ((await free(path.dirname(file.part))) < LEAST) {
    note('The disk is almost full, so the recording was stopped and saved.');
    stop();
  }
}
// The page has sent everything: we asked it to stop, or the screen went away.
function ended({ problem } = {}) {
  if (problem) note(`The recording stopped because of a problem: ${problem}.`);
  if (state.recording?.phase === 'finishing') pageEnded?.();
  else save();
}
function failed(e) {
  if (!taking) return;
  taking = false;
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
  taking = false;
  const done = file;
  file = null;
  try {
    if (!done) return;
    change({ phase: 'finishing', part: 0 });
    await done.handle.close().catch(() => {});
    const saved = await tidy(done);
    state.lastRecording = saved;
    toast('Recording saved');
    note(`Saved "${path.basename(saved)}" in ${path.dirname(saved)}.`);
  } catch (e) {
    note(`The recording could not be saved: ${e.message}.`);
  } finally {
    set(null);
  }
}
// A recording written piece by piece has no length and cannot be searched well. FFmpeg copies it into a
// proper file, without changing the picture. When that is not possible the recording is kept as it is.
async function tidy({ part, size }) {
  const saved = part.slice(0, -PART.length);
  const proper = saved.replace(/(\.\w+)$/, '.tidy$1');
  try {
    if ((await free(path.dirname(saved))) < size * 1.1 + LEAST) throw new Error('not enough room for a copy');
    const look = setInterval(async () => {
      const copied = await fs.promises.stat(proper).catch(() => null);
      if (copied && state.recording) change({ part: Math.min(0.99, copied.size / size) });
    }, 700);
    await film()
      .copyVideo(part, proper)
      .finally(() => clearInterval(look));
    await fs.promises.rename(proper, saved);
    await fs.promises.unlink(part);
  } catch (e) {
    console.warn('recording kept as it was written:', e.message);
    await fs.promises.rm(proper, { force: true });
    await fs.promises.rename(part, saved);
  }
  return saved;
}
// The app or the PC stopped in the middle of a recording. What was written until then still plays.
async function recover() {
  if (state.recording) return;
  const dir = folder();
  for (const name of await fs.promises.readdir(dir).catch(() => [])) {
    if (!/\.(mp4|webm)\.part$/.test(name)) continue;
    const part = path.join(dir, name);
    try {
      const { size } = await fs.promises.stat(part);
      if (!size) await fs.promises.unlink(part);
      else note(`Saved a recording that was cut off: "${path.basename(await tidy({ part, size }))}".`);
    } catch (e) {
      console.warn('recording not recovered:', e.message);
    }
  }
}
async function drop() {
  taking = false;
  if (alive(page)) page.destroy();
  page = null;
  await file?.handle.close().catch(() => {});
  if (file) await fs.promises.rm(file.part, { force: true });
  file = null;
  set(null);
}

/* ---- the recordings that are there ---- */
async function list() {
  const dir = folder();
  const names = await fs.promises.readdir(dir).catch(() => []);
  const all = await Promise.all(
    names
      .filter(n => A_FILE.test(n) && !/\.tidy\.\w+$/.test(n))
      .map(async name => {
        const info = await fs.promises.stat(path.join(dir, name)).catch(() => null);
        return info && { name, size: info.size, at: info.mtimeMs };
      }),
  );
  return all.filter(Boolean).sort((a, b) => b.at - a.at);
}
async function act({ c, name }) {
  // Only a name from the list, never a path to something else.
  if (!(await list()).some(r => r.name === name)) return { error: 'That recording is not there any more.' };
  const full = path.join(folder(), name);
  if (c === 'play') {
    const problem = await shell.openPath(full);
    if (problem) return { error: 'It did not open: ' + problem };
  } else if (c === 'show') shell.showItemInFolder(full);
  else if (c === 'delete') {
    try {
      await shell.trashItem(full);
    } catch {
      return { error: 'It could not be deleted. Close it if it is playing.' };
    }
  }
  return {};
}
async function showFolder() {
  if (state.lastRecording && fs.existsSync(state.lastRecording))
    return shell.showItemInFolder(state.lastRecording);
  await fs.promises.mkdir(folder(), { recursive: true });
  shell.openPath(folder());
}

function init(s) {
  settings = s;
  // What was recorded so far is kept, and nothing is captured from a PC that sleeps.
  powerMonitor.on('suspend', () => {
    if (state.recording) stop();
  });
}

module.exports = {
  init,
  recover,
  start,
  stop,
  toggle,
  pause,
  level,
  moreSound,
  list,
  act,
  piece,
  ended,
  folder,
  showFolder,
  QUALITY,
};
