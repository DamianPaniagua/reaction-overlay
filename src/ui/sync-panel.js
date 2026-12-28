// The sync panel, and every other place that says how things are with Plex.
import { $, $$, app, clock, say, set, setSlider, signed, text } from './page.js';
import { Strip } from './strip.js';

const LONGEST = 46; // longer messages go on a second line
const BADGE = { ok: 'ok', stuck: 'warn', find: 'info', move: 'info', wait: 'info' };
const strip = new Strip($('#strip'));

const syncNow = () => ro.call('syncNow');
async function connectPlex(on) {
  const result = await ro.call('precise', on);
  const next = on
    ? 'Now close Plex completely and open it again.'
    : 'Turned off. Close Plex completely and open it again.';
  say(result.error || next);
}

let press = syncNow;
$('#snow').onclick = () => press();
$('#sauto').onchange = e => set({ sync: { auto: e.target.checked } });
for (const b of $$('[data-fine]')) b.onclick = () => ro.call('fine', +b.dataset.fine);

ro.on('syncStats', stats => {
  strip.update(stats);
  const { kind, idle } = app.state?.sync || {};
  text($('#ppos'), kind && !idle && stats.pos != null ? 'Plex at ' + clock(stats.pos) : '');
});
// What the app sees in the Movie box.
ro.on('pair', ({ his }) => {
  const g = $('#mhis').getContext('2d');
  const image = g.createImageData(64, 36);
  his.forEach((v, i) => image.data.set([v, v, v, 255], i * 4));
  g.putImageData(image, 0, 0);
});

// What the panel says and what its button does.
function wording({ msg, setup, kind, idle, film, watching }, hasSource) {
  const connect = {
    label: 'Connect Plex',
    press: () => connectPlex(true),
    enabled: true,
  };
  if (!setup.found && !kind)
    return {
      phase: 'stuck',
      main: 'Plex not found',
      sub: 'Plex for Windows is not on this PC. Install it and open it once, then restart this app.',
      enabled: hasSource,
    };
  if (setup.found && !setup.on)
    return {
      phase: 'off',
      main: 'Connect Plex first',
      sub: 'This lets the app jump Plex to the exact moment. It adds one line to a Plex settings file, and you can undo it in Settings.',
      ...connect,
    };
  if (!kind)
    return {
      phase: 'off',
      main: watching || setup.on ? 'Waiting for Plex' : 'Ready to sync',
      sub: 'Open Plex. If it is already open, close it completely and open it again. It connects by itself.',
      enabled: hasSource,
    };
  if (kind === 'mpv' && idle)
    return {
      phase: 'off',
      main: 'Plex is connected',
      sub: 'Start the same episode or movie in Plex.',
      enabled: false,
    };
  if (!msg.text)
    return {
      phase: msg.phase,
      main: 'Ready to sync',
      sub: 'Start the same episode in Plex, within a few minutes of the reaction.',
      enabled: hasSource,
    };
  const end = msg.text.length > LONGEST ? msg.text.indexOf('. ') : -1;
  const [main, more] = end > 0 ? [msg.text.slice(0, end), msg.text.slice(end + 2)] : [msg.text, ''];
  const busy = ['find', 'move'].includes(msg.phase);
  return { phase: msg.phase, main, sub: more || film.note || '', busy, enabled: hasSource };
}

function drawPanel(state) {
  const { sync, cfg } = state;
  const { trim, auto } = cfg.sync;
  const w = wording(sync, Boolean(state.source));
  const roughly = w.phase === 'ok' && w.main.startsWith('About');
  const button = $('#snow');
  press = w.press || syncNow;
  text(button.querySelector('span'), w.busy ? 'Start over' : w.label || 'Sync now');
  button.disabled = !w.enabled;
  button.classList.toggle('primary', !w.busy);
  $('#sync').dataset.phase = w.phase;
  for (const el of $$('[data-sync]')) {
    text(el, w.main);
    el.className = 'badge ' + (roughly ? 'info' : BADGE[w.phase] || '');
  }
  text($('#ssub'), w.sub);
  $('#sauto').checked = auto;
  text($('#trim'), signed(trim));
  for (const b of $$('[data-fine]')) b.disabled = sync.kind !== 'mpv' || sync.idle;
  if (sync.idle || !sync.kind) text($('#ppos'), '');
  strip.set(w.phase, sync.kind);

  const volume = sync.vol !== null && !sync.idle;
  setSlider($('#pvol'), volume ? sync.vol : 100, volume);
  $('#pvolnote').hidden = volume;
}

// The start page, the settings and the bottom line say it too.
function drawConnection({ sync: { kind, setup, film } }) {
  const card = $('#plexcard');
  const button = card.querySelector('button');
  const [title, more, status] =
    kind === 'mpv'
      ? [
          'Plex is connected',
          'Nothing else to do here.',
          film.ready ? 'Connected, and it can read what you are playing.' : `Connected. ${film.text || ''}`,
        ]
      : setup.on
        ? [
            'Plex is set up',
            'Close Plex completely and open it again. It connects by itself.',
            'Set up, waiting for Plex. Close Plex completely and open it again.',
          ]
        : setup.found
          ? [
              'Connect Plex',
              'Do this once, so the app can jump Plex to the right moment. You can undo it in Settings.',
              'Not connected yet.',
            ]
          : [
              'Plex for Windows was not found',
              'Install it from plex.tv and open it once, then restart this app.',
              'Plex for Windows was not found on this PC.',
            ];
  card.classList.toggle('on', kind === 'mpv');
  text(card.querySelector('b'), title);
  text(card.querySelector('small'), more);
  text(button, 'Connect Plex');
  button.hidden = !setup.found || setup.on;
  button.onclick = () => connectPlex(true);

  const basic = 'Using basic Windows controls, which are slower and less exact.';
  text($('#sctl'), kind === 'windows' ? basic : status);
  text($('#sprec'), setup.on ? 'Disconnect Plex' : 'Connect Plex');
  $('#sprec').onclick = () => connectPlex(!setup.on);
  $('#sprecrow').hidden = !setup.found;
  $('#wrow').hidden = kind === 'mpv';

  const line = { mpv: 'Plex connected', windows: 'Plex, basic controls' }[kind];
  text($('#f-plex'), line || 'Plex not connected');
  $('#f-plex').classList.toggle('on', Boolean(kind));
}

export function drawSync(state) {
  strip.colors();
  drawPanel(state);
  drawConnection(state);
}
