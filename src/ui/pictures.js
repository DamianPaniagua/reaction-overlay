// The two pictures in the app window: the reaction with its boxes, and the small copy of the real screen.
import { $, $$, app, set, setLook, text } from './page.js';
import { pieceMenu } from './menu.js';
import { LiveChat } from './live-chat.js';
import { limit, limitPlace, moved, resized, scaled } from './place.js';

const PIECE_TITLES = {
  face: 'Reactor settings',
  chat: 'Chat settings',
  live: 'Live chat',
  film: 'Movie settings',
};
const SMALLEST = 0.04; // of the picture
const NUDGE = 0.005; // one press of an arrow key

const stage = $('#stage');
const screen = $('#screen');
const picture = $('#pic');
const plexPicture = $('#plexpic');
let view = 'side';
let drag = null;
let pictureAt = 0;
let plexAt = 0;
export const dragging = () => Boolean(drag);
const liveChat = new LiveChat($('.piece[data-id=live]'));
ro.on('chat', change => liveChat.change(change));
ro.on('chatPicture', data => liveChat.show(data));

/* ---- layout ---- */
export function display() {
  const { displays, cfg } = app.state;
  return displays.find(d => d.id === cfg.displayId) || displays.find(d => d.main) || displays[0];
}
export function fit() {
  if (!app.state) return;
  const d = display();
  for (const [el, w, h] of [
    [stage, picture.width, picture.height],
    [screen, d.w, d.h],
  ]) {
    const pane = el.closest('.pane');
    const [W, H] = [pane.clientWidth - 12, pane.clientHeight - 72];
    if (W < 10 || H < 10) continue; // not shown
    const scale = Math.min(W / w, H / h);
    el.style.width = w * scale + 'px';
    el.style.height = h * scale + 'px';
    pane.style.setProperty('--pw', Math.max(w * scale, Math.min(360, W)) + 'px');
    pane.style.setProperty('--ph', h * scale + 'px');
  }
  drawPieces();
}
export function show(v) {
  view = v;
  document.body.dataset.view = v;
  for (const b of $$('[data-v]')) b.setAttribute('aria-pressed', b.dataset.v === v);
  ro.call('want', { view });
  fit();
}
export const showAgain = () => show(view);
for (const b of $$('[data-v]')) b.onclick = () => show(b.dataset.v);
const resizing = new ResizeObserver(() => requestAnimationFrame(fit));
for (const pane of $$('.pane')) resizing.observe(pane);

/* ---- which piece the settings are for ---- */
export const chatId = () => (app.state.parts.live ? 'live' : 'chat');
let selected = '';
export function select(id) {
  selected = id;
  for (const row of $$('.src')) {
    const on = row.dataset.p === (id === 'live' ? 'chat' : id);
    row.classList.toggle('sel', on);
    row.firstElementChild.setAttribute('aria-pressed', on);
  }
  for (const page of $$('[data-for]')) page.hidden = page.dataset.for !== id;
  for (const el of $$('.box,.piece')) el.classList.toggle('sel', el.dataset.id === id);
  text($('#looktitle'), PIECE_TITLES[id]);
}
for (const row of $$('.src'))
  row.firstElementChild.onclick = () => select(row.dataset.p === 'chat' ? chatId() : row.dataset.p);

/* ---- incoming pictures ---- */
async function paint(canvas, data, type) {
  const image = await createImageBitmap(new Blob([data], { type }));
  const changed = canvas.width !== image.width || canvas.height !== image.height;
  if (changed) Object.assign(canvas, { width: image.width, height: image.height });
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, canvas.width, canvas.height);
  g.drawImage(image, 0, 0);
  image.close();
  return changed;
}
ro.on('thumb', async data => {
  if (await paint(picture, data, 'image/jpeg')) fit();
  pictureAt = Date.now();
  stage.classList.add('on');
});
ro.on('piece', ({ id, buf }) => paint($(`.piece[data-id=${id}] canvas`), buf, 'image/webp'));
ro.on('plexThumb', data => {
  plexAt = Date.now();
  plexPicture.hidden = false;
  $('#screenname').hidden = true;
  paint(plexPicture, data, 'image/jpeg');
});
export function clearPicture() {
  stage.classList.remove('on');
}
// Say so when the pictures stop coming.
setInterval(() => {
  const source = app.state?.source;
  if (plexAt && Date.now() - plexAt > 4000) {
    plexAt = 0;
    plexPicture.hidden = true;
    $('#screenname').hidden = false;
  }
  if (!source || source.kind === 'screen' || Date.now() - pictureAt < 4000) return;
  clearPicture();
  const lost = 'No picture from that window. Keep it open and not minimized.';
  text($('#empty'), source.kind === 'window' ? lost : 'Waiting for the video');
}, 1000);

/* ---- boxes on the reaction, pieces on the screen ---- */
function position(el, { x, y, w, h }) {
  Object.assign(el.style, {
    left: x * 100 + '%',
    top: y * 100 + '%',
    width: w * 100 + '%',
    height: h * 100 + '%',
  });
}
// The height a piece has at a width, both as parts of the screen.
function tall(id, w) {
  if (id === 'live') return app.state.cfg.place.live.h;
  const d = display();
  const crop = app.state.cfg.crop[id];
  return (w * d.w * (crop.h * picture.height)) / (crop.w * picture.width) / d.h;
}
export function drawBoxes() {
  // The chat now comes from somewhere else.
  if (['chat', 'live'].includes(selected) && selected !== chatId()) select(chatId());
  for (const el of $$('.box')) {
    position(el, app.state.cfg.crop[el.dataset.id]);
    el.hidden = !app.state.parts[el.dataset.id];
  }
}
function drawPieces() {
  for (const el of $$('.piece')) {
    const { id } = el.dataset;
    const place = app.state.cfg.place[id];
    const look = app.state.cfg.look[id];
    position(el, { ...place, h: tall(id, place.w) });
    el.hidden = !look.on || !app.state.parts[id];
    el.classList.toggle('flip', Boolean(look.flip));
    el.querySelector('.fr').classList.toggle('in', place.y * screen.clientHeight < 28);
  }
  const { cfg, chat } = app.state;
  const page = Boolean(chat.page);
  if (!page) liveChat.forget();
  // Emotes only move here while this window is in use.
  const moving = cfg.look.live.moving && app.preview > 1;
  liveChat.look({ ...cfg.look.live, moving }, { height: screen.clientHeight, page, photo: true });
}

let saving;
function saveSoon(patch) {
  clearTimeout(saving);
  saving = setTimeout(() => set(patch), 50);
}
function setCrop(id, { x, y, w, h }) {
  w = limit(w, SMALLEST, 1);
  h = limit(h, SMALLEST, 1);
  const crop = { x: limit(x, 0, 1 - w), y: limit(y, 0, 1 - h), w, h };
  app.state.cfg.crop[id] = crop;
  drawBoxes();
  drawPieces();
  saveSoon({ crop: { [id]: crop } });
}
function setPlace(id, wanted) {
  const place = limitPlace({ ...app.state.cfg.place[id], ...wanted }, w => tall(id, w));
  app.state.cfg.place[id] = place;
  drawPieces();
  saveSoon({ place: { [id]: place } });
}
// Boxes can have any shape, so both sides of the pulled corner move.
function resizedCrop({ x, y, w, h }, [vertical, side], dx, dy) {
  const right = x + w;
  const bottom = y + h;
  if (side === 'w') {
    x = limit(x + dx, 0, right - SMALLEST);
    w = right - x;
  } else w = Math.min(w + dx, 1 - x);
  if (vertical === 'n') {
    y = limit(y + dy, 0, bottom - SMALLEST);
    h = bottom - y;
  } else h = Math.min(h + dy, 1 - y);
  return { x, y, w, h };
}

/* ---- dragging, for both pictures ---- */
const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
function draggable(el, area, { get, put, pull }) {
  const { id } = el.dataset;
  el.onpointerdown = e => {
    if (e.button) return;
    el.setPointerCapture(e.pointerId);
    select(id);
    drag = { el, corner: e.target.dataset.c, x: e.clientX, y: e.clientY, from: { ...get(id) } };
  };
  el.onpointermove = e => {
    if (drag?.el !== el) return;
    const { width, height } = area.getBoundingClientRect();
    const dx = (e.clientX - drag.x) / width;
    const dy = (e.clientY - drag.y) / height;
    put(id, drag.corner ? pull(id, drag.from, drag.corner, dx, dy) : moved(drag.from, dx, dy));
  };
  el.onpointerup = el.onpointercancel = () => (drag = null);
  el.onfocus = () => select(id);
  // Arrow keys move it, and with Shift they change its size.
  el.onkeydown = e => {
    const arrow = ARROWS[e.key];
    if (!arrow || e.ctrlKey) return;
    e.preventDefault();
    const [dx, dy] = arrow.map(n => n * NUDGE);
    const now = get(id);
    put(id, e.shiftKey ? { ...now, w: now.w + dx, h: now.h + dy } : moved(now, dx, dy));
  };
}
for (const el of $$('.box'))
  draggable(el, stage, {
    get: id => app.state.cfg.crop[id],
    put: setCrop,
    pull: (_id, from, corner, dx, dy) => resizedCrop(from, corner, dx, dy),
  });
for (const el of $$('.piece')) {
  const { id } = el.dataset;
  draggable(el, screen, {
    get: () => app.state.cfg.place[id],
    put: setPlace,
    pull: (_id, from, corner, dx, dy) => resized(from, corner, dx, dy, w => tall(id, w)),
  });
  el.onwheel = e => {
    const place = app.state.cfg.place[id];
    setPlace(id, scaled(place, -e.deltaY));
  };
  // Also opens with the menu key or Shift F10. Then there is no mouse position, so use the piece's corner.
  el.oncontextmenu = e => {
    e.preventDefault();
    select(id);
    const { left, top } = el.getBoundingClientRect();
    const [x, y] = e.button === 2 ? [e.clientX, e.clientY] : [left + 20, top + 20];
    pieceMenu(x, y, id, app.state, { tall, place: setPlace, look: setLook });
  };
}
