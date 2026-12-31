// Shows the reaction to the box finder while it is looking. All the work happens in its worker, so the
// overlay stays smooth.
import { video } from './live.js';

const EVERY = 0.16; // seconds between two pictures
const FULL_EVERY = 2; // and between two that are looked at closely
const SHORTEST = 10; // seconds to watch
const LONGEST = 30;

// patient: go on until there is a movie, without asking for anything
let looking = null; // { worker, patient, first, last, full, sure, busy, asked }

function start(patient) {
  stop();
  const worker = new Worker('box-worker.js', { type: 'module' });
  looking = { worker, patient, first: null, last: 0, full: 0, sure: false, busy: false, asked: false };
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
  if (!('sure' in m)) return done(m);
  looking.sure = m.sure;
  looking.busy = false;
  if (m.fresh) looking.first = looking.last; // the picture has another size now, so it starts over
}

// Each new picture of the reaction, while looking.
export function showToFinder() {
  if (!looking || looking.asked || looking.busy) return;
  const now = performance.now() / 1000;
  if (now - looking.last < EVERY) return;
  let frame;
  try {
    frame = new VideoFrame(video);
  } catch {
    return; // the video is just changing and has no picture yet
  }
  looking.first ??= now;
  looking.last = now;
  looking.busy = true;
  const { worker, first, sure, patient } = looking;
  const full = now - looking.full > FULL_EVERY;
  if (full) looking.full = now;
  worker.postMessage({ frame, full }, [frame]);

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
