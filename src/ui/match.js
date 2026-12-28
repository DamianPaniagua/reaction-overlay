// Works out how far apart two records of the same film are, by comparing what is in the pictures.
// The answer is always a shift: clock in the Plex film = clock in the reaction + shift.
import { W, H } from './track.js';

// Each picture is reduced to 24 by 14 numbers, evened out so brightness and contrast do not matter.
const COLUMNS = 24;
const ROWS = 14;
const LENGTH = COLUMNS * ROWS;

function describe(pixels, offset, [left, top, right, bottom], out, index = 0) {
  const stepX = (right - left) / COLUMNS;
  const stepY = (bottom - top) / ROWS;
  const from = index * LENGTH;
  let k = from;
  let sum = 0;
  for (let row = 0; row < ROWS; row++) {
    const y = Math.min(H - 1.001, Math.max(0, top + (row + 0.5) * stepY - 0.5));
    const y0 = Math.floor(y);
    const down = y - y0;
    for (let column = 0; column < COLUMNS; column++) {
      const x = Math.min(W - 1.001, Math.max(0, left + (column + 0.5) * stepX - 0.5));
      const x0 = Math.floor(x);
      const across = x - x0;
      const p = offset + y0 * W + x0;
      const upper = pixels[p] * (1 - across) + pixels[p + 1] * across;
      const lower = pixels[p + W] * (1 - across) + pixels[p + W + 1] * across;
      const v = upper * (1 - down) + lower * down;
      out[k++] = v;
      sum += v;
    }
  }
  const mean = sum / LENGTH;
  let contrast = 0;
  for (let i = from; i < k; i++) {
    out[i] -= mean;
    contrast += out[i] * out[i];
  }
  contrast = Math.sqrt(contrast);
  const scale = contrast > 25 ? 1 / contrast : 0; // an empty picture matches nothing
  for (let i = from; i < k; i++) out[i] *= scale;
}
// How alike two described pictures are: 1 is the same, 0 is unrelated.
function alike(a, i, b, j) {
  let sum = 0;
  i *= LENGTH;
  j *= LENGTH;
  for (let k = 0; k < LENGTH; k++) sum += a[i + k] * b[j + k];
  return sum;
}
function describeAll(track, box = null) {
  const all = new Float32Array(track.n * LENGTH);
  const part = box || track.box();
  for (let i = 0; i < track.n; i++) describe(track.pixels, track.offset(i), part, all, i);
  return { track, all };
}

/* ---- sliding one record along the other ---- */
// Slide the newest `seconds` of A along all of B, and find where the pictures agree best.
function slide(A, B, seconds) {
  const a = A.track;
  const b = B.track;
  const end = a.last();
  if (end - a.first() < seconds * 0.9) return null;
  const start = a.near(end - seconds);
  const low = b.first() - a.clock(start);
  const high = b.last() - end;
  if (high < low) return null;

  const { shift: rough, look, margin } = roughShift(A, B, start, low, high);
  const compare = changes(A, B, start);
  let best = { shift: rough, move: -1 };
  const peak = [];
  for (let step = -24; step <= 24; step++) {
    const shift = rough + step / 100;
    if (shift < low - 0.05 || shift > high + 0.05) continue;
    const move = compare(shift);
    peak.push({ shift, move });
    if (move > best.move) best = { shift, move };
  }
  const shift = centre(peak, best);
  return {
    shift,
    look, // how alike the pictures are
    move: best.move, // how alike the changes in them are
    margin, // how much better this is than the next best place
    energy: compare.energy, // how much happens at all
    sharp: best.move - Math.max(compare(shift - 0.2), compare(shift + 0.2)), // how clear the peak is
  };
}

function roughShift(A, B, start, low, high) {
  const a = A.track;
  const b = B.track;
  const end = a.last();
  const picks = new Set(); // five pictures a second are enough here
  for (let c = a.clock(start); c <= end; c += 0.2) picks.add(a.near(c));
  const scores = [];
  for (let shift = low; shift <= high + 1e-9; shift += 0.08) {
    let sum = 0;
    for (const i of picks) sum += alike(A.all, i, B.all, b.near(a.clock(i) + shift));
    scores.push({ shift, look: sum / picks.size });
  }
  const top = scores.reduce((x, y) => (y.look > x.look ? y : x));
  let rival = 0;
  for (const s of scores) if (Math.abs(s.shift - top.shift) > 0.8 && s.look > rival) rival = s.look;
  return { ...top, margin: top.look - rival };
}

// Looks only at what changes over time, which pins the shift to a fraction of a frame.
// Gives back a function that says how alike the changes are at a shift.
function changes(A, B, start) {
  const a = A.track;
  const b = B.track;
  const count = a.n - start;
  const mean = new Float32Array(LENGTH);
  for (let i = start; i < a.n; i++) for (let k = 0; k < LENGTH; k++) mean[k] += A.all[i * LENGTH + k] / count;
  const x = new Float32Array(count * LENGTH);
  let xx = 0;
  for (let r = 0; r < count; r++)
    for (let k = 0; k < LENGTH; k++) {
      const v = A.all[(start + r) * LENGTH + k] - mean[k];
      x[r * LENGTH + k] = v;
      xx += v * v;
    }

  const other = new Float32Array(LENGTH);
  const matching = new Int32Array(count);
  function compare(shift) {
    other.fill(0);
    for (let r = 0; r < count; r++) {
      const j = (matching[r] = b.near(a.clock(start + r) + shift) * LENGTH);
      for (let k = 0; k < LENGTH; k++) other[k] += B.all[j + k] / count;
    }
    let xy = 0;
    let yy = 0;
    for (let r = 0; r < count; r++)
      for (let k = 0; k < LENGTH; k++) {
        const y = B.all[matching[r] + k] - other[k];
        xy += x[r * LENGTH + k] * y;
        yy += y * y;
      }
    return xy / (Math.sqrt(xx * yy) + 1e-6);
  }
  compare.energy = Math.sqrt(xx / count);
  return compare;
}

// The middle of a peak, which is steadier than its single highest point.
function centre(peak, best) {
  const floor = best.move - 0.25 * (best.move - Math.min(...peak.map(p => p.move)));
  let weight = 0;
  let sum = 0;
  for (const { shift, move } of peak)
    if (move > floor && Math.abs(shift - best.shift) < 0.1) {
      weight += move - floor;
      sum += (move - floor) * shift;
    }
  return weight ? sum / weight : best.shift;
}

const sure = r => r.look > 0.72 && r.move > 0.55 && r.energy > 0.1 && r.sharp > 0.035 && r.margin > 0.03;
const calm = r => r.look > 0.94 && r.move > 0.94 && r.energy > 0.1 && r.sharp > 0.005 && r.margin > 0.035;
const quality = r => r.look + r.move;

// box: the part of the film's picture that the Movie box shows, if known.
// near: the spot was already picked out of the file, so a slow, calm shot that agrees almost perfectly is
// good enough. Otherwise more has to happen in the picture.
export function match(reaction, film, spans = [4, 8, 16], box = null, near = false) {
  if (reaction.n < 20 || film.n < 20) return { ok: false, why: 'warming' };
  const R = describeAll(reaction);
  const F = describeAll(film, box);
  let look = 0;
  for (const seconds of spans) {
    // Either one can be ahead, so try both ways round.
    const back = slide(F, R, seconds);
    const both = [slide(R, F, seconds), back && { ...back, shift: -back.shift }].filter(Boolean);
    both.sort((a, b) => quality(b) - quality(a));
    const found = both.find(r => sure(r) || (near && calm(r)));
    if (found) return { ok: true, ...found };
    for (const r of both) look = Math.max(look, r.look);
  }
  return { ok: false, why: look > 0.72 ? 'still' : 'none' };
}

/* ---- is the reactor's film paused? ---- */
const one = new Float32Array(LENGTH);
const two = new Float32Array(LENGTH);
// Compares the reaction's latest picture with the film at the moment it went still, and with the film at the
// moment it should be on by now. Above 0 it looks more like the first, so it is paused.
export function stuck(reaction, picture, film, then, now, box = null) {
  if (film.n < 20 || then < film.first() || now > film.last() + 0.3) return null;
  describe(picture, 0, reaction.roughBox(), one);
  const like = clock => {
    describe(film.pixels, film.offset(film.near(clock)), box || film.roughBox(), two);
    return alike(one, 0, two, 0);
  };
  return like(then) - like(now);
}

/* ---- finding the scene in the video file ---- */
// film: loose pictures from the file, seconds apart. Gives the likeliest shifts, to be checked closely.
export function locate(reaction, film, box = null) {
  if (reaction.n < 20 || film.n < 1) return [];
  const R = describeAll(reaction);
  const F = describeAll(film, box);
  const end = reaction.last();
  const start = Math.max(reaction.first(), end - 45);
  const all = [];
  for (let shift = film.first() - end; shift <= film.last() - start; shift += 0.1) {
    let sum = 0;
    let n = 0;
    for (let j = film.near(start + shift); j < film.n; j++) {
      const clock = film.clock(j) - shift;
      if (clock > end) break;
      if (clock < start) continue;
      const i = reaction.near(clock);
      if (Math.abs(reaction.clock(i) - clock) > 0.3) continue;
      sum += Math.max(-0.2, alike(R.all, i, F.all, j));
      n++;
    }
    if (n) all.push({ shift, score: sum / n - 0.22 / n }); // one lucky picture is not much proof
  }
  all.sort((a, b) => b.score - a.score);
  const places = [];
  for (const p of all) {
    if (p.score < 0.32 || places.length >= 6) break;
    if (!places.some(o => Math.abs(o.shift - p.shift) < 1)) places.push(p);
  }
  return places;
}

// The Movie box may cut off a part of the film. Given a likely shift, work out which part of the film the
// box really shows, by nudging the edges until the pictures agree best.
export function fitBox(reaction, film, shift) {
  const end = reaction.last();
  const samples = [];
  const seen = reaction.box();
  for (let c = Math.max(end - 8, reaction.first()); c <= end; c += 0.55) {
    const i = reaction.near(c);
    const clock = reaction.clock(i) + shift;
    if (clock < film.first() || clock > film.last()) continue;
    const picture = new Float32Array(LENGTH);
    describe(reaction.pixels, reaction.offset(i), seen, picture);
    samples.push({ picture, clock });
  }
  if (samples.length < 5) return null;
  const score = (box, off) => {
    let sum = 0;
    for (const { picture, clock } of samples) {
      describe(film.pixels, film.offset(film.near(clock + off)), box, two);
      sum += alike(picture, 0, two, 0);
    }
    return sum / samples.length;
  };
  const possible = ([left, top, right, bottom]) =>
    left >= 0 &&
    top >= 0 &&
    right <= W &&
    bottom <= H &&
    right - left >= W * 0.45 &&
    bottom - top >= H * 0.35;

  let best = null;
  for (const off of [-0.15, 0, 0.15]) {
    let box = film.box();
    let look = score(box, off);
    // Move one edge by `by`, and keep it if that helps.
    const nudge = (edge, by) => {
      const next = box.with(edge, box[edge] + by);
      if (!possible(next)) return false;
      const better = score(next, off);
      if (better <= look + 0.001) return false;
      [box, look] = [next, better];
      return true;
    };
    for (const step of [5, 2.5, 1.2, 0.6]) {
      let helped = true;
      for (let round = 0; helped && round < 6; round++) {
        helped = false;
        for (let edge = 0; edge < 4; edge++)
          for (const by of [-step, step]) if (nudge(edge, by)) helped = true;
      }
    }
    if (!best || look > best.look) best = { box, look };
  }
  return best;
}
