// Where a piece may go. Shared by the app window and the real screen.
// A place is { x, y, w }, all as parts of the screen. tall(w) gives the height at a width.
export const limit = (n, low, high) => Math.min(high, Math.max(low, n));
const WIDTH = [0.05, 0.95];
const KEEP = 0.04; // this much always stays on the screen

export function limitPlace({ x, y, w }, tall) {
  w = limit(w, ...WIDTH);
  return { x: limit(x, KEEP - w, 1 - KEEP), y: limit(y, KEEP - tall(w), 1 - KEEP), w };
}
export const moved = (place, dx, dy) => ({ ...place, x: place.x + dx, y: place.y + dy });

// Pull one corner ('nw', 'ne', 'sw' or 'se'). The opposite corner stays where it is.
export function resized(place, corner, dx, tall) {
  const [vertical, side] = corner;
  const w = limit(place.w + (side === 'w' ? -dx : dx), ...WIDTH);
  return {
    x: side === 'w' ? place.x + place.w - w : place.x,
    y: vertical === 'n' ? place.y + tall(place.w) - tall(w) : place.y,
    w,
  };
}
