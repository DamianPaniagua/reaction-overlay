// Choosing what to watch: the first page, and a sheet later on. Its steps are 'home' (templates and presets),
// 'reaction' (where the reaction plays) and 'screen' (only a chat on top of the screen).
import { $, $$, app, sayError, text } from './page.js';
import { menuAt, item } from './menu.js';
import { askDelete } from './setups.js';
import { sketch } from './sketch.js';

const make = (tag, props = {}) => Object.assign(document.createElement(tag), props);
const list = $('#wins');
let step = 'home'; // null when it is closed
let redraw = () => {};

function go(to) {
  step = to;
  redraw();
  if (to === 'reaction') {
    $('#url').value = app.state.cfg.url;
    $('#rchat').value = app.state.cfg.chat;
    text($('#rchaterr'), '');
    refresh().catch(() => message('The open windows could not be listed.'));
  }
  if (to === 'screen') fillScreen();
  $('#pick').scrollTop = 0;
}
export const home = () => go('home');
const close = () => app.state.source && go(null);

/* ---- templates and presets ---- */
function card({ title, note, drawing, run }) {
  const button = make('button', { className: 'card', onclick: run });
  const words = make('span');
  words.append(make('b', { textContent: title }), make('small', { textContent: note }));
  button.append(sketch(drawing), words);
  return button;
}
async function usePreset({ id, reaction }) {
  const result = await ro.call('begin', id);
  if (result.error) sayError(result);
  else {
    redraw(await ro.call('state'));
    go(reaction ? 'reaction' : 'screen');
  }
}
async function useTemplate({ name, preset }) {
  const result = await ro.call('setup', { c: 'use', name });
  if (result.error) return sayError(result);
  redraw(await ro.call('state'));
  const { reaction } = app.state.presets.find(p => p.id === preset);
  go(reaction && !app.state.source ? 'reaction' : null);
}
function describe({ platform, preset, chatFrom }) {
  const { plex, reaction } = app.state.presets.find(p => p.id === preset);
  const with_ = [plex && 'Plex', chatFrom === 'live' && 'live chat'].filter(Boolean).join(' and ');
  const where = platform || (reaction ? 'Reactor' : 'Live chat');
  return with_ && where !== 'Live chat' ? `${where}, with ${with_}` : where;
}
const parts = (reaction, live) => ({ face: reaction, chat: live ? 'live' : 'chat' });
let drawn = '';
function drawHome({ setups, presets, places }) {
  const now = JSON.stringify(setups);
  if (now === drawn) return;
  drawn = now;
  const templates = setups.filter(s => s.reactor);
  $('#mine').hidden = !templates.length;
  $('#templates').replaceChildren(
    ...templates.map(t => {
      const { reaction } = presets.find(p => p.id === t.preset);
      const el = card({
        title: t.reactor,
        note: describe(t),
        drawing: { ...parts(reaction, t.chatFrom === 'live'), place: t.place },
        run: () => useTemplate(t),
      });
      el.title = t.name;
      el.oncontextmenu = e => {
        e.preventDefault();
        menuAt(e.clientX, e.clientY, m => {
          item(m, 'Use this template', () => useTemplate(t));
          item(m, 'Delete it', () => askDelete(t.name), { className: 'danger' });
        });
      };
      return el;
    }),
  );
  $('#presets').replaceChildren(
    ...presets.map(p =>
      card({
        title: p.title,
        note: p.text,
        drawing: { ...parts(p.reaction, p.chat === 'live'), place: places },
        run: () => usePreset(p),
      }),
    ),
  );
}

/* ---- where the reaction plays ---- */
function message(t) {
  list.replaceChildren(make('p', { textContent: t }));
}
function tile({ id, name, thumb }) {
  const button = make('button', { title: name });
  const picture = thumb
    ? Object.assign(new Image(), { src: thumb, alt: '' })
    : make('div', { className: 'noimg' });
  button.append(picture, make('span', { textContent: name }));
  button.setAttribute('role', 'listitem');
  button.onclick = async () => {
    if (!(await chatIsFine())) return;
    await ro.call('useWindow', { id, name });
    go(null);
  };
  return button;
}
async function refresh() {
  if (!list.children.length) message('Looking for open windows');
  const windows = await ro.call('windows', { thumbs: true });
  if (windows.length) list.replaceChildren(...windows.map(tile));
  else message('No windows found. Open the reaction in your browser, then press Refresh.');
}
// The live chat is optional here, but when there is something it has to be a chat.
async function chatIsFine() {
  const { cfg } = app.state;
  const value = $('#rchat').value.trim();
  const result =
    cfg.chatFrom === 'live' && value && value !== cfg.chat ? await ro.call('setChat', value) : {};
  text($('#rchaterr'), result.error || '');
  if (result.error) $('#rchat').focus();
  return !result.error;
}
$('#refresh').onclick = refresh;
$('#linkform').onsubmit = async e => {
  e.preventDefault();
  if (!(await chatIsFine())) return;
  const result = await ro
    .call('open', $('#url').value)
    .catch(() => ({ error: 'That link could not be opened.' }));
  if (result?.error) sayError(result);
  else go(null);
};

/* ---- only a chat on top ---- */
const nameStart = () => text($('#start'), $('#surl').value.trim() ? 'Start and open the stream' : 'Start');
function fillScreen() {
  $('#schat').value = app.state.cfg.chat;
  $('#surl').value = app.state.cfg.url;
  text($('#screenerr'), '');
  nameStart();
  $('#schat').focus();
}
$('#surl').oninput = nameStart;
$('#screenform').onsubmit = async e => {
  e.preventDefault();
  const url = $('#surl').value.trim();
  const result = await ro.call('watch', { url, chat: $('#schat').value });
  text($('#screenerr'), result.error || '');
  if (result.error) return;
  if (url) ro.call('openVideo');
  go(null);
};

/* ---- the sheet around it ---- */
$('#back').onclick = home;
$('#cancel').onclick = close;
$('#change').onclick = () => go(app.state.parts.reaction ? 'reaction' : 'screen');
$('#pick').onclick = e => {
  if (e.target === $('#pick')) close();
};
addEventListener('keydown', e => {
  if (e.key === 'Escape' && step && !document.querySelector('dialog[open]')) close();
});

const over = plex => (plex ? 'your movie in Plex' : 'whatever is on your screen');
const TITLES = {
  home: () => ['What are you watching?', 'Pick one of your reactors, or start something new.'],
  reaction: ({ plex, chat }) => [
    'Where is the reaction playing?',
    `Pick the window it is in. The app lifts the reactor ${chat ? 'and the chat ' : ''}out of it and puts ${chat ? 'them' : 'it'} over ${over(plex)}.`,
  ],
  screen: () => [
    'Which chat do you want on your screen?',
    'Watch the video full screen, in your browser or any other app. The chat goes on top of it, also with only one monitor.',
  ],
};
let had = false;
export function drawPick(state) {
  const { source, cfg, setups } = state;
  // The reaction's window was closed.
  if (had && !source && !step) {
    had = false;
    return go(state.parts.reaction ? 'reaction' : 'home');
  }
  had = Boolean(source);
  document.body.classList.toggle('start', !source);
  $('#pick').hidden = !step;
  if (!step) return;
  $('#back').hidden = step === 'home';
  for (const el of $$('[data-step]')) el.hidden = el.dataset.step !== step;
  const [title, lead] = TITLES[step](state.parts);
  text($('#pickh'), title);
  text(
    $('#pickp'),
    step === 'home' && !setups.some(s => s.reactor)
      ? 'Pick what fits. You can change everything later.'
      : lead,
  );
  if (step === 'home') drawHome(state);
  $('#plexcard').hidden = !state.parts.plex;
  $('#rchatbox').hidden = cfg.chatFrom !== 'live';
}
export const setupPick = draw => (redraw = draw);
