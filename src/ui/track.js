// A record of small grey pictures of one film, 64 by 36 pixels. Every picture is stored with its own "film
// clock" in seconds, which only runs while that film is moving.
export const W = 64;
export const H = 36;
export const SIZE = W * H;

export class Track {
  constructor(room = 7200) {
    this.room = room;
    this.clocks = new Float64Array(room);
    this.pixels = new Uint8Array(room * SIZE);
    this.clear();
  }
  clear() {
    this.n = 0;
    this.head = 0; // where the next picture goes. When it is full, the oldest one makes room.
    this.boxKept = null;
  }
  push(clock, picture) {
    if (this.n) {
      const last = this.last();
      if (clock < last - 1 || clock > last + 20) this.clear();
      else if (clock <= last + 0.004) return;
    }
    this.clocks[this.head] = clock;
    this.pixels.set(picture, this.head * SIZE);
    this.head = (this.head + 1) % this.room;
    if (this.n < this.room) this.n++;
  }

  // Pictures are counted from the oldest, 0, to the newest, n - 1.
  slot(i) {
    return (this.head - this.n + i + this.room) % this.room;
  }
  offset(i) {
    return this.slot(i) * SIZE;
  }
  clock(i) {
    return this.clocks[this.slot(i)];
  }
  first() {
    return this.n ? this.clock(0) : Infinity;
  }
  last() {
    return this.n ? this.clock(this.n - 1) : -Infinity;
  }
  // The number of the picture closest to a clock.
  near(clock) {
    let low = 0;
    let high = this.n - 1;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.clock(middle) < clock) low = middle + 1;
      else high = middle;
    }
    return low > 0 && clock - this.clock(low - 1) < this.clock(low) - clock ? low - 1 : low;
  }
  picture(clock) {
    const at = this.offset(this.near(clock));
    return this.pixels.slice(at, at + SIZE);
  }

  // A copy of the last seconds. Its box still comes from the whole record, which is more reliable.
  tail(seconds) {
    const from = this.n ? this.near(this.last() - seconds) : 0;
    const copy = new Track(Math.max(1, this.n - from));
    for (let i = from; i < this.n; i++) {
      const at = this.offset(i);
      copy.push(this.clock(i), this.pixels.subarray(at, at + SIZE));
    }
    const box = this.box();
    copy.box = () => box;
    return copy;
  }

  // The part of the picture that changes over time, [left, top, right, bottom]. Black bars, washed-out bars
  // and slivers of the room do not change.
  box() {
    const rows = new Float64Array(H);
    const columns = new Float64Array(W);
    const step = Math.max(1, Math.floor(this.n / 240));
    let before = -1;
    for (let i = 0; i < this.n; i += step) {
      if (before >= 0 && this.clock(i) - this.clock(before) < 0.4) continue;
      if (before >= 0) {
        const a = this.offset(i);
        const b = this.offset(before);
        for (let y = 0, k = 0; y < H; y++)
          for (let x = 0; x < W; x++, k++) {
            const change = Math.min(24, Math.abs(this.pixels[a + k] - this.pixels[b + k]));
            rows[y] += change;
            columns[x] += change;
          }
      }
      before = i;
    }
    const [top, bottom] = lively(rows);
    const [left, right] = lively(columns);
    return [left, top, right, bottom];
  }
  // The same, worked out again only every few seconds.
  roughBox() {
    if (!this.boxKept || Math.abs(this.last() - this.boxKept.at) > 5)
      this.boxKept = { box: this.box(), at: this.last() };
    return this.boxKept.box;
  }
}

// Where the changing part starts and ends. If that is less than half, it is not to be trusted.
function lively(sums) {
  const least = Array.from(sums).sort((a, b) => a - b)[sums.length >> 1] * 0.3;
  let start = 0;
  let end = sums.length;
  while (start < end - 1 && sums[start] <= least) start++;
  while (end - 1 > start && sums[end - 1] <= least) end--;
  return end - start < sums.length * 0.5 ? [0, sums.length] : [start, end];
}

// Notices when a film stops moving, e.g. the reactor paused it to talk.
export class Motion {
  constructor() {
    this.recent = []; // a little under half a second
    this.moved = 0; // when it moved last
  }
  push(t, picture) {
    const { recent } = this;
    const old = recent.findLast(p => t - p.t >= 0.2);
    if (old) {
      let change = 0;
      for (let i = 0; i < SIZE; i++) change += Math.abs(picture[i] - old.picture[i]);
      if (change / SIZE > 0.28) this.moved = t;
    } else if (!recent.length) this.moved = t;
    recent.push({ t, picture: picture.slice() });
    while (t - recent[0].t > 0.45) recent.shift();
  }
  stillFor(t) {
    return t - this.moved;
  }
}

/* ---- pictures out of the video file ---- */
// HDR brightness -> roughly what an ordinary screen shows
const flattened = Uint8Array.from({ length: 256 }, (_, i) => {
  const e = (i / 255) ** (1 / 78.84);
  const light = 10000 * (Math.max(e - 0.8359, 0) / (18.8516 - 18.6875 * e)) ** (1 / 0.1593);
  return Math.min(255, 255 * Math.min(1, (1.6 * light) / (light + 150)) ** (1 / 2.2));
});
// film: { n, t: clocks, px: pixels } as the video reader gives it
export function toTrack({ n, t, px }, hdr) {
  const track = new Track(Math.max(2, n));
  for (let i = 0; i < n; i++) {
    const picture = px.subarray(i * SIZE, (i + 1) * SIZE);
    track.push(t[i], hdr ? picture.map(v => flattened[v]) : picture);
  }
  return track;
}
