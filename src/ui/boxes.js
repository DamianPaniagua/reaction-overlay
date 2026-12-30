// Finds the reactor, the chat and the movie in a reaction by watching it for a little while.
//   Movie: when a scene cuts, one whole rectangle changes at the same moment.
//   Reactor: a face that stays in the same place, also when the movie cuts.
//   Chat: lines of text under each other, where new lines keep coming.
// All boxes are { x, y, w, h }, as parts of the picture.
import { overlap } from './box-models.js';

const CELL = 5; // the movie is searched in cells of this many small pixels
const CHANGED = 10; // a pixel that changes more than this counts, out of 255
const between = (n, low, high) => Math.min(high, Math.max(low, n));
const right = b => b.x + b.w;
const bottom = b => b.y + b.h;
const area = b => b.w * b.h;
const fromSides = (x0, y0, x1, y1) => ({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
const shared = (a, b) =>
  Math.max(0, Math.min(right(a), right(b)) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y));
const inside = (a, b) => shared(a, b) / area(a); // how much of a is in b
const around = (a, b) =>
  fromSides(
    Math.min(a.x, b.x),
    Math.min(a.y, b.y),
    Math.max(right(a), right(b)),
    Math.max(bottom(a), bottom(b)),
  );
const middle = list => [...list].sort((a, b) => a - b)[list.length >> 1];

export class BoxFinder {
  // width, height: the size of the small grey pictures. models: see box-models.js
  constructor(width, height, models) {
    this.W = width;
    this.H = height;
    this.models = models;
    this.last = null;
    this.count = 0;
    this.sum = new Float32Array(width * height);
    this.changes = new Uint16Array(width * height); // how often each pixel changed
    this.events = []; // moments when a whole rectangle changed
    this.pictures = []; // a few full pictures, seconds apart
  }

  addSmall(grey) {
    const { last, sum, changes } = this;
    for (let i = 0; i < grey.length; i++) sum[i] += grey[i];
    this.count++;
    this.last = grey;
    if (!last) return;
    const changed = new Uint8Array(grey.length);
    for (let i = 0; i < grey.length; i++)
      if (Math.abs(grey[i] - last[i]) > CHANGED) {
        changed[i] = 1;
        changes[i]++;
      }
    const event = this.wholeRectangle(changed);
    if (event) this.events.push({ ...event, changed });
    if (this.events.length > 80) {
      this.events.sort((a, b) => b.weight - a.weight);
      this.events.length = 60;
    }
  }
  addPicture(picture) {
    this.pictures.push(picture);
  }

  /* ---- the movie ---- */
  // The rectangle in which nearly everything changed, if there is one.
  wholeRectangle(changed) {
    const [w, h] = [Math.floor(this.W / CELL), Math.floor(this.H / CELL)];
    const cells = new Float32Array(w * h);
    for (let y = 0; y < h * CELL; y++)
      for (let x = 0; x < w * CELL; x++)
        cells[Math.floor(y / CELL) * w + Math.floor(x / CELL)] += changed[y * this.W + x] / (CELL * CELL);
    // The best sum over all rectangles, where a changed cell counts for and a still one against.
    let best = { sum: 0 };
    const columns = new Float32Array(w);
    for (let top = 0; top < h; top++) {
      columns.fill(0);
      for (let low = top; low < h; low++) {
        let sum = 0;
        let start = 0;
        for (let x = 0; x < w; x++) {
          columns[x] += cells[low * w + x] - 0.5;
          if (sum <= 0) {
            sum = 0;
            start = x;
          }
          sum += columns[x];
          if (sum > best.sum) best = { sum, x0: start, y0: top, x1: x + 1, y1: low + 1 };
        }
      }
    }
    if (!best.sum) return null;
    const box = fromSides(best.x0 / w, best.y0 / h, best.x1 / w, best.y1 / h);
    const density = best.sum / ((best.x1 - best.x0) * (best.y1 - best.y0)) + 0.5;
    if (area(box) < 0.025 || area(box) > 0.95 || density < 0.7) return null;
    return { box, density, weight: area(box) * density };
  }
  // Enough cuts to be sure about the movie.
  sureOfMovie() {
    return this.groups().some(g => g.events.length >= 4);
  }
  groups() {
    const groups = [];
    for (const e of [...this.events].sort((a, b) => b.weight - a.weight)) {
      const group = groups.find(g => overlap(g.box, e.box) > 0.7);
      if (group) {
        group.events.push(e);
        group.total += e.weight;
      } else groups.push({ box: e.box, events: [e], total: e.weight });
    }
    return groups;
  }
  movie() {
    const often = this.groups().filter(g => g.events.length > 1);
    if (!often.length) return null;
    // Things that move inside the movie make smaller rectangles, so the largest good one is the movie.
    const most = Math.max(...often.map(g => g.total));
    const best = often
      .filter(g => g.total > most * 0.3)
      .reduce((a, b) => (area(b.box) > area(a.box) ? b : a));
    this.movieEvents = best;
    return this.exactMovie(best);
  }
  // From cells to pixels: go out from the middle until the changes stop.
  // without: a camera on top of the movie, which says nothing about where the movie ends.
  exactMovie({ box, events }, without = null) {
    const { W, H } = this;
    const total = new Uint16Array(W * H);
    for (const { changed } of events) for (let i = 0; i < total.length; i++) total[i] += changed[i];
    const [x0, x1] = [box.x * W, right(box) * W].map(Math.round);
    const [y0, y1] = [box.y * H, bottom(box) * H].map(Math.round);
    const columns = new Float32Array(W);
    const rows = new Float32Array(H);
    const counts = (x, y) =>
      !without ||
      x < without.x * W - 2 ||
      x >= right(without) * W + 2 ||
      y < without.y * H - 2 ||
      y >= bottom(without) * H + 2;
    const average = (from, to, value) => {
      let [sum, n] = [0, 0];
      for (let i = from; i < to; i++) {
        const v = value(i);
        if (v !== null) [sum, n] = [sum + v, n + 1];
      }
      return n > (to - from) * 0.1 ? sum / n : 0;
    };
    for (let x = 0; x < W; x++) columns[x] = average(y0, y1, y => (counts(x, y) ? total[y * W + x] : null));
    for (let y = 0; y < H; y++) rows[y] = average(x0, x1, x => (counts(x, y) ? total[y * W + x] : null));
    // A camera on top of the movie may cover a good part of a line, so a third of the usual is enough.
    const ends = (line, from, to) => {
      const least = middle(line.slice(from, to)) * 0.3;
      let [low, high] = [from, to];
      while (low < high - 1 && line[low] < least) low++;
      while (high - 1 > low && line[high - 1] < least) high--;
      while (low > 0 && line[low - 1] >= least) low--;
      while (high < line.length && line[high] >= least) high++;
      return [low, high];
    };
    const [left, end] = ends(columns, x0, x1);
    const [top, low] = ends(rows, y0, y1);
    this.rememberCuts(total, events.length, [left, top, end, low]);
    return fromSides(left / W, top / H, end / W, low / H);
  }

  // Which cells change when the movie cuts. A camera on top of the movie does not, so it is a hole in this.
  rememberCuts(total, times, [left, top, end, low]) {
    const { W, H } = this;
    const w = Math.ceil(W / CELL);
    this.cuts = new Uint8Array(w * Math.ceil(H / CELL));
    const cells = [];
    const usual = [];
    for (let y = 0; y < H; y += CELL)
      for (let x = 0; x < W; x += CELL) {
        let sum = 0;
        for (let j = 0; j < CELL && y + j < H; j++)
          for (let i = 0; i < CELL && x + i < W; i++) sum += total[(y + j) * W + x + i];
        const often = sum / (CELL * CELL * times);
        cells.push(often);
        if (x >= left && x < end && y >= top && y < low) usual.push(often);
      }
    const enough = middle(usual) * 0.5;
    cells.forEach((often, i) => (this.cuts[i] = often > enough ? 1 : 0));
  }
  isMovie(x, y) {
    const w = Math.ceil(this.W / CELL);
    return Boolean(this.cuts?.[Math.floor((y * this.H) / CELL) * w + Math.floor((x * this.W) / CELL)]);
  }

  partMovie(box) {
    let n = 0;
    for (let j = 0.1; j < 1; j += 0.2)
      for (let i = 0.1; i < 1; i += 0.2) if (this.isMovie(box.x + box.w * i, box.y + box.h * j)) n++;
    return n / 25;
  }

  /* ---- the reactor ---- */
  async reactor() {
    const seen = [];
    for (const picture of this.pictures) {
      for (const face of await this.models.faces(picture)) {
        if (this.partMovie(face) > 0.5) continue;
        const known = seen.find(s => overlap(s.face, face) > 0.15 || inside(face, s.face) > 0.5);
        if (known) {
          known.times++;
          known.face = around(known.face, face);
          known.sizes.push(face.w);
        } else seen.push({ face, times: 1, sizes: [face.w] });
      }
    }
    // Faces in the movie come and go. The reactor stays.
    const staying = seen.filter(s => s.times >= Math.max(2, this.pictures.length * 0.35));
    if (!staying.length) return null;
    const size = s => middle(s.sizes) * Math.sqrt(s.times);
    staying.sort((a, b) => size(b) - size(a));
    const main = staying[0];
    // Two people on one couch are one reactor.
    const near = s =>
      size(s) > size(main) * 0.5 &&
      Math.abs(s.face.y - main.face.y) < main.face.h * 1.5 &&
      Math.abs(s.face.x - main.face.x) < main.face.w * 6;
    const faces = staying.filter(near).reduce((box, s) => around(box, s.face), main.face);
    const person = await this.wholePerson(faces, middle(main.sizes));
    return this.camera(person, middle(main.sizes));
  }
  // Everything that belongs to the people with these faces.
  async wholePerson(faces, size) {
    const shape = this.W / this.H;
    const part = fromSides(
      Math.max(0, faces.x - size * 2),
      Math.max(0, faces.y - size * shape * 1.2),
      Math.min(1, right(faces) + size * 2),
      Math.min(1, bottom(faces) + size * shape * 4),
    );
    const N = 384;
    const mask = await this.models.person(this.pictures.slice(-4), part);
    // Start at the faces and go on to everything that is connected.
    const inMask = (x, y) => [((x - part.x) / part.w) * N, ((y - part.y) / part.h) * N].map(Math.floor);
    const [fx0, fy0] = inMask(faces.x, faces.y);
    const [fx1, fy1] = inMask(right(faces), bottom(faces));
    const todo = [];
    const seen = new Uint8Array(N * N);
    const visit = (x, y) => {
      if (x < 0 || y < 0 || x >= N || y >= N) return;
      const i = y * N + x;
      if (seen[i] || mask[i] < 0.5) return;
      if (this.isMovie(part.x + ((x + 0.5) / N) * part.w, part.y + ((y + 0.5) / N) * part.h)) return;
      seen[i] = 1;
      todo.push(i);
    };
    for (let y = fy0; y < fy1; y += 4) for (let x = fx0; x < fx1; x += 4) visit(x, y);
    const columns = new Uint16Array(N);
    const rows = new Uint16Array(N);
    while (todo.length) {
      const i = todo.pop();
      const x = i % N;
      const y = (i - x) / N;
      columns[x]++;
      rows[y]++;
      visit(x - 1, y);
      visit(x + 1, y);
      visit(x, y - 1);
      visit(x, y + 1);
    }
    const ends = line => [line.findIndex(n => n > 3), line.findLastIndex(n => n > 3) + 1].map(n => n / N);
    const [left, end] = ends(columns);
    const [top, low] = ends(rows);
    if (left < 0 || top < 0) return faces;
    return fromSides(
      part.x + left * part.w,
      part.y + top * part.h,
      part.x + end * part.w,
      part.y + low * part.h,
    );
  }
  // The edges of the camera picture around the person: long straight lines that never move. Without such a
  // line there is just some room left to lean.
  camera(person, size) {
    const { W, H, count } = this;
    const shape = W / H;
    const mean = (x, y) => this.sum[y * W + x] / count;
    // How much of the line at `at`, between two ends, is an edge, and how much of it is movie.
    const upright = (at, from, to) => {
      let [edge, film] = [0, 0];
      for (let y = from; y < to; y++) {
        if (Math.abs(mean(at, y) - mean(at - 1, y)) > 4) edge++;
        if (this.isMovie(at / W, y / H)) film++;
      }
      return { edge: edge / (to - from), film: film / (to - from) };
    };
    const level = (at, from, to) => {
      let [edge, film] = [0, 0];
      for (let x = from; x < to; x++) {
        if (Math.abs(mean(x, at) - mean(x, at - 1)) > 4) edge++;
        if (this.isMovie(x / W, at / H)) film++;
      }
      return { edge: edge / (to - from), film: film / (to - from) };
    };
    // Go outwards to the nearest edge, the end of the picture or the movie.
    const outwards = (look, start, step, reach, last, ends, otherwise) => {
      let [best, at] = [0.6, null];
      for (let i = 0; i <= reach; i++) {
        const here = start + i * step;
        if (here < 1) return at ?? 0;
        if (here >= last) return at ?? last;
        if (at !== null && Math.abs(here - at) > 3) return at;
        const { edge, film } = look(here, ...ends);
        if (edge > best) [best, at] = [edge, here];
        else if (film > 0.5) return at ?? here;
      }
      return at ?? otherwise;
    };
    const [px0, px1] = [person.x * W, right(person) * W].map(Math.round);
    const [py0, py1] = [person.y * H, bottom(person) * H].map(Math.round);
    const wide = Math.round(size * W);
    const tall = Math.round(size * shape * H);
    const x0 = outwards(upright, px0 + 2, -1, wide * 3, W, [py0, py1], px0 - (wide >> 1));
    const x1 = outwards(upright, px1 - 2, 1, wide * 3, W, [py0, py1], px1 + (wide >> 1));
    const y0 = outwards(level, py0 + 2, -1, tall * 2, H, [px0, px1], py0 - (tall >> 1));
    const y1 = outwards(level, py1 - 3, 1, tall * 2, H, [px0, px1], py1);
    return { ...fromSides(x0 / W, y0 / H, x1 / W, y1 / H), person };
  }

  /* ---- the chat ---- */
  async chat(movie, reactor) {
    const taken = [
      movie,
      reactor && (reactor.person ? around(reactor.person, reactor.person) : reactor),
    ].filter(Boolean);
    const columns = [];
    for (const picture of this.pictures.slice(-4)) {
      const lines = (await this.models.text(picture)).filter(l => !taken.some(b => inside(l, b) > 0.5));
      for (const c of this.textColumns(lines)) {
        const known = columns.find(k => overlap(k.box, c.box) > 0.3 || inside(c.box, k.box) > 0.7);
        if (known) {
          known.box = around(known.box, c.box);
          known.list.push(...c.list);
          known.times++;
        } else columns.push({ ...c, times: 1 });
      }
    }
    // Look at the lines themselves, because the box around them can include other things that move.
    const total = (list, value) => list.reduce((sum, l) => sum + value(l), 0);
    const scored = columns
      .filter(c => c.times > 1 && c.list.length / c.times >= 2.5)
      .map(c => {
        const size = total(c.list, area);
        return { ...c, alive: total(c.list, l => area(l) * this.liveliness(l)) / size, size: size / c.times };
      })
      .filter(c => c.alive > 0.004);
    if (!scored.length) return null;
    const score = c => Math.sqrt(c.size) * c.alive;
    const best = scored.reduce((a, b) => (score(b) > score(a) ? b : a));
    return this.wholePanel(best.box, taken);
  }
  // Lines under each other, close together, make a column.
  textColumns(lines) {
    const columns = [];
    for (const l of [...lines].sort((a, b) => a.y - b.y)) {
      const c = columns.find(k => {
        const sideways = Math.min(right(l), right(k.box)) - Math.max(l.x, k.box.x);
        const gap = l.y - bottom(k.box);
        return (
          sideways > 0.5 * Math.min(l.w, k.box.w) &&
          gap < k.tall * 2 &&
          l.h < k.tall * 2 &&
          l.h > k.tall * 0.4
        );
      });
      if (c) {
        c.box = around(c.box, l);
        c.list.push(l);
      } else columns.push({ box: l, tall: l.h, list: [l] });
    }
    // The page around a stream has text too. Drop what never changes and stands a little apart.
    for (const c of columns) {
      const { list } = c;
      const apart = (a, b) => b.y - bottom(a) > c.tall * 0.55;
      const still = l => this.liveliness(l) < 0.002;
      while (list.length > 2 && still(list[0]) && (apart(list[0], list[1]) || still(list[1]))) {
        if (list.every(still)) break;
        const next = list.findIndex((l, i) => i && apart(list[i - 1], l));
        if (next < 1 || !list.slice(0, next).every(still)) break;
        list.splice(0, next);
      }
      c.box = list.reduce(around);
    }
    return columns;
  }
  // How much changes in a box, on average per picture.
  liveliness(box) {
    const { W, H } = this;
    let sum = 0;
    let n = 0;
    for (let y = Math.floor(box.y * H); y < Math.min(H, bottom(box) * H); y++)
      for (let x = Math.floor(box.x * W); x < Math.min(W, right(box) * W); x++, n++)
        sum += this.changes[Math.max(0, y) * W + Math.max(0, x)];
    return sum / n / Math.max(1, this.count - 1);
  }
  // Text rarely fills its whole panel, so go on as long as the background stays the same.
  wholePanel(text, taken) {
    const picture = this.pictures.at(-1);
    const { data, width, height } = picture;
    const box = fromSides(
      ...[Math.max(0, text.x) * width, Math.max(0, text.y) * height].map(Math.floor),
      ...[Math.min(1, right(text)) * width, Math.min(1, bottom(text)) * height].map(Math.ceil),
    );
    const colour = [0, 1, 2].map(c => {
      const values = [];
      for (let y = box.y; y < bottom(box); y += 3)
        for (let x = box.x; x < right(box); x += 3) values.push(data[4 * (y * width + x) + c]);
      return middle(values);
    });
    const same = (x, y) => {
      const at = 4 * (y * width + x);
      return colour.every((v, c) => Math.abs(data[at + c] - v) < 8);
    };
    // How much of a strip has the panel's own colour.
    const plain = (x0, y0, x1, y1) => {
      let n = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (same(x, y)) n++;
      return n / ((x1 - x0) * (y1 - y0));
    };
    const free = b => {
      const [mx, my] = [0.004 * width, 0.006 * height]; // neighbours may touch
      const part = {
        x: (b.x + mx) / width,
        y: (b.y + my) / height,
        w: (b.w - 2 * mx) / width,
        h: (b.h - 2 * my) / height,
      };
      return !taken.some(t => shared(part, t) > 0);
    };
    // Sideways, step over profile pictures: those leave a good part of the panel visible.
    const sideways = step => {
      const edge = step < 0 ? box.x - 1 : right(box);
      let reached = null;
      for (let i = 0; i < box.w * 0.4; i++) {
        const x = edge + i * step;
        if (x < 0 || x >= width) break;
        const part = plain(x, box.y, x + 1, bottom(box));
        if (part < 0.35) break;
        const next = step < 0 ? fromSides(x, box.y, right(box), bottom(box)) : { ...box, w: x + 1 - box.x };
        if (!free(next)) break;
        if (part > 0.94) reached = next;
      }
      if (reached) Object.assign(box, reached);
    };
    const upwards = step => {
      for (let i = 0; i < tall; i++) {
        const y = step < 0 ? box.y - 1 : bottom(box);
        if (y < 0 || y >= height || plain(box.x, y, right(box), y + 1) < 0.94) return;
        const next = { ...box, y: Math.min(box.y, y), h: box.h + 1 };
        if (!free(next)) return;
        Object.assign(box, next);
      }
    };
    const tall = Math.round(box.h * 3);
    sideways(-1);
    sideways(1);
    upwards(-1);
    upwards(1);
    return { x: box.x / width, y: box.y / height, w: box.w / width, h: box.h / height };
  }

  /* ---- all of it ---- */
  async find() {
    let film = this.movie();
    const found = this.pictures.length ? await this.reactor() : null;
    if (film && found && shared(found, film)) film = this.exactMovie(this.movieEvents, found);
    const chat = this.pictures.length ? await this.chat(film, found) : null;
    let face = null;
    if (found) {
      const { person, ...box } = found;
      face = box;
      this.person = person;
    }
    const tidy = b =>
      b &&
      fromSides(between(b.x, 0, 1), between(b.y, 0, 1), between(right(b), 0, 1), between(bottom(b), 0, 1));
    return { face: tidy(face), chat: tidy(chat), film: tidy(film) };
  }
}
