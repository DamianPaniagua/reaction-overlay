// Shows the reaction to the box finder: small grey pictures all the time, a full one every two seconds.
import { video } from './live.js';

const SMALL = 480; // pixels wide
const FULL = 1280;
const SHORTEST = 10; // seconds to watch
const LONGEST = 30;

let looking = null; // { worker, patient, first, last, full, busy }

function reader(width) {
  const g = new OffscreenCanvas(width, 1).getContext('2d', { willReadFrequently: true });
  return () => {
    const height = Math.round((width * video.videoHeight) / video.videoWidth);
    if (g.canvas.height !== height) g.canvas.height = height;
    g.imageSmoothingQuality = 'medium';
    g.drawImage(video, 0, 0, width, height);
    return { data: g.getImageData(0, 0, width, height).data, width, height };
  };
}
const readSmall = reader(SMALL);
const readFull = reader(FULL);

function start(patient) {
  stop();
  const worker = new Worker('box-worker.js', { type: 'module' });
  // patient: go on until there is a movie, without asking for anything
  looking = { worker, patient, first: null, last: 0, full: 0, sure: false, asked: false };
  worker.onmessage = ({ data }) => looking?.worker === worker && heard(data);
  worker.onerror = e => looking?.worker === worker && done({ failed: e.message || 'could not start' });
}
function stop() {
  looking?.worker.terminate();
  looking = null;
}
function done(result) {
  stop();
  ro.call('boxesFound', result);
}
function heard(m) {
  if ('sure' in m) looking.sure = m.sure;
  else done(m);
}

// Each new picture of the reaction, while looking.
export function showToFinder() {
  if (!looking || looking.asked) return;
  const now = performance.now() / 1000;
  if (now - looking.last < 0.16) return;
  looking.first ??= now;
  looking.last = now;
  const { worker, first, sure, patient } = looking;

  const { data, width, height } = readSmall();
  const small = new Uint8Array(width * height);
  for (let i = 0, j = 0; i < small.length; i++, j += 4)
    small[i] = (data[j] * 77 + data[j + 1] * 150 + data[j + 2] * 29) >> 8;
  worker.postMessage({ small, width, height }, [small.buffer]);
  if (now - looking.full > 2) {
    looking.full = now;
    const picture = readFull();
    worker.postMessage({ picture }, [picture.data.buffer]);
  }

  const watched = now - first;
  if ((sure && watched > SHORTEST) || (!patient && watched > LONGEST)) {
    looking.asked = true;
    worker.postMessage({ find: true });
  } else if (watched > LONGEST) {
    looking.first = now;
    worker.postMessage({ again: true });
  }
}

ro.on('findBoxes', ({ on, patient }) => (on ? start(patient) : stop()));
