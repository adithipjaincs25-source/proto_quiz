import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const assetsDir = path.resolve(__dirname, '../dist/assets');
const BUDGET_BYTES = 150 * 1024; // 150 KB gzipped initial JS

if (!fs.existsSync(assetsDir)) {
  throw new Error(`Missing build assets directory: ${assetsDir}`);
}

const files = fs.readdirSync(assetsDir);
const entryChunks = files.filter((f) => /^(vendor|index)-.*\.js$/.test(f));

let totalGzip = 0;
for (const file of entryChunks) {
  const raw = fs.readFileSync(path.join(assetsDir, file));
  const gz = zlib.gzipSync(raw).length;
  totalGzip += gz;
  process.stdout.write(`${file}: ${(gz / 1024).toFixed(2)} kB gzip\n`);
}

process.stdout.write(`Total initial JS: ${(totalGzip / 1024).toFixed(2)} kB / 150.00 kB\n`);

if (totalGzip > BUDGET_BYTES) {
  throw new Error(`Initial JS bundle budget exceeded: ${totalGzip} > ${BUDGET_BYTES} bytes`);
}
