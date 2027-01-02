// The live chat as a piece on the real screen. It has the same parts as a Panel, without a picture to draw.
import { live } from './live.js';
import { LiveChat } from './live-chat.js';

export class LivePanel {
  id = 'live';
  el = document.querySelector('#live');
  chat = new LiveChat(this.el);

  tall() {
    return live.state.cfg.place.live.h;
  }
  layout() {
    const { cfg, parts, source, chat, editing } = live.state;
    const { x, y, w, h } = cfg.place.live;
    const look = cfg.look.live;
    const ready = ['on', 'lost'].includes(chat.phase); // no empty box on the movie
    const shown = look.on && parts.live && source && (ready || editing);
    const page = Boolean(chat.page);
    Object.assign(this.el.style, {
      left: x * innerWidth + 'px',
      top: y * innerHeight + 'px',
      width: w * innerWidth + 'px',
      height: h * innerHeight + 'px',
      display: shown ? 'block' : 'none',
    });
    this.el.querySelector('.fr').classList.toggle('in', y * innerHeight < 34);
    if (!page) this.chat.forget();
    // A page lies on top of this by itself, except while things are being moved.
    this.chat.look(look, { height: innerHeight, page, photo: editing });
  }
}
