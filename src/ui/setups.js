// The setups menu in the top bar, one setup for each streamer.
import { $, app, text } from './page.js';
import { menuAt, item, rule } from './menu.js';

const dialog = $('#ask');
const call = (c, name) => ro.call('setup', { c, name });

// A small question. With `value` it asks for a name. run(name) may give back { error }.
function ask({ title, note = '', ok, value = null, danger = false, run }) {
  const naming = value !== null;
  text($('#askh'), title);
  text($('#askp'), note);
  text($('#askok'), ok);
  text($('#aske'), '');
  $('#askok').classList.toggle('danger', danger);
  $('#askok').classList.toggle('primary', !danger);
  $('#askl').hidden = !naming;
  $('#askv').value = value || '';
  dialog.querySelector('form').onsubmit = async e => {
    e.preventDefault();
    const result = await run($('#askv').value);
    if (result?.error) text($('#aske'), result.error);
    else dialog.close();
  };
  dialog.showModal();
  if (naming) $('#askv').select();
}
$('#askno').onclick = () => dialog.close();

const askNew = () =>
  ask({
    title: 'New setup',
    note: 'Starts as a copy of this one. Make one for each streamer, so the boxes and the layout are always right.',
    ok: 'Create',
    value: '',
    run: name => call('new', name),
  });
const askRename = now =>
  ask({ title: 'Rename setup', ok: 'Rename', value: now, run: name => call('rename', name) });
const askDelete = now =>
  ask({
    title: `Delete “${now}”?`,
    note: 'Its boxes and layout are removed from this PC.',
    ok: 'Delete setup',
    danger: true,
    run: () => call('drop'),
  });

$('#setupbtn').onclick = e => {
  const { left, bottom } = e.currentTarget.getBoundingClientRect();
  const { setups, cfg } = app.state;
  const menu = menuAt(left, bottom + 6, m => {
    for (const name of setups) item(m, name, () => call('use', name), { on: name === cfg.setup });
    rule(m);
    item(m, 'New setup', askNew);
    item(m, 'Rename', () => askRename(cfg.setup));
    if (setups.length > 1) item(m, 'Delete', () => askDelete(cfg.setup), { className: 'danger' });
  });
  menu.querySelector('button').focus();
};
