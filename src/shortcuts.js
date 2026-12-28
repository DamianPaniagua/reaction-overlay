'use strict';
// Shortcuts that work everywhere, also while Plex or a game is full screen.
const { globalShortcut } = require('electron');
const { allowed } = require('./shortcut-rules');
const { state, push } = require('./state');

class Shortcuts {
  // actions: [{ id, key, run }] with the key each one starts with
  constructor(actions, settings) {
    this.actions = actions;
    this.settings = settings;
    for (const [id, key] of Object.entries(settings.keys))
      if (!actions.some(a => a.id === id) || !allowed(key)) delete settings.keys[id];
  }
  key(id) {
    return this.settings.keys[id] || this.actions.find(a => a.id === id).key;
  }
  list() {
    return this.actions.map(({ id }) => ({
      id,
      key: this.key(id),
      own: Boolean(this.settings.keys[id]),
      bad: state.badKeys.includes(id),
    }));
  }
  register() {
    globalShortcut.unregisterAll();
    const works = ({ id, run }) => {
      try {
        return globalShortcut.register(this.key(id), run);
      } catch {
        return false;
      }
    };
    state.badKeys = this.actions.filter(a => !works(a)).map(a => a.id);
  }
  // Without a key, the action goes back to the shortcut it started with.
  change({ id, key }) {
    if (!this.actions.some(a => a.id === id)) return {};
    if (!key) delete this.settings.keys[id];
    else if (!allowed(key))
      return {
        error: 'Hold at least two of Ctrl, Alt and Shift, then press a key. A function key works by itself.',
      };
    else if (this.actions.some(a => a.id !== id && this.key(a.id) === key))
      return { error: 'That one is already used for something else in this app.' };
    else this.settings.keys[id] = key;
    this.register();
    this.settings.save();
    push();
    return state.badKeys.includes(id) ? { error: 'Another app is using that shortcut.' } : {};
  }
}

module.exports = { Shortcuts };
