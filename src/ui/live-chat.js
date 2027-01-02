// The live chat as we draw it: lines with names, writing and emotes. The overlay and the small copy of the
// screen in the app window both use it. A chat that is a web page shows up here only as a picture.
const KEPT = 60;
const DESIGN = 1080; // the writing size is in pixels on a screen this high
// Twitch gives people without a colour one of these, by their name.
const COLORS = ['#ff6b6b', '#5cb3ff', '#4fd18b', '#ffb454', '#c58cff', '#5ad7d7', '#ff8ad0', '#b6d957'];

const make = (tag, props = {}) => Object.assign(document.createElement(tag), props);
const picture = url => 'emote?u=' + encodeURIComponent(url);

// Names may have any colour. Dark ones are made lighter until they can be read on a movie.
const cache = new Map();
function readable(name, color) {
  const key = color || name;
  if (!cache.has(key)) cache.set(key, lighter(color || COLORS[hash(name) % COLORS.length]));
  if (cache.size > 2000) cache.delete(cache.keys().next().value);
  return cache.get(key);
}
function hash(text) {
  let n = 0;
  for (const c of text) n = (n * 31 + c.codePointAt(0)) >>> 0;
  return n;
}
export function lighter(hex) {
  const [, rgb] = /^#([0-9a-f]{6})$/i.exec(hex) || [];
  if (!rgb) return '#fff';
  let c = [0, 2, 4].map(i => parseInt(rgb.slice(i, i + 2), 16));
  const bright = ([r, g, b]) => 0.3 * r + 0.59 * g + 0.11 * b;
  for (let i = 0; i < 12 && bright(c) < 165; i++) c = c.map(v => Math.round(v + (255 - v) * 0.18));
  return `rgb(${c.join(',')})`;
}

export class LiveChat {
  constructor(el) {
    this.el = el;
    this.id = 'live';
    this.lines = el.querySelector('.lines');
    this.photo = el.querySelector('.photo');
    this.messages = [];
    this.moving = true;
  }

  // { add: messages } or { all: messages }
  change({ add, all }) {
    if (all) {
      this.messages = all;
      this.lines.replaceChildren(...all.map(m => this.line(m)));
    } else {
      this.messages = [...this.messages, ...add].slice(-KEPT);
      this.lines.append(...add.map(m => this.line(m)));
    }
    this.trim();
  }
  // Lines that went out at the top are gone for good, and with them their moving emotes.
  trim() {
    while (this.lines.children.length > KEPT) this.lines.firstChild.remove();
    const { top, height } = this.lines.getBoundingClientRect();
    if (!height) return;
    for (const line of [...this.lines.children]) {
      if (line.getBoundingClientRect().bottom > top) break;
      line.remove();
    }
  }

  line({ user, name, color, action, parts, note }) {
    const line = make('p');
    if (note) {
      line.className = 'note';
      line.textContent = note;
      return line;
    }
    const who = readable(user, color);
    const author = make('b', { textContent: name });
    author.style.color = who;
    line.append(author, action ? ' ' : ': ');
    if (action) line.style.color = who;
    let last = null; // the emote that the next one may lie on
    for (const part of parts) {
      if (typeof part === 'string') {
        line.append(part);
        if (part.trim()) last = null;
      } else if (part.over && last) last.append(this.emote(part, 'over'));
      else {
        last = make('span', { className: 'emote' });
        last.append(this.emote(part));
        line.append(last);
      }
    }
    return line;
  }
  emote({ name, url, still, ratio }, className = '') {
    const image = make('img', { alt: name, className, src: picture((!this.moving && still) || url) });
    if (ratio) image.style.aspectRatio = ratio; // so lines do not jump when the picture arrives
    image.onerror = () => image.replaceWith(name);
    return image;
  }

  // height: of the screen this is drawn on, in pixels. photo: show a chat that is a page as a picture.
  look({ size, opacity, backdrop, moving, cut }, { height, page, photo }) {
    const { style } = this.el;
    style.setProperty('--size', (size * height) / DESIGN + 'px');
    style.setProperty('--shade', page && !cut ? 0 : backdrop);
    this.lines.style.opacity = opacity;
    this.lines.hidden = page;
    this.wantsPhoto = page && photo;
    this.photo.hidden = !this.wantsPhoto || !this.photo.src;
    if (moving === this.moving) return;
    this.moving = moving;
    this.change({ all: this.messages });
  }
  // The page as it looks now.
  show(data) {
    const old = this.photo.src;
    this.photo.src = URL.createObjectURL(new Blob([data], { type: 'image/png' }));
    if (old) URL.revokeObjectURL(old);
    this.photo.hidden = !this.wantsPhoto;
  }
  forget() {
    if (this.photo.src) URL.revokeObjectURL(this.photo.src);
    this.photo.removeAttribute('src');
  }
}
