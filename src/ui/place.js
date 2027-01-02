// Where a piece may go. Shared by the app window and the real screen.
// A place is { x, y, w }, all as parts of the screen. tall(w) gives the height at a width.
// The live chat can have any shape. Its place has a height `h` of its own.
export const limit = (n, low, high) => Math.min(high, Math.max(low, n));
const WIDTH = [0.05, 0.95];
const HEIGHT = [0.08, 1];
const KEEP = 0.04; // this much always stays on the screen

export function limitPlace({ x, y, w, h }, tall) {
  w = limit(w, ...WIDTH);
  const own = h === undefined ? {} : { h: limit(h, ...HEIGHT) };
  const height = own.h ?? tall(w);
  return { x: limit(x, KEEP - w, 1 - KEEP), y: limit(y, KEEP - height, 1 - KEEP), w, ...own };
}
export const moved = (place, dx, dy) => ({ ...place, x: place.x + dx, y: place.y + dy });

// Pull one corner ('nw', 'ne', 'sw' or 'se'). The opposite corner stays where it is.
export function resized(place, corner, dx, dy, tall) {
  const [vertical, side] = corner;
  const w = limit(place.w + (side === 'w' ? -dx : dx), ...WIDTH);
  const before = place.h ?? tall(place.w);
  const after = place.h === undefined ? tall(w) : limit(place.h + (vertical === 'n' ? -dy : dy), ...HEIGHT);
  return {
    ...place,
    x: side === 'w' ? place.x + place.w - w : place.x,
    y: vertical === 'n' ? place.y + before - after : place.y,
    w,
    ...(place.h === undefined ? {} : { h: after }),
  };
}
// The mouse wheel. by: 1 for larger, -1 for smaller.
export function scaled(place, by) {
  const k = by > 0 ? 1.04 : 1 / 1.04;
  return { ...place, w: place.w * k, ...(place.h === undefined ? {} : { h: place.h * k }) };
}
