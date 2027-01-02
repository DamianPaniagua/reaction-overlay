// The settings window: Plex, screen, shortcuts and help.
import { $, $$, app, say, sayError, set, signed, text } from './page.js';
import { ask } from './ask.js';
import { display } from './pictures.js';

const dialog = $('#settings');
let waiting = null; // the shortcut that is being changed

/* ---- opening, closing and its pages ---- */
function open(page) {
  for (const b of $$('[data-tab]')) b.setAttribute('aria-selected', b.dataset.tab === page);
  for (const p of $$('[data-page]')) p.hidden = p.dataset.page !== page;
  stopWaiting();
  if (page === 'record') listRecordings();
  if (!dialog.open) dialog.showModal();
}
for (const b of $$('[data-tab]')) b.onclick = () => open(b.dataset.tab);
for (const b of $$('[data-set]')) b.onclick = () => open(b.dataset.set);
dialog.onclick = e => {
  if (e.target === dialog || e.target.closest('.x')) dialog.close();
};
dialog.onclose = () => stopWaiting();

/* ---- Plex and screen ---- */
const plexWindow = $('#swin');
let listedAt = 0;
function listWindows(names = []) {
  const { win } = app.state.cfg.sync;
  const all = new Set([...(win ? [win] : []), ...names]);
  plexWindow.replaceChildren(new Option('Find it for me', ''), ...[...all].map(n => new Option(n, n)));
  plexWindow.value = win;
}
plexWindow.onfocus = async () => {
  if (Date.now() - listedAt < 3000) return;
  listedAt = Date.now();
  listWindows((await ro.call('windows')).map(w => w.name));
};
plexWindow.onchange = e => set({ sync: { win: e.target.value } });
$('#trim0').onclick = () => ro.call('fine', -app.state.cfg.sync.trim);
$('#disp').onchange = e => set({ displayId: +e.target.value });
for (const b of $$('[data-theme-pick]')) b.onclick = () => set({ theme: b.dataset.themePick });
$('#rcrop').onclick = () => {
  ro.call('resetCrop');
  say('The boxes are back where they started.');
};
$('#rplace').onclick = () => {
  ro.call('resetPlace');
  say('The layout is back where it started.');
};

/* ---- one monitor ---- */
$('#flagcopy').onclick = async () => {
  await ro.call('copyFlag');
  say('Copied');
};

/* ---- recording ---- */
const PER_HOUR = { small: 'About 2 GB an hour', good: 'About 4 GB an hour', best: 'About 9 GB an hour' };
$('#recq').onchange = e => set({ record: { quality: e.target.value } });
$('#recpick').onclick = () => ro.call('pickRecordFolder');
$('#recshow').onclick = () => ro.call('showRecordings');

const size = bytes =>
  bytes < 1e9 ? `${Math.max(1, Math.round(bytes / 1e6))} MB` : `${(bytes / 1e9).toFixed(1)} GB`;
const day = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
function recordingRow({ name, size: bytes, at }) {
  const act = c => ro.call('recordingDo', { c, name });
  const row = make('div', { className: 'line' });
  const words = make('span', { textContent: name.replace(/\.\w+$/, '') });
  words.append(make('small', { textContent: `${day.format(at)}, ${size(bytes)}` }));
  const buttons = make('div', { className: 'buttons' });
  const button = (textContent, onclick) =>
    buttons.append(
      make('button', { className: 'btn small', textContent, ariaLabel: `${textContent}: ${name}`, onclick }),
    );
  button('Play', () => act('play').then(sayError));
  button('Show in folder', () => act('show').then(sayError));
  button('Delete', () =>
    ask({
      title: 'Delete this recording?',
      note: `“${name}” goes to the recycle bin.`,
      ok: 'Delete recording',
      danger: true,
      run: async () => {
        const result = await act('delete');
        listRecordings();
        return result;
      },
    }),
  );
  row.append(words, buttons);
  return row;
}
async function listRecordings() {
  const all = await ro.call('recordings');
  const none = make('p', { className: 'fine', textContent: 'Nothing recorded yet.' });
  $('#reclist').replaceChildren(...(all.length ? all.map(recordingRow) : [none]));
}

/* ---- help ---- */
$('#repo').onclick = () => ro.call('repo');
$('#scopy').onclick = async () => {
  await ro.call('details');
  say('Details copied.');
};
$('#newversion').onclick = () => ro.call('getNew');
$('#updates').onchange = e => set({ updates: e.target.checked });
const update = $('#upd');
let checked = false;
update.onclick = async () => {
  if (update.classList.contains('primary')) return ro.call('getNew');
  update.disabled = true;
  text(update, 'Checking');
  const result = await ro.call('update');
  checked = true;
  update.disabled = false;
  update.classList.toggle('primary', Boolean(result.newer));
  text($('#ver'), result.text);
  text(update, result.newer ? 'Get it' : 'Check again');
};

/* ---- shortcuts ---- */
const ACTIONS = {
  sync: 'Sync now',
  record: 'Start or stop recording',
  pause: 'Pause the recording, or go on',
  edit: 'Move things on the real screen',
  hide: 'Hide or show the overlay',
  play: 'Play or pause the reaction',
  later: 'Reaction a quarter second back',
  sooner: 'Reaction a quarter second ahead',
  back: 'Reaction 5 seconds back',
  ahead: 'Reaction 5 seconds ahead',
  louder: 'Reaction louder',
  quieter: 'Reaction quieter',
};
const KEY_NAMES = { Control: 'Ctrl', Left: '←', Right: '→', Up: '↑', Down: '↓' };
const readable = (shortcut, between = ' + ') =>
  shortcut
    .split('+')
    .map(k => KEY_NAMES[k] || k)
    .join(between);

function make(tag, props) {
  return Object.assign(document.createElement(tag), props);
}
function keyRow({ id, key, own, bad }) {
  const name = ACTIONS[id];
  const changing = waiting === id;
  const row = make('div', { className: 'key' });
  row.append(make('span', { textContent: name }));
  if (bad && !changing) row.append(make('em', { textContent: 'Used by another app' }));
  if (own && !changing)
    row.append(
      make('button', {
        className: 'link',
        textContent: 'Undo',
        ariaLabel: 'Undo the change to ' + name,
        onclick: () => ro.call('key', { id }).then(sayError),
      }),
    );
  row.append(
    make('button', {
      className: changing ? 'btn wait' : 'btn',
      textContent: changing ? 'Press the keys' : readable(key),
      ariaLabel: `${name}: ${readable(key)}. Press to change`,
      onclick: () => {
        waiting = changing ? null : id;
        drawKeys();
        $('#keylist .wait')?.focus();
      },
    }),
  );
  return row;
}
const drawKeys = () => $('#keylist').replaceChildren(...app.state.keys.map(keyRow));
function stopWaiting() {
  if (!waiting) return;
  waiting = null;
  drawKeys();
}

// What the main program calls the key that was pressed, or null for one that cannot be used.
const NAMED = ['Space', 'PageUp', 'PageDown', 'Home', 'End', 'Insert', 'Delete'];
function keyName(code) {
  if (/^F\d+$/.test(code) || NAMED.includes(code)) return code;
  const [, kind, rest] = /^(Key|Digit|Numpad|Arrow)(\w+)$/.exec(code) || [];
  if (kind === 'Numpad') return /^\d$/.test(rest) ? 'num' + rest : null;
  return rest || null;
}
addEventListener(
  'keydown',
  async e => {
    if (!waiting) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') return stopWaiting();
    const key = !['Control', 'Alt', 'Shift', 'Meta'].includes(e.key) && keyName(e.code);
    if (!key) return;
    const held = [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter(Boolean);
    const result = await ro.call('key', { id: waiting, key: [...held, key].join('+') });
    if (result?.error) say(result.error);
    else stopWaiting();
  },
  true,
);

/* ---- draw ---- */
let drawnKeys = '';
let drawnDisplays = '';
let wasRecording = false;
export function drawSettings({ cfg, keys, displays, version, newVersion, recordFolder, recording, parts }) {
  if (wasRecording && !recording && dialog.open) listRecordings();
  wasRecording = Boolean(recording);
  $('#newversion').hidden = !newVersion;
  if (newVersion) text($('#newversion'), `Get version ${newVersion}`);
  $('#updates').checked = cfg.updates;
  $('#recq').value = cfg.record.quality;
  text($('#recsize'), PER_HOUR[cfg.record.quality]);
  text($('#recfolder'), recordFolder);
  for (const b of $$('[data-theme-pick]')) b.setAttribute('aria-pressed', b.dataset.themePick === cfg.theme);

  const list = JSON.stringify(displays);
  if (list !== drawnDisplays) {
    drawnDisplays = list;
    $('#disp').replaceChildren(...displays.map(d => new Option(d.label, d.id)));
  }
  $('#disp').value = display().id;

  const { trim, win } = cfg.sync;
  const tuned = Math.abs(trim) >= 0.01;
  text($('#trim2'), tuned ? 'Plex ' + signed(trim) : 'None');
  $('#trim0').disabled = !tuned;
  if (plexWindow.value !== win) listWindows();
  if (!checked) text($('#ver'), 'Version ' + version);

  const now = JSON.stringify([keys, parts.plex]);
  if (now === drawnKeys) return;
  drawnKeys = now;
  if (!waiting) drawKeys();
  const short = id => readable(keys.find(k => k.id === id).key, '+');
  for (const k of $$('[data-key]')) text(k, short(k.dataset.key));
  const sync = parts.plex ? `${short('sync')} to sync, ` : '';
  text($('#f-keys'), `${sync}${short('hide')} to hide, ${short('edit')} to move things`);
}
