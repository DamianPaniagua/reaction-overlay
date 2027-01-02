// A small drawing of a screen: where the reactor and the chat sit on the movie.
const SVG = 'http://www.w3.org/2000/svg';
const [W, H] = [160, 90];

export function sketch({ face, chat, place }) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('sketch');
  const add = (tag, className, of) => {
    const el = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(of)) el.setAttribute(k, v);
    el.setAttribute('class', className);
    svg.append(el);
  };
  add('path', 'film', { d: 'M72 34l22 11-22 11z' });
  if (face) {
    // A head and shoulders in the lower part of where the reactor is.
    const w = place.face.w * W;
    const r = Math.min(9, Math.max(4, w * 0.24));
    const x = place.face.x * W + w / 2;
    const bottom = Math.min(H, Math.max(r * 4, (place.face.y + place.face.w * 1.9) * H));
    add('circle', 'face', { cx: x, cy: bottom - r * 2.9, r });
    add('path', 'face', {
      d: `M${x - r * 2} ${bottom}c0-${r * 1.3} ${r * 0.8}-${r * 1.7} ${r * 2}-${r * 1.7}s${r * 2} ${r * 0.4} ${r * 2} ${r * 1.7}z`,
    });
  }
  if (chat) {
    const { x, y, w, h = 0.5 } = place[chat];
    const [left, top, wide] = [x * W, y * H, w * W];
    const lines = Math.max(2, Math.min(9, Math.floor((h * H) / 7)));
    for (let i = 0; i < lines; i++) {
      const at = top + 3 + i * 7;
      const long = [0.62, 0.45, 0.7, 0.36, 0.55][i % 5] * wide;
      add('rect', i % 3 ? 'name' : 'name b', { x: left, y: at, width: wide * 0.2, height: 3, rx: 1.5 });
      add('rect', 'words', { x: left + wide * 0.25, y: at, width: long, height: 3, rx: 1.5 });
    }
  }
  return svg;
}
