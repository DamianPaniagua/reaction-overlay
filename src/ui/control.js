import { Strip } from './strip.js';
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
let st, vw = 960, vh = 540, gotPic = 0, view = 'cut', piece = 'face', choosing = false, drag = null;
const say = t => { const n = $('#note'); n.textContent = t; n.classList.add('show'); clearTimeout(say.t); say.t = setTimeout(() => n.classList.remove('show'), 5500); };
const icon = (b, n) => b.querySelector('use').setAttribute('href', '#i-' + n);
const lim = (x, a, b) => Math.min(b, Math.max(a, x));

/* ---- start: choose where the reaction is ---- */
async function windows() {
  const box = $('#wins'); if (!box.children.length) box.innerHTML = '<p>Looking for open windows</p>';
  const l = await ro.call('windows', { thumbs: true }); box.textContent = '';
  if (!l.length) { const p = document.createElement('p'); p.textContent = 'No windows found. Open the reaction in your browser, then press Refresh.'; box.append(p); }
  for (const w of l) {
    const b = document.createElement('button'), s = document.createElement('span'); let i;
    if (w.thumb) { i = new Image(); i.src = w.thumb; i.alt = ''; } else { i = document.createElement('div'); i.className = 'noimg'; }
    s.textContent = w.name; b.append(i, s); b.setAttribute('role', 'listitem'); b.onclick = () => { choosing = false; ro.call('useWindow', { id: w.id, name: w.name }); }; box.append(b);
  }
}
$('#refresh').onclick = windows;
$('#linkform').onsubmit = async e => { e.preventDefault(); const r = await ro.call('open', $('#url').value); if (r && r.error) say(r.error); else { choosing = false; render(st); } };
$('#change').onclick = () => { choosing = true; render(st); windows(); };
$('#cancel').onclick = () => { choosing = false; render(st); };

/* ---- views ---- */
const HINT = { cut: 'Drag each box onto its part of the picture. Pull the dot to resize.', screen: 'Drag things where you want them over Plex. This is a small copy of your screen.' };
function show(v) {
  view = v; $('#v-cut').setAttribute('aria-selected', v === 'cut'); $('#v-screen').setAttribute('aria-selected', v === 'screen');
  $('#stage').hidden = v !== 'cut'; $('#screen').hidden = v !== 'screen'; $('#hint').textContent = HINT[v]; ro.call('want', { pieces: v === 'screen' }); fit();
}
$('#v-cut').onclick = () => show('cut'); $('#v-screen').onclick = () => show('screen');
function display() { return st.displays.find(d => d.id === st.cfg.displayId) || st.displays.find(d => d.main) || st.displays[0]; }
function fit() {
  if (!st) return; const r = $('#view').getBoundingClientRect(), W = r.width - 28, H = r.height - 28; if (W < 10 || H < 10) return;
  const set = (el, w, h) => { const k = Math.min(W / w, H / h); el.style.width = w * k + 'px'; el.style.height = h * k + 'px'; };
  set($('#stage'), vw, vh); const d = display(); set($('#screen'), d.w, d.h); placePieces();
}
new ResizeObserver(() => requestAnimationFrame(fit)).observe($('#view'));
function select(p) { piece = p; $$('[data-p]').forEach(b => b.setAttribute('aria-selected', b.dataset.p === p)); $$('[data-for]').forEach(d => { d.hidden = d.dataset.for !== p; }); $$('.box,.piece').forEach(b => b.classList.toggle('sel', b.dataset.id === p)); }
$$('[data-p]').forEach(b => { b.onclick = () => select(b.dataset.p); });

/* ---- the reaction's picture and its boxes ---- */
const cx = $('#pic').getContext('2d');
ro.on('thumb', async buf => {
  const b = await createImageBitmap(new Blob([buf], { type: 'image/jpeg' }));
  if (b.width !== vw || b.height !== vh) { vw = $('#pic').width = b.width; vh = $('#pic').height = b.height; fit(); }
  cx.drawImage(b, 0, 0); b.close(); gotPic = Date.now(); $('#stage').classList.add('on');
});
const pct = (el, o) => { for (const [k, p] of [['x', 'left'], ['y', 'top'], ['w', 'width'], ['h', 'height']]) el.style[p] = o[k] * 100 + '%'; };
const drawBoxes = () => $$('.box').forEach(b => pct(b, st.cfg.crop[b.dataset.id]));
let sendT; const later = p => { clearTimeout(sendT); sendT = setTimeout(() => ro.call('set', p), 50); };
function setCrop(id, c) { c.w = lim(c.w, .04, 1); c.h = lim(c.h, .04, 1); c.x = lim(c.x, 0, 1 - c.w); c.y = lim(c.y, 0, 1 - c.h); st.cfg.crop[id] = c; drawBoxes(); placePieces(); later({ crop: { [id]: c } }); }

/* ---- small copy of the real screen ---- */
const pieceH = id => { const d = display(), c = st.cfg.crop[id], p = st.cfg.place[id]; return p.w * d.w * (c.h * vh) / (c.w * vw) / d.h; };
function placePieces() { if (st) $$('.piece').forEach(el => { const id = el.dataset.id, p = st.cfg.place[id]; pct(el, { ...p, h: pieceH(id) }); el.hidden = !st.cfg.look[id].on; }); }
function setPlace(id, p) { p.w = lim(p.w, .05, .95); const now = st.cfg.place[id]; st.cfg.place[id] = p; const h = pieceH(id); st.cfg.place[id] = now; p.x = lim(p.x, .04 - p.w, .96); p.y = lim(p.y, .04 - h, .96); st.cfg.place[id] = p; placePieces(); later({ place: { [id]: p } }); }
ro.on('piece', async p => { const c = $(`.piece[data-id=${p.id}] canvas`), b = await createImageBitmap(new Blob([p.buf], { type: 'image/webp' })); if (c.width !== b.width || c.height !== b.height) { c.width = b.width; c.height = b.height; } const g = c.getContext('2d'); g.clearRect(0, 0, c.width, c.height); g.drawImage(b, 0, 0); b.close(); });

/* ---- dragging, for both views ---- */
for (const el of $$('.box,.piece')) {
  const id = el.dataset.id, isBox = el.classList.contains('box'), area = isBox ? $('#stage') : $('#screen'), get = () => ({ ...(isBox ? st.cfg.crop[id] : st.cfg.place[id]) }), set = isBox ? setCrop : setPlace;
  el.onpointerdown = e => { el.setPointerCapture(e.pointerId); select(id); drag = { el, size: e.target.tagName === 'I', x: e.clientX, y: e.clientY, c: get() }; };
  el.onpointermove = e => { if (!drag || drag.el !== el) return; const r = area.getBoundingClientRect(), dx = (e.clientX - drag.x) / r.width, dy = (e.clientY - drag.y) / r.height, c = { ...drag.c };
    if (!drag.size) { c.x += dx; c.y += dy; } else if (isBox) { c.w = Math.min(c.w + dx, 1 - c.x); c.h = Math.min(c.h + dy, 1 - c.y); } else c.w += dx;
    set(id, c); };
  el.onpointerup = el.onpointercancel = () => { drag = null; };
  el.onfocus = () => select(id);
  el.onkeydown = e => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d || e.ctrlKey) return; e.preventDefault(); const c = get(); if (e.shiftKey) { c.w += d[0] * .005; if (isBox) c.h += d[1] * .005; } else { c.x += d[0] * .005; c.y += d[1] * .005; } set(id, c); };
  if (!isBox) el.onwheel = e => { const c = get(); c.w *= e.deltaY < 0 ? 1.04 : 1 / 1.04; set(id, c); };
}

/* ---- playback, only when the link is open in this app ---- */
$('#pp').onclick = () => ro.call('drive', { cmd: 'toggle' });
$$('[data-s]').forEach(b => { b.onclick = () => ro.call('drive', { cmd: 'seek', arg: +b.dataset.s }); });
$('#vol').onchange = e => ro.call('drive', { cmd: 'vol', arg: +e.target.value });
$('#fill').onclick = () => ro.call('drive', { cmd: 'fill' }); $('#show').onclick = () => ro.call('usePlayer');
const hms = s => { s = Math.max(0, Math.floor(s)); return [s / 3600 | 0, (s / 60 | 0) % 60, s % 60].map((n, i) => i ? String(n).padStart(2, '0') : n).join(':').replace(/^0:/, ''); };
const track = el => el.style.setProperty('--f', (el.value - el.min) / (el.max - el.min) * 100 + '%');
function showPlay(p) {
  const mine = st.source && st.source.kind === 'player'; $('#transport').hidden = $('#show').hidden = !mine; $('#fill').hidden = !mine || !p; if (!mine) return;
  $('#time').textContent = !p ? 'Sign in if you need to, then start the video' : p.err ? 'This site will not play here. Play it in your browser and pick that window.' : `${hms(p.t)}${p.d ? ' of ' + hms(p.d) : ', live'}`;
  $('#pp').disabled = !p; icon($('#pp'), p && !p.paused ? 'pause' : 'play'); $('#pp').setAttribute('aria-label', p && !p.paused ? 'Pause' : 'Play');
  $('#fill').textContent = p && p.filled ? 'Back to the page' : 'Fill the window with the video'; $('#fill').classList.toggle('main', !!p && !p.filled);
  if (p && document.activeElement !== $('#vol')) { $('#vol').value = p.vol; track($('#vol')); }
}

/* ---- look ---- */
const LOOK = { fon: ['face', 'on'], fcut: ['face', 'cut'], fop: ['face', 'opacity'], con: ['chat', 'on'], ccut: ['chat', 'cut'], cback: ['chat', 'backdrop'], cop: ['chat', 'opacity'] };
for (const k in LOOK) $('#' + k).oninput = e => { const [a, b] = LOOK[k], t = e.target; if (t.type === 'range') track(t); ro.call('set', { look: { [a]: { [b]: t.type === 'checkbox' ? t.checked : +t.value } } }); };
const ENG = { starting: 'Getting the cutout ready', gpu: '', cpu: 'Your graphics card is not being used, so this may stutter. Turning the cutout off helps.' };

/* ---- sync ---- */
const strip = new Strip($('#strip'));
ro.on('syncStats', d => strip.update(d));
ro.on('pair', p => { const c = $('#mhis').getContext('2d'), d = c.createImageData(64, 36); for (let i = 0; i < 2304; i++) { const g = p.his[i]; d.data.set([g, g, g, 255], i * 4); } c.putImageData(d, 0, 0); });
let next = null; $('#snow').onclick = () => next && next();
$('#sauto').onchange = e => ro.call('set', { sync: { auto: e.target.checked } });
async function precise(on) { const r = await ro.call('precise', on); say(r.error || (on ? 'Now close Plex completely and open it again.' : 'Turned off. Close Plex completely and open it again.')); }
function renderSync(s) {
  const y = s.sync, b = $('#snow'), busy = ['find', 'move'].includes(y.msg.phase); let main = y.msg.text, sub = '', label = 'Sync now', phase = y.msg.phase; next = () => ro.call('syncNow'); let can = true;
  if (!y.setup.found && !y.kind) { sub = 'Plex for Windows was not found on this PC. Install it and open it once, then restart this app.'; }
  else if (y.setup.found && !y.setup.on) { main = 'Connect Plex first'; sub = 'This lets the app jump Plex to the exact frame. It adds one line to a Plex settings file, and you can undo it in Settings.'; label = 'Connect Plex'; next = () => precise(true); phase = 'off'; }
  else if (y.watching && !y.kind) { main = 'Plex is not connected'; sub = 'Close Plex completely and open it again. It connects by itself.'; phase = 'off'; }
  else if (y.kind === 'mpv' && y.idle) { main = 'Plex is connected'; sub = 'Start the same episode or movie in Plex.'; phase = 'off'; can = false; }
  else if (!main) { main = 'Ready to sync'; sub = 'Start the same episode in Plex, within a few minutes of the reaction.'; }
  else if (y.film.note) sub = y.film.note;
  $('#sync').dataset.phase = phase; $('#smsg').textContent = main; $('#ssub').textContent = sub; b.textContent = busy ? 'Start over' : label; b.disabled = !can; b.classList.toggle('main', !busy);
  $('#sauto').checked = s.cfg.sync.auto; strip.set(phase, y.kind);
  $('#sctl').textContent = y.kind === 'mpv' ? (y.film.ready ? 'Connected, and it can read what you are playing.' : 'Connected. ' + (y.film.text || '')) : y.kind === 'windows' ? 'Using basic Windows controls, which are slower and less exact.' : y.setup.on ? 'Set up, waiting for Plex. Close Plex completely and open it again.' : y.setup.found ? 'Not connected yet.' : 'Plex for Windows was not found on this PC.';
  $('#sprec').textContent = y.setup.on ? 'Disconnect Plex' : 'Connect Plex'; $('#sprec').hidden = !y.setup.found; $('#sprec').onclick = () => precise(!y.setup.on); $('#wrow').hidden = y.kind === 'mpv';
  $('#severy').value = s.cfg.sync.every; $('#trimrow').hidden = Math.abs(s.cfg.sync.trim) < .01; $('#trim').textContent = `${s.cfg.sync.trim > 0 ? '+' : ''}${s.cfg.sync.trim.toFixed(2)}s`; if ($('#swin').value !== s.cfg.sync.win) fillWin([]);
}

/* ---- settings and shortcuts ---- */
for (const [b, d] of [['#openkeys', '#keys'], ['#openset', '#settings']]) { $(b).onclick = () => $(d).showModal(); $(d).onclick = e => { if (e.target === $(d) || e.target.closest('.x')) $(d).close(); }; }
$('#severy').onchange = e => ro.call('set', { sync: { every: +e.target.value } });
$('#swin').onchange = e => ro.call('set', { sync: { win: e.target.value } });
$('#swin').onfocus = async () => { if (Date.now() - (fillWin.at || 0) > 3000) { fillWin.at = Date.now(); fillWin((await ro.call('windows')).map(w => w.name)); } };
function fillWin(names) { const s = $('#swin'), w = st.cfg.sync.win; s.textContent = ''; s.add(new Option('Find it for me', '')); for (const n of new Set([...(w ? [w] : []), ...names])) s.add(new Option(n, n)); s.value = w; }
$('#trim0').onclick = () => ro.call('set', { sync: { trim: 0 } });
$('#disp').onchange = e => ro.call('set', { displayId: +e.target.value });
$('#rcrop').onclick = () => ro.call('resetCrop'); $('#rplace').onclick = () => ro.call('resetPlace'); $('#repo').onclick = () => ro.call('repo');
$('#scopy').onclick = async () => { await ro.call('details'); say('Details copied.'); };
$('#vis').onchange = e => ro.call('hide', !e.target.checked);
$('#edit').onclick = () => ro.call('edit', !st.editing);

/* ---- draw everything from the app's state ---- */
let was = null;
function render(s) {
  if (drag) { s.cfg.crop = st.cfg.crop; s.cfg.place = st.cfg.place; } st = s;
  const start = !s.source || choosing; $('#welcome').hidden = !start; $('#work').hidden = $('aside').hidden = start; $('#srcchip').hidden = start; $('#cancel').hidden = !(choosing && s.source);
  if (!s.source && was !== 'none') { was = 'none'; windows(); $('#stage').classList.remove('on'); }
  if (s.source) { const key = s.source.kind + (s.source.id || ''); if (was !== key) { was = key; $('#stage').classList.remove('on'); show('cut'); } $('#srcname').textContent = s.source.kind === 'window' ? s.source.name : 'Link opened in this app'; }
  if (document.activeElement !== $('#url')) $('#url').value = s.cfg.url;
  drawBoxes();
  for (const k in LOOK) { const [a, b] = LOOK[k], el = $('#' + k), v = s.cfg.look[a][b]; if (el.type === 'checkbox') el.checked = v; else if (document.activeElement !== el) { el.value = v; track(el); } }
  $('#cback').disabled = !s.cfg.look.chat.cut;
  const d = $('#disp'), sig = JSON.stringify(s.displays); if (d.dataset.sig !== sig) { d.dataset.sig = sig; d.textContent = ''; for (const x of s.displays) d.add(new Option(x.label, x.id)); } d.value = display().id;
  $('#vis').checked = !s.hidden; $('#edit').textContent = s.editing ? 'Done moving' : 'Move things on the real screen'; $('#edit').classList.toggle('main', s.editing);
  $('#eng').textContent = s.engine in ENG ? ENG[s.engine] : 'The cutout could not start on this PC, so the whole box is shown.'; $('#eng').hidden = !$('#eng').textContent;
  $$('dl [data-k]').forEach(t => t.classList.toggle('bad', t.dataset.k.split(' ').some(k => s.badKeys.includes(k)))); $('#ver').textContent = 'Version ' + s.version;
  showPlay(s.play); renderSync(s); fit();
}
ro.on('state', render); ro.on('play', p => { st.play = p; showPlay(p); }); ro.on('note', say);
setInterval(() => { if (st && st.source && gotPic && Date.now() - gotPic > 4000) { $('#stage').classList.remove('on'); $('#empty').textContent = st.source.kind === 'window' ? 'No picture from that window. Keep it open and not minimized.' : 'Waiting for the video'; } }, 2000);
select('face'); ro.call('state').then(render);
