import { Strip } from './strip.js';
import { menuAt, item, rule, pieceMenu, closeMenu } from './menu.js';
const $ = s => document.querySelector(s),
  $$ = s => [...document.querySelectorAll(s)];
let st,
  vw = 960,
  vh = 540,
  gotPic = 0,
  gotPlex = 0,
  view = 'side',
  piece = 'face',
  choosing = false,
  drag = null;
const say = t => {
  const n = $('#note');
  n.textContent = t;
  n.classList.add('show');
  clearTimeout(say.t);
  say.t = setTimeout(() => n.classList.remove('show'), 5500);
};
const icon = (b, n) => b.querySelector('use').setAttribute('href', '#i-' + n);
const text = (el, t) => {
  if (el.textContent !== t) el.textContent = t;
};
const lim = (x, a, b) => Math.min(b, Math.max(a, x)),
  signed = n => `${n > 0 ? '+' : ''}${n.toFixed(2)} s`;
const set = p => ro.call('set', p),
  look = (id, l) => set({ look: { [id]: l } });

/* ---- choosing where the reaction is ---- */
async function windows() {
  const box = $('#wins');
  if (!box.children.length) box.innerHTML = '<p>Looking for open windows</p>';
  const l = await ro.call('windows', { thumbs: true });
  box.textContent = '';
  if (!l.length) {
    const p = document.createElement('p');
    p.textContent = 'No windows found. Open the reaction in your browser, then press Refresh.';
    box.append(p);
  }
  for (const w of l) {
    const b = document.createElement('button'),
      s = document.createElement('span');
    let i;
    if (w.thumb) {
      i = new Image();
      i.src = w.thumb;
      i.alt = '';
    } else {
      i = document.createElement('div');
      i.className = 'noimg';
    }
    s.textContent = b.title = w.name;
    b.append(i, s);
    b.setAttribute('role', 'listitem');
    b.onclick = () => {
      choosing = false;
      ro.call('useWindow', { id: w.id, name: w.name });
    };
    box.append(b);
  }
}
$('#refresh').onclick = windows;
$('#linkform').onsubmit = async e => {
  e.preventDefault();
  const r = await ro.call('open', $('#url').value);
  if (r && r.error) say(r.error);
  else {
    choosing = false;
    render(st);
  }
};
$('#change').onclick = () => {
  choosing = true;
  render(st);
  windows();
  $('#cancel').focus();
};
const stopChoosing = () => {
  choosing = false;
  render(st);
};
$('#cancel').onclick = stopChoosing;
$('#pick').onclick = e => {
  if (e.target === $('#pick') && st.source) stopChoosing();
};
addEventListener('keydown', e => {
  if (e.key === 'Escape' && choosing && st.source) stopChoosing();
});

/* ---- views ---- */
function show(v) {
  view = v;
  document.body.dataset.view = v;
  $$('[data-v]').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === v));
  ro.call('want', { pieces: v !== 'cut' });
  fit();
}
$$('[data-v]').forEach(b => {
  b.onclick = () => show(b.dataset.v);
});
function display() {
  return st.displays.find(d => d.id === st.cfg.displayId) || st.displays.find(d => d.main) || st.displays[0];
}
function fit() {
  if (!st) return;
  const d = display();
  for (const [el, w, h] of [
    [$('#stage'), vw, vh],
    [$('#screen'), d.w, d.h],
  ]) {
    const pane = el.closest('.pane'),
      W = pane.clientWidth - 12,
      H = pane.clientHeight - 72;
    if (W < 10 || H < 10) continue;
    const k = Math.min(W / w, H / h);
    el.style.width = w * k + 'px';
    el.style.height = h * k + 'px';
    pane.style.setProperty('--pw', Math.max(w * k, Math.min(360, W)) + 'px');
    pane.style.setProperty('--ph', h * k + 'px');
  }
  placePieces();
}
const ro_ = new ResizeObserver(() => requestAnimationFrame(fit));
$$('.pane').forEach(f => ro_.observe(f));
const TITLE = { face: 'Reactor settings', chat: 'Chat settings', film: 'Movie settings' };
function select(p) {
  piece = p;
  $$('.src').forEach(b => {
    b.classList.toggle('sel', b.dataset.p === p);
    b.firstElementChild.setAttribute('aria-pressed', b.dataset.p === p);
  });
  $$('[data-for]').forEach(d => {
    d.hidden = d.dataset.for !== p;
  });
  $$('.box,.piece').forEach(b => b.classList.toggle('sel', b.dataset.id === p));
  text($('#looktitle'), TITLE[p]);
}
$$('.src').forEach(b => {
  b.firstElementChild.onclick = () => select(b.dataset.p);
});
$$('[data-eye]').forEach(b => {
  b.onclick = () => look(b.dataset.eye, { on: !st.cfg.look[b.dataset.eye].on });
});

/* ---- the reaction's picture and its boxes ---- */
const cx = $('#pic').getContext('2d');
ro.on('thumb', async buf => {
  const b = await createImageBitmap(new Blob([buf], { type: 'image/jpeg' }));
  if (b.width !== vw || b.height !== vh) {
    vw = $('#pic').width = b.width;
    vh = $('#pic').height = b.height;
    fit();
  }
  cx.drawImage(b, 0, 0);
  b.close();
  gotPic = Date.now();
  $('#stage').classList.add('on');
});
const pct = (el, o) => {
  for (const [k, p] of [
    ['x', 'left'],
    ['y', 'top'],
    ['w', 'width'],
    ['h', 'height'],
  ])
    el.style[p] = o[k] * 100 + '%';
};
const drawBoxes = () => $$('.box').forEach(b => pct(b, st.cfg.crop[b.dataset.id]));
let sendT;
const later = p => {
  clearTimeout(sendT);
  sendT = setTimeout(() => set(p), 50);
};
function setCrop(id, c) {
  c.w = lim(c.w, 0.04, 1);
  c.h = lim(c.h, 0.04, 1);
  c.x = lim(c.x, 0, 1 - c.w);
  c.y = lim(c.y, 0, 1 - c.h);
  st.cfg.crop[id] = c;
  drawBoxes();
  placePieces();
  later({ crop: { [id]: c } });
}

/* ---- small copy of the real screen ---- */
const pieceH = (id, w = st.cfg.place[id].w) => {
  const d = display(),
    c = st.cfg.crop[id];
  return (w * d.w * (c.h * vh)) / (c.w * vw) / d.h;
};
function placePieces() {
  if (st)
    $$('.piece').forEach(el => {
      const id = el.dataset.id,
        p = st.cfg.place[id];
      pct(el, { ...p, h: pieceH(id) });
      el.hidden = !st.cfg.look[id].on;
      el.classList.toggle('flip', !!st.cfg.look[id].flip);
      el.querySelector('.fr').classList.toggle('in', p.y * $('#screen').clientHeight < 28);
    });
}
function setPlace(id, p) {
  p.w = lim(p.w, 0.05, 0.95);
  const h = pieceH(id, p.w);
  p.x = lim(p.x, 0.04 - p.w, 0.96);
  p.y = lim(p.y, 0.04 - h, 0.96);
  st.cfg.place[id] = p;
  placePieces();
  later({ place: { [id]: p } });
}
const paint = async (c, buf, type) => {
  const b = await createImageBitmap(new Blob([buf], { type }));
  if (c.width !== b.width || c.height !== b.height) {
    c.width = b.width;
    c.height = b.height;
  }
  const g = c.getContext('2d');
  g.clearRect(0, 0, c.width, c.height);
  g.drawImage(b, 0, 0);
  b.close();
};
ro.on('piece', p => paint($(`.piece[data-id=${p.id}] canvas`), p.buf, 'image/webp'));
ro.on('plexThumb', buf => {
  gotPlex = Date.now();
  $('#plexpic').hidden = false;
  $('#screenname').hidden = true;
  paint($('#plexpic'), buf, 'image/jpeg');
});
const openPieceMenu = (x, y, id) => pieceMenu(x, y, id, st, { tall: pieceH, place: setPlace, look });

/* ---- dragging, for both pictures ---- */
for (const el of $$('.box,.piece')) {
  const id = el.dataset.id,
    isBox = el.classList.contains('box'),
    area = isBox ? $('#stage') : $('#screen'),
    get = () => ({ ...(isBox ? st.cfg.crop[id] : st.cfg.place[id]) }),
    put = isBox ? setCrop : setPlace;
  el.onpointerdown = e => {
    if (e.button) return;
    el.setPointerCapture(e.pointerId);
    select(id);
    drag = { el, c0: e.target.dataset.c, x: e.clientX, y: e.clientY, c: get(), h: isBox ? 0 : pieceH(id) };
  };
  el.onpointermove = e => {
    if (!drag || drag.el !== el) return;
    const r = area.getBoundingClientRect(),
      dx = (e.clientX - drag.x) / r.width,
      dy = (e.clientY - drag.y) / r.height,
      c = { ...drag.c },
      k = drag.c0;
    if (!k) {
      c.x += dx;
      c.y += dy;
    } else if (isBox) {
      if (k[1] === 'w') {
        const x = lim(c.x + dx, 0, c.x + c.w - 0.04);
        c.w += c.x - x;
        c.x = x;
      } else c.w = Math.min(c.w + dx, 1 - c.x);
      if (k[0] === 'n') {
        const y = lim(c.y + dy, 0, c.y + c.h - 0.04);
        c.h += c.y - y;
        c.y = y;
      } else c.h = Math.min(c.h + dy, 1 - c.y);
    } else {
      const w = lim(c.w + (k[1] === 'w' ? -dx : dx), 0.05, 0.95),
        h = pieceH(id, w);
      if (k[1] === 'w') c.x += c.w - w;
      if (k[0] === 'n') c.y += drag.h - h;
      c.w = w;
    }
    put(id, c);
  };
  el.onpointerup = el.onpointercancel = () => {
    drag = null;
  };
  el.onfocus = () => select(id);
  el.onkeydown = e => {
    if (!isBox && (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))) {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      openPieceMenu(r.left + 20, r.top + 20, id);
      return;
    }
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!d || e.ctrlKey) return;
    e.preventDefault();
    const c = get();
    if (e.shiftKey) {
      c.w += d[0] * 0.005;
      if (isBox) c.h += d[1] * 0.005;
    } else {
      c.x += d[0] * 0.005;
      c.y += d[1] * 0.005;
    }
    put(id, c);
  };
  if (!isBox) {
    el.onwheel = e => {
      const c = get();
      c.w *= e.deltaY < 0 ? 1.04 : 1 / 1.04;
      put(id, c);
    };
    el.oncontextmenu = e => {
      e.preventDefault();
      select(id);
      openPieceMenu(e.clientX, e.clientY, id);
    };
  }
}

/* ---- setups ---- */
const say2 = r => {
  if (r && r.error) say(r.error);
};
function ask({ title, note = '', ok, value = null, danger = false, run }) {
  text($('#askh'), title);
  text($('#askp'), note);
  text($('#askok'), ok);
  $('#askok').classList.toggle('danger', danger);
  $('#askok').classList.toggle('primary', !danger);
  $('#askl').hidden = value == null;
  $('#askv').value = value || '';
  text($('#aske'), '');
  $('#ask form').onsubmit = async e => {
    e.preventDefault();
    const r = await run($('#askv').value);
    if (r && r.error) text($('#aske'), r.error);
    else $('#ask').close();
  };
  $('#ask').showModal();
  if (value != null) $('#askv').select();
}
$('#askno').onclick = () => $('#ask').close();
$('#setupbtn').onclick = () => {
  const r = $('#setupbtn').getBoundingClientRect(),
    now = st.cfg.setup,
    call = (c, name) => ro.call('setup', { c, name });
  menuAt(r.left, r.bottom + 6, m => {
    for (const n of st.setups) item(m, n, () => call('use', n), { on: n === now });
    rule(m);
    item(m, 'New setup', () =>
      ask({
        title: 'New setup',
        note: 'Starts as a copy of this one. Make one for each streamer, so the boxes and the layout are always right.',
        ok: 'Create',
        value: '',
        run: v => call('new', v),
      }),
    );
    item(m, 'Rename', () =>
      ask({ title: 'Rename setup', ok: 'Rename', value: now, run: v => call('rename', v) }),
    );
    if (st.setups.length > 1)
      item(
        m,
        'Delete',
        () =>
          ask({
            title: `Delete “${now}”?`,
            note: 'Its boxes and layout are removed from this PC.',
            ok: 'Delete setup',
            danger: true,
            run: () => call('drop'),
          }),
        { cls: 'danger' },
      );
  })
    .querySelector('button')
    .focus();
};

/* ---- playback, only when the link is open in this app ---- */
$('#pp').onclick = () => ro.call('drive', { cmd: 'toggle' });
$$('[data-s]').forEach(b => {
  b.onclick = () => ro.call('drive', { cmd: 'seek', arg: +b.dataset.s });
});
$('#fill').onclick = () => ro.call('drive', { cmd: 'fill' });
$('#show').onclick = () => ro.call('usePlayer');
const hms = s => {
  s = Math.max(0, Math.floor(s));
  return [(s / 3600) | 0, ((s / 60) | 0) % 60, s % 60]
    .map((n, i) => (i ? String(n).padStart(2, '0') : n))
    .join(':')
    .replace(/^0:/, '')
    .replace(/^0(\d:)/, '$1');
};
const track = el => {
  el.style.setProperty('--f', ((el.value - el.min) / (el.max - el.min)) * 100 + '%');
  const o = el.closest('.slide').querySelector('output');
  text(o, el.disabled ? '' : Math.round(el.max > 1 ? el.value : el.value * 100) + '%');
};
let volT;
$('#vol').oninput = e => {
  track(e.target);
  clearTimeout(volT);
  volT = setTimeout(() => ro.call('drive', { cmd: 'vol', arg: +e.target.value }), 60);
};
$('#pvol').oninput = e => {
  track(e.target);
  ro.call('plexVol', +e.target.value);
};
const slider = (el, v, on) => {
  el.disabled = !on;
  if (document.activeElement !== el || !on) el.value = v;
  track(el);
};
function showPlay(p) {
  const mine = st.source && st.source.kind === 'player';
  $('#transport').hidden = !mine;
  $('#winhint').hidden = !!mine;
  slider($('#vol'), p ? p.vol : 1, !!(mine && p));
  $('#volnote').hidden = !!mine;
  if (!mine) return;
  text(
    $('#time'),
    !p
      ? 'Sign in if you need to, then start the video'
      : p.err
        ? 'This site will not play here. Play it in your browser and pick that window.'
        : `${hms(p.t)}${p.d ? ' / ' + hms(p.d) : ', live'}`,
  );
  for (const b of $$('#transport .icon-btn')) b.disabled = !p;
  icon($('#pp'), p && !p.paused ? 'pause' : 'play');
  $('#pp').setAttribute('aria-label', p && !p.paused ? 'Pause' : 'Play');
  $('#fill').hidden = !p;
  text($('#fill'), p && p.filled ? 'Back to the page' : 'Fill the window');
  $('#fill').classList.toggle('primary', !!p && !p.filled);
}

/* ---- look ---- */
const LOOK = {
  fon: ['face', 'on'],
  fcut: ['face', 'cut'],
  fflip: ['face', 'flip'],
  fop: ['face', 'opacity'],
  con: ['chat', 'on'],
  ccut: ['chat', 'cut'],
  cback: ['chat', 'backdrop'],
  cop: ['chat', 'opacity'],
};
for (const k in LOOK)
  $('#' + k).oninput = e => {
    const [a, b] = LOOK[k],
      t = e.target;
    if (t.type === 'range') track(t);
    look(a, { [b]: t.type === 'checkbox' ? t.checked : +t.value });
  };
const ENG = {
  starting: 'Getting the cutout ready',
  gpu: '',
  cpu: 'Your graphics card is not being used, so this may stutter. Turning the cutout off helps.',
};

/* ---- sync ---- */
const strip = new Strip($('#strip'));
let plexPos = null;
ro.on('syncStats', d => {
  strip.update(d);
  plexPos = d.pos;
  text($('#ppos'), st && st.sync.kind && d.pos != null && !st.sync.idle ? 'Plex at ' + hms(d.pos) : '');
});
ro.on('pair', p => {
  const c = $('#mhis').getContext('2d'),
    d = c.createImageData(64, 36);
  for (let i = 0; i < 2304; i++) {
    const g = p.his[i];
    d.data.set([g, g, g, 255], i * 4);
  }
  c.putImageData(d, 0, 0);
});
let next = null;
$('#snow').onclick = () => next && next();
$('#sauto').onchange = e => set({ sync: { auto: e.target.checked } });
$$('[data-fine]').forEach(b => {
  b.onclick = () => ro.call('fine', +b.dataset.fine);
});
async function precise(on) {
  const r = await ro.call('precise', on);
  say(
    r.error ||
      (on
        ? 'Now close Plex completely and open it again.'
        : 'Turned off. Close Plex completely and open it again.'),
  );
}
const LONG = 46;
function renderSync(s) {
  const y = s.sync,
    b = $('#snow'),
    busy = ['find', 'move'].includes(y.msg.phase);
  let main = y.msg.text,
    sub = '',
    label = 'Sync now',
    phase = y.msg.phase;
  next = () => ro.call('syncNow');
  let can = !!s.source;
  if (!y.setup.found && !y.kind) {
    main = 'Plex not found';
    sub = 'Plex for Windows is not on this PC. Install it and open it once, then restart this app.';
    phase = 'stuck';
  } else if (y.setup.found && !y.setup.on) {
    main = 'Connect Plex first';
    sub =
      'This lets the app jump Plex to the exact moment. It adds one line to a Plex settings file, and you can undo it in Settings.';
    label = 'Connect Plex';
    next = () => precise(true);
    phase = 'off';
    can = true;
  } else if (!y.kind) {
    main = y.watching || y.setup.on ? 'Waiting for Plex' : 'Ready to sync';
    sub = 'Open Plex. If it is already open, close it completely and open it again. It connects by itself.';
    phase = 'off';
  } else if (y.kind === 'mpv' && y.idle) {
    main = 'Plex is connected';
    sub = 'Start the same episode or movie in Plex.';
    phase = 'off';
    can = false;
  } else if (!main) {
    main = 'Ready to sync';
    sub = 'Start the same episode in Plex, within a few minutes of the reaction.';
  } else if (y.film.note) sub = y.film.note;
  if (main.length > LONG) {
    const i = main.indexOf('. ');
    if (i > 0) {
      sub = main.slice(i + 2);
      main = main.slice(0, i);
    }
  }
  $('#sync').dataset.phase = phase;
  const cls =
    'badge ' +
    ({ ok: /^About/.test(main) ? 'info' : 'ok', stuck: 'warn', find: 'info', move: 'info', wait: 'info' }[
      phase
    ] || '');
  $$('[data-sync]').forEach(e => {
    text(e, main);
    e.className = cls;
  });
  text($('#ssub'), sub);
  text(b.querySelector('span'), busy ? 'Start over' : label);
  b.disabled = !can;
  b.classList.toggle('primary', !busy);
  $('#sauto').checked = s.cfg.sync.auto;
  strip.set(phase, y.kind);
  text($('#trim'), signed(s.cfg.sync.trim));
  if (y.idle || !y.kind) text($('#ppos'), '');
  $$('[data-fine]').forEach(e => {
    e.disabled = y.kind !== 'mpv' || y.idle;
  });
  const v = y.vol;
  slider($('#pvol'), v == null ? 100 : v, v != null && !y.idle);
  $('#pvolnote').hidden = v != null && !y.idle;
  // where it is explained: settings, the start page and the bottom line
  text(
    $('#sctl'),
    y.kind === 'mpv'
      ? y.film.ready
        ? 'Connected, and it can read what you are playing.'
        : 'Connected. ' + (y.film.text || '')
      : y.kind === 'windows'
        ? 'Using basic Windows controls, which are slower and less exact.'
        : y.setup.on
          ? 'Set up, waiting for Plex. Close Plex completely and open it again.'
          : y.setup.found
            ? 'Not connected yet.'
            : 'Plex for Windows was not found on this PC.',
  );
  text($('#sprec'), y.setup.on ? 'Disconnect Plex' : 'Connect Plex');
  $('#sprecrow').hidden = !y.setup.found;
  $('#sprec').onclick = () => precise(!y.setup.on);
  $('#wrow').hidden = y.kind === 'mpv';
  $('#severy').value = s.cfg.sync.every;
  text($('#trim2'), Math.abs(s.cfg.sync.trim) < 0.01 ? 'None' : 'Plex ' + signed(s.cfg.sync.trim));
  $('#trim0').disabled = Math.abs(s.cfg.sync.trim) < 0.01;
  if ($('#swin').value !== s.cfg.sync.win) fillWin([]);
  const c = $('#plexcard'),
    cb = c.querySelector('button');
  c.classList.toggle('on', y.kind === 'mpv');
  text(
    c.querySelector('b'),
    y.kind === 'mpv'
      ? 'Plex is connected'
      : y.setup.on
        ? 'Plex is set up'
        : y.setup.found
          ? 'Connect Plex'
          : 'Plex for Windows was not found',
  );
  text(
    c.querySelector('small'),
    y.kind === 'mpv'
      ? 'Nothing else to do here.'
      : y.setup.on
        ? 'Close Plex completely and open it again. It connects by itself.'
        : y.setup.found
          ? 'Do this once, so the app can jump Plex to the right moment. You can undo it in Settings.'
          : 'Install it from plex.tv and open it once, then restart this app.',
  );
  cb.hidden = !y.setup.found || y.setup.on;
  text(cb, 'Connect Plex');
  cb.onclick = () => precise(true);
  text(
    $('#f-plex'),
    y.kind === 'mpv'
      ? 'Plex connected'
      : y.kind === 'windows'
        ? 'Plex, basic controls'
        : 'Plex not connected',
  );
  $('#f-plex').classList.toggle('on', !!y.kind);
}

/* ---- settings ---- */
function tab(t) {
  $$('[data-tab]').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === t));
  $$('[data-page]').forEach(p => {
    p.hidden = p.dataset.page !== t;
  });
  stopKey();
}
$$('[data-tab]').forEach(b => {
  b.onclick = () => tab(b.dataset.tab);
});
$$('[data-set]').forEach(b => {
  b.onclick = () => {
    tab(b.dataset.set);
    $('#settings').showModal();
  };
});
$('#settings').onclick = e => {
  if (e.target === $('#settings') || e.target.closest('.x')) $('#settings').close();
};
$('#settings').oncancel = e => {
  if (waiting) {
    e.preventDefault();
    stopKey();
  }
};
$('#settings').onclose = () => stopKey();
$('#severy').onchange = e => set({ sync: { every: +e.target.value } });
$('#swin').onchange = e => set({ sync: { win: e.target.value } });
$('#swin').onfocus = async () => {
  if (Date.now() - (fillWin.at || 0) > 3000) {
    fillWin.at = Date.now();
    fillWin((await ro.call('windows')).map(w => w.name));
  }
};
function fillWin(names) {
  const s = $('#swin'),
    w = st.cfg.sync.win;
  s.textContent = '';
  s.add(new Option('Find it for me', ''));
  for (const n of new Set([...(w ? [w] : []), ...names])) s.add(new Option(n, n));
  s.value = w;
}
$('#trim0').onclick = () => ro.call('fine', -st.cfg.sync.trim);
$('#disp').onchange = e => set({ displayId: +e.target.value });
$$('[data-theme-pick]').forEach(b => {
  b.onclick = () => set({ theme: b.dataset.themePick });
});
$('#rcrop').onclick = () => {
  ro.call('resetCrop');
  say('The boxes are back where they started.');
};
$('#rplace').onclick = () => {
  ro.call('resetPlace');
  say('The layout is back where it started.');
};
$('#repo').onclick = () => ro.call('repo');
$('#scopy').onclick = async () => {
  await ro.call('details');
  say('Details copied.');
};
$('#upd').onclick = async () => {
  const b = $('#upd');
  if (b.dataset.get) {
    ro.call('getNew');
    return;
  }
  b.disabled = true;
  text(b, 'Checking');
  const r = await ro.call('update');
  b.disabled = false;
  text($('#ver'), r.text);
  if (r.newer) {
    b.dataset.get = 1;
    b.classList.add('primary');
  }
  text(b, r.newer ? 'Get it' : 'Check again');
};
$('#vis').onclick = () => ro.call('hide', !st.hidden);
$('#edit').onclick = () => ro.call('edit', !st.editing);

/* ---- shortcuts ---- */
const KEYNAME = {
  sync: 'Sync now',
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
const nice = k =>
  k
    .replace('Control', 'Ctrl')
    .replace('Left', '←')
    .replace('Right', '→')
    .replace('Up', '↑')
    .replace('Down', '↓')
    .replace('Page↑', 'PageUp')
    .replace('Page↓', 'PageDown')
    .replace(/\+/g, ' + ');
let waiting = null;
const stopKey = () => {
  if (waiting) {
    waiting = null;
    if (st) drawKeys();
  }
};
function drawKeys() {
  const box = $('#keylist');
  box.textContent = '';
  for (const k of st.keys) {
    const r = document.createElement('div'),
      s = document.createElement('span'),
      b = document.createElement('button');
    r.className = 'key';
    s.textContent = KEYNAME[k.id];
    r.append(s);
    if (k.bad && waiting !== k.id) {
      const e = document.createElement('em');
      e.textContent = 'Used by another app';
      r.append(e);
    }
    if (k.own && waiting !== k.id) {
      const u = document.createElement('button');
      u.className = 'link';
      u.textContent = 'Undo';
      u.setAttribute('aria-label', 'Undo the change to ' + KEYNAME[k.id]);
      u.onclick = () => ro.call('key', { id: k.id }).then(say2);
      r.append(u);
    }
    b.className = 'btn' + (waiting === k.id ? ' wait' : '');
    b.textContent = waiting === k.id ? 'Press the keys' : nice(k.key);
    b.setAttribute('aria-label', `${KEYNAME[k.id]}: ${nice(k.key)}. Press to change`);
    b.onclick = () => {
      waiting = waiting === k.id ? null : k.id;
      drawKeys();
      if (waiting) $('#keylist .wait').focus();
    };
    r.append(b);
    box.append(r);
  }
}
addEventListener(
  'keydown',
  async e => {
    if (!waiting) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') {
      stopKey();
      return;
    }
    if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return;
    const c = e.code,
      key = /^Key[A-Z]$/.test(c)
        ? c[3]
        : /^Digit\d$/.test(c)
          ? c[5]
          : /^F\d+$/.test(c)
            ? c
            : /^Numpad\d$/.test(c)
              ? 'num' + c[6]
              : /^Arrow/.test(c)
                ? c.slice(5)
                : ['Space', 'PageUp', 'PageDown', 'Home', 'End', 'Insert', 'Delete'].includes(c)
                  ? c
                  : null,
      id = waiting;
    if (!key) return;
    const r = await ro.call('key', {
      id,
      key: [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift', key].filter(Boolean).join('+'),
    });
    if (r && r.error) say(r.error);
    else stopKey();
  },
  true,
);

/* ---- draw everything from the app's state ---- */
let was = null,
  keysWas = '';
function render(s) {
  if (drag) {
    s.cfg.crop = st.cfg.crop;
    s.cfg.place = st.cfg.place;
  }
  st = s;
  document.documentElement.dataset.theme = s.cfg.theme;
  strip.colors();
  $$('[data-theme-pick]').forEach(b => b.setAttribute('aria-pressed', b.dataset.themePick === s.cfg.theme));
  const start = !s.source;
  document.body.classList.toggle('start', start);
  $('#pick').hidden = !start && !choosing;
  if (start && was !== 'none') {
    was = 'none';
    windows();
    $('#stage').classList.remove('on');
  }
  if (s.source) {
    const key = s.source.kind + (s.source.id || '');
    if (was !== key) {
      was = key;
      $('#stage').classList.remove('on');
      show(view);
    }
    text($('#srcname'), s.source.kind === 'window' ? s.source.name : 'Link opened in this app');
    $('#srcname').title = $('#srcname').textContent;
  }
  if (document.activeElement !== $('#url')) $('#url').value = s.cfg.url;
  text($('#setupname'), s.cfg.setup);
  drawBoxes();
  for (const k in LOOK) {
    const [a, b] = LOOK[k],
      el = $('#' + k),
      v = s.cfg.look[a][b];
    if (el.type === 'checkbox') el.checked = v;
    else {
      if (document.activeElement !== el) el.value = v;
      track(el);
    }
  }
  $('#cback').disabled = !s.cfg.look.chat.cut;
  track($('#cback'));
  $$('[data-eye]').forEach(b => {
    const on = s.cfg.look[b.dataset.eye].on,
      n = b.dataset.eye === 'face' ? 'reactor' : 'chat';
    icon(b, on ? 'eye' : 'eyeoff');
    b.title = `${on ? 'Hide' : 'Show'} the ${n}`;
    b.setAttribute('aria-label', b.title);
  });
  const d = $('#disp'),
    sig = JSON.stringify(s.displays);
  if (d.dataset.sig !== sig) {
    d.dataset.sig = sig;
    d.textContent = '';
    for (const x of s.displays) d.add(new Option(x.label, x.id));
  }
  d.value = display().id;
  text($('#vis'), s.hidden ? 'Show overlay' : 'Hide overlay');
  $('#hiddenmsg').hidden = !s.hidden;
  $('#screen').classList.toggle('off', s.hidden);
  text($('#edit'), s.editing ? 'Done moving' : 'Move on real screen');
  text(
    $('#eng'),
    s.engine in ENG ? ENG[s.engine] : 'The cutout could not start on this PC, so the whole box is shown.',
  );
  text(
    $('#f-eng'),
    {
      starting: 'Getting the cutout ready',
      gpu: 'Cutting out on your graphics card',
      cpu: 'Cutting out without your graphics card',
    }[s.engine] || 'Cutout off',
  );
  const ks = JSON.stringify(s.keys);
  if (ks !== keysWas) {
    keysWas = ks;
    if (!waiting) drawKeys();
    const k = id => nice(s.keys.find(x => x.id === id).key).replace(/ /g, '');
    text($('#f-keys'), `${k('sync')} to sync, ${k('hide')} to hide, ${k('edit')} to move things`);
  }
  if (!$('#upd').dataset.get && $('#upd').textContent.startsWith('Check for'))
    text($('#ver'), 'Version ' + s.version);
  showPlay(s.play);
  renderSync(s);
  fit();
}
ro.on('state', render);
ro.on('play', p => {
  st.play = p;
  showPlay(p);
});
ro.on('note', say);
const WIN = 'Keep that window open. It can sit on another monitor.';
setInterval(() => {
  if (!st || !st.source) return;
  const dead = gotPic && Date.now() - gotPic > 4000,
    win = st.source.kind === 'window';
  if (dead || !gotPic) {
    $('#stage').classList.remove('on');
    text(
      $('#empty'),
      win ? 'No picture from that window. Keep it open and not minimized.' : 'Waiting for the video',
    );
  }
  text($('#winhint'), win ? WIN : '');
  if (gotPlex && Date.now() - gotPlex > 4000) {
    gotPlex = 0;
    $('#plexpic').hidden = true;
    $('#screenname').hidden = false;
  }
}, 1000);
select('face');
show('side');
ro.call('state').then(render);
