// Finds the person in the picture. Runs apart from the drawing so the overlay stays smooth.
import * as ort from './vendor/ort.webgpu.min.mjs';

const N = 384; // the picture is this many pixels wide and high
const PIXELS = N * N;
// What the model remembers from one picture to the next: input name -> its size. The output is r1o and so on.
const MEMORY = {
  r1i: [1, 16, 192, 192],
  r2i: [1, 20, 96, 96],
  r3i: [1, 40, 48, 48],
  r4i: [1, 64, 24, 24],
};
const outputOf = name => name.replace('i', 'o');
const here = file => new URL(file, import.meta.url);

ort.env.wasm.wasmPaths = here('./vendor/').href;
const cores = navigator.hardwareConcurrency || 4;
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(6, Math.max(1, cores >> 1)) : 1;
ort.env.logLevel = 'error';

const canvas = new OffscreenCanvas(N, N).getContext('2d', { willReadFrequently: true });
const input = new Float32Array(3 * PIXELS);
let session = null;
let memory = {};

function forget() {
  for (const m of Object.values(memory)) m.dispose();
  memory = {};
  for (const [name, size] of Object.entries(MEMORY))
    memory[name] = new ort.Tensor('float32', new Float32Array(size.reduce((a, b) => a * b)), size);
}

// rgba: one picture. Gives how much each pixel belongs to the person, 0 to 255.
async function cutout(rgba) {
  for (let i = 0, j = 0; i < PIXELS; i++, j += 4) {
    input[i] = rgba[j] / 255;
    input[i + PIXELS] = rgba[j + 1] / 255;
    input[i + 2 * PIXELS] = rgba[j + 2] / 255;
  }
  const out = await session.run({ src: new ort.Tensor('float32', input, [1, 3, N, N]), ...memory });
  for (const name of Object.keys(MEMORY)) {
    memory[name].dispose();
    memory[name] = out[outputOf(name)];
  }
  const person = out.pha.data;
  const mask = new Uint8Array(PIXELS);
  for (let i = 0; i < PIXELS; i++) mask[i] = person[i] * 255;
  return mask;
}

async function start(engine) {
  const onCard = Object.fromEntries(Object.keys(MEMORY).map(n => [outputOf(n), 'gpu-buffer']));
  await session?.release();
  session = await ort.InferenceSession.create(here('./models/matte.onnx').href, {
    executionProviders: [engine],
    graphOptimizationLevel: 'all',
    ...(engine === 'webgpu' ? { preferredOutputLocation: { ...onCard, pha: 'cpu' } } : {}),
  });
  forget();
  // Self-check: a drawn test figure with a known answer. A graphics driver that gets it wrong is not used.
  const check = new Uint8Array(await (await fetch(here('./models/selfcheck.bin'))).arrayBuffer());
  const picture = check.subarray(0, PIXELS * 4);
  const answer = check.subarray(PIXELS * 4);
  const got = await cutout(picture);
  const off = got.reduce((sum, v, i) => sum + Math.abs(v - answer[i]), 0) / PIXELS;
  if (off > 8) throw new Error('self-check was off by ' + off.toFixed(1));
  forget();
}

async function startBest() {
  try {
    const card = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
    if (!card || card.info?.isFallbackAdapter) throw new Error('no graphics card access');
    await start('webgpu');
    postMessage({ ready: 'gpu' });
  } catch (e) {
    await start('wasm');
    postMessage({ ready: 'cpu', why: e.message });
  }
}
const ready = startBest().catch(e => {
  postMessage({ failed: e.message });
  throw e;
});

onmessage = async ({ data: { reset, frame, c, id } }) => {
  try {
    await ready;
    if (reset) return forget();
    const [w, h] = [frame.displayWidth, frame.displayHeight];
    canvas.drawImage(frame, c.x * w, c.y * h, c.w * w, c.h * h, 0, 0, N, N);
    const began = performance.now();
    const mask = await cutout(canvas.getImageData(0, 0, N, N).data);
    postMessage({ id, mask, ms: performance.now() - began }, [mask.buffer]);
  } catch (e) {
    if (!reset) postMessage({ id, err: e.message });
  } finally {
    frame?.close();
  }
};
