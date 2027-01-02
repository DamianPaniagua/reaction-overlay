// Feeds the sync with small grey pictures of both films, and passes on what it decides.
import { live, video, stats, pace, encode } from './live.js';

const plexVideo = document.querySelector('#v2');
const PLEX_SIZE = { width: { max: 960 }, height: { max: 540 } };
const WHOLE = { x: 0, y: 0, w: 1, h: 1 };
const seconds = () => Date.now() / 1000;

let worker = null;
let plexStream = null;
let plexState = null;
let filmState = null;
let sentConfig = '';

/* ---- small grey copies, 64 by 36 ---- */
function grabber() {
  const half = new OffscreenCanvas(256, 144).getContext('2d'); // in two steps, so thin lines do not flicker
  const small = new OffscreenCanvas(64, 36).getContext('2d', { willReadFrequently: true });
  half.imageSmoothingQuality = 'medium';
  small.imageSmoothingQuality = 'high';
  return (from, { x, y, w, h }) => {
    const [W, H] = [from.videoWidth, from.videoHeight];
    half.drawImage(from, x * W, y * H, w * W, h * H, 0, 0, 256, 144);
    small.drawImage(half.canvas, 0, 0, 64, 36);
    const rgba = small.getImageData(0, 0, 64, 36).data;
    const grey = new Uint8Array(64 * 36);
    for (let i = 0, j = 0; i < grey.length; i++, j += 4)
      grey[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
    return grey;
  };
}
const grabReaction = grabber();
const grabPlex = grabber();

/* ---- the worker that compares ---- */
function start() {
  if (worker) return;
  worker = new Worker('sync-worker.js', { type: 'module' });
  worker.onmessage = ({ data }) => heard(data);
  worker.onerror = e => ro.call('note', 'Sync stopped: ' + e.message);
  sentConfig = '';
  configure();
  if (live.state.play) worker.postMessage({ play: live.state.play });
  if (plexState) worker.postMessage({ plexState });
  if (filmState) worker.postMessage({ filmState });
}
async function heard(m) {
  if (m.plex) ro.call('plexCmd', { c: m.plex, a: m.a });
  else if (m.react) ro.call('reactCmd', { c: m.react, a: m.a });
  else if (m.say) ro.call('syncSay', m.say);
  else if ('trim' in m) ro.call('set', { sync: { trim: m.trim } });
  else if ('gap' in m) {
    stats.sync = m;
    ro.call('syncStats', m);
  } else if (m.pair) ro.call('pair', { his: m.pair[0], plex: m.pair[1] });
  else if (m.film) {
    const { id, ...ask } = m.film;
    const got = await ro.call('film', ask).catch(e => ({ n: 0, err: e.message }));
    worker.postMessage({ filmGot: { ...got, id } });
  }
}

// Tell it about changed settings.
export function configure() {
  if (!worker || !live.state) return;
  const { crop, sync } = live.state.cfg;
  const { auto, trim } = sync;
  const source = live.stream && live.state.source ? live.state.source.kind : null;
  const cfg = { box: JSON.stringify(crop.film), auto, trim, source };
  const text = JSON.stringify(cfg);
  if (text === sentConfig) return;
  sentConfig = text;
  worker.postMessage({ cfg });
}

/* ---- the reaction's film ---- */
let reactionAt = 0;
let shownAt = 0;
export function onReaction() {
  const t = seconds();
  if (!worker || t - reactionAt < 0.025) return;
  reactionAt = t;
  const r = grabReaction(video, live.state.cfg.crop.film);
  if (live.preview && live.view !== 'screen' && t - shownAt > 0.4) {
    shownAt = t;
    ro.call('pair', { his: r.slice() });
  }
  worker.postMessage({ r, t }, [r.buffer]);
}

/* ---- the Plex window ---- */
// Once the app reads the file itself, a few pictures a second are enough: for the small picture in the app and
// to see at a glance whether both still show the same.
const watching = () => !filmState?.ready;
function tunePlex() {
  const track = plexStream?.getVideoTracks()[0];
  const frameRate = { max: watching() ? 60 : 5 };
  track?.applyConstraints({ ...PLEX_SIZE, frameRate }).catch(() => {});
}

const picture = new OffscreenCanvas(640, 360);
const pictureContext = picture.getContext('2d');
let plexAt = 0;
let pictureAt = 0;
async function showPlex(t) {
  if (!live.preview || live.view === 'cut' || t - pictureAt < pace(200) / 1000) return;
  pictureAt = t;
  const height = Math.round((640 * plexVideo.videoHeight) / plexVideo.videoWidth);
  if (picture.height !== height) picture.height = height;
  pictureContext.drawImage(plexVideo, 0, 0, 640, height);
  ro.call('plexThumb', await encode(picture, 'image/jpeg', 0.7));
}
function onPlex() {
  plexVideo.requestVideoFrameCallback(onPlex);
  if (!plexStream || !plexVideo.videoWidth) return;
  const t = seconds();
  showPlex(t);
  if (!worker || t - plexAt < (watching() ? 0.02 : 0.15)) return;
  plexAt = t;
  const p = grabPlex(plexVideo, WHOLE);
  worker.postMessage({ p, t }, [p.buffer]);
}
plexVideo.requestVideoFrameCallback(onPlex);

function stopPlex() {
  for (const track of plexStream?.getTracks() || []) {
    track.onended = null;
    track.stop();
  }
  plexStream = null;
}
// Something without Plex is being watched now. First let go of what the sync holds or slowed down.
function rest() {
  stopPlex();
  const old = worker;
  if (!old) return;
  worker = null;
  old.postMessage({ cfg: { ...JSON.parse(sentConfig || '{}'), auto: false } });
  setTimeout(() => old.terminate(), 300);
}
// Called by the main program once it has found the Plex window.
window.startPlex = async () => {
  stopPlex();
  try {
    plexStream = await navigator.mediaDevices.getDisplayMedia({
      audio: false,
      video: { ...PLEX_SIZE, frameRate: { ideal: 60, max: 60 }, cursor: 'never' },
    });
    plexStream.getVideoTracks()[0].onended = () => {
      plexStream = null;
      ro.call('plexLost');
    };
    plexVideo.srcObject = plexStream;
    await plexVideo.play();
    tunePlex();
    start();
    ro.call('plexSeen', true);
  } catch {
    ro.call('plexLost');
  }
};

/* ---- news from the main program ---- */
ro.on('plexState', s => {
  plexState = s;
  worker?.postMessage({ plexState: s });
});
ro.on('filmState', s => {
  const was = watching();
  filmState = s;
  if (was !== watching()) tunePlex();
  worker?.postMessage({ filmState: s });
});
ro.on('play', play => worker?.postMessage({ play }));
ro.on('sync', m => {
  if (m.off) return rest();
  if (m.now) {
    start();
    configure();
  }
  worker?.postMessage(m);
});
