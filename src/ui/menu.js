// Small menus, and the right-click menu on a piece. The app window and the real screen share it.
const SIZES = {
  face: { S: 0.15, M: 0.21, L: 0.3 },
  chat: { S: 0.17, M: 0.225, L: 0.3 },
  live: { S: 0.17, M: 0.225, L: 0.3 },
};
const SIZE_NAMES = { S: 'Small', M: 'Medium', L: 'Large' };
const CORNERS = { tl: 'Top left', tr: 'Top right', bl: 'Bottom left', br: 'Bottom right' };
const EDGE = 0.012; // space left at the side of the screen
const TICK = '<svg class="i" viewBox="0 0 24 24"><path d="M4 12.5l5 5L20 6.5"/></svg>';

let open = null;
export const menuBox = () => open;
export function closeMenu() {
  open?.remove();
  open = null;
}

function add(parent, tag, props = {}) {
  const el = Object.assign(document.createElement(tag), props);
  parent.append(el);
  return el;
}

// fill(menu) puts the items in.
export function menuAt(x, y, fill) {
  closeMenu();
  const menu = add(document.body, 'div', { className: 'menu', role: 'menu' });
  open = menu;
  fill(menu);
  const { width, height } = menu.getBoundingClientRect();
  menu.style.left = Math.max(8, Math.min(x, innerWidth - width - 8)) + 'px';
  menu.style.top = Math.max(8, Math.min(y, innerHeight - height - 8)) + 'px';
  return menu;
}
const choose = run => () => {
  closeMenu();
  run();
};
export function item(menu, textContent, run, { className = '', on = false } = {}) {
  const b = add(menu, 'button', { role: 'menuitem', textContent, className, onclick: choose(run) });
  if (on) add(b, 'span', { className: 'tick', innerHTML: TICK });
}
export const rule = menu => add(menu, 'hr');

function row(menu, className, name) {
  const r = add(menu, 'div', { className });
  add(r, 'span', { textContent: name });
  return r;
}

/* ---- the menu on the reactor or the chat ---- */
// Grow or shrink towards the middle of the screen, so a piece in a corner stays in it.
function withWidth({ x, y, w }, wide, tall) {
  const right = x + w / 2 > 0.5;
  const low = y + tall(w) / 2 > 0.5;
  return { x: right ? x + w - wide : x, y: low ? y + tall(w) - tall(wide) : y, w: wide };
}
function inCorner(id, corner, w, tall) {
  // The reactor goes a touch below the bottom, so the cut-out body never floats.
  const bottom = id === 'face' ? 1 - tall(w) * 0.95 : 1 - EDGE * 2 - tall(w);
  return { x: corner[1] === 'l' ? EDGE : 1 - EDGE - w, y: corner[0] === 't' ? EDGE * 2 : bottom, w };
}

// tall(id, width) gives the height the piece would have, as a part of the screen.
export function pieceMenu(x, y, id, state, { tall, place, look }) {
  const now = state.cfg.look[id];
  const at = state.cfg.place[id];
  const height = w => tall(id, w);
  const toggle = (menu, name, what) =>
    item(menu, name, () => look(id, { [what]: !now[what] }), { on: now[what] });
  return menuAt(x, y, menu => {
    const sizes = row(menu, 'sizes', 'Size');
    for (const [k, w] of Object.entries(SIZES[id])) {
      const onclick = choose(() => place(id, withWidth(at, w, height)));
      add(sizes, 'button', { textContent: k, ariaLabel: SIZE_NAMES[k], onclick });
    }
    const corners = row(menu, 'corners', 'Corner');
    for (const [corner, title] of Object.entries(CORNERS)) {
      const onclick = choose(() => place(id, inCorner(id, corner, at.w, height)));
      add(corners, 'button', { title, ariaLabel: title, innerHTML: `<i class="${corner}"></i>`, onclick });
    }
    rule(menu);
    if (id === 'face') {
      toggle(menu, 'Cut out the background', 'cut');
      toggle(menu, 'Mirror', 'flip');
    } else if (id === 'chat' || state.chat.page) toggle(menu, 'See-through background', 'cut');
    else toggle(menu, 'Moving emotes', 'moving');
    rule(menu);
    item(menu, 'Put it back where it started', () => ro.call('resetPlace', id));
    item(menu, id === 'face' ? 'Hide the reactor' : 'Hide the chat', () => look(id, { on: false }));
  });
}

addEventListener(
  'pointerdown',
  e => {
    if (open && !open.contains(e.target)) closeMenu();
  },
  true,
);
addEventListener('blur', closeMenu);
addEventListener('keydown', e => {
  if (!open) return;
  if (e.key === 'Escape') closeMenu();
  else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    const all = [...open.querySelectorAll('button')];
    const step = e.key === 'ArrowDown' ? 1 : -1;
    all[(all.indexOf(document.activeElement) + step + all.length) % all.length].focus();
  } else return;
  e.preventDefault();
});
