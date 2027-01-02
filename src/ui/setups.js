// Templates: a layout for each reactor on each platform. The menu in the top bar, and the button to save one.
import { $, app, sayError, text } from './page.js';
import { ask } from './ask.js';
import { menuAt, item, rule } from './menu.js';
import { home } from './pick.js';

const call = (c, more) => ro.call('setup', { c, ...more });
const who = (title, note, ok, reactor, platform, run) =>
  ask({
    title,
    note,
    ok,
    field: { label: 'Reactor', value: reactor, placeholder: 'Their name', most: 40 },
    choice: {
      value: platform,
      options: [...app.state.platforms.map(p => [p, p]), ['', 'Somewhere else']],
    },
    run: (name, where) => run({ reactor: name, platform: where }),
  });

function askSave() {
  const { chat, platform } = app.state;
  who(
    'Save as template',
    'Keeps the boxes, where everything sits, how it looks, and the live chat. Make one for each reactor.',
    'Save template',
    ['twitch', 'kick'].includes(chat.kind) ? chat.name : '',
    platform,
    given => call('new', given),
  );
}
function askRename() {
  const { cfg, platform } = app.state;
  who('Edit the name', '', 'Save', cfg.reactor, platform, given => call('rename', given));
}
export const askDelete = name =>
  ask({
    title: `Delete “${name}”?`,
    note: 'Its boxes and layout are removed from this PC.',
    ok: 'Delete template',
    danger: true,
    run: () => call('drop', { name }),
  });

$('#save').onclick = askSave;
$('#setupbtn').onclick = e => {
  const { left, bottom } = e.currentTarget.getBoundingClientRect();
  const { setups, cfg } = app.state;
  const templates = setups.filter(s => s.reactor);
  const menu = menuAt(left, bottom + 6, m => {
    for (const { name } of templates)
      item(m, name, () => call('use', { name }).then(sayError), { on: name === cfg.setup });
    if (templates.length) rule(m);
    item(m, 'Save as a new template', askSave);
    if (cfg.reactor) {
      item(m, 'Edit the name', askRename);
      item(m, 'Delete this template', () => askDelete(cfg.setup), { className: 'danger' });
    }
    rule(m);
    item(m, 'Watch something else', home);
  });
  menu.querySelector('button').focus();
};
export function drawSetups({ cfg, source }) {
  text($('#setupname'), cfg.setup);
  $('#save').hidden = !source || Boolean(cfg.reactor);
}
