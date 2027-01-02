import test from 'node:test';
import assert from 'node:assert/strict';
import { limitPlace, moved, resized, scaled } from '../src/ui/place.js';

const tall = w => w * 2;
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

test('pulling a corner leaves the opposite one where it is', () => {
  const from = { x: 0.4, y: 0.3, w: 0.2 };
  const right = from.x + from.w;
  const bottom = from.y + tall(from.w);
  const nw = resized(from, 'nw', -0.05, 0, tall);
  near(nw.x + nw.w, right);
  near(nw.y + tall(nw.w), bottom);
  const se = resized(from, 'se', 0.05, 0, tall);
  near(se.x, from.x);
  near(se.y, from.y);
  near(se.w, 0.25);
});
test('a piece never leaves the screen completely', () => {
  const far = limitPlace(moved({ x: 0.5, y: 0.5, w: 0.2 }, 5, -5), tall);
  near(far.x, 0.96);
  near(far.y + tall(far.w), 0.04);
  near(limitPlace({ x: 0, y: 0, w: 9 }, tall).w, 0.95);
});
test('the live chat can have any shape', () => {
  const from = { x: 0.4, y: 0.3, w: 0.2, h: 0.5 };
  const ne = resized(from, 'ne', 0.1, 0.1, tall);
  near(ne.w, 0.3);
  near(ne.h, 0.4);
  near(ne.y + ne.h, 0.8);
  const big = scaled(from, 1);
  near(big.h / big.w, 2.5);
  near(limitPlace({ ...from, h: 0 }, tall).h, 0.08);
  assert.ok(!('h' in limitPlace({ x: 0, y: 0, w: 0.2 }, tall)));
});
