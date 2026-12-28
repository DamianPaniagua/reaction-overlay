// Decides what to move so that Plex and the reactor's film stay on the same moment.
// gap > 0: Plex is behind the reaction. gap < 0: Plex is ahead of it.
import { Track, Motion, match, stuck, toTrack, locate, fitBox } from './sync-core.js';
const sgn = x => (x < 0 ? -1 : 1);
const long = x => (Math.abs(x) >= 90 ? `${Math.round(Math.abs(x) / 60)} min` : `${Math.abs(x).toFixed(1)}s`);

export class Sync {
  constructor(api) {
    this.api = api;
    this.auto = false;
    this.every = 60;
    this.trim = 0;
    this.source = null;
    this.A = new Track();
    this.B = new Track();
    this.mr = new Motion();
    this.mp = new Motion();
    this.play = null;
    this.plex = { kind: null, playing: false, paused: false, pos: null, at: 0, canSeek: false, speed: 1 };
    this.cr = 1000;
    this.cp = 1000;
    this.rate = 1;
    this.D = null;
    this.T = 0;
    this.frozen = false;
    this.held = null;
    this.want = null;
    this.nextAuto = 0;
    this.seekLag = 0.5;
    this.over = 1.2;
    this.playLag = 0.08;
    this.grace = 0;
    this.lastR = this.lastP = null;
    this.phase = '';
    this.settle = null;
    this.learn = null;
    this.paired = false;
    this.speed = 1;
    this.film = { ready: false };
    this.F = null;
    this.finding = false;
    this.run = 0;
  }
  say(phase, text, toast) {
    if (this.phase + this.text !== phase + text || toast) {
      this.phase = phase;
      this.text = text;
      this.api.say({ phase, text, toast: !!toast });
    }
  }
  // Plex's film clock at time t. The mpv channel reports it exactly; otherwise it is counted while playing.
  plexClock(t) {
    const p = this.plex;
    return p.kind === 'mpv' && p.pos != null
      ? p.pos + (p.playing ? Math.min(2, Math.max(0, t - p.at)) * (p.speed || 1) : 0)
      : this.cp;
  }
  gap(t) {
    return this.D == null
      ? null
      : this.cr + this.D - this.plexClock(t) + this.trim + (this.film.ready ? 0.045 : 0);
  } // the reaction's picture reaches us a moment late

  /* ---- what comes in ---- */
  onReact(t, g) {
    this.mr.push(t, g);
    this.lastR = { t, g };
    if (!this.frozen && !this.idleR()) this.A.push(this.cr + (t - this.T) * this.rate, g);
  }
  setFilm(f) {
    const was = this.film.ready;
    this.film = f;
    if (f.ready !== was) {
      this.F = null;
      this.run++;
      this.finding = false;
      this.fit = null;
      if (f.ready) {
        this.B.clear();
        this.D = null;
      }
    }
    if (this.want) {
      this.nextTry = 0;
      if (f.ready) this.want.until = this.T + 40;
    }
  }
  onPlex(t, g) {
    if (this.film.ready) return;
    this.mp.push(t, g);
    this.lastP = { t, g };
    if (this.plex.playing || !this.plex.kind)
      this.B.push(this.plexClock(t) + (this.plex.kind === 'mpv' ? 0 : t - this.T), g);
  }
  idleR() {
    return this.source === 'player' && this.play && this.play.paused;
  }
  setSource(s) {
    if (s !== this.source) {
      this.source = s;
      this.play = null;
      this.forget();
    }
  }
  forget() {
    this.A.clear();
    this.B.clear();
    this.D = null;
    this.frozen = false;
    this.settle = null;
    if (this.held) {
      this.held = null;
      this.api.plex('play');
    }
    if (this.rate !== 1) this.setRate(1);
    this.setSpeed(1);
    this.nextAuto = 0;
  }
  setPlay(p, t = this.T) {
    const o = this.play;
    this.play = p ? { ...p, at: t } : null;
    if (o && p && !o.paused && !p.paused && !this.frozen) {
      const jump = p.t - o.t - (t - o.at) * this.rate;
      if (Math.abs(jump) > 1.6 && t > this.grace) {
        this.cr += jump;
        this.soon(t, 5);
      }
    }
  }
  setPlex(p, t = this.T) {
    const o = this.plex;
    this.plex = { ...o, ...p };
    if (o.kind !== this.plex.kind || (o.file && p.file && o.file !== p.file)) {
      this.B.clear();
      this.D = null;
      this.F = null;
      this.run++;
      this.finding = false;
      this.held = null;
      return;
    }
    if (this.plex.kind === 'windows' && p.jumped) {
      this.B.clear();
      this.D = null;
      this.soon(t, 3);
    }
    if (!this.auto || this.D == null || t < this.grace || this.settle) return;
    // Your own pause in Plex pauses the reaction too, and the same for play.
    if (
      !o.paused &&
      this.plex.paused &&
      !this.held &&
      this.source === 'player' &&
      this.play &&
      !this.play.paused
    ) {
      this.paired = true;
      this.api.react('pause');
      this.say('ok', 'Paused together');
    } else if (o.paused && !this.plex.paused) {
      if (this.held && t - this.held.at > 1) {
        this.held = null;
        this.grace = t + 4;
      }
      if (this.paired) {
        this.paired = false;
        this.api.react('play');
        this.grace = t + 1.5;
        this.soon(t, 5);
      }
    }
  }
  nudge(d) {
    if (this.D != null) {
      this.trim -= d;
      this.cr += d;
      this.api.trim(this.trim);
    }
  }
  soon(t, s) {
    if (!this.nextAuto || this.nextAuto > t + s) this.nextAuto = t + s;
  }
  setAuto(on, every) {
    this.every = every || this.every;
    if (on && !this.auto) this.nextAuto = this.T;
    if (!on && this.auto) {
      if (this.held) {
        this.held = null;
        this.api.plex('play');
      }
      this.setRate(1);
      this.setSpeed(1);
      if (this.want && !this.want.manual) this.want = null;
      this.say('off', '');
    }
    this.auto = on;
  }
  now() {
    this.want = { manual: true, twice: true, until: this.T + 40, round: 0, last: null };
    this.nextTry = 0;
    this.run++;
    this.finding = false;
    this.setRate(1);
    this.setSpeed(1);
    this.settle = null;
    this.sought = false;
    if (this.held) {
      this.held = null;
      this.api.plex('play');
    }
    this.say('find', this.film.text || 'Looking for the scene', true);
  }

  /* ---- finding the scene in the video file itself ---- */
  async read(kind, from, to) {
    const f = await this.api.film(kind, from, to);
    return f && f.n ? toTrack(f, this.film.hdr) : null;
  }
  // Compare the reaction's last seconds with the same stretch of the file, picture by picture.
  async closeUp(D, long) {
    const end = this.A.last(),
      back = Math.min(end - this.A.first(), long ? 17 : 8.6),
      F = await this.read('dense', end - back + D - 1.2, end + D + 1.2);
    if (!F) return null;
    const spans = long ? [8, 16] : [4, 8];
    let r = match(this.A, F, spans, this.fit, true);
    if (!r.ok) {
      const f = fitBox(this.A, F, D);
      if (f && f.look > 0.72) {
        const q = match(this.A, F, spans, f.box, true);
        if (q.ok) {
          r = q;
          this.fit = f.box;
        }
      }
    }
    this.why = r.why;
    if (r.ok) {
      this.F = F;
      const i = this.A.n - 1,
        c = this.A.clock(i),
        o = this.A.idx(i) * 2304,
        q = F.idx(F.near(c + r.D)) * 2304;
      this.api.pair(this.A.px.slice(o, o + 2304), F.px.slice(q, q + 2304));
      return r.D;
    }
    return null;
  }
  async search() {
    const id = ++this.run,
      w = this.want,
      live = () => this.run === id && this.want === w;
    this.finding = true;
    let D = null;
    try {
      if (this.D != null && !w.again) D = await this.closeUp(this.D);
      const mid = this.plexClock(this.T);
      let lo = mid,
        hi = mid;
      for (const r of [130, 300, 480]) {
        // seconds either side of Plex, nearest first
        if (D != null || !live()) break;
        if (w.again) {
          if (r > 130) break;
        } else if (w.manual || this.D == null)
          this.say(
            'find',
            r > 130
              ? `Looking further, ${Math.round(r / 60)} minutes either side`
              : 'Finding the scene in Plex',
          );
        const parts = await Promise.all([
          this.read('keys', Math.max(0, mid - r), lo),
          this.read('keys', hi, mid + r),
        ]);
        if (!live()) return;
        lo = Math.max(0, mid - r);
        hi = mid + r;
        let spots = [];
        for (let K of parts) {
          if (!K) continue;
          if ((K.last() - K.first()) / K.n > 9) K = (await this.read('fps', K.first(), K.last())) || K;
          spots.push(...locate(this.A, K, this.fit));
          if (this.fit) spots.push(...locate(this.A, K));
        }
        spots.sort((a, b) => b.score - a.score);
        this.spots = spots
          .slice(0, 4)
          .map(s => `${s.D.toFixed(1)}:${s.score.toFixed(2)}`)
          .join(' ');
        for (const s of spots.slice(0, 5)) {
          if (D != null || !live()) break;
          D = await this.closeUp(s.D);
        }
        if (D == null && spots.length && spots[0].score > 0.7 && live())
          D = await this.closeUp(spots[0].D, true);
      }
      if (D == null && w.again && live()) D = await this.closeUp(this.D); // second run found nothing new: check the spot we are on
    } catch (e) {
      this.why = 'error ' + e.message;
    }
    if (!live()) return;
    this.finding = false;
    this.nextTry = this.T + 2;
    if (D != null) {
      this.D = D;
      this.known = true;
      this.nextTry = 0;
    } else w.missed = (w.missed || 0) + 1;
  }

  // A quiet scene is still in both pictures. A pause is still only in the reaction while Plex moves on.
  looksPaused(t, still) {
    if (still < 0.6 || !this.lastR) return false;
    if (this.D == null) return still > 1.6;
    const c = this.film.ready ? this.cr + this.D - 0.15 : Math.min(this.cr + this.D - 0.15, this.B.last()),
      then = this.cr + this.D - still; // where the reaction would be on Plex's clock
    const P = this.film.ready ? this.F : this.B;
    if (this.film.ready && !(P && P.n && P.first() <= then && P.last() >= c)) {
      // fetch that stretch of the file, then judge
      if (!this.asking && t > (this.askAt || 0)) {
        this.asking = true;
        this.askAt = t + 0.5;
        this.read('dense', then - 0.5, this.cr + this.D + 4)
          .then(F => {
            if (F) this.F = F;
          })
          .finally(() => {
            this.asking = false;
          });
      }
      return false;
    }
    const d =
      c - then > 0.3 ? stuck(this.A, this.lastR.g, P, then, c, t, this.film.ready ? this.fit : null) : null;
    if (d == null) {
      this.sus = 0;
      return still > 4 && this.plex.playing && this.mp.stillFor(t) < 0.35;
    }
    if (d < 0.02) {
      this.sus = 0;
      return false;
    }
    this.sus = this.sus || t;
    return t - this.sus > 0.3; // must hold for a moment, a cut landing a frame apart does not count
  }

  /* ---- the loop ---- */
  setRate(r) {
    if (this.rate !== r) {
      this.rate = r;
      if (this.source === 'player') this.api.react('rate', r);
    }
  }
  setSpeed(r) {
    if (this.speed !== r) {
      this.speed = r;
      this.api.plex('speed', r);
    }
  }
  hold(t, why) {
    this.setSpeed(1);
    if (!this.held) {
      this.held = { why, at: t };
      this.api.plex('pause');
    }
  }
  tick(t) {
    const dt = Math.min(0.5, Math.max(0, t - this.T));
    this.T = t;
    if (!this.frozen && !this.idleR()) this.cr += dt * this.rate;
    if (this.plex.playing || !this.plex.kind) this.cp += dt;
    // A still picture may send no new frames, so repeat the last one to keep the record even.
    if (this.lastR && t - this.lastR.t > 0.3) this.onReact(t, this.lastR.g);
    if (this.lastP && t - this.lastP.t > 0.3 && this.plex.playing) this.onPlex(t, this.lastP.g);

    const still = this.mr.stillFor(t);
    if (!this.frozen && (this.idleR() || this.looksPaused(t, still))) {
      this.frozen = true;
      this.frozenAt = t;
      this.cr -= Math.min(still, this.idleR() ? 1.3 : 20) * this.rate;
      this.setRate(1);
    } else if (this.frozen && !this.idleR() && this.mr.moved > this.frozenAt) {
      this.frozen = false;
      this.cr += (t - this.mr.moved) * this.rate;
      this.soon(t, 6);
    }

    if (this.settle) {
      const s = this.settle;
      if (
        t > s.min &&
        this.plex.playing &&
        (this.plex.kind !== 'mpv' || Math.abs(this.plex.pos - s.to) < 3 || t > s.min + 6)
      ) {
        this.settle = null;
        if (this.plex.kind === 'mpv') {
          const e = this.gap(t);
          if (Math.abs(e) < 4) this.seekLag = Math.min(4, Math.max(0, this.seekLag + 0.6 * e));
          this.nextTry = t;
          this.known = true;
        } else {
          this.B.clear();
          this.nextTry = t + 3;
        }
      } else if (t > s.max) {
        this.settle = null;
        this.nextTry = t;
      }
      return;
    }

    const e = this.gap(t);
    if (
      this.auto &&
      e != null &&
      e < 0.02 &&
      this.frozen &&
      this.plex.playing &&
      !this.held &&
      t > this.grace &&
      this.plex.kind
    ) {
      this.hold(t, 'follow');
      this.say('wait', 'The reactor paused, so Plex is waiting');
    }
    if (this.held && !this.frozen && e != null && e >= -this.playLag) {
      this.held = null;
      this.api.plex('play');
      this.learn = { at: t + 1.2 };
      this.say('ok', 'Playing together');
      this.soon(t, 6);
      if (this.want) this.nextTry = t + 5;
    }
    if (this.learn && t > this.learn.at) {
      this.learn = null;
      if (this.plex.kind === 'mpv' && !this.held && !this.frozen && Math.abs(e) < 0.5)
        this.playLag = Math.min(0.6, Math.max(0, this.playLag + 0.6 * e));
    }
    if ((this.rate !== 1 || this.speed !== 1) && (e == null || this.frozen || sgn(e) !== this.trimSign)) {
      this.setRate(1);
      this.setSpeed(1);
      this.nextTry = t + 5;
      if (this.film.ready && e != null && !this.frozen) {
        this.known = true;
        this.nextTry = t + 0.3;
      }
    }

    if (this.auto && !this.want && t >= this.nextAuto && !this.held && !this.frozen) {
      this.want = { manual: false, twice: this.D == null, until: t + 25, round: 0, last: null };
      this.nextTry = t;
      if (this.D == null) this.say('find', 'Looking for the scene');
    }
    if (!this.want || this.held || this.rate !== 1 || this.speed !== 1 || t < (this.nextTry || 0)) return;
    if (this.known) {
      this.known = false;
      this.correct(t);
      return;
    }
    if (t > this.want.until && !this.finding) return this.lost(t);
    if (this.finding) return;
    if (!this.lastR || t - this.lastR.t > 3) {
      if (this.want.manual) this.say('find', 'Waiting for a picture from the reaction');
      return;
    }
    const quiet = this.mr.stillFor(t) > 4;
    if (this.frozen || quiet) {
      if (this.want.manual)
        this.say(
          'find',
          quiet
            ? 'The movie in the reaction is not moving. Check that it is playing and the Movie box is on it.'
            : 'Waiting for the reaction to play',
        );
      return;
    }
    if (this.film.ready) {
      if (this.A.last() - this.A.first() < 5) {
        if (this.want.manual) this.say('find', 'Watching the reaction for a few seconds');
        return;
      }
      this.search();
      return;
    }
    if (this.film.text && this.plex.kind === 'mpv' && this.want.manual && !/^Cannot/.test(this.film.text)) {
      this.say('find', this.film.text);
      this.want.until = t + 30;
    }
    if (this.plex.kind && !this.plex.playing) {
      if (this.want.manual) this.say('find', 'Press play in Plex');
      return;
    }
    this.nextTry = t + 0.6;
    const r = match(this.A, this.B);
    this.why = r.why;
    if (!r.ok) return;
    const w = this.want,
      g = this.cr + r.D - this.plexClock(t) + this.trim;
    if (!w.manual && Math.abs(g) > 2.5 && !(w.last != null && Math.abs(w.last - r.D) < 0.15)) {
      w.last = r.D;
      return;
    }
    this.D = r.D;
    this.correct(t);
  }
  correct(t) {
    const w = this.want,
      e = this.gap(t),
      a = Math.abs(e),
      p = this.play;
    if (this.sought) {
      this.sought = false;
      if (e > 0 && e < 8) this.over += e + 0.3;
      else if (e < -2) this.over = Math.max(0.3, this.over + (e + 1) * 0.7);
    }
    const room = p && p.end != null ? p.end - p.t : 0;
    const canR = this.source === 'player' && p && !p.paused,
      forward = e > 0 || room > a + 2;
    if (a <= (w.manual || w.round ? 0.045 : 0.07) || w.round >= 6) {
      // The first time it believes it is in sync, run the whole thing once more on new pictures. Both runs must agree.
      if (w.twice && !w.again && w.round < 6) {
        w.again = true;
        w.checkD = this.D;
        w.until = t + 30;
        this.nextTry = t + 0.1;
        this.say('find', 'Looks right, checking once more', w.manual);
        return;
      }
      const agreed = w.again && Math.abs(this.D - w.checkD) < 0.12;
      if (w.again && !agreed && !w.third) {
        w.third = true;
        w.checkD = this.D;
        w.until = t + 30;
        this.nextTry = t + 1;
        this.say('find', 'That moved it a little, checking again');
        return;
      }
      if (agreed) {
        this.want = null;
        this.nextAuto = t + this.every;
        return this.say('ok', 'In sync, checked twice', w.manual);
      }
      this.want = null;
      this.nextAuto = t + this.every;
      return this.say('ok', a < 0.2 ? 'In sync' : `About ${long(e)} apart`, w.manual);
    }
    w.round++;
    w.until = t + 40;
    this.nextTry = t + (this.film.ready ? 2.5 : 5);
    if (canR && forward && a <= 2.5) {
      // small: move the reaction, Plex is never touched
      if (a > 0.45) {
        this.api.react('seek', -e);
        this.cr -= e;
        this.grace = t + 2;
        this.say('move', `Moving the reaction ${long(e)}`);
      } else {
        this.trimSign = sgn(e);
        this.setRate(e > 0 ? 0.95 : 1.05);
        this.say('move', 'Closing the last bit of the gap');
      }
    } else if (!canR && a <= 0.7 && this.plex.kind === 'mpv' && this.plex.canSpeed) {
      // small, and only Plex can move: ease it over a few seconds
      this.trimSign = sgn(e);
      this.setSpeed(e > 0 ? 1.05 : 0.95);
      this.say('move', 'Closing the last bit of the gap');
    } else if (e < 0 && this.plex.kind && (a <= (this.plex.kind === 'mpv' ? 2.5 : 8) || !this.plex.canSeek)) {
      this.hold(t, 'catch');
      this.say('wait', `Plex is ${long(e)} ahead, holding it`, a > 2.5);
    } else if (this.plex.canSeek && this.plex.pos != null) {
      const to =
        (this.plex.kind === 'mpv'
          ? this.plexClock(t)
          : this.plex.pos + (this.plex.playing ? t - this.plex.at : 0)) +
        e +
        this.seekLag +
        (this.plex.kind === 'mpv' ? (canR ? 0 : 0.15) : this.over);
      this.api.plex('seek', Math.max(0, to));
      this.settle = { min: t + 0.35, max: t + 12, to };
      if (this.plex.kind !== 'mpv') {
        this.D = null;
        this.sought = true;
      }
      this.grace = t + 3;
      if (this.plex.paused) this.api.plex('play');
      this.say('move', `Moving Plex ${e > 0 ? 'ahead' : 'back'} ${long(e)}`, true);
    } else if (canR && forward) {
      this.api.react('seek', -e);
      this.cr -= e;
      this.grace = t + 2;
      this.say('move', `Moving the reaction ${long(e)}`, true);
    } else {
      this.want = null;
      this.nextAuto = t + this.every;
      this.say(
        'stuck',
        `Plex is ${long(e)} behind. Skip Plex ahead of the reaction, then press Sync now.`,
        true,
      );
    }
  }
  lost(t) {
    const m = this.want.manual,
      again = this.want.again;
    this.want = null;
    this.nextAuto = t + 10;
    if (again && this.D != null) {
      this.nextAuto = t + 20;
      return this.say('ok', 'In sync, but this scene was too plain to check twice', m);
    }
    if (this.D != null && !m) return; // keep going on the clocks, look again soon
    this.say(
      'stuck',
      this.mr.stillFor(t) > 4
        ? 'The movie in the reaction is not moving. Check that it is playing and the Movie box is on it.'
        : this.film.ready
          ? 'Could not find the scene. Check that Plex has the same episode and the Movie box fits the movie.'
          : /^Cannot/.test(this.film.text || '')
            ? this.film.text
            : !this.lastP
              ? 'Cannot see the Plex picture yet'
              : !this.lastR
                ? 'Cannot see the reaction yet'
                : this.why === 'still'
                  ? 'This scene is too still to match. Try again in a moment.'
                  : 'No matching scene yet. Get Plex within a few minutes of the reaction and check the Movie box.',
      m,
    );
  }
}
