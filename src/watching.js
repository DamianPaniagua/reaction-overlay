'use strict';
// What is being watched: starting from a preset or a template, and going from one to another.
const { shell } = require('electron');
const { PLATFORMS, hasChat, preset, parseChat, platformOf, web } = require('./presets');
const { state, send, toast, push } = require('./state');
const boxes = require('./find-boxes');
const chat = require('./chat');
const player = require('./player');
const sync = require('./plex-sync');

let settings;
const now = () => preset(settings.cfg.preset);

// The pieces that are in use. Both pages draw themselves from this.
function parts() {
  const { reaction, plex } = now();
  const live = settings.cfg.chatFrom === 'live' || !reaction;
  return { reaction, plex, face: reaction, film: plex, chat: reaction && !live, live };
}

// Let go of the reaction, for something else.
function release() {
  if (state.source?.kind === 'player') player.close();
  state.source = null;
  state.play = null;
  state.nudged = 0;
  send(state.overlay, 'stop');
}
function follow() {
  if (!now().plex) sync.rest();
  else if (settings.cfg.sync.auto) sync.start();
  boxes.moved();
  push();
}

const BUSY = { error: 'Stop the recording first.' };
function begin(id) {
  if (state.recording) return BUSY;
  if (!settings.usePreset(id)) return { error: 'This preset does not exist.' };
  release();
  follow();
  return {};
}
// With the video somewhere on the screen and only the chat from this app.
function onScreen() {
  state.source = { kind: 'screen' };
  push();
  return {};
}
function setChat(text) {
  const value = String(text || '').trim();
  if (!value) return { error: 'Type a Twitch or Kick channel, or paste a link to the chat.' };
  const found = parseChat(value);
  if (!found) return { error: 'That is not a channel or a link to a chat.' };
  const same = value === settings.cfg.chat;
  settings.patch({ chat: value, chatFrom: 'live' });
  if (same) chat.retry();
  push();
  return {};
}
// Start the stream page: the link is optional, and the chat of a Vimeo event is known from it.
function watch({ url = '', chat: given = '' }) {
  const link = String(url).trim();
  if (link && !web(link)) return { error: 'That does not look like a web link.' };
  // The chat of a Vimeo event, a YouTube stream or a channel is known from its link.
  const from = String(given).trim() || (hasChat(link) ? link : '');
  const { error } = setChat(from);
  if (error) return { error };
  settings.patch({ url: link });
  return onScreen();
}
// A template brings its layout and its chat. What is playing now stays, when it still fits.
function useTemplate(name) {
  const before = now().reaction;
  const after = preset(settings.setups.get(name)?.preset).reaction;
  if (state.recording && before !== after) return BUSY;
  settings.useSetup(name);
  const { reaction } = now();
  if (state.source && before !== reaction) release();
  if (!reaction) state.source = { kind: 'screen' };
  follow();
  toast(settings.cfg.setup);
  return {};
}
// Which site it is on, for the name of a template.
function platform() {
  const { platform: known, url } = settings.cfg;
  const { source } = state;
  const inTitle =
    source?.kind === 'window' && PLATFORMS.find(p => source.name.toLowerCase().includes(p.toLowerCase()));
  return known || inTitle || platformOf(url) || now().platform;
}
const openVideo = () => {
  const link = web(settings.cfg.url);
  if (link) shell.openExternal(link.href);
};

module.exports = {
  init: s => (settings = s),
  now,
  parts,
  begin,
  watch,
  setChat,
  useTemplate,
  platform,
  openVideo,
};
