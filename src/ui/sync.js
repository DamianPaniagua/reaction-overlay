// Decides what to move so that Plex and the reactor's film stay on the same moment.
//
// Both films are followed on a clock in seconds: reactionClock counts while the reactor's film moves, and
// plexClock() is where Plex is. `shift` is what the pictures say lies between the two clocks. From that comes
// the gap. gap > 0: Plex is behind the reaction. gap < 0: Plex is ahead of it.
import { Track, Motion, toTrack } from './track.js';
import { match, stuck, locate, fitBox } from './match.js';

const REACH = [130, 300, 480]; // how far to look for the scene, in seconds either side of Plex
const LOOK_BACK = [60, 15]; // seconds of the reaction to search with. The short one is for just after a skip
const CLOSE = 0.045; // closer than this is in sync, in seconds
const CLOSE_ALREADY = 0.07; // while keeping in sync, do not touch what is closer than this
const STILL_LONG = 30; // a picture that is still for longer was not paused just now, in seconds
const GLANCE = 5; // how often to compare the two pictures that are on screen, in seconds
const DRIFT = 0.15; // a glance that is this far off asks for a real check
const CHECK = 60; // a real check reads the file. This long after the last clear glance,
const CHECK_RARELY = 300; // and at least this often
const PICTURE_DELAY = 0.045; // the reaction's picture reaches us a moment late

const NOT_MOVING =
  'The movie in the reaction is not moving. Check that it is playing and the Movie box is on it.';
const sign = x => (x < 0 ? -1 : 1);
const middleOf = three => [...three].sort((a, b) => a - b)[1];
const between = (x, low, high) => Math.min(high, Math.max(low, x));
function duration(seconds) {
  const s = Math.abs(seconds);
  return s >= 90 ? `${Math.round(s / 60)} min` : `${s.toFixed(1)}s`;
}

export class Sync {
  // api: { plex(command, value), react(command, value), say(message), trim(seconds), pair(a, b),
  //        film(kind, from, to) }
  constructor(api) {
    this.api = api;
    this.time = 0; // now, as of the last tick

    // settings
    this.auto = false;
    this.trim = 0; // fine-tuning by hand

    // the reaction
    this.source = null; // 'player', which can be controlled, or 'window'
    this.play = null; // the player's own status
    this.reaction = new Track();
    this.reactionMotion = new Motion();
    this.reactionClock = 1000;
    this.lastReaction = null;
    this.rate = 1;
    this.frozen = false; // the reactor paused the film

    // Plex
    this.plex = { kind: null, playing: false, paused: false, pos: null, at: 0, canSeek: false, speed: 1 };
    this.plexTrack = new Track();
    this.plexMotion = new Motion();
    this.plexCount = 1000; // stands in for the position while Plex does not tell it
    this.lastPlex = null;
    this.speed = 1;
    this.film = { ready: false }; // can the app read the file Plex is playing?
    this.filmPart = null; // the stretch of it that was read last
    this.keys = null; // key pictures of it that were read: { from, to, parts }
    this.filmBox = null; // the part of its picture that the Movie box shows

    // what is known and what is being done
    this.shift = null;
    this.fresh = false; // the shift was just measured, so act on it
    this.want = null; // the check in progress
    this.searchId = 0;
    this.searching = false;
    this.tryAt = 0;
    this.checkAt = 0; // when to check again by itself
    this.soon = false; // something happened, so that check should not wait
    this.misses = 0; // checks in a row that found nothing
    this.glanceAt = 0;
    this.checkedAt = 0;
    this.lag = null; // how late the Plex picture reaches us. Known: glances work.
    this.looks = []; // how late it was in the last three glances
    this.plexBox = null; // the part of the Plex window that the Movie box shows
    this.fits = 0;
    this.unlike = 0; // glances in a row that did not look alike
    this.held = null; // Plex is paused by us
    this.pausedTogether = false;
    this.landing = null; // Plex is jumping
    this.easing = 0; // direction in which a small gap is being closed
    this.quietUntil = 0; // ignore what Plex reports right after we moved it

    // learned along the way
    this.seekLag = 0.5; // how long a jump takes
    this.overshoot = 1.2; // the same with Windows' controls, which are less exact
    this.playLag = 0.08; // how long Plex takes to start playing
    this.measureStart = 0;

    this.phase = '';
    this.text = '';
  }

  say(phase, text, toast = false) {
    if (this.phase === phase && this.text === text && !toast) return;
    this.phase = phase;
    this.text = text;
    this.api.say({ phase, text, toast });
  }

  /* ---- the two clocks ---- */
  get exact() {
    return this.plex.kind === 'mpv';
  }
  plexClock(t) {
    const { pos, at, playing, speed } = this.plex;
    if (!this.exact || pos == null) return this.plexCount;
    return pos + (playing ? between(t - at, 0, 2) * (speed || 1) : 0);
  }
  gap(t) {
    if (this.shift == null) return null;
    const delay = this.film.ready ? PICTURE_DELAY : 0;
    return this.reactionClock + this.shift - this.plexClock(t) + this.trim + delay;
  }
  playerPaused() {
    return Boolean(this.source === 'player' && this.play && this.play.paused);
  }

  /* ---- what comes in ---- */
  onReact(t, picture) {
    this.reactionMotion.push(t, picture);
    this.lastReaction = { t, picture };
    if (!this.frozen && !this.playerPaused())
      this.reaction.push(this.reactionClock + (t - this.time) * this.rate, picture);
  }
  onPlex(t, picture) {
    this.lastPlex = { t, picture };
    if (this.film.ready) {
      if (this.plex.playing && !this.landing) this.plexTrack.push(this.plexClock(t), picture); // for glances
      return;
    }
    this.plexMotion.push(t, picture);
    if (this.plex.playing || !this.plex.kind)
      this.plexTrack.push(this.plexClock(t) + (this.exact ? 0 : t - this.time), picture);
  }
  setFilm(film) {
    const changed = film.ready !== this.film.ready;
    this.film = film;
    if (changed) {
      this.cancelSearch();
      this.filmPart = null;
      this.keys = null;
      this.filmBox = null;
      if (film.ready) {
        this.plexTrack.clear();
        this.shift = null;
        this.checkSoon(this.time, 1);
      }
    }
    if (!this.want) return;
    this.tryAt = 0;
    if (film.ready) this.want.until = this.time + 40;
  }
  // The Movie box was moved, so what was seen before no longer counts.
  setBox(box) {
    if (this.box === box) return;
    this.box = box;
    this.filmBox = null;
    this.plexBox = null;
    this.reaction.clear();
  }
  setSource(source) {
    if (source === this.source) return;
    this.source = source;
    this.play = null;
    this.forget();
  }
  forget() {
    this.cancelSearch();
    this.reaction.clear();
    this.plexTrack.clear();
    this.shift = null;
    this.frozen = false;
    this.landing = null;
    this.release();
    this.setRate(1);
    this.setSpeed(1);
    this.misses = 0;
    this.checkAt = 0;
  }
  setPlay(play, t = this.time) {
    const was = this.play;
    this.play = play ? { ...play, at: t } : null;
    if (!was || !play || was.paused || play.paused || this.frozen || t <= this.quietUntil) return;
    // Someone skipped in the reaction.
    const jump = play.t - was.t - (t - was.at) * this.rate;
    if (Math.abs(jump) > 1.6) {
      this.reactionClock += jump;
      this.checkSoon(t, 5);
    }
  }
  setPlex(news, t = this.time) {
    const was = this.plex;
    this.plex = { ...was, ...news };
    if (was.kind !== this.plex.kind || (was.file && news.file && was.file !== news.file)) {
      this.cancelSearch();
      this.plexTrack.clear();
      this.shift = null;
      this.filmPart = null;
      this.keys = null;
      this.plexBox = null;
      this.held = null;
      this.misses = 0;
      this.checkSoon(t, 3); // the next episode, most likely
      return;
    }
    if (this.plex.kind === 'windows' && news.jumped) {
      this.plexTrack.clear();
      this.shift = null;
      this.checkSoon(t, 3);
    }
    if (this.auto && this.shift != null && t >= this.quietUntil && !this.landing) this.followPlex(was, t);
  }
  // Your own pause in Plex pauses the reaction too, and the same for play.
  followPlex(was, t) {
    const { paused } = this.plex;
    if (paused === was.paused) return;
    if (paused) {
      if (this.held || this.source !== 'player' || !this.play || this.play.paused) return;
      this.pausedTogether = true;
      this.api.react('pause');
      this.say('ok', 'Paused together');
      return;
    }
    if (this.held && t - this.held.at > 1) {
      this.held = null;
      this.quietUntil = t + 4;
    }
    if (this.pausedTogether) {
      this.pausedTogether = false;
      this.api.react('play');
      this.quietUntil = t + 1.5;
      this.checkSoon(t, 5);
    }
  }
  // The reaction was moved by hand by d seconds. Remember it as fine-tuning.
  nudge(d) {
    if (this.shift == null) return;
    this.trim -= d;
    this.reactionClock += d;
    this.api.trim(this.trim);
  }
  setAuto(on) {
    if (on && !this.auto) this.checkAt = this.time;
    if (!on && this.auto) {
      this.release();
      this.setRate(1);
      this.setSpeed(1);
      if (this.want && !this.want.manual) this.want = null;
      this.say('off', '');
    }
    this.auto = on;
  }
  // The Sync now button.
  now() {
    this.cancelSearch();
    this.want = { manual: true, twice: true, until: this.time + 40, round: 0 };
    this.misses = 0;
    this.tryAt = 0;
    this.landing = null;
    this.jumped = false;
    this.setRate(1);
    this.setSpeed(1);
    this.release();
    this.say('find', this.film.text || 'Looking for the scene', true);
  }

  /* ---- moving things ---- */
  setRate(rate) {
    if (this.rate === rate) return;
    this.rate = rate;
    if (this.source === 'player') this.api.react('rate', rate);
  }
  setSpeed(speed) {
    if (this.speed === speed) return;
    this.speed = speed;
    this.api.plex('speed', speed);
  }
  hold(t) {
    this.setSpeed(1);
    if (this.held) return;
    this.held = { at: t };
    this.api.plex('pause');
  }
  release() {
    if (!this.held) return;
    this.held = null;
    this.api.plex('play');
  }
  moveReaction(gap, t, toast = false) {
    this.api.react('seek', -gap);
    this.reactionClock -= gap;
    this.quietUntil = t + 2;
    this.say('move', `Moving the reaction ${duration(gap)}`, toast);
  }
  movePlex(gap, t, playerCanMove) {
    const { pos, at, playing, paused } = this.plex;
    const from = this.exact ? this.plexClock(t) : pos + (playing ? t - at : 0);
    // Aim a touch far when only Plex can close the rest, because slowing down is smoother than another jump.
    const extra = this.exact ? (playerCanMove ? 0 : 0.15) : this.overshoot;
    const to = Math.max(0, from + gap + this.seekLag + extra);
    this.api.plex('seek', to);
    this.landing = { from: t + 0.35, until: t + 12, to };
    if (!this.exact) {
      this.shift = null;
      this.jumped = true;
    }
    this.quietUntil = t + 3;
    if (paused) this.api.plex('play');
    this.say('move', `Moving Plex ${gap > 0 ? 'ahead' : 'back'} ${duration(gap)}`, true);
  }

  /* ---- finding the scene in the video file itself ---- */
  cancelSearch() {
    this.fresh = false;
    this.searchId++;
    this.searching = false;
  }
  async read(kind, from, to) {
    const part = await this.api.film(kind, from, to);
    return part?.n ? toTrack(part, this.film.hdr) : null;
  }
  // Compare the reaction's last seconds with the same stretch of the file, picture by picture.
  // `quick` reads less than half as much. That is enough to see that nothing changed.
  async closeUp(shift, { long = false, quick = false } = {}) {
    if (quick) return this.quickLook(shift);
    // Only the newest seconds. Before that the reactor may have been somewhere else in the film.
    const recent = this.reaction.tail(long ? 17 : 8.6);
    const end = recent.last();
    const part = await this.read('dense', recent.first() + shift - 1.2, end + shift + 1.2);
    if (!part) return null;
    const spans = long ? [8, 16] : [4, 8];
    let found = match(recent, part, spans, this.filmBox, true);
    if (!found.ok) {
      // Perhaps the Movie box cuts off a part of the film.
      const cut = fitBox(recent, part, shift);
      const again = cut && cut.look > 0.72 && match(recent, part, spans, cut.box, true);
      if (again?.ok) {
        found = again;
        this.filmBox = cut.box;
      }
    }
    this.why = found.why;
    if (!found.ok) return null;
    this.filmPart = part;
    this.api.pair(recent.picture(end), part.picture(end + found.shift));
    return found.shift;
  }
  async quickLook(shift) {
    const { found } = await this.glimpse(shift);
    return found.ok ? found.shift : null;
  }
  async glimpse(shift) {
    const recent = this.reaction.tail(4.6);
    const part = await this.read('light', recent.first() + shift - 0.5, recent.last() + shift + 0.5);
    const found = part ? match(recent, part, [4], this.filmBox, true) : { ok: false };
    return { recent, part, found };
  }
  // Is a likely place worth reading in full? Most are not, and reading is what costs the most.
  async promising(shift) {
    const { recent, part, found } = await this.glimpse(shift);
    if (!part) return false;
    return found.ok || found.why !== 'none' || fitBox(recent, part, shift)?.look > 0.68;
  }
  // The file's key pictures from one moment to another, in pieces. What was read stays, so looking again
  // does not read it again.
  async readKeys(from, to) {
    const middle = (from + to) / 2;
    if (!this.keys || to < this.keys.from || from > this.keys.to)
      this.keys = { from: middle, to: middle, parts: [] };
    const { keys } = this;
    const nothing = { fine: true, part: null };
    const [before, after] = await Promise.all([
      from < keys.from ? this.readKeyPart(from, keys.from) : nothing,
      to > keys.to ? this.readKeyPart(keys.to, to) : nothing,
    ]);
    if (this.keys !== keys) return []; // another file plays now
    // What failed is read again next time.
    if (before.fine) keys.from = Math.min(from, keys.from);
    if (after.fine) keys.to = Math.max(to, keys.to);
    keys.parts.push(...[before.part, after.part].filter(Boolean));
    return keys.parts;
  }
  async readKeyPart(from, to) {
    const got = await this.api.film('keys', from, to);
    if (!got?.n) return { fine: Boolean(got && !got.err), part: null }; // past the end there is nothing to read
    const part = toTrack(got, this.film.hdr);
    // Some files have a key picture only every ten seconds or more. Then read two a second.
    const sparse = (part.last() - part.first()) / part.n > 9;
    return { fine: true, part: (sparse && (await this.read('fps', part.first(), part.last()))) || part };
  }
  // The likeliest places for what the reaction shows now, best first.
  likelyPlaces(parts, from, to) {
    const end = this.reaction.last();
    const boxes = this.filmBox ? [this.filmBox, null] : [null];
    const [long, short] = LOOK_BACK;
    const spans = end - this.reaction.first() > 2 * short ? [long, short] : [long];
    const all = spans
      .map(seconds => this.reaction.tail(seconds))
      .flatMap(recent => boxes.flatMap(box => parts.flatMap(part => locate(recent, part, box))))
      .filter(({ shift }) => between(end + shift, from, to) === end + shift)
      .sort((a, b) => b.score - a.score);
    // Both spans may point at the same spot.
    const places = all.filter((p, i) => !all.slice(0, i).some(o => Math.abs(o.shift - p.shift) < 0.25));
    this.spots = places
      .slice(0, 4)
      .map(p => `${p.shift.toFixed(1)}:${p.score.toFixed(2)}`)
      .join(' ');
    return places;
  }
  async findShift(want, live) {
    if (this.shift != null && !want.again) {
      // Most of the time nothing changed.
      const quick = want.manual ? null : await this.closeUp(this.shift, { quick: true });
      const same = quick ?? (live() ? await this.closeUp(this.shift) : null);
      if (same != null) return same;
      want.calm = !want.manual && this.why === 'still';
      if (want.calm) return null; // it looks right, but too little moves to be sure
    }
    const middle = this.plexClock(this.time);
    const tried = [];
    // Again and again without luck: then it is not worth looking far and wide.
    const near = want.again || this.misses > 1;
    for (const reach of near ? REACH.slice(0, 1) : REACH) {
      if (!live()) return null;
      const [from, to] = [Math.max(0, middle - reach), middle + reach];
      const known = this.keys && from >= this.keys.from && to <= this.keys.to;
      if (!known && !want.again && (want.manual || this.shift == null)) {
        const further = `Looking further, ${Math.round(reach / 60)} minutes either side`;
        this.say('find', reach === REACH[0] ? 'Finding the scene in Plex' : further);
      }
      const parts = await this.readKeys(from, to);
      if (!live()) return null;
      const places = this.likelyPlaces(parts, from, to).filter(
        p => !tried.some(t => Math.abs(t - p.shift) < 0.05),
      );
      for (const [i, { shift }] of places.slice(0, want.manual || !this.misses ? 5 : 3).entries()) {
        if (!live()) return null;
        tried.push(shift);
        const first = i === 0 && !this.misses; // mostly the right one, so do not lose time on it
        if (!first && !(await this.promising(shift))) continue;
        if (!live()) return null;
        const found = await this.closeUp(shift);
        if (found != null) return found;
      }
      if (places[0]?.score > 0.7 && live() && (await this.promising(places[0].shift)) && live()) {
        const found = await this.closeUp(places[0].shift, { long: true });
        if (found != null) return found;
      }
    }
    // The second run found nothing new, so check the spot it is on.
    return want.again && live() ? this.closeUp(this.shift) : null;
  }
  async search() {
    this.cancelSearch();
    const id = this.searchId;
    const { want } = this;
    const live = () => this.searchId === id && this.want === want;
    this.searching = true;
    let shift = null;
    try {
      shift = await this.findShift(want, live);
    } catch (e) {
      this.why = 'error ' + e.message;
    }
    if (!live()) return;
    this.searching = false;
    this.tryAt = this.time + 2;
    if (shift == null) {
      want.failed = (want.failed || 0) + 1;
      if (want.calm) this.finish(15);
      else if (!want.manual && want.failed >= 2) this.lost(); // by itself it tries again later
      return;
    }
    this.shift = shift;
    this.fresh = true;
    this.tryAt = 0;
  }

  /* ---- did the reactor pause? ---- */
  // A quiet scene is still in both pictures. A pause is still only in the reaction while Plex moves on.
  looksPaused(t, still) {
    if (still < 0.6 || !this.lastReaction) return false;
    if (this.shift == null) return still > 1.6;
    const { ready } = this.film;
    // Where the reaction went still, and where it would be by now, on Plex's clock.
    const now = this.reactionClock + this.shift;
    const then = now - still;
    const to = ready ? now - 0.15 : Math.min(now - 0.15, this.plexTrack.last());
    const part = ready ? this.filmPart : this.plexTrack;
    if (ready && !(part?.n && part.first() <= then && part.last() >= to)) {
      if (still < STILL_LONG) this.readPart(t, then - 0.5, now + 4); // judge when it is here
      return false;
    }
    const difference =
      to - then > 0.3
        ? stuck(this.reaction, this.lastReaction.picture, part, then, to, ready ? this.filmBox : null)
        : null;
    if (difference == null) {
      this.suspectSince = 0;
      return still > 4 && this.plex.playing && this.plexMotion.stillFor(t) < 0.35;
    }
    if (difference < 0.02) {
      this.suspectSince = 0;
      return false;
    }
    // It must hold for a moment. A cut that lands a frame apart does not count.
    this.suspectSince ||= t;
    return t - this.suspectSince > 0.3;
  }
  async readPart(t, from, to) {
    if (this.reading || t <= (this.readAfter || 0)) return;
    this.reading = true;
    this.readAfter = t + 0.5;
    try {
      const part = await this.read('dense', from, to);
      this.filmPart = part || this.filmPart;
      // It stops early where the film ends. Asking again would give the same.
      if (!part || part.last() < to - 1) this.readAfter = this.time + 10;
    } finally {
      this.reading = false;
    }
  }

  /* ---- the loop, about 25 times a second ---- */
  tick(t) {
    this.runClocks(t);
    this.watchForPause(t);
    if (this.landing) return this.waitForLanding(t);
    const gap = this.gap(t);
    this.keepTogether(t, gap);
    this.stopEasing(t, gap);
    this.glance(t);
    this.check(t);
  }

  runClocks(t) {
    const passed = between(t - this.time, 0, 0.5);
    this.time = t;
    if (!this.frozen && !this.playerPaused()) this.reactionClock += passed * this.rate;
    if (this.plex.playing || !this.plex.kind) this.plexCount += passed;
    // A still picture may send no new frames, so repeat the last one to keep the record even.
    const late = last => last && t - last.t > 0.3;
    if (late(this.lastReaction)) this.onReact(t, this.lastReaction.picture);
    if (late(this.lastPlex) && this.plex.playing) this.onPlex(t, this.lastPlex.picture);
  }

  watchForPause(t) {
    const still = this.reactionMotion.stillFor(t);
    const paused = this.playerPaused();
    if (!this.frozen && (paused || this.looksPaused(t, still))) {
      this.frozen = true;
      this.frozenAt = t;
      this.reactionClock -= Math.min(still, paused ? 1.3 : 20) * this.rate; // it ran on until now
      this.setRate(1);
    } else if (this.frozen && !paused && this.reactionMotion.moved > this.frozenAt) {
      this.frozen = false;
      this.reactionClock += still * this.rate;
      this.checkSoon(t, 6);
    }
  }

  // Plex jumped. Wait until it plays from there, and learn how long that takes.
  waitForLanding(t) {
    const { from, until, to } = this.landing;
    const there = !this.exact || Math.abs(this.plex.pos - to) < 3 || t > from + 6;
    if (t > from && this.plex.playing && there) {
      this.landing = null;
      if (this.exact) {
        const gap = this.gap(t);
        if (Math.abs(gap) < 4) this.seekLag = between(this.seekLag + 0.6 * gap, 0, 4);
        this.tryAt = t;
        this.fresh = true;
      } else {
        this.plexTrack.clear();
        this.tryAt = t + 3;
      }
    } else if (t > until) {
      this.landing = null;
      this.tryAt = t;
    }
  }

  // Plex waits while the reactor's film is paused, and starts again with it.
  keepTogether(t, gap) {
    const { kind, playing } = this.plex;
    const known = gap != null;
    if (
      this.auto &&
      known &&
      gap < 0.02 &&
      this.frozen &&
      playing &&
      !this.held &&
      t > this.quietUntil &&
      kind
    ) {
      this.hold(t);
      this.say('wait', 'The reactor paused, so Plex is waiting');
    }
    if (this.held && !this.frozen && known && gap >= -this.playLag) {
      this.release();
      this.measureStart = t + 1.2;
      this.say('ok', 'Playing together');
      this.checkSoon(t, 6);
      if (this.want) this.tryAt = t + 5;
    }
    if (this.measureStart && t > this.measureStart) {
      this.measureStart = 0;
      if (this.exact && !this.held && !this.frozen && known && Math.abs(gap) < 0.5)
        this.playLag = between(this.playLag + 0.6 * gap, 0, 0.6);
    }
  }

  // A small gap is closed by playing slightly faster or slower, until it is gone.
  ease(gap, move) {
    this.easing = sign(gap);
    move();
    this.say('move', 'Closing the last bit of the gap');
  }
  get eased() {
    return this.rate !== 1 || this.speed !== 1;
  }
  stopEasing(t, gap) {
    if (!this.eased || (gap != null && !this.frozen && sign(gap) === this.easing)) return;
    this.setRate(1);
    this.setSpeed(1);
    this.tryAt = t + 5;
    if (this.film.ready && gap != null && !this.frozen) {
      this.fresh = true;
      this.tryAt = t + 0.3;
    }
  }

  /* ---- checking ---- */
  // Compares what is on screen right now. It costs next to nothing, because no video has to be read, but it
  // is less exact. So it only decides whether a real check is needed.
  glance(t) {
    if (t < this.glanceAt) return;
    this.glanceAt = t + GLANCE;
    const idle = this.auto && this.film.ready && this.shift != null && !this.want;
    if (!idle || this.held || this.eased || this.frozen || !this.plex.playing) return;
    // Plex was moved by hand. The clocks tell that without any pictures.
    if (Math.abs(this.gap(t)) > DRIFT) return this.checkSoon(t, GLANCE);
    if (this.plexTrack.last() - this.plexTrack.first() < 9) return;
    const found = this.compareScreens(this.reaction.tail(12), this.plexTrack.tail(10));
    if (!found.ok) {
      // Unlike twice: the reactor skipped, or shows something else.
      this.unlike = found.why === 'none' ? this.unlike + 1 : 0;
      if (this.unlike >= 2 && this.looks.length && !this.misses) this.checkSoon(t, 0);
      return;
    }
    this.unlike = 0;
    // Right after a real check, the difference is only how late the picture is. One glance can be a little
    // off, so small differences are judged by the middle of three.
    const late = this.shift - found.shift;
    this.looks = [...this.looks.slice(-2), late];
    const three = this.looks.length === 3 ? middleOf(this.looks) : null;
    if (this.lag == null && Math.abs(three ?? 1) < 0.4) this.lag = three;
    const drift = Math.abs(late - (this.lag ?? 0)) > 0.5 ? 1 : this.lag != null && Math.abs(three - this.lag);
    if (drift > DRIFT) this.checkSoon(t, Math.max(0, this.checkedAt + 15 - t));
    else if (this.lag != null && !this.soon)
      this.checkAt = Math.max(this.checkAt, Math.min(t + CHECK, this.checkedAt + CHECK_RARELY));
  }
  compareScreens(recent, plex) {
    const found = match(recent, plex, [8], this.plexBox, true);
    if (found.ok || this.looks.length || this.fits >= 3) return found;
    // Right after a real check. Perhaps the Movie box shows only a part of what is in the Plex window.
    this.fits++;
    const cut = fitBox(recent, plex, this.shift);
    const again = cut && cut.look > 0.72 && match(recent, plex, [8], cut.box, true);
    if (!again?.ok) return found;
    this.plexBox = cut.box;
    return again;
  }
  checkSoon(t, seconds) {
    this.soon = true;
    if (!this.checkAt || this.checkAt > t + seconds) this.checkAt = t + seconds;
  }
  check(t) {
    if (this.auto && !this.want && t >= this.checkAt && !this.held && !this.frozen) {
      this.want = { manual: false, twice: this.shift == null, until: t + 25, round: 0 };
      this.soon = false;
      this.tryAt = t;
      if (this.shift == null) this.say('find', 'Looking for the scene');
    }
    if (!this.want || this.held || this.eased || t < this.tryAt) return;
    const { fresh } = this;
    this.fresh = false;
    if (fresh && this.shift != null) return this.correct(t);
    if (this.searching) return;
    if (t > this.want.until) return this.lost();
    const waiting = this.notReady(t);
    if (waiting) {
      if (this.want.manual && waiting !== true) this.say('find', waiting);
    } else if (this.film.ready) this.search();
    else this.compareWindows(t);
  }
  // What it is still waiting for, if anything.
  notReady(t) {
    if (!this.lastReaction || t - this.lastReaction.t > 3) return 'Waiting for a picture from the reaction';
    if (this.reactionMotion.stillFor(t) > 4) return NOT_MOVING;
    if (this.frozen) return 'Waiting for the reaction to play';
    if (this.film.ready) {
      const enough = this.reaction.last() - this.reaction.first() >= 5;
      return enough ? null : 'Watching the reaction for a few seconds';
    }
    if (this.film.text && this.exact && this.want.manual && !this.film.text.startsWith('Cannot')) {
      this.say('find', this.film.text);
      this.want.until = t + 30;
    }
    return this.plex.kind && !this.plex.playing ? 'Press play in Plex' : null;
  }
  // Without the file, compare what both windows have shown so far.
  compareWindows(t) {
    const { want } = this;
    want.tries = (want.tries || 0) + 1;
    this.tryAt = t + (want.tries > 5 ? 2 : 0.6); // each try compares everything seen so far
    const found = match(this.reaction, this.plexTrack);
    this.why = found.why;
    if (!found.ok) return;
    const gap = this.reactionClock + found.shift - this.plexClock(t) + this.trim;
    const seenBefore = want.last != null && Math.abs(want.last - found.shift) < 0.15;
    if (!want.manual && Math.abs(gap) > 2.5 && !seenBefore) {
      want.last = found.shift; // a big change has to be seen twice
      return;
    }
    this.shift = found.shift;
    this.correct(t);
  }

  // Close the gap with whatever moves the least.
  correct(t) {
    const { want, play, plex } = this;
    const gap = this.gap(t);
    const size = Math.abs(gap);
    if (this.jumped) {
      this.jumped = false;
      if (gap > 0 && gap < 8) this.overshoot += gap + 0.3;
      else if (gap < -2) this.overshoot = Math.max(0.3, this.overshoot + (gap + 1) * 0.7);
    }
    if (size <= (want.manual || want.round ? CLOSE : CLOSE_ALREADY) || want.round >= 6)
      return this.confirm(t, gap);

    want.round++;
    want.until = t + 40;
    this.tryAt = t + (this.film.ready ? 2.5 : 5);
    const playerCanMove = Boolean(this.source === 'player' && play && !play.paused);
    const roomAhead = play?.end != null ? play.end - play.t : 0; // a live stream has none
    const reactionCanMove = playerCanMove && (gap > 0 || roomAhead > size + 2);

    if (reactionCanMove && size <= 0.45) this.ease(gap, () => this.setRate(gap > 0 ? 0.95 : 1.05));
    else if (reactionCanMove && size <= 2.5) this.moveReaction(gap, t);
    else if (!playerCanMove && size <= 0.7 && this.exact && plex.canSpeed)
      this.ease(gap, () => this.setSpeed(gap > 0 ? 1.05 : 0.95));
    else if (gap < 0 && plex.kind && (size <= (this.exact ? 2.5 : 8) || !plex.canSeek)) {
      this.hold(t);
      this.say('wait', `Plex is ${duration(gap)} ahead, holding it`, size > 2.5);
    } else if (plex.canSeek && plex.pos != null) this.movePlex(gap, t, playerCanMove);
    else if (reactionCanMove) this.moveReaction(gap, t, true);
    else {
      const help = 'Skip Plex ahead of the reaction, then press Sync now.';
      this.finish(CHECK, 'stuck', `Plex is ${duration(gap)} behind. ${help}`, true);
    }
  }
  // The first time it believes it is in sync, everything runs once more on new pictures. Both runs must agree.
  confirm(t, gap) {
    const { want, shift } = this;
    const agreed = want.again && Math.abs(shift - want.checked) < 0.12;
    const again = (seconds, text, toast) => {
      want.checked = shift;
      want.until = t + 30;
      this.tryAt = t + seconds;
      this.say('find', text, toast);
    };
    if (want.twice && !want.again && want.round < 6) {
      want.again = true;
      return again(0.1, 'Looks right, checking once more', want.manual);
    }
    if (want.again && !agreed && !want.third) {
      want.third = true;
      return again(1, 'That moved it a little, checking again');
    }
    const close = Math.abs(gap) < 0.2 ? 'In sync' : `About ${duration(gap)} apart`;
    this.finish(CHECK, 'ok', agreed ? 'In sync, checked twice' : close, want.manual);
  }
  finish(nextCheck, phase, text, toast) {
    this.want = null;
    this.checkedAt = this.time;
    this.unlike = 0;
    if (phase === 'ok') {
      this.misses = 0;
      this.lag = null; // both are together now, so measure it again
      this.looks = [];
      this.fits = 0;
    }
    this.checkAt = this.time + nextCheck;
    if (text) this.say(phase, text, toast);
  }
  // It could not be found in time.
  lost() {
    const { manual, again } = this.want;
    if (this.shift != null && again)
      return this.finish(20, 'ok', 'In sync, but this scene was too plain to check twice', manual);
    // Go on with the clocks and look again, less and less often.
    const wait = 10 * 2 ** this.misses++;
    if (this.shift != null && !manual) return this.finish(Math.min(CHECK, wait));
    this.finish(Math.min(30, wait), 'stuck', this.whyLost(), manual);
  }
  whyLost() {
    const { ready, text = '' } = this.film;
    if (this.reactionMotion.stillFor(this.time) > 4) return NOT_MOVING;
    if (ready)
      return 'Could not find the scene. Check that Plex has the same episode and the Movie box fits the movie.';
    if (text.startsWith('Cannot')) return text;
    if (!this.lastPlex) return 'Cannot see the Plex picture yet';
    if (!this.lastReaction) return 'Cannot see the reaction yet';
    if (this.why === 'still') return 'This scene is too still to match. Try again in a moment.';
    return 'No matching scene yet. Get Plex within a few minutes of the reaction and check the Movie box.';
  }

  // For the app window and the copied details.
  stats(t) {
    return {
      pos: this.plexClock(t),
      playing: this.plex.playing,
      gap: this.gap(t),
      frozen: this.frozen,
      still: +this.reactionMotion.stillFor(t).toFixed(1),
      his: this.reaction.n,
      spots: this.spots,
      why: this.why,
      lag: this.lag,
    };
  }
}
