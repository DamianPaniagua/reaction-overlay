'use strict';
// Everything that is remembered between runs, in one small file.
const fs = require('fs');

const DEFAULTS = {
  url: '',
  displayId: null,
  // Crop boxes, as fractions of the video picture.
  crop: {
    face: { x: 0.125, y: 0.225, w: 0.39, h: 0.775 },
    chat: { x: 0.662, y: 0, w: 0.338, h: 0.514 },
    film: { x: 0.5165, y: 0.516, w: 0.449, h: 0.448 },
  },
  // Where each piece sits on the screen, as fractions of the screen.
  place: {
    face: { x: 0.012, y: 0.605, w: 0.21 },
    chat: { x: 0.765, y: 0.03, w: 0.225 },
  },
  look: {
    face: { on: true, cut: true, opacity: 1, flip: false },
    chat: { on: true, cut: true, opacity: 0.95, backdrop: 0.35 },
  },
  theme: 'dark',
  updates: true, // look for new versions by itself
  // The setup in use. Its boxes, layout and look are always the live crop, place and look above.
  setup: 'My setup',
  // Keeping Plex and the reactor's movie together. win: the Plex window to watch, '' finds it by name.
  sync: { auto: false, every: 60, trim: 0, win: '' },
  // Recordings. folder: '' is the Videos folder.
  record: { quality: 'good', folder: '' },
  // Where the app window was: { x, y, width, height, max }
  window: null,
};
const PARTS = ['crop', 'place', 'look'];

const clone = o => JSON.parse(JSON.stringify(o));
const pickParts = o => clone(Object.fromEntries(PARTS.map(k => [k, o[k]])));
const cleanName = n =>
  String(n || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);

// Copy known settings of the right type from `extra` into `base`. Anything else is ignored.
function merge(base, extra) {
  for (const k of Object.keys(base)) {
    if (!extra || !Object.hasOwn(extra, k)) continue;
    const have = base[k];
    const given = extra[k];
    if (have && typeof have === 'object') {
      if (given && typeof given === 'object') merge(have, given);
    } else if (have === null || typeof have === typeof given) base[k] = given;
  }
  return base;
}

class Settings {
  constructor(file) {
    this.file = file;
    this.cfg = clone(DEFAULTS);
    this.setups = new Map(); // name -> { crop, place, look }, one for each streamer
    this.keys = {}; // action -> shortcut the user picked
    this.timer = null;
  }

  // Returns false when the file was damaged. A copy of it is kept.
  load() {
    let saved = {};
    let fine = true;
    try {
      saved = JSON.parse(fs.readFileSync(this.file, 'utf8')) || {};
    } catch (e) {
      if (e.code !== 'ENOENT') {
        fine = false;
        try {
          fs.copyFileSync(this.file, this.file + '.damaged');
        } catch {
          /* nothing to keep */
        }
      }
    }
    merge(this.cfg, saved);
    for (const [raw, parts] of Object.entries(saved.setups || {})) {
      const name = cleanName(raw);
      if (name && parts && typeof parts === 'object')
        this.setups.set(name, merge(pickParts(DEFAULTS), parts));
    }
    this.keys = { ...saved.keys };
    this.cfg.setup = cleanName(this.cfg.setup) || DEFAULTS.setup;
    this.keep();
    return fine;
  }

  // Written to a second file first, so a crash or power cut cannot leave half a file behind.
  saveNow() {
    clearTimeout(this.timer);
    this.keep();
    const all = { ...this.cfg, setups: Object.fromEntries(this.setups), keys: this.keys };
    try {
      fs.writeFileSync(this.file + '.new', JSON.stringify(all, null, 2));
      fs.renameSync(this.file + '.new', this.file);
    } catch (e) {
      console.error('settings not saved', e.message);
    }
  }
  save() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.saveNow(), 400);
  }

  patch(p) {
    merge(this.cfg, p);
    if (!['dark', 'light'].includes(this.cfg.theme)) this.cfg.theme = DEFAULTS.theme;
    this.save();
  }
  // The whole part, or one piece of it.
  reset(part, id) {
    if (id && Object.hasOwn(DEFAULTS[part], id)) this.cfg[part][id] = clone(DEFAULTS[part][id]);
    else this.cfg[part] = clone(DEFAULTS[part]);
    this.save();
  }

  /* ---- setups ---- */
  keep() {
    this.setups.set(this.cfg.setup, pickParts(this.cfg));
  }
  useSetup(name) {
    if (!this.setups.has(name) || name === this.cfg.setup) return false;
    this.keep();
    Object.assign(this.cfg, clone(this.setups.get(name)), { setup: name });
    this.save();
    return true;
  }
  checkName(raw) {
    const name = cleanName(raw);
    if (!name) return { error: 'Give it a name first.' };
    if (this.setups.has(name)) return { error: 'You already have a setup with that name.' };
    return { name };
  }
  newSetup(raw) {
    const { name, error } = this.checkName(raw);
    if (error) return { error };
    this.keep();
    this.cfg.setup = name;
    this.save();
    this.keep();
    return {};
  }
  renameSetup(raw) {
    const old = this.cfg.setup;
    if (cleanName(raw) === old) return {};
    const { name, error } = this.checkName(raw);
    if (error) return { error };
    this.setups = new Map([...this.setups].map(([k, v]) => [k === old ? name : k, v]));
    this.cfg.setup = name;
    this.save();
    return {};
  }
  dropSetup() {
    const names = [...this.setups.keys()];
    if (names.length < 2) return {};
    const gone = this.cfg.setup;
    const at = names.indexOf(gone);
    this.useSetup(names[at ? at - 1 : 1]);
    this.setups.delete(gone);
    return {};
  }
}

module.exports = { Settings, DEFAULTS };
