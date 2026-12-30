// Runs the cutout next to the drawing, one picture at a time, and starts it again if it breaks.
import { stats } from './live.js';

const RESTARTS = 3;

export class Cutout {
  // done(frame, mask, crop) gets each picture together with its own cutout
  constructor(done) {
    this.done = done;
    this.id = 0;
    this.restarts = 0;
    this.start();
  }

  start() {
    this.ready = false;
    this.misses = 0;
    this.drop();
    const worker = new Worker('matte-worker.js', { type: 'module' });
    worker.onmessage = ({ data }) => {
      if (worker === this.worker) this.heard(data);
    };
    worker.onerror = e => {
      if (worker === this.worker) this.broke(e.message || 'could not start');
    };
    this.worker = worker;
  }
  drop() {
    this.busy?.frame.close();
    this.busy = null;
  }

  heard(m) {
    if (m.ready) {
      this.ready = true;
      ro.call('engine', m.ready);
      if (m.why) console.warn('not using the graphics card for the cutout:', m.why);
      return;
    }
    if (m.failed) return this.giveUp(m.failed);
    if (this.busy?.id !== m.id) return;
    const { frame, crop } = this.busy;
    if (m.mask) {
      this.misses = 0;
      stats.cut++;
      stats.ms = m.ms;
      if (stats.cut % 500 === 0) this.restarts = 0; // it has been fine for a while
      this.done(frame, m.mask, crop);
    }
    this.drop();
    if (!m.mask && ++this.misses > 5) this.broke(m.err);
  }
  // Mostly a graphics driver that restarted.
  broke(why) {
    this.worker.terminate();
    if (++this.restarts > RESTARTS) return this.giveUp(why);
    console.warn('cutout starts again:', why);
    ro.call('engine', 'starting');
    this.start();
  }
  giveUp(why) {
    this.ready = false;
    this.drop();
    ro.call('engine', 'failed: ' + why);
  }

  // Skips the picture when the one before is not done yet.
  cut(video, crop) {
    if (!this.ready || this.busy) return;
    let frame;
    try {
      frame = new VideoFrame(video);
    } catch {
      return; // the video is just changing and has no picture yet
    }
    const copy = frame.clone();
    this.busy = { id: ++this.id, frame, crop: { ...crop } };
    this.worker.postMessage({ id: this.id, frame: copy, c: this.busy.crop }, [copy]);
  }
  // A new video: forget the person in the last one.
  reset() {
    this.worker.postMessage({ reset: true });
  }
}
