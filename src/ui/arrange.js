// Moving things on the real screen, and the bar at the top while doing so.
import { live } from './live.js';
import { pieceMenu, closeMenu, menuBox } from './menu.js';
import { moved, resized, scaled, limitPlace } from './place.js';

const $ = s => document.querySelector(s);
const bar = $('#bar');
let panels = [];
let redraw = () => {};
let drag = null;
let hovering = false;
let picked = 'face';
let saving;

export const dragging = () => Boolean(drag);
const editing = () => Boolean(live.state?.editing);
const panel = id => panels.find(p => p.id === id);
const setLook = (id, look) => ro.call('set', { look: { [id]: look } });

function pick(id) {
  picked = id;
  for (const p of panels) p.el.classList.toggle('sel', p.id === id);
}
function setPlace(id, wanted) {
  const place = limitPlace({ ...live.state.cfg.place[id], ...wanted }, w => panel(id).tall(w));
  live.state.cfg.place[id] = place;
  panel(id).layout();
  redraw();
  clearTimeout(saving);
  saving = setTimeout(() => ro.call('set', { place: { [id]: place } }), 80);
}

/* ---- what is under the mouse ---- */
function near(el, { clientX: x, clientY: y }, margin = 0) {
  const r = el?.getBoundingClientRect();
  if (!r?.width) return false;
  return x >= r.left - margin && x <= r.right + margin && y >= r.top - margin && y <= r.bottom + margin;
}
const onBar = e => near(bar, e);
const onMenu = e => near(menuBox(), e, 400); // wide, so a click beside the menu closes it
function under(e) {
  const hit = panels.filter(p => near(p.el, e, 12));
  return hit.find(p => p.id === picked) || hit[0];
}
// Clicks go through to Plex unless the mouse is on something of ours.
function hover(on) {
  if (on === hovering) return;
  hovering = on;
  ro.call('hover', on);
}

/* ---- mouse ---- */
addEventListener('mousemove', e => {
  if (!editing()) return;
  if (!drag) return hover(Boolean(under(e) || onBar(e) || onMenu(e)));
  const dx = (e.clientX - drag.x) / innerWidth;
  const dy = (e.clientY - drag.y) / innerHeight;
  const { id, corner, place } = drag;
  setPlace(id, corner ? resized(place, corner, dx, dy, w => panel(id).tall(w)) : moved(place, dx, dy));
});
addEventListener('mousedown', e => {
  if (!editing() || e.button || onBar(e) || onMenu(e)) return;
  const p = under(e);
  if (!p) return;
  pick(p.id);
  const place = { ...live.state.cfg.place[p.id] };
  drag = { id: p.id, corner: e.target.dataset.c, x: e.clientX, y: e.clientY, place };
});
addEventListener('mouseup', () => (drag = null));
addEventListener('contextmenu', e => {
  e.preventDefault();
  if (!editing() || onBar(e)) return;
  const p = under(e);
  if (!p) return;
  pick(p.id);
  pieceMenu(e.clientX, e.clientY, p.id, live.state, {
    tall: (id, w) => panel(id).tall(w),
    place: setPlace,
    look: setLook,
  });
});
addEventListener('wheel', e => {
  const p = editing() && under(e);
  if (!p) return;
  const place = live.state.cfg.place[p.id];
  setPlace(p.id, scaled(place, -e.deltaY));
});

/* ---- the bar ---- */
$('#bsync').onclick = () => ro.call('syncNow');
$('#bdone').onclick = () => ro.call('edit', false);
$('#bopen').onclick = () => {
  ro.call('edit', false);
  ro.call('openApp');
};
const toggle = id => setLook(id, { on: !live.state.cfg.look[id].on });
const chatId = () => (live.state.parts.live ? 'live' : 'chat'); // the one chat that is in use
$('#bface').onclick = () => toggle('face');
$('#bchat').onclick = () => toggle(chatId());

const volume = $('#bvol input');
const fill = () => volume.style.setProperty('--f', volume.value * 100 + '%');
let settingVolume;
volume.oninput = () => {
  fill();
  clearTimeout(settingVolume);
  settingVolume = setTimeout(() => ro.call('drive', { cmd: 'vol', arg: +volume.value }), 60);
};

const BADGE = { ok: 'ok', stuck: 'warn', find: 'info', move: 'info', wait: 'info' };
export function drawBar() {
  const { cfg, sync, source, play, parts } = live.state;
  const { phase, text } = sync.msg;
  document.documentElement.dataset.theme = cfg.theme;
  $('#msg').textContent = !sync.kind
    ? 'Plex is not connected'
    : text
      ? text.split('. ')[0]
      : 'Not synced yet';
  const roughly = phase === 'ok' && text.startsWith('About');
  $('#msg').className = 'badge ' + ((sync.kind && (roughly ? 'info' : BADGE[phase])) || '');
  for (const el of [$('#bsync'), $('#msg'), $('#bsynchr')]) el.hidden = !parts.plex;
  $('#bface').hidden = !parts.face;
  $('#bface').setAttribute('aria-pressed', cfg.look.face.on);
  $('#bchat').setAttribute('aria-pressed', cfg.look[chatId()].on);
  const own = source?.kind === 'player' && play;
  $('#bvol').hidden = $('#bvolhr').hidden = !own;
  if (own && document.activeElement !== volume) {
    volume.value = play.vol;
    fill();
  }
}

export function showEditing() {
  document.body.classList.toggle('edit', editing());
  const { parts } = live.state;
  if (!parts[picked]) pick(parts.face ? 'face' : chatId());
  if (editing()) return;
  drag = null;
  hovering = false;
  closeMenu();
}
export function setupArranging(parts) {
  ({ panels, redraw } = parts);
  pick(picked);
}
