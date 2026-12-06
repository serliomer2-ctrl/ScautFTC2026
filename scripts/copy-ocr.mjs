// OCR (Tesseract) dosyalarını node_modules'tan public/ocr'a kopyalar: canlı yayın okuyucu
// CDN'e bağımlı olmadan uygulamanın kendi sitesinden çalışsın (salon interneti kısıtlı olabilir).
import { copyFileSync, mkdirSync } from 'node:fs';

const out = 'public/ocr';
mkdirSync(out, { recursive: true });
const files = [
  ['node_modules/tesseract.js/dist/worker.min.js', 'worker.min.js'],
  ['node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js', 'tesseract-core-lstm.wasm.js'],
  ['node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js'],
  ['node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'eng.traineddata.gz'],
];
for (const [from, to] of files) copyFileSync(from, `${out}/${to}`);
console.log(`OCR dosyaları → ${out}`);
