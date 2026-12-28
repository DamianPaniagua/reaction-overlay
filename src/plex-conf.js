'use strict';
// One line in Plex's own mpv.conf opens the control channel. The original file is kept beside it.
const fs = require('fs');
const path = require('path');

const NAME = 'reaction-overlay-plex';
const LINE = `input-ipc-server=${NAME}`;
const BACKUP = '.before-reaction-overlay';
const FRESH = 2000; // how long an answer from the disk is good for, in ms

function files() {
  const base = process.env.LOCALAPPDATA;
  if (!base) return [];
  return ['Plex', 'Plex HTPC']
    .map(d => path.join(base, d))
    .filter(d => fs.existsSync(d))
    .map(d => path.join(d, 'mpv.conf'));
}
function read(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}
// The channel a config file opens, ours or one the user already had.
function channelIn(text) {
  const m = text.match(/^[ \t]*input-ipc-server[ \t]*=[ \t]*"?([^"\r\n#]+?)"?[ \t]*(?:#.*)?$/m);
  return m && m[1];
}

// Asked for on every change in the app, so the answer is kept for a moment.
let known = null;
let knownAt = 0;
function look() {
  if (known && Date.now() - knownAt < FRESH) return known;
  const channels = files().map(f => channelIn(read(f)));
  known = { found: channels.length > 0, channels };
  knownAt = Date.now();
  return known;
}

const setup = () => {
  const { found, channels } = look();
  return { found, on: found && channels.every(Boolean) };
};
const channels = () => [...new Set([...look().channels.filter(Boolean), NAME])];

function enable() {
  const all = files();
  if (!all.length)
    return {
      error: 'The Plex app was not found on this PC. Precise control needs Plex for Windows or Plex HTPC.',
    };
  for (const file of all) {
    const old = read(file);
    if (channelIn(old)) continue;
    if (fs.existsSync(file)) fs.copyFileSync(file, file + BACKUP);
    // Options after a [profile] header belong to that profile, so ours goes first.
    fs.writeFileSync(file, `${LINE}\r\n${old}`);
  }
  known = null;
  return { ok: true };
}

function disable() {
  let theirs = false;
  for (const file of files()) {
    const old = read(file);
    const left = old
      .split(/\r?\n/)
      .filter(l => l.trim() !== LINE)
      .join('\r\n');
    if (channelIn(left)) theirs = true;
    if (!old.includes(LINE)) continue;
    if (left.trim()) fs.writeFileSync(file, left);
    else fs.unlinkSync(file);
  }
  known = null;
  if (theirs) return { error: 'Plex has a control line that this app did not add, so it was left alone.' };
  return { ok: true };
}

// The app is being removed: take the line out and leave no copies behind.
function cleanUp() {
  try {
    disable();
    for (const file of files()) fs.rmSync(file + BACKUP, { force: true });
  } catch (e) {
    console.error('Plex settings not cleaned up:', e.message);
  }
}

module.exports = { setup, channels, enable, disable, cleanUp, channelIn };
