'use strict';
// Everything that is remembered between runs, in one small file.
const fs = require('fs');
const { PRESETS, PLATFORMS, preset, platformOf } = require('./presets');

const DEFAULTS = {
  // What is being watched, see presets.js. chatFrom: 'picture' or 'live'.
  preset: PRESETS[0].id,
  chatFrom: 'picture',
  url: '', // the reaction or the stream
  chat: '', // the channel or page the live chat comes from
  // Who this setup is for. Without a reactor it is not one of the saved templates.
  reactor: '',
  platform: '',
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
    live: { x: 0.765, y: 0.04, w: 0.225, h: 0.62 }, // the live chat can have any shape
  },
  look: {
    face: { on: true, cut: true, opacity: 1, flip: false },
    chat: { on: true, cut: true, opacity: 0.95, backdrop: 0.35 },
    // size: of the writing, in pixels on a screen 1080 high. cut: only for a chat that is a web page.
    // delay: seconds the chat waits, because a stream is often behind it.
    live: { on: true, cut: true, opacity: 1, backdrop: 0.45, size: 20, moving: true, delay: 0 },
  },
  theme: 'dark',
  updates: true, // look for new versions by itself
  // The setup in use. Its boxes, layout and look are always the live crop, place and look above.
  setup: 'My setup',
  // Keeping Plex and the reactor's movie together. win: the Plex window to watch, '' finds it by name.
  sync: { auto: false, trim: 0, win: '' },
  // Recordings. folder: '' is the Videos folder.
  record: { quality: 'good', folder: '' },
  // Where the app window was: { x, y, width, height, max }
  window: null,
};
const PARTS = ['crop', 'place', 'look', 'preset', 'chatFrom', 'url', 'chat', 'reactor', 'platform'];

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
    this.setups = new Map(); // name -> its PARTS, one for each reactor on each platform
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
      if (!name || !parts || typeof parts !== 'object') continue;
      const setup = merge(pickParts(DEFAULTS), parts);
      if (!('reactor' in parts)) setup.reactor = name; // from before 1.3.0
      this.setups.set(name, setup);
      if (name === cleanName(saved.setup) && !('reactor' in saved)) this.cfg.reactor = name;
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
    if (!['picture', 'live'].includes(this.cfg.chatFrom)) this.cfg.chatFrom = DEFAULTS.chatFrom;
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
    if (this.setups.has(name)) return { error: `You already have ${name}.` };
    if (PRESETS.some(p => p.title === name)) return { error: 'That name is used by the app.' };
    return { name };
  }
  // "Juno on Vimeo", so the same reactor can have a template for each platform.
  who({ reactor, platform }) {
    reactor = cleanName(reactor);
    platform = PLATFORMS.includes(platform) ? platform : '';
    return { reactor, platform, name: reactor && platform ? `${reactor} on ${platform}` : reactor };
  }
  // A template: a copy of what is on the screen now, for one reactor on one platform.
  newSetup(given) {
    const { reactor, platform, name: wanted } = this.who(given);
    const { name, error } = this.checkName(wanted);
    if (error) return { error };
    this.keep();
    Object.assign(this.cfg, { setup: name, reactor, platform });
    this.save();
    this.keep();
    return {};
  }
  renameSetup(given) {
    const old = this.cfg.setup;
    const { reactor, platform, name: wanted } = this.who(given);
    if (wanted !== old) {
      const { name, error } = this.checkName(wanted);
      if (error) return { error };
      this.setups = new Map([...this.setups].map(([k, v]) => [k === old ? name : k, v]));
      this.cfg.setup = name;
    }
    Object.assign(this.cfg, { reactor, platform });
    this.keep();
    this.save();
    return {};
  }
  // Start without a template. Every preset keeps its own last layout, so it never changes a template.
  usePreset(id) {
    const { title, chat, id: known } = preset(id);
    if (known !== id) return false;
    this.keep();
    const fresh = { ...pickParts(DEFAULTS), preset: id, chatFrom: chat };
    const last = this.setups.get(title);
    Object.assign(this.cfg, clone(last && !last.reactor ? last : fresh), { setup: title });
    this.keep();
    this.save();
    return true;
  }
  // For the app window. The ones with a reactor are the templates.
  list() {
    this.keep();
    return [...this.setups].map(([name, s]) => ({
      name,
      reactor: s.reactor,
      platform: s.platform || platformOf(s.url),
      preset: s.preset,
      chatFrom: s.chatFrom,
      place: s.place,
    }));
  }
  // Never the one in use.
  dropSetup(name) {
    if (name !== this.cfg.setup) this.setups.delete(name);
    this.save();
  }
}

module.exports = { Settings, DEFAULTS };
