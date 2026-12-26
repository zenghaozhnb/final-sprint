// Copies the large OCR runtime files from node_modules into public/tesseract.
// The generated folder is git-ignored; `npm install` recreates it locally and
// the deploy workflow recreates it before `npm run build`.
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const modules = join(root, 'node_modules');
const targetRoot = join(root, 'public', 'tesseract');

const files = [
  ['tesseract.js/dist/worker.min.js', 'worker.min.js'],
  ['tesseract.js-core/tesseract-core.wasm.js', 'core/tesseract-core.wasm.js'],
  ['tesseract.js-core/tesseract-core-lstm.wasm.js', 'core/tesseract-core-lstm.wasm.js'],
  ['tesseract.js-core/tesseract-core-simd.wasm.js', 'core/tesseract-core-simd.wasm.js'],
  ['tesseract.js-core/tesseract-core-simd-lstm.wasm.js', 'core/tesseract-core-simd-lstm.wasm.js'],
  ['tesseract.js-core/tesseract-core-relaxedsimd.wasm.js', 'core/tesseract-core-relaxedsimd.wasm.js'],
  ['tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js', 'core/tesseract-core-relaxedsimd-lstm.wasm.js'],
  ['@tesseract.js-data/chi_sim/4.0.0/chi_sim.traineddata.gz', 'lang/chi_sim.traineddata.gz'],
  ['@tesseract.js-data/eng/4.0.0/eng.traineddata.gz', 'lang/eng.traineddata.gz'],
];

let copied = 0;
let bytes = 0;
for (const [sourceRelative, targetRelative] of files) {
  const source = join(modules, sourceRelative);
  const target = join(targetRoot, targetRelative);
  if (!existsSync(source)) {
    console.error(`[ocr-assets] 缺少 ${sourceRelative}，请先运行 npm install`);
    process.exitCode = 1;
    continue;
  }
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(source, target);
  copied += 1;
  bytes += statSync(target).size;
}
if (copied === files.length) {
  console.log(`[ocr-assets] 已准备 ${copied} 个离线 OCR 文件（${(bytes / 1024 / 1024).toFixed(1)} MB）`);
}
