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

onmessage = async ({ data: m }) => {
  if (m.small) {
    finder ||= new BoxFinder(m.width, m.height, models);
    finder.addSmall(m.small);
    postMessage({ sure: finder.sureOfMovie() });
  } else if (m.picture) finder?.addPicture(m.picture);
  else if (m.again) finder = null;
  else if (m.find) {
    try {
      postMessage({ boxes: finder ? await finder.find() : {} });
    } catch (e) {
      postMessage({ failed: e.message });
    }
  }
};
