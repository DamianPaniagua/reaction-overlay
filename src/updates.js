'use strict';
// Looks for a newer version on GitHub: shortly after the start, once a day, and when asked.
const { app, net } = require('electron');
const { homepage } = require('../package.json');
const { state, push } = require('./state');
const { newer } = require('./version');

const DAY = 24 * 60 * 60 * 1000;

async function newest() {
  const url = homepage.replace('github.com', 'api.github.com/repos') + '/releases/latest';
  const r = await net.fetch(url, {
    headers: { accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw new Error(`GitHub said ${r.status}`);
  const { tag_name: tag } = await r.json();
  return String(tag).replace(/^v/, '');
}

// What it finds is shown at the top of the app window.
async function look() {
  const version = await newest();
  state.newVersion = newer(version, app.getVersion()) ? version : null;
  push();
}
async function checkUpdate() {
  try {
    await look();
  } catch {
    return { text: 'Could not reach GitHub. Try again later.' };
  }
  const { newVersion } = state;
  return newVersion
    ? { text: `Version ${newVersion} is out.`, newer: true }
    : { text: 'You have the newest version.' };
}

// Quiet when it does not work. Does nothing while the user has it turned off.
function watchUpdates(settings) {
  const check = () => settings.cfg.updates && look().catch(() => {});
  setTimeout(check, 8000);
  setInterval(check, DAY);
}

module.exports = { checkUpdate, watchUpdates };
