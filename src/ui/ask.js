// A small question in the middle of the app window.
import { $, text } from './page.js';

const dialog = $('#ask');
const close = () => dialog.close();
$('#askno').onclick = close;

// field: { label, value, placeholder, most } asks for a text, choice: { value, options } for one of a list.
// more: { text, run } is another way out. run(text, choice) may give back { error }, and then it stays open.
export function ask({ title, note = '', ok, field, choice, more, danger = false, run }) {
  const input = $('#askv');
  const select = $('#asksv');
  text($('#askh'), title);
  text($('#askp'), note);
  text($('#askok'), ok);
  text($('#aske'), '');
  $('#askok').classList.toggle('danger', danger);
  $('#askok').classList.toggle('primary', !danger);
  $('#askl').hidden = !field;
  $('#asks').hidden = !choice;
  $('#askmore').hidden = !more;
  if (field) {
    text($('#askn'), field.label);
    input.value = field.value || '';
    input.placeholder = field.placeholder || '';
    input.maxLength = field.most || 1000;
  }
  if (choice) {
    select.replaceChildren(...choice.options.map(([value, name]) => new Option(name, value)));
    select.value = choice.value;
  }
  if (more) {
    text($('#askmore'), more.text);
    $('#askmore').onclick = () => {
      close();
      more.run();
    };
  }
  dialog.querySelector('form').onsubmit = async e => {
    e.preventDefault();
    const result = await run(input.value, select.value);
    if (result?.error) text($('#aske'), result.error);
    else close();
  };
  dialog.showModal();
  if (field) input.select();
}
