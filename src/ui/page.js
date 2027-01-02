// Small helpers for the app window.
export const $ = s => document.querySelector(s);
export const $$ = s => [...document.querySelectorAll(s)];

// The app's state as sent by the main program, and what this window is showing.
export const app = { state: null, preview: 2 };

export const set = patch => ro.call('set', patch);
export const setLook = (id, look) => set({ look: { [id]: look } });

export function text(el, t) {
  if (el.textContent !== t) el.textContent = t;
}
export const icon = (button, name) => button.querySelector('use').setAttribute('href', '#i-' + name);

// A line at the bottom that goes away by itself.
let hiding;
export function say(t) {
  const note = $('#note');
  note.textContent = t;
  note.classList.add('show');
  clearTimeout(hiding);
  hiding = setTimeout(() => note.classList.remove('show'), 5500);
}
export function sayError(result) {
  if (result?.error) say(result.error);
}

/* ---- sliders: the blue part, and the number beside them ---- */
export function showSlider(el) {
  const part = (el.value - el.min) / (el.max - el.min);
  el.style.setProperty('--f', part * 100 + '%');
  const { unit } = el.dataset;
  const amount = unit ? el.value + unit : Math.round(el.max > 1 ? el.value : el.value * 100) + '%';
  text(el.closest('.slide').querySelector('output'), el.disabled ? '' : amount);
}
// Leaves it alone while someone is moving it.
export function setSlider(el, value, enabled = true) {
  el.disabled = !enabled;
  if (document.activeElement !== el || !enabled) el.value = value;
  showSlider(el);
}

export const signed = n => `${n > 0 ? '+' : ''}${n.toFixed(2)} s`;
// 3725 -> "1:02:05", 65 -> "1:05"
export function clock(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const [h, m] = [Math.floor(s / 3600), Math.floor(s / 60) % 60];
  const two = n => String(n).padStart(2, '0');
  return (h ? `${h}:${two(m)}` : m) + ':' + two(s % 60);
}
