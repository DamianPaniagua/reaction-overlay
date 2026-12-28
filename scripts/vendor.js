'use strict';
// Copies the parts of ONNX Runtime Web the app loads. They are too big to keep in the repository.
const fs = require('fs'),
  path = require('path');
const from = path.join(path.dirname(require.resolve('onnxruntime-web')), '..', 'dist'),
  to = path.join(__dirname, '..', 'src', 'ui', 'vendor');
const src = fs.existsSync(from) ? from : path.dirname(require.resolve('onnxruntime-web'));
fs.mkdirSync(to, { recursive: true });
for (const f of [
  'ort.webgpu.min.mjs',
  'ort-wasm-simd-threaded.asyncify.mjs',
  'ort-wasm-simd-threaded.asyncify.wasm',
])
  fs.copyFileSync(path.join(src, f), path.join(to, f));
console.log('ONNX Runtime Web copied to src/ui/vendor');
