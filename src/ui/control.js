// The app window. Draws everything from the state the main program sends.
import { $, $$, app, clock, icon, say, set, setLook, setSlider, showSlider, text } from './page.js';
import * as pictures from './pictures.js';
import { drawPick, setupPick } from './pick.js';
import { drawPlayback } from './playback.js';
import { drawSettings } from './settings-page.js';
import { drawSync } from './sync-panel.js';
import { ask } from './ask.js';
import { drawSetups } from './setups.js';

/* ---- how the pieces look ---- */
// control -> [piece, setting]
const LOOK = {
  fon: ['face', 'on'],
  fcut: ['face', 'cut'],
  fflip: ['face', 'flip'],
  fop: ['face', 'opacity'],
  con: ['chat', 'on'],
  ccut: ['chat', 'cut'],
  cback: ['chat', 'backdrop'],
  cop: ['chat', 'opacity'],
  lon: ['live', 'on'],
  lcut: ['live', 'cut'],
  lmove: ['live', 'moving'],
  lsize: ['live', 'size'],
  ldelay: ['live', 'delay'],
  lback: ['live', 'backdrop'],
  lop: ['live', 'opacity'],
};
for (const [id, [piece, setting]] of Object.entries(LOOK))
  $('#' + id).oninput = ({ target }) => {
    const slider = target.type === 'range';
    if (slider) showSlider(target);
    setLook(piece, { [setting]: slider ? +target.value : target.checked });
  };
// The one chat that is in use: the one from the picture, or the live one.
const eye = b => (b.dataset.eye === 'chat' ? pictures.chatId() : b.dataset.eye);
for (const b of $$('[data-eye]')) b.onclick = () => setLook(eye(b), { on: !app.state.cfg.look[eye(b)].on });
$('#vis').onclick = () => ro.call('hide', !app.state.hidden);
$('#record').onclick = () => ro.call('record');
$('#recpause').onclick = () => ro.call('recordPause');
$('#openvideo').onclick = () => ro.call('openVideo');
$('#edit').onclick = () => ro.call('edit', !app.state.editing);

function drawLook({ cfg: { look } }) {
  for (const [id, [piece, setting]] of Object.entries(LOOK)) {
    const el = $('#' + id);
    const value = look[piece][setting];
    if (el.type === 'checkbox') el.checked = value;
    else setSlider(el, value, id !== 'cback' || look.chat.cut);
  }
  for (const b of $$('[data-eye]')) {
    const { on } = look[eye(b)];
    icon(b, on ? 'eye' : 'eyeoff');
    b.title = b.ariaLabel = `${on ? 'Hide' : 'Show'} the ${b.dataset.eye === 'face' ? 'reactor' : 'chat'}`;
  }
}

const ENGINE = {
  starting: ['Getting the cutout ready', 'Getting the cutout ready'],
  gpu: ['', 'Cutting out on your graphics card'],
  cpu: [
    'Your graphics card is not being used, so this may stutter. Turning the cutout off helps.',
    'Cutting out without your graphics card',
  ],
};
const NO_ENGINE = ['The cutout could not start on this PC, so the whole box is shown.', 'Cutout off'];
function drawStatus({ engine, hidden, editing }) {
  const [long, short] = ENGINE[engine] || NO_ENGINE;
  text($('#eng'), long);
  text($('#f-eng'), short);
  text($('#vis'), hidden ? 'Show overlay' : 'Hide overlay');
  text($('#edit'), editing ? 'Done moving' : 'Move on real screen');
  $('#hiddenmsg').hidden = !hidden;
  $('#screen').classList.toggle('off', hidden);
}

/* ---- the live chat ---- */
const PHASE = { on: 'ok', connecting: 'info', lost: 'warn', missing: 'warn' };
function askChat() {
  const { cfg, parts } = app.state;
  ask({
    title: 'Live chat',
    note: 'Type a Twitch channel, or paste a link to Twitch, Kick, Vimeo, YouTube or any other chat.',
    ok: 'Show this chat',
    field: { label: 'Channel or link', value: cfg.chat, placeholder: 'juno, or https://kick.com/juno' },
    more: parts.reaction &&
      parts.live && {
        text: 'Use the chat in the picture',
        run: () => set({ chatFrom: 'picture' }),
      },
    run: value => ro.call('setChat', value),
  });
}
$('#golive').onclick = $('#lchange').onclick = askChat;
$('#lsign').onclick = () => ro.call('chatSignIn');
function about({ phase, emotes, from7tv, failed = [], page }) {
  if (page) return 'Shown as its own page, without 7TV emotes.';
  if (phase === 'missing') return 'Check the name, or paste a link to the chat.';
  if (emotes === undefined) return '';
  const down = failed.length ? ` ${failed.join(' and ')} did not answer, it tries again later.` : '';
  return `${emotes} extra emotes, ${from7tv} of them from 7TV.${down}`;
}
function drawChat({ chat, cfg, parts }) {
  const state = $('#lstate');
  text(state, chat.text || (cfg.chat ? 'Starts with the reaction' : 'No chat picked yet'));
  state.className = 'badge ' + (PHASE[chat.phase] || '');
  state.title = state.textContent;
  text($('#lmore'), about(chat));
  text($('#lchange'), cfg.chat ? 'Change' : 'Pick a chat');
  for (const el of $$('[data-chat]')) el.hidden = (el.dataset.chat === 'page') !== Boolean(chat.page);
  text($('#chatsmall'), !parts.live ? 'From the reaction' : chat.name ? 'Live, ' + chat.name : 'Live');
  text($('#livewait'), chat.text || 'The chat appears here');
}

/* ---- recording ---- */
function drawRecording() {
  const { recording, source } = app.state;
  const { phase, since, before = 0, paused, silent, part } = recording || {};
  const button = $('#record');
  const passed = () => clock((before + (paused ? 0 : Date.now() - since)) / 1000);
  const words = {
    starting: 'Starting',
    on: () => `Stop  ${passed()}`,
    finishing: part ? `Saving  ${Math.round(part * 100)}%` : 'Saving',
  };
  const now = words[phase] || 'Record';
  text(button, typeof now === 'function' ? now() : now);
  button.disabled = (!source && !recording) || phase === 'finishing'; // it can always be stopped
  button.title = silent ? 'No sound is coming in' : '';
  const on = phase === 'on';
  $('#recrow').classList.toggle('on', on);
  $('#recrow').classList.toggle('silent', on && Boolean(silent));
  $('#recpause').hidden = !on;
  $('#recpause').title = $('#recpause').ariaLabel = paused ? 'Go on recording' : 'Pause recording';
  icon($('#recpause'), paused ? 'rec' : 'pause');
}
setInterval(() => app.state?.recording && drawRecording(), 1000);
// From -50 dB to 0, like the meters in other programs.
ro.on('recordLevel', loud => {
  const part = loud > 0 ? Math.max(0, 1 + (20 * Math.log10(loud)) / 50) : 0;
  $('#level').style.setProperty('--loud', Math.min(1, part));
});

/* ---- finding the boxes ---- */
$('#find').onclick = () => ro.call('findBoxes', !app.state.boxes.looking);
$('#undo').onclick = () => ro.call('undoBoxes');
function drawFinding({ boxes: { looking, patient, text: found, undo } }) {
  const busy = patient
    ? 'Finding the boxes once the movie plays'
    : 'Finding the boxes. Keep the movie playing';
  text($('#findtext'), looking ? busy : found || 'Drag the boxes to fit');
  text($('#find'), looking ? 'Stop' : 'Find the boxes');
  $('#undo').hidden = !undo;
}

/* ---- where the reaction comes from ---- */
let drawnSource = '';
function drawSource({ source, displays }) {
  const key = source ? source.kind + (source.id || '') : '';
  if (key !== drawnSource) {
    drawnSource = key;
    pictures.clearPicture();
    if (source) pictures.showAgain();
  }
  if (!source) return;
  const { cfg, chat } = app.state;
  const name = { window: source.name, player: 'Link opened in this app', screen: chat.text }[source.kind];
  text($('#change'), source.kind === 'screen' ? 'Change stream or chat' : 'Change reaction');
  $('#openvideo').hidden = source.kind !== 'screen' || !cfg.url;
  text($('#srcname'), name);
  $('#srcname').title = name;
  const [inApp, one] = [source.kind === 'player', displays.length === 1];
  text(
    $('#winhint'),
    inApp
      ? 'Keep its window open. Plex may cover it.'
      : one
        ? 'Do not cover that window, or it stops. Only one monitor?'
        : 'Keep that window open and not covered, on your other monitor for example.',
  );
  $('#winhow').hidden = inApp || !one;
}

/* ---- draw ---- */
// Only what this way of watching needs.
let drawnParts = '';
function drawParts({ parts }) {
  const now = JSON.stringify(parts);
  if (now === drawnParts) return;
  drawnParts = now;
  for (const [id, on] of Object.entries(parts)) document.body.classList.toggle('no-' + id, !on);
  text($('#screenname'), parts.plex ? 'Plex plays here' : 'Your video plays here');
  pictures.show('side');
  pictures.select(parts.reaction ? 'face' : pictures.chatId());
}
function draw(state) {
  if (pictures.dragging()) {
    state.cfg.crop = app.state.cfg.crop;
    state.cfg.place = app.state.cfg.place;
  }
  app.state = state;
  document.documentElement.dataset.theme = state.cfg.theme;
  drawParts(state);
  drawSetups(state);
  drawPick(state);
  drawSource(state);
  drawLook(state);
  drawChat(state);
  drawStatus(state);
  drawFinding(state);
  drawRecording();
  drawPlayback(state.play);
  drawSync(state);
  drawSettings(state);
  pictures.drawBoxes();
  pictures.fit();
}
setupPick(state => draw(state || app.state));
ro.on('state', draw);
ro.on('play', play => {
  if (!app.state) return;
  app.state.play = play;
  drawPlayback(play);
});
ro.on('note', say);
ro.on('preview', level => (app.preview = level));

ro.call('state').then(draw);
