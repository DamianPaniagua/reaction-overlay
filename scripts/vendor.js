'use strict';
// Copies the parts of ONNX Runtime Web the app loads. They are too big to keep in the repository.
const fs = require('fs');
const path = require('path');

const FILES = [
  'ort.webgpu.min.mjs',
  'ort-wasm-simd-threaded.asyncify.mjs',
  'ort-wasm-simd-threaded.asyncify.wasm',
];
const from = path.dirname(require.resolve('onnxruntime-web'));
const to = path.join(__dirname, '..', 'src', 'ui', 'vendor');

fs.mkdirSync(to, { recursive: true });
for (const file of FILES) fs.copyFileSync(path.join(from, file), path.join(to, file));
console.log('ONNX Runtime Web copied to src/ui/vendor');
