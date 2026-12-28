// Choosing where the reaction is: the first page, and a sheet later on.
import { $, app, say, sayError } from './page.js';

let choosing = false;
let redraw = () => {};
const list = $('#wins');

function message(t) {
  list.replaceChildren(Object.assign(document.createElement('p'), { textContent: t }));
}
function tile({ id, name, thumb }) {
  const button = Object.assign(document.createElement('button'), { title: name });
  const picture = thumb
    ? Object.assign(new Image(), { src: thumb, alt: '' })
    : Object.assign(document.createElement('div'), { className: 'noimg' });
  button.append(picture, Object.assign(document.createElement('span'), { textContent: name }));
  button.setAttribute('role', 'listitem');
  button.onclick = () => {
    choosing = false;
    ro.call('useWindow', { id, name });
  };
  return button;
}
async function refresh() {
  if (!list.children.length) message('Looking for open windows');
  const windows = await ro.call('windows', { thumbs: true });
  if (windows.length) list.replaceChildren(...windows.map(tile));
  else message('No windows found. Open the reaction in your browser, then press Refresh.');
}

function close() {
  choosing = false;
  redraw();
}
const closable = () => choosing && app.state.source;
$('#refresh').onclick = refresh;
$('#cancel').onclick = close;
$('#change').onclick = () => {
  choosing = true;
  redraw();
  refresh();
  $('#cancel').focus();
};
$('#pick').onclick = e => {
  if (e.target === $('#pick') && closable()) close();
};
addEventListener('keydown', e => {
  if (e.key === 'Escape' && closable()) close();
});
$('#linkform').onsubmit = async e => {
  e.preventDefault();
  const result = await ro
    .call('open', $('#url').value)
    .catch(() => ({ error: 'That link could not be opened.' }));
  if (result?.error) sayError(result);
  else close();
};

let started = false;
export function drawPick(state) {
  const first = !state.source;
  document.body.classList.toggle('start', first);
  $('#pick').hidden = !first && !choosing;
  if (first && !started) refresh().catch(e => say(e.message));
  started = first;
  if (document.activeElement !== $('#url')) $('#url').value = state.cfg.url;
}
export const setupPick = draw => (redraw = draw);
