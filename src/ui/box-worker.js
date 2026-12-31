// Watches the reaction and finds the three boxes. Only runs while it is looking.
import * as ort from './vendor/ort.webgpu.min.mjs';
import { BoxFinder } from './boxes.js';
import { BoxModels } from './box-models.js';

const here = file => new URL(file, import.meta.url).href;
ort.env.wasm.wasmPaths = here('./vendor/');
ort.env.wasm.numThreads = self.crossOriginIsolated
  ? Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 4) >> 1))
  : 1;
ort.env.logLevel = 'error';

const models = new BoxModels(ort, name =>
  ort.InferenceSession.create(here(`./models/${name}.onnx`), { executionProviders: ['wasm'] }),
);
let finder = null;

// Small grey pictures show what changes. Now and then a larger one in colour shows faces and text.
function reader(width) {
  const g = new OffscreenCanvas(width, 1).getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'medium';
  return frame => {
    const height = Math.round((width * frame.displayHeight) / frame.displayWidth);
    if (g.canvas.height !== height) {
      g.canvas.height = height;
      g.imageSmoothingQuality = 'medium'; // a new size forgets it
    }
    g.drawImage(frame, 0, 0, width, height);
    return { data: g.getImageData(0, 0, width, height).data, width, height };
  };
}
const readSmall = reader(480);
const readFull = reader(1280);

function look({ frame, full }) {
  const { data, width, height } = readSmall(frame);
  const grey = new Uint8Array(width * height);
  for (let i = 0, j = 0; i < grey.length; i++, j += 4)
    grey[i] = (data[j] * 77 + data[j + 1] * 150 + data[j + 2] * 29) >> 8;
  const fresh = Boolean(finder && finder.H !== height);
  if (!finder || fresh) finder = new BoxFinder(width, height, models);
  finder.addSmall(grey);
  if (full) finder.addPicture(readFull(frame));
  frame.close();
  postMessage({ sure: finder.sureOfMovie(), fresh });
}

onmessage = async ({ data: m }) => {
  if (m.again) finder = null;
  else
    try {
      if (m.frame) look(m);
      else if (m.find) postMessage({ boxes: finder ? await finder.find() : {} });
    } catch (e) {
      postMessage({ failed: e.message });
    }
};
