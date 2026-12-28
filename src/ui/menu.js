// The right-click menu on a piece. The app window and the real screen share it.
const SIZES = { face: { S: 0.15, M: 0.21, L: 0.3 }, chat: { S: 0.17, M: 0.225, L: 0.3 } },
  EDGE = 0.012;
export const START = { face: { x: 0.012, y: 0.605, w: 0.21 }, chat: { x: 0.765, y: 0.03, w: 0.225 } };
let open = null;
export const closeMenu = () => {
  if (open) {
    open.remove();
    open = null;
  }
};
export function menuAt(x, y, fill) {
  closeMenu();
  const m = (open = document.createElement('div'));
  m.className = 'menu';
  m.setAttribute('role', 'menu');
  fill(m);
  document.body.append(m);
  const r = m.getBoundingClientRect();
  m.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + 'px';
  m.style.top = Math.max(8, Math.min(y, innerHeight - r.height - 8)) + 'px';
  return m;
}
export const item = (m, text, run, { cls = '', on = false } = {}) => {
  const b = document.createElement('button');
  b.setAttribute('role', 'menuitem');
  b.className = cls;
  b.textContent = text;
  if (on) {
    const t = document.createElement('span');
    t.className = 'tick';
    t.innerHTML = '<svg class="i" viewBox="0 0 24 24"><path d="M4 12.500l5 5L20 6.500"/></svg>';
    b.append(t);
  }
  b.onclick = () => {
    closeMenu();
    run();
  };
  m.append(b);
  return b;
};
export const rule = m => m.append(document.createElement('hr'));
// tall(id, width) gives the height the piece would have, as a part of the screen.
export function pieceMenu(x, y, id, st, { tall, place, look }) {
  const l = st.cfg.look[id],
    p = st.cfg.place[id];
  return menuAt(x, y, m => {
    const row = (cls, name) => {
      const d = document.createElement('div');
      d.className = cls;
      const s = document.createElement('span');
      s.textContent = name;
      d.append(s);
      m.append(d);
      return d;
    };
    const sizes = row('sizes', 'Size');
    for (const k of ['S', 'M', 'L']) {
      const b = document.createElement('button');
      b.textContent = k;
      b.setAttribute('aria-label', { S: 'Small', M: 'Medium', L: 'Large' }[k]);
      b.onclick = () => {
        closeMenu();
        const w = SIZES[id][k],
          h0 = tall(id, p.w),
          h = tall(id, w),
          right = p.x + p.w / 2 > 0.5,
          low = p.y + h0 / 2 > 0.5;
        place(id, { x: right ? p.x + p.w - w : p.x, y: low ? p.y + h0 - h : p.y, w });
      };
      sizes.append(b);
    }
    const corners = row('corners', 'Corner');
    for (const [c, name] of [
      ['tl', 'Top left'],
      ['tr', 'Top right'],
      ['bl', 'Bottom left'],
      ['br', 'Bottom right'],
    ]) {
      const b = document.createElement('button');
      b.setAttribute('aria-label', name);
      b.title = name;
      b.innerHTML = `<i class="${c}"></i>`;
      b.onclick = () => {
        closeMenu();
        const h = tall(id, p.w),
          bottom = id === 'face' ? -h * 0.05 : EDGE * 2;
        place(id, {
          x: c[1] === 'l' ? EDGE : 1 - EDGE - p.w,
          y: c[0] === 't' ? EDGE * 2 : 1 - bottom - h,
          w: p.w,
        });
      };
      corners.append(b);
    }
    rule(m);
    if (id === 'face') {
      item(m, 'Cut out the background', () => look(id, { cut: !l.cut }), { on: l.cut });
      item(m, 'Mirror', () => look(id, { flip: !l.flip }), { on: l.flip });
    } else item(m, 'See-through background', () => look(id, { cut: !l.cut }), { on: l.cut });
    rule(m);
    item(m, 'Put it back where it started', () => place(id, { ...START[id] }));
    item(m, id === 'face' ? 'Hide the reactor' : 'Hide the chat', () => look(id, { on: false }));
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
  const b = [...open.querySelectorAll('button')],
    i = b.indexOf(document.activeElement);
  if (e.key === 'Escape') {
    closeMenu();
    e.preventDefault();
  } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    b[(i + (e.key === 'ArrowDown' ? 1 : -1) + b.length) % b.length].focus();
    e.preventDefault();
  }
});
