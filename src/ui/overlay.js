import { pieceMenu, closeMenu } from './menu.js';
const $ = s => document.querySelector(s);
const v = $('#v');
let st = null,
  preview = false,
  stream = null,
  wantStream = false;

/* ---------- drawing ---------- */
const VS = `#version 300 es
in vec2 p; out vec2 q; void main(){ q=vec2(p.x*.5+.5,.5-p.y*.5); gl_Position=vec4(p,0.,1.);}`;
const FS = `#version 300 es
precision highp float; in vec2 q; out vec4 o;
uniform sampler2D img,mask; uniform vec4 crop; uniform vec2 px; uniform int mode; uniform float op,back,rad;
vec3 at(vec2 u){ return texture(img, crop.xy+clamp(u,0.,1.)*crop.zw).rgb; }
float ink(vec2 u){ vec3 c=at(u); return smoothstep(.20,.42,max(c.r,max(c.g,c.b))); }
float box(){ vec2 d=abs(q-.5)*px-(px*.5-rad); return clamp(.5-(length(max(d,0.))-rad),0.,1.); }
void main(){
  vec3 c=at(q);
  if(mode==1){            // person cut out, soft at the sides so an edge never looks sliced
    float a=smoothstep(.22,.92,texture(mask,q).r);
    a*=smoothstep(0.,.02,q.x)*smoothstep(0.,.02,1.-q.x)*smoothstep(0.,.015,q.y)*smoothstep(0.,.07,1.-q.y);
    o=vec4(c*a,a);
  } else if(mode==2){     // chat: keep the writing, drop the dark panel, add a small shadow
    float k=ink(q), s=0.;
    for(int i=0;i<8;i++){ float t=float(i)*.7854; s=max(s,ink(q+vec2(cos(t),sin(t))*1.6/px)); }
    float a=max(max(k,s*.62),back)*box();
    o=vec4(c*k*box(),a);
  } else { float a=box(); o=vec4(c*a,a); }
  o*=op;
}`;
class Panel {
  constructor(id) {
    this.id = id;
    this.el = $('#' + id);
    this.cv = this.el.querySelector('canvas');
    const g = (this.g = this.cv.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      powerPreference: 'high-performance',
    }));
    const pr = g.createProgram();
    for (const [t, s] of [
      [g.VERTEX_SHADER, VS],
      [g.FRAGMENT_SHADER, FS],
    ]) {
      const h = g.createShader(t);
      g.shaderSource(h, s);
      g.compileShader(h);
      if (!g.getShaderParameter(h, g.COMPILE_STATUS)) throw new Error(g.getShaderInfoLog(h));
      g.attachShader(pr, h);
    }
    g.linkProgram(pr);
    g.useProgram(pr);
    g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer());
    g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), g.STATIC_DRAW);
    const a = g.getAttribLocation(pr, 'p');
    g.enableVertexAttribArray(a);
    g.vertexAttribPointer(a, 2, g.FLOAT, false, 0, 0);
    this.u = Object.fromEntries(
      ['img', 'mask', 'crop', 'px', 'mode', 'op', 'back', 'rad'].map(n => [n, g.getUniformLocation(pr, n)]),
    );
    this.tex = [0, 1].map(i => {
      const t = g.createTexture();
      g.activeTexture(g.TEXTURE0 + i);
      g.bindTexture(g.TEXTURE_2D, t);
      for (const [k, w] of [
        [g.TEXTURE_MIN_FILTER, g.LINEAR],
        [g.TEXTURE_MAG_FILTER, g.LINEAR],
        [g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE],
        [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE],
      ])
        g.texParameteri(g.TEXTURE_2D, k, w);
      return t;
    });
    g.uniform1i(this.u.img, 0);
    g.uniform1i(this.u.mask, 1);
    g.pixelStorei(g.UNPACK_ALIGNMENT, 1);
    this.w = this.h = 0;
    this.ok = false;
  }
  layout() {
    const c = st.cfg.crop[this.id],
      p = st.cfg.place[this.id],
      vw = v.videoWidth || 1920,
      vh = v.videoHeight || 1080;
    this.w = p.w * innerWidth;
    this.h = (this.w * (c.h * vh)) / (c.w * vw);
    Object.assign(this.el.style, {
      left: p.x * innerWidth + 'px',
      top: p.y * innerHeight + 'px',
      width: this.w + 'px',
      height: this.h + 'px',
      display: st.cfg.look[this.id].on && stream ? 'block' : 'none',
    });
    this.el.classList.toggle('flip', !!st.cfg.look[this.id].flip);
    this.el.querySelector('.fr').classList.toggle('in', p.y * innerHeight < 34);
    const W = Math.max(2, Math.round(this.w * devicePixelRatio)),
      H = Math.max(2, Math.round(this.h * devicePixelRatio));
    if (this.cv.width !== W || this.cv.height !== H) {
      this.cv.width = W;
      this.cv.height = H;
      this.ok = false;
    }
  }
  // The control window shows small live copies while things are being arranged.
  async share() {
    const t = performance.now();
    if (!wantPieces || !preview || t - (this.shared || 0) < 160) return;
    this.shared = t;
    const w = Math.min(420, this.cv.width),
      h = Math.max(1, Math.round((w * this.cv.height) / this.cv.width)),
      b = await createImageBitmap(this.cv, { resizeWidth: w, resizeHeight: h, resizeQuality: 'medium' });
    const c = new OffscreenCanvas(w, h);
    c.getContext('2d').drawImage(b, 0, 0);
    b.close();
    ro.call('piece', {
      id: this.id,
      buf: await (await c.convertToBlob({ type: 'image/webp', quality: 0.85 })).arrayBuffer(),
    });
  }
  draw(img, mode, mask, c = st.cfg.crop[this.id]) {
    const g = this.g,
      l = st.cfg.look[this.id];
    g.viewport(0, 0, this.cv.width, this.cv.height);
    g.activeTexture(g.TEXTURE0);
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, img);
    if (mask) {
      g.activeTexture(g.TEXTURE1);
      g.texImage2D(g.TEXTURE_2D, 0, g.R8, 384, 384, 0, g.RED, g.UNSIGNED_BYTE, mask);
    }
    g.uniform4f(this.u.crop, c.x, c.y, c.w, c.h);
    g.uniform2f(this.u.px, this.cv.width, this.cv.height);
    g.uniform1i(this.u.mode, mode);
    g.uniform1f(this.u.op, l.opacity);
    g.uniform1f(this.u.back, l.backdrop || 0);
    g.uniform1f(this.u.rad, 10 * devicePixelRatio);
    g.clearColor(0, 0, 0, 0);
    g.clear(g.COLOR_BUFFER_BIT);
    g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
    this.ok = true;
    this.share();
  }
}
const face = new Panel('face'),
  chat = new Panel('chat'),
  panels = [face, chat];

/* ---------- person cutout ---------- */
let worker,
  cutReady = false,
  busy = null,
  seq = 0,
  slow = 0;
window.stats = { frames: 0, cut: 0, ms: 0 };
function startWorker() {
  worker = new Worker('matte-worker.js', { type: 'module' });
  worker.onmessage = ({ data: d }) => {
    if (d.ready) {
      cutReady = true;
      ro.call('engine', d.ready);
      if (d.why) console.warn('gpu cutout off:', d.why);
      return;
    }
    if (d.failed) {
      ro.call('engine', 'failed: ' + d.failed);
      return;
    }
    if (!busy || busy.id !== d.id) return;
    const b = busy;
    busy = null;
    if (d.mask) {
      if (st.cfg.look.face.cut && stream) face.draw(b.frame, 1, d.mask, b.c);
      stats.cut++;
      stats.ms = d.ms;
      slow = 0;
    } else if (++slow > 5) {
      cutReady = false;
      ro.call('engine', 'failed: ' + d.err);
    }
    b.frame.close();
  };
  worker.onerror = e => {
    cutReady = false;
    ro.call('engine', 'failed: ' + (e.message || 'could not start'));
  };
}
startWorker();

/* ---------- each new picture from the stream ---------- */
let lastChat = 0;
function onFrame(now) {
  v.requestVideoFrameCallback(onFrame);
  if (!st || !stream || !v.videoWidth) return;
  stats.frames++;
  grabFilm();
  if (v.videoWidth !== onFrame.w || v.videoHeight !== onFrame.h) {
    onFrame.w = v.videoWidth;
    onFrame.h = v.videoHeight;
    panels.forEach(p => p.layout());
  }
  const L = st.cfg.look;
  if (L.face.on) {
    if (L.face.cut && cutReady) {
      if (!busy) {
        const frame = new VideoFrame(v),
          copy = frame.clone(),
          c = { ...st.cfg.crop.face };
        busy = { id: ++seq, frame, c };
        worker.postMessage({ id: seq, frame: copy, c }, [copy]);
      }
    } else face.draw(v, 0);
  }
  if (L.chat.on && now - lastChat > 45) {
    lastChat = now;
    chat.draw(v, L.chat.cut ? 2 : 0);
  }
}
v.requestVideoFrameCallback(onFrame);
// A paused stream sends no new pictures, so redraw when a setting changes.
function redraw() {
  if (!stream || v.readyState < 2) return;
  const L = st.cfg.look;
  if (L.chat.on) chat.draw(v, L.chat.cut ? 2 : 0);
  if (L.face.on) {
    if (!(L.face.cut && cutReady)) face.draw(v, 0);
    else if (!busy) {
      const frame = new VideoFrame(v),
        copy = frame.clone(),
        c = { ...st.cfg.crop.face };
      busy = { id: ++seq, frame, c };
      worker.postMessage({ id: seq, frame: copy, c }, [copy]);
    }
  }
}

/* ---------- small preview for the control window ---------- */
const tc = new OffscreenCanvas(960, 540),
  tx = tc.getContext('2d');
setInterval(async () => {
  if (!preview || !stream || v.readyState < 2) return;
  const h = Math.round((960 * v.videoHeight) / v.videoWidth);
  if (tc.height !== h) tc.height = h;
  tx.drawImage(v, 0, 0, 960, h);
  const b = await tc.convertToBlob({ type: 'image/jpeg', quality: 0.72 });
  ro.call('thumb', await b.arrayBuffer());
}, 200);

/* ---------- capture ---------- */
function stop() {
  wantStream = false;
  if (stream) {
    stream.getTracks().forEach(t => {
      t.onended = null;
      t.stop();
    });
    stream = null;
    v.srcObject = null;
  }
  if (st) panels.forEach(p => p.layout());
}
window.startCapture = async tab => {
  stop();
  wantStream = true;
  try {
    const s = await navigator.mediaDevices.getDisplayMedia({
      audio: false,
      video: {
        width: { max: tab ? 1920 : 2560 },
        height: { max: tab ? 1080 : 1440 },
        frameRate: { ideal: 60, max: 60 },
        cursor: 'never',
      },
    });
    if (!wantStream) {
      s.getTracks().forEach(t => t.stop());
      return;
    }
    stream = s;
    s.getVideoTracks()[0].onended = () => {
      if (wantStream) {
        stream = null;
        panels.forEach(p => p.layout());
        ro.call('captureLost');
      }
    };
    v.srcObject = s;
    await v.play();
    worker.postMessage({ reset: true });
    panels.forEach(p => p.layout());
    syncCfg();
  } catch (e) {
    ro.call('note', 'Could not grab that picture (' + (e.message || e.name) + '). Pick the source again.');
  }
};

/* ---------- keeping Plex and the reactor's film together ---------- */
const v2 = $('#v2');
let plexStream = null,
  sync = null;
function grabber() {
  // small grey copy of part of a video
  const a = new OffscreenCanvas(256, 144),
    ax = a.getContext('2d'),
    b = new OffscreenCanvas(64, 36),
    bx = b.getContext('2d', { willReadFrequently: true });
  ax.imageSmoothingQuality = 'medium';
  bx.imageSmoothingQuality = 'high';
  return (v, c) => {
    const W = v.videoWidth,
      H = v.videoHeight;
    ax.drawImage(v, c.x * W, c.y * H, c.w * W, c.h * H, 0, 0, 256, 144);
    bx.drawImage(a, 0, 0, 64, 36);
    const d = bx.getImageData(0, 0, 64, 36).data,
      g = new Uint8Array(2304);
    for (let i = 0, j = 0; i < 2304; i++, j += 4) g[i] = (d[j] * 77 + d[j + 1] * 150 + d[j + 2] * 29) >> 8;
    return g;
  };
}
const grabR = grabber(),
  grabP = grabber(),
  secs = () => Date.now() / 1000;
let lastR = 0,
  lastP = 0;
function startSync() {
  if (sync) return;
  sync = new Worker('sync-worker.js', { type: 'module' });
  syncCfg.sent = '';
  sync.onmessage = ({ data: d }) => {
    if (d.plex) ro.call('plexCmd', { c: d.plex, a: d.a });
    else if (d.react) ro.call('reactCmd', { c: d.react, a: d.a });
    else if (d.say) ro.call('syncSay', d.say);
    else if ('trim' in d) ro.call('set', { sync: { trim: d.trim } });
    else if ('gap' in d) {
      stats.sync = d;
      ro.call('syncStats', d);
    } else if (d.pair) ro.call('pair', { his: d.pair[0], plex: d.pair[1] });
    else if (d.film)
      ro.call('film', d.film).then(
        f => sync.postMessage({ filmGot: { ...f, id: d.film.id } }),
        () => sync.postMessage({ filmGot: { n: 0, id: d.film.id } }),
      );
  };
  sync.onerror = e => ro.call('note', 'Sync stopped: ' + e.message);
  syncCfg();
  if (st.play) sync.postMessage({ play: st.play });
  if (plexNow) sync.postMessage({ plexState: plexNow });
  if (filmNow) sync.postMessage({ filmState: filmNow });
}
let plexNow = null,
  filmNow = null,
  lastMini = 0;
function syncCfg() {
  if (!sync || !st) return;
  const c = {
      box: JSON.stringify(st.cfg.crop.film),
      auto: st.cfg.sync.auto,
      every: st.cfg.sync.every,
      trim: st.cfg.sync.trim,
      source: stream && st.source ? st.source.kind : null,
    },
    j = JSON.stringify(c);
  if (j !== syncCfg.sent) {
    syncCfg.sent = j;
    sync.postMessage({ cfg: c });
  }
}
function grabFilm() {
  const t = secs();
  if (!sync || t - lastR < 0.025) return;
  lastR = t;
  const r = grabR(v, st.cfg.crop.film);
  if (preview && t - lastMini > 0.4) {
    lastMini = t;
    ro.call('pair', { his: r.slice() });
  }
  sync.postMessage({ r, t }, [r.buffer]);
}
const pc = new OffscreenCanvas(640, 360),
  px = pc.getContext('2d');
let lastShow = 0;
async function showPlex(t) {
  if (!preview || !wantPieces || t - lastShow < 0.2) return;
  lastShow = t;
  const h = Math.round((640 * v2.videoHeight) / v2.videoWidth) || 360;
  if (pc.height !== h) pc.height = h;
  px.drawImage(v2, 0, 0, 640, h);
  ro.call('plexThumb', await (await pc.convertToBlob({ type: 'image/jpeg', quality: 0.7 })).arrayBuffer());
}
function onPlexFrame() {
  v2.requestVideoFrameCallback(onPlexFrame);
  const t = secs();
  if (plexStream && v2.videoWidth) showPlex(t);
  if (!sync || !plexStream || !v2.videoWidth || t - lastP < 0.02) return;
  lastP = t;
  const p = grabP(v2, { x: 0, y: 0, w: 1, h: 1 });
  sync.postMessage({ p, t }, [p.buffer]);
}
v2.requestVideoFrameCallback(onPlexFrame);
window.startPlex = async () => {
  if (plexStream) {
    plexStream.getTracks().forEach(t => {
      t.onended = null;
      t.stop();
    });
    plexStream = null;
  }
  try {
    const s = await navigator.mediaDevices.getDisplayMedia({
      audio: false,
      video: {
        width: { max: 960 },
        height: { max: 540 },
        frameRate: { ideal: 60, max: 60 },
        cursor: 'never',
      },
    });
    plexStream = s;
    s.getVideoTracks()[0].onended = () => {
      plexStream = null;
      ro.call('plexLost');
    };
    v2.srcObject = s;
    await v2.play();
    startSync();
    ro.call('plexSeen', true);
  } catch {
    ro.call('plexLost');
  }
};
ro.on('plexState', p => {
  plexNow = p;
  if (sync) sync.postMessage({ plexState: p });
});
ro.on('filmState', f => {
  filmNow = f;
  if (sync) sync.postMessage({ filmState: f });
});
ro.on('play', p => {
  if (st) {
    st.play = p;
    drawBar();
  }
  if (sync) sync.postMessage({ play: p });
});
ro.on('sync', m => {
  if (m.now) {
    startSync();
    syncCfg();
  }
  if (sync) sync.postMessage(m);
});

/* ---------- moving things around ---------- */
let drag = null,
  hover = false,
  picked = 'face';
const setHover = h => {
  if (h !== hover) {
    hover = h;
    ro.call('hover', h);
  }
};
const near = (el, x, y, m) => {
  const r = el.getBoundingClientRect();
  return r.width && x >= r.left - m && x <= r.right + m && y >= r.top - m && y <= r.bottom + m;
};
const over = (x, y) =>
  [...panels]
    .sort((a, b) => (a.id === picked) - (b.id === picked))
    .reverse()
    .find(p => near(p.el, x, y, 12));
const onControls = (x, y) =>
  near($('#bar'), x, y, 0) ||
  (document.querySelector('.menu') && near(document.querySelector('.menu'), x, y, 400));
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const tall = (id, w) => ((w / st.cfg.place[id].w) * panels.find(q => q.id === id).h) / innerHeight;
function pick(id) {
  picked = id;
  panels.forEach(p => p.el.classList.toggle('sel', p.id === id));
}
function setPlace(id, p) {
  p.w = clamp(p.w, 0.05, 0.95);
  const h = tall(id, p.w);
  p.x = clamp(p.x, 0.04 - p.w, 0.96);
  p.y = clamp(p.y, 0.04 - h, 0.96);
  st.cfg.place[id] = p;
  panels.find(q => q.id === id).layout();
  redraw();
  clearTimeout(setPlace.t);
  setPlace.t = setTimeout(() => ro.call('set', { place: { [id]: p } }), 80);
}
addEventListener('mousemove', e => {
  if (!st || !st.editing) return;
  if (drag) {
    const dx = (e.clientX - drag.x) / innerWidth,
      dy = (e.clientY - drag.y) / innerHeight,
      p = { ...drag.p },
      c = drag.c;
    if (!c) {
      p.x += dx;
      p.y += dy;
    } else {
      const w = clamp(p.w + (c[1] === 'w' ? -dx : dx), 0.05, 0.95),
        h0 = drag.h,
        h = (h0 * w) / drag.p.w;
      if (c[1] === 'w') p.x += p.w - w;
      if (c[0] === 'n') p.y += h0 - h;
      p.w = w;
    }
    setPlace(drag.id, p);
  } else setHover(!!(over(e.clientX, e.clientY) || onControls(e.clientX, e.clientY)));
});
addEventListener('mousedown', e => {
  if (!st || !st.editing || e.button || onControls(e.clientX, e.clientY)) return;
  const p = over(e.clientX, e.clientY);
  if (p) {
    pick(p.id);
    drag = {
      id: p.id,
      c: e.target.dataset.c,
      x: e.clientX,
      y: e.clientY,
      p: { ...st.cfg.place[p.id] },
      h: tall(p.id, st.cfg.place[p.id].w),
    };
  }
});
addEventListener('mouseup', () => {
  drag = null;
});
addEventListener('contextmenu', e => {
  e.preventDefault();
  if (!st || !st.editing || near($('#bar'), e.clientX, e.clientY, 0)) return;
  const p = over(e.clientX, e.clientY);
  if (p) {
    pick(p.id);
    pieceMenu(e.clientX, e.clientY, p.id, st, {
      tall,
      place: setPlace,
      look: (id, l) => ro.call('set', { look: { [id]: l } }),
    });
  }
});
addEventListener('wheel', e => {
  if (!st || !st.editing) return;
  const p = over(e.clientX, e.clientY);
  if (p) {
    const q = { ...st.cfg.place[p.id] };
    q.w *= e.deltaY < 0 ? 1.04 : 1 / 1.04;
    setPlace(p.id, q);
  }
});

/* ---------- the bar at the top while moving things ---------- */
$('#bsync').onclick = () => ro.call('syncNow');
$('#bopen').onclick = () => {
  ro.call('edit', false);
  ro.call('openApp');
};
$('#bdone').onclick = () => ro.call('edit', false);
document.querySelectorAll('[data-on]').forEach(b => {
  b.onclick = () => ro.call('set', { look: { [b.dataset.on]: { on: !st.cfg.look[b.dataset.on].on } } });
});
const bv = $('#bvol input');
let bvT;
bv.oninput = () => {
  bv.style.setProperty('--f', bv.value * 100 + '%');
  clearTimeout(bvT);
  bvT = setTimeout(() => ro.call('drive', { cmd: 'vol', arg: +bv.value }), 60);
};
function drawBar() {
  const y = st.sync,
    m = y.msg,
    own = !!(st.source && st.source.kind === 'player' && st.play);
  document.documentElement.dataset.theme = st.cfg.theme;
  $('#msg').textContent = !y.kind
    ? 'Plex is not connected'
    : m.text
      ? m.text.split('. ')[0]
      : 'Not synced yet';
  $('#msg').className =
    'badge ' +
    ({ ok: /^About/.test(m.text) ? 'info' : 'ok', stuck: 'warn', find: 'info', move: 'info', wait: 'info' }[
      y.kind ? m.phase : ''
    ] || '');
  document
    .querySelectorAll('[data-on]')
    .forEach(b => b.setAttribute('aria-pressed', st.cfg.look[b.dataset.on].on));
  $('#bvol').hidden = $('#bvolhr').hidden = !own;
  if (own && document.activeElement !== bv) {
    bv.value = st.play.vol;
    bv.style.setProperty('--f', bv.value * 100 + '%');
  }
}
addEventListener('resize', () => st && panels.forEach(p => p.layout()));

/* ---------- messages ---------- */
ro.on('state', s => {
  if (drag) s.cfg.place = st.cfg.place;
  st = s;
  document.body.classList.toggle('edit', s.editing);
  if (!s.editing) {
    drag = null;
    hover = false;
    closeMenu();
  }
  drawBar();
  panels.forEach(p => p.layout());
  redraw();
  syncCfg();
});
let wantPieces = false;
ro.on('want', w => {
  wantPieces = !!w.pieces;
  redraw();
});
ro.on('stop', stop);
ro.on('preview', p => {
  preview = p;
});
let tt;
ro.on('toast', t => {
  const e = $('#toast');
  e.textContent = t;
  e.classList.add('on');
  clearTimeout(tt);
  tt = setTimeout(() => e.classList.remove('on'), Math.max(1400, t.length * 55));
});
ro.call('state').then(s => {
  st = s;
  panels.forEach(p => p.layout());
  drawBar();
});
pick('face');
