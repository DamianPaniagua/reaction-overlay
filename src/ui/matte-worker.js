// Finds the person in the picture. Runs apart from the drawing so the overlay stays smooth.
import * as ort from './vendor/ort.webgpu.min.mjs';
const N = 384;
const REC = { r1i: [1, 16, 192, 192], r2i: [1, 20, 96, 96], r3i: [1, 40, 48, 48], r4i: [1, 64, 24, 24] };
ort.env.wasm.wasmPaths = new URL('./vendor/', import.meta.url).href;
ort.env.wasm.numThreads = self.crossOriginIsolated
  ? Math.min(6, Math.max(1, (navigator.hardwareConcurrency || 4) >> 1))
  : 1;
ort.env.logLevel = 'error';
const cv = new OffscreenCanvas(N, N),
  cx = cv.getContext('2d', { willReadFrequently: true });
let s,
  gpu = false,
  rec;
const reset = () => {
  rec = {};
  for (const k in REC)
    rec[k] = new ort.Tensor('float32', new Float32Array(REC[k].reduce((a, b) => a * b)), REC[k]);
};
const src = new Float32Array(3 * N * N),
  P = N * N;

async function run(rgba) {
  for (let i = 0, j = 0; i < P; i++, j += 4) {
    src[i] = rgba[j] / 255;
    src[i + P] = rgba[j + 1] / 255;
    src[i + 2 * P] = rgba[j + 2] / 255;
  }
  const o = await s.run({ src: new ort.Tensor('float32', src, [1, 3, N, N]), ...rec });
  for (const k in rec) if (rec[k].location === 'gpu-buffer') rec[k].dispose();
  rec = { r1i: o.r1o, r2i: o.r2o, r3i: o.r3o, r4i: o.r4o };
  const a = o.pha.data,
    out = new Uint8Array(P);
  for (let i = 0; i < P; i++) out[i] = a[i] * 255;
  return out;
}
async function boot(ep) {
  const gpuOut = Object.fromEntries(['r1o', 'r2o', 'r3o', 'r4o'].map(k => [k, 'gpu-buffer']));
  s = await ort.InferenceSession.create(new URL('./models/matte.onnx', import.meta.url).href, {
    executionProviders: [ep],
    graphOptimizationLevel: 'all',
    ...(ep === 'webgpu' ? { preferredOutputLocation: { ...gpuOut, pha: 'cpu' } } : {}),
  });
  gpu = ep === 'webgpu';
  reset();
  // Self-check: a drawn test figure with a known answer. A graphics driver that gets it wrong is not used.
  const chk = new Uint8Array(
    await (await fetch(new URL('./models/selfcheck.bin', import.meta.url))).arrayBuffer(),
  );
  const got = await run(chk.subarray(0, P * 4));
  let off = 0;
  for (let i = 0; i < P; i++) off += Math.abs(got[i] - chk[P * 4 + i]);
  if (off / P > 8) throw new Error('self-check was off by ' + (off / P).toFixed(1));
  reset();
}
const ready = (async () => {
  let why = '';
  try {
    const ad = navigator.gpu && (await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }));
    if (
      !ad ||
      ((ad.info?.isFallbackAdapter || ad.isFallbackAdapter) &&
        !new URL(import.meta.url).searchParams.has('test'))
    )
      throw new Error('no graphics card access');
    await boot('webgpu');
  } catch (e) {
    why = String(e.message || e);
    await boot('wasm');
  }
  postMessage({ ready: gpu ? 'gpu' : 'cpu', why });
})().catch(e => {
  postMessage({ failed: String(e.message || e) });
  throw e;
});

onmessage = async ({ data }) => {
  if (data.reset) {
    await ready;
    reset();
    return;
  }
  const { frame, c, id } = data;
  try {
    await ready;
    cx.drawImage(
      frame,
      c.x * frame.displayWidth,
      c.y * frame.displayHeight,
      c.w * frame.displayWidth,
      c.h * frame.displayHeight,
      0,
      0,
      N,
      N,
    );
    frame.close();
    const t = performance.now();
    const mask = await run(cx.getImageData(0, 0, N, N).data);
    postMessage({ id, mask, ms: performance.now() - t }, [mask.buffer]);
  } catch (e) {
    try {
      frame.close();
    } catch {
      /* closed */
    }
    postMessage({ id, err: String(e.message || e) });
  }
};
