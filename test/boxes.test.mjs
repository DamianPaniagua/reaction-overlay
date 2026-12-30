// The box finder, on made-up pictures and with stand-ins for the models that see faces, people and text.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxFinder } from '../src/ui/boxes.js';

const [W, H] = [480, 270];
const FILM = { x: 0.52, y: 0.5, w: 0.4, h: 0.4 };
const CHAT = { x: 0.7, y: 0.05, w: 0.25, h: 0.3 };
const FACE = { x: 0.2, y: 0.25, w: 0.08, h: 0.16 };
const inBox = (b, x, y) => x >= b.x * W && x < (b.x + b.w) * W && y >= b.y * H && y < (b.y + b.h) * H;
const near = (a, b, by) => Object.keys(b).every(k => Math.abs(a[k] - b[k]) <= by);

// A picture at step i: the movie cuts every 8 steps, the chat gets a new line every 5.
function picture(i, { film = true, chat = true } = {}) {
  const grey = new Uint8Array(W * H).fill(30);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      if (film && inBox(FILM, x, y)) grey[y * W + x] = 60 + ((Math.floor(i / 8) * 67) % 160);
      else if (chat && inBox(CHAT, x, y)) {
        const line = Math.floor(((y / H - CHAT.y) / CHAT.h) * 8) + Math.floor(i / 5);
        grey[y * W + x] = (x * 7 + line * 13) % 11 < 5 ? 200 : 50;
      }
  return grey;
}
const full = grey => ({
  data: Uint8ClampedArray.from({ length: W * H * 4 }, (_, i) => grey[i >> 2]),
  width: W,
  height: H,
});
const lines = Array.from({ length: 6 }, (_, i) => ({
  x: CHAT.x + 0.01,
  y: CHAT.y + 0.02 + i * 0.045,
  w: CHAT.w - 0.03,
  h: 0.025,
}));
async function find(see = {}, faces = [FACE]) {
  const finder = new BoxFinder(W, H, {
    faces: async () => faces,
    text: async () => (see.chat === false ? [] : lines),
    person: async () => new Float32Array(384 * 384),
    release: async () => {},
  });
  for (let i = 0; i < 80; i++) {
    finder.addSmall(picture(i, see));
    if (i % 12 === 0) finder.addPicture(full(picture(i, see)));
  }
  return { finder, boxes: await finder.find() };
}

test('finds the movie by its cuts, the chat by its new lines and the reactor by a face that stays', async () => {
  const { finder, boxes } = await find();
  assert.ok(finder.sureOfMovie());
  assert.ok(near(boxes.film, FILM, 0.012), JSON.stringify(boxes.film));
  assert.ok(boxes.chat.x >= CHAT.x - 0.05 && boxes.chat.x < CHAT.x + 0.03, JSON.stringify(boxes.chat));
  const { face } = boxes;
  assert.ok(face.x <= FACE.x && face.x + face.w >= FACE.x + FACE.w, JSON.stringify(face));
});
test('does not take a face in the movie for the reactor', async () => {
  const { boxes } = await find({}, [{ x: 0.65, y: 0.6, w: 0.08, h: 0.15 }]);
  assert.ok(!boxes.face, JSON.stringify(boxes.face));
});
test('makes nothing up when nothing is there', async () => {
  const { finder, boxes } = await find({ film: false, chat: false }, []);
  assert.ok(!finder.sureOfMovie());
  assert.deepEqual(Object.values(boxes).filter(Boolean), []);
});
