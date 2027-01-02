'use strict';
// The live chat: picks the right way to read it, adds the emotes, and hands the messages to the overlay.
const { net } = require('electron');
const { state, events, send, toast, push } = require('./state');
const { parseChat } = require('./presets');
const { TwitchChat } = require('./chat-twitch');
const { KickChat, findServer } = require('./chat-kick');
const { loadEmotes, withEmotes } = require('./emotes');
const page = require('./chat-page');

const KEPT = 60; // messages, also for when the overlay page loads again
const EVERY = 120; // milliseconds between two deliveries, so a busy chat does not redraw all the time
const MOST_WAITING = 5000; // messages, with a delay in a very busy chat
const AGAIN = 10 * 60 * 1000; // look for new emotes this often
const get = (url, options) => net.fetch(url, options);
const SITE = { twitch: 'Twitch', kick: 'Kick' };

let settings;
let current = null; // { key, kind, name, chat, words }
let waiting = []; // { came, message }, for the delay and the next delivery
let recent = []; // shown already
let delivery = null;
let delay = 0; // milliseconds

// What the setup asks for. Nothing is read before something is being watched.
function wanted() {
  const { chatFrom, chat } = settings.cfg;
  return state.source && chatFrom === 'live' ? parseChat(chat) : null;
}
function say(phase, text, more = {}) {
  state.chat = { ...state.chat, phase, text, ...more };
  push();
}

/* ---- to the pages: the overlay, and the small copy of the screen in the app window ---- */
function show(change) {
  send(state.overlay, 'chat', change);
  send(state.control, 'chat', change);
}
// A stream is often half a minute behind its chat, so the messages can wait for it.
function plan() {
  if (delivery || !waiting.length) return;
  delivery = setTimeout(deliver, Math.max(EVERY, waiting[0].came + delay - Date.now()));
}
function deliver() {
  delivery = null;
  const now = Date.now();
  const later = waiting.findIndex(w => w.came + delay > now);
  const due = waiting.splice(0, later < 0 ? waiting.length : later).slice(-KEPT);
  const ready = due.map(({ message: m }) =>
    m.parts ? { ...m, parts: withEmotes(m.parts, current.words) } : m,
  );
  if (ready.length) {
    recent = [...recent, ...ready].slice(-KEPT);
    show({ add: ready });
  }
  plan();
}
function add(message) {
  waiting.push({ came: Date.now(), message });
  if (waiting.length > MOST_WAITING) waiting.shift();
  plan();
}
function setDelay(seconds) {
  if (delay === seconds * 1000) return;
  delay = seconds * 1000;
  clearTimeout(delivery);
  delivery = null;
  plan();
}
// One message, everything of one person, or all of it.
function remove({ id, user }) {
  const name = user?.toLowerCase();
  const gone = m => (id ? m.id === id : name ? m.user.toLowerCase() === name : true);
  waiting = waiting.filter(w => !gone(w.message));
  recent = recent.filter(m => !gone(m));
  show({ all: recent });
}

/* ---- connecting ---- */
function stop() {
  current?.chat?.stop();
  clearInterval(current?.timer);
  clearTimeout(delivery);
  delivery = null;
  current = null;
  page.hide();
  remove({});
}
async function emotes(mine, channel) {
  const { words, count7tv, failed } = await loadEmotes(channel, get);
  if (current !== mine) return;
  // A service that is down for a moment does not take away the emotes that are already there.
  mine.words = failed.length ? new Map([...mine.words, ...words]) : words;
  const first = state.chat.emotes === undefined;
  say(state.chat.phase, state.chat.text, { emotes: mine.words.size, from7tv: count7tv, failed });
  if (first && state.chat.phase === 'on') toast(state.chat.text);
}
function follow() {
  setDelay(settings.cfg.look.live.delay);
  const chat = wanted();
  const key = JSON.stringify(chat);
  if (key === (current?.key || 'null')) return;
  if (current) stop();
  if (!chat) {
    if (state.chat.phase === 'off') return;
    state.chat = { phase: 'off', text: '' };
    return push();
  }
  const mine = (current = { key, words: new Map() });
  state.chat = { phase: 'connecting', text: '', kind: chat.kind, name: chat.name };
  if (chat.kind === 'page') return showPage(chat.url, chat.name);

  const site = SITE[chat.kind];
  const where = `${chat.name} on ${site}`;
  say('connecting', `Connecting to ${where}`);
  mine.chat =
    chat.kind === 'twitch'
      ? new TwitchChat(chat.name)
      : new KickChat(chat.name, { find: page.findKick, server: () => findServer(get) });
  const joined = () => say('on', `Live chat of ${where}`);
  mine.chat.on('joined', ({ id }) => {
    joined();
    if (mine.timer) return; // it came back after the connection dropped
    const look = () => emotes(mine, { kind: chat.kind, id });
    mine.timer = setInterval(look, AGAIN);
    look();
  });
  mine.chat.on('message', message => {
    if (state.chat.phase !== 'on') joined();
    add(message);
  });
  mine.chat.on('remove', remove);
  mine.chat.on('lost', () => {
    const again = ['on', 'lost'].includes(state.chat.phase);
    if (again) say('lost', 'The chat dropped out. Connecting again');
    else say('connecting', `No answer from ${site} yet. Trying again`);
  });
  mine.chat.on('missing', () => say('missing', `There is no ${site} channel called ${chat.name}`));
  // Kick changed something. Its own chat page still works, only without the 7TV emotes.
  mine.chat.on('broken', () => {
    mine.chat.stop();
    showPage(`https://kick.com/popout/${chat.name}/chat`, chat.name);
  });
  mine.chat.start();
}
function showPage(url, name) {
  say('connecting', `Opening the chat of ${name}`, { page: true });
  page.show(url, {
    loaded: () => say('on', `The chat page of ${name}`),
    failed: why => say('missing', `That chat page did not load (${why})`),
  });
}

function init(s) {
  settings = s;
  page.init(s);
  state.chat = { phase: 'off', text: '' };
  events.on('change', follow);
  events.on('overlay-loaded', () => show({ all: recent }));
}
// Try again now, for the button.
function retry() {
  stop();
  follow();
}

module.exports = { init, retry, signIn: page.signIn };
