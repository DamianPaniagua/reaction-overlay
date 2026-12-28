'use strict';
// Looks for a newer version on GitHub, only when asked.
const { app, net } = require('electron');
const { homepage } = require('../package.json');
const { newer } = require('./version');

async function checkUpdate() {
  try {
    const url = homepage.replace('github.com', 'api.github.com/repos') + '/releases/latest';
    const r = await net.fetch(url, {
      headers: { accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) throw new Error(r.status);
    const { tag_name: tag } = await r.json();
    if (newer(tag, app.getVersion()))
      return { text: `Version ${tag.replace(/^v/, '')} is out.`, newer: true };
    return { text: 'You have the newest version.' };
  } catch {
    return { text: 'Could not reach GitHub. Try again later.' };
  }
}

module.exports = { checkUpdate };
