// The app window. Draws everything from the state the main program sends.
import { $, $$, app, clock, icon, say, setLook, setSlider, showSlider, text } from './page.js';
import * as pictures from './pictures.js';
import { drawPick, setupPick } from './pick.js';
import { drawPlayback } from './playback.js';
import { drawSettings } from './settings-page.js';
import { drawSync } from './sync-panel.js';
import './setups.js';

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
};
for (const [id, [piece, setting]] of Object.entries(LOOK))
  $('#' + id).oninput = ({ target }) => {
    const slider = target.type === 'range';
    if (slider) showSlider(target);
    setLook(piece, { [setting]: slider ? +target.value : target.checked });
  };
for (const b of $$('[data-eye]'))
  b.onclick = () => setLook(b.dataset.eye, { on: !app.state.cfg.look[b.dataset.eye].on });
$('#vis').onclick = () => ro.call('hide', !app.state.hidden);
$('#record').onclick = () => ro.call('record');
$('#edit').onclick = () => ro.call('edit', !app.state.editing);

function drawLook({ cfg: { look } }) {
  for (const [id, [piece, setting]] of Object.entries(LOOK)) {
    const el = $('#' + id);
    const value = look[piece][setting];
    if (el.type === 'checkbox') el.checked = value;
    else setSlider(el, value, id !== 'cback' || look.chat.cut);
  }
  for (const b of $$('[data-eye]')) {
    const { on } = look[b.dataset.eye];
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

/* ---- recording ---- */
function drawRecording() {
  const { recording, source } = app.state;
  const { phase, since } = recording || {};
  const button = $('#record');
  const words = {
    starting: 'Starting',
    on: `Stop recording  ${clock((Date.now() - since) / 1000)}`,
    finishing: 'Saving',
  };
  text(button, words[phase] || 'Record');
  button.disabled = (!source && !recording) || phase === 'finishing'; // it can always be stopped
  button.classList.toggle('on', phase === 'on');
}
setInterval(() => app.state?.recording && drawRecording(), 1000);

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
  const name = source.kind === 'window' ? source.name : 'Link opened in this app';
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
function draw(state) {
  if (pictures.dragging()) {
    state.cfg.crop = app.state.cfg.crop;
    state.cfg.place = app.state.cfg.place;
  }
  app.state = state;
  document.documentElement.dataset.theme = state.cfg.theme;
  text($('#setupname'), state.cfg.setup);
  drawPick(state);
  drawSource(state);
  drawLook(state);
  drawStatus(state);
  drawFinding(state);
  drawRecording();
  drawPlayback(state.play);
  drawSync(state);
  drawSettings(state);
  pictures.drawBoxes();
  pictures.fit();
}
setupPick(() => draw(app.state));
ro.on('state', draw);
ro.on('play', play => {
  if (!app.state) return;
  app.state.play = play;
  drawPlayback(play);
});
ro.on('note', say);
ro.on('preview', level => (app.preview = level));

pictures.select('face');
pictures.show('side');
ro.call('state').then(draw);
