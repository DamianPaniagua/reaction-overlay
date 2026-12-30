// The three small models that help to find the boxes: faces, lines of text, and the person around a face.
// ort is ONNX Runtime, load(name) gives a session. A picture is { data: RGBA, width, height }.
const FACE_SIZE = 640;
const TEXT_WIDTH = 960;
const PERSON_SIZE = 384;
const WHOLE = { x: 0, y: 0, w: 1, h: 1 };

// Part of a picture, resized to `width` by `height`, as three planes of numbers.
function planes(picture, part, width, height, value, order = [0, 1, 2], room = [width, height]) {
  const { data } = picture;
  const [W, H] = room;
  const out = new Float32Array(3 * W * H);
  const stepX = (part.w * picture.width) / width;
  const stepY = (part.h * picture.height) / height;
  // Average a few points when shrinking, so thin letters do not vanish.
  const points = Math.max(1, Math.min(4, Math.round(stepX)));
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const sum = [0, 0, 0];
      for (let j = 0; j < points; j++)
        for (let i = 0; i < points; i++) {
          const px = Math.floor(part.x * picture.width + (x + (i + 0.5) / points) * stepX);
          const py = Math.floor(part.y * picture.height + (y + (j + 0.5) / points) * stepY);
          const at = 4 * (Math.min(picture.height - 1, py) * picture.width + Math.min(picture.width - 1, px));
          sum[0] += data[at];
          sum[1] += data[at + 1];
          sum[2] += data[at + 2];
        }
      for (let c = 0; c < 3; c++) out[c * W * H + y * W + x] = value(sum[order[c]] / (points * points));
    }
  return out;
}

export class BoxModels {
  constructor(ort, load) {
    this.ort = ort;
    this.load = load;
    this.sessions = {};
  }
  session(name) {
    return (this.sessions[name] ||= this.load(name));
  }
  tensor(data, dims) {
    return new this.ort.Tensor('float32', data, dims);
  }
  async release() {
    for (const s of Object.values(this.sessions)) await (await s).release();
    this.sessions = {};
  }

  // Faces as { x, y, w, h, score }, parts of the picture. Looks at the whole and then closer at each
  // corner, for a small camera.
  async faces(picture) {
    const near = 0.55;
    const parts = [WHOLE];
    for (const y of [0, 1 - near]) for (const x of [0, 1 - near]) parts.push({ x, y, w: near, h: near });
    const found = [];
    for (const part of parts)
      for (const f of await this.facesIn(picture, part))
        found.push({
          x: part.x + f.x * part.w,
          y: part.y + f.y * part.h,
          w: f.w * part.w,
          h: f.h * part.h,
          score: f.score,
        });
    return best(found);
  }
  async facesIn(picture, part) {
    const s = await this.session('faces');
    const scale = FACE_SIZE / Math.max(part.w * picture.width, part.h * picture.height);
    const [w, h] = [part.w * picture.width, part.h * picture.height].map(n => Math.round(n * scale));
    const input = planes(picture, part, w, h, v => v, [2, 1, 0], [FACE_SIZE, FACE_SIZE]);
    const out = await s.run({ [s.inputNames[0]]: this.tensor(input, [1, 3, FACE_SIZE, FACE_SIZE]) });
    const found = [];
    for (const stride of [8, 16, 32]) {
      const [cls, obj, box] = ['cls', 'obj', 'bbox'].map(n => out[`${n}_${stride}`].data);
      const across = FACE_SIZE / stride;
      for (let i = 0; i < cls.length; i++) {
        const score = Math.sqrt(Math.max(0, cls[i] * obj[i]));
        if (score < 0.55) continue;
        const fw = Math.exp(box[i * 4 + 2]) * stride;
        const fh = Math.exp(box[i * 4 + 3]) * stride;
        const cx = ((i % across) + box[i * 4]) * stride;
        const cy = (Math.floor(i / across) + box[i * 4 + 1]) * stride;
        found.push({ x: (cx - fw / 2) / w, y: (cy - fh / 2) / h, w: fw / w, h: fh / h, score });
      }
    }
    return best(found);
  }

  // Lines of text as boxes, parts of the picture.
  async text(picture) {
    const s = await this.session('text');
    const W = TEXT_WIDTH;
    const H = Math.max(32, Math.round((W * picture.height) / picture.width / 32) * 32);
    const input = planes(picture, WHOLE, W, H, v => v / 127.5 - 1, [2, 1, 0]);
    const out = await s.run({ [s.inputNames[0]]: this.tensor(input, [1, 3, H, W]) });
    return blobs(out[s.outputNames[0]].data, W, H);
  }

  // How much each point of a part belongs to a person, 384 by 384 numbers from 0 to 1. Looks at several
  // pictures of the same part one after the other, which is steadier.
  async person(pictures, part) {
    const s = await this.session('matte');
    const N = PERSON_SIZE;
    let memory = {
      r1i: this.tensor(new Float32Array(16 * 192 * 192), [1, 16, 192, 192]),
      r2i: this.tensor(new Float32Array(20 * 96 * 96), [1, 20, 96, 96]),
      r3i: this.tensor(new Float32Array(40 * 48 * 48), [1, 40, 48, 48]),
      r4i: this.tensor(new Float32Array(64 * 24 * 24), [1, 64, 24, 24]),
    };
    let mask = null;
    for (const picture of pictures) {
      const src = this.tensor(
        planes(picture, part, N, N, v => v / 255),
        [1, 3, N, N],
      );
      const out = await s.run({ src, ...memory });
      memory = { r1i: out.r1o, r2i: out.r2o, r3i: out.r3o, r4i: out.r4o };
      mask = out.pha.data;
    }
    return mask;
  }
}

export function overlap(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  return (w * h) / (a.w * a.h + b.w * b.h - w * h);
}

// Of several boxes on the same thing, the surest.
function best(found) {
  const kept = [];
  for (const f of found.sort((a, b) => b.score - a.score))
    if (!kept.some(k => overlap(k, f) > 0.3)) kept.push(f);
  return kept;
}

// The separate bright patches of a map, a quarter of its size to be quick.
function blobs(map, width, height) {
  const [W, H] = [width >> 2, height >> 2];
  const on = new Uint8Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let top = 0;
      for (let j = 0; j < 4; j++)
        for (let i = 0; i < 4; i++) top = Math.max(top, map[(y * 4 + j) * width + x * 4 + i]);
      on[y * W + x] = top > 0.4 ? 1 : 0;
    }
  const found = [];
  const todo = [];
  for (let start = 0; start < on.length; start++) {
    if (!on[start]) continue;
    let [x0, y0, x1, y1] = [W, H, 0, 0];
    on[start] = 0;
    todo.push(start);
    while (todo.length) {
      const at = todo.pop();
      const x = at % W;
      const y = (at - x) / W;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      for (const [nx, ny] of [
        [x - 1, y],
        [x + 1, y],
        [x, y - 1],
        [x, y + 1],
      ]) {
        const next = ny * W + nx;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H || !on[next]) continue;
        on[next] = 0;
        todo.push(next);
      }
    }
    // The model marks the middle of a line, so make up for the edges it leaves out.
    const pad = (y1 - y0 + 1) * 0.35;
    const x = (x0 - pad) / W;
    const y = (y0 - pad) / H;
    if (x1 > x0) found.push({ x, y, w: (x1 + 1 + pad) / W - x, h: (y1 + 1 + pad) / H - y });
  }
  return found;
}
