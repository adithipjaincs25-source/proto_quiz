import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '../dist');
const indexHtmlPath = path.join(distDir, 'index.html');

if (!fs.existsSync(indexHtmlPath)) {
  throw new Error(`Missing built index.html at ${indexHtmlPath}`);
}

let html = fs.readFileSync(indexHtmlPath, 'utf8');

// Ensure no inline script blocks exist (CSP script-src 'self' safety)
const inlineScriptMatch = html.match(/<script(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/i);
if (inlineScriptMatch) {
  throw new Error('Inline <script> detected in dist/index.html (violates CSP)');
}

function sha384ForAsset(assetHref) {
  const rel = assetHref.replace(/^\/(?:r2\/)?/, '');
  const fullPath = path.join(distDir, rel);
  if (!fs.existsSync(fullPath)) return null;
  const buf = fs.readFileSync(fullPath);
  return `sha384-${crypto.createHash('sha384').update(buf).digest('base64')}`;
}

html = html.replace(
  /<script([^>]*)\bsrc="([^"]+)"([^>]*)><\/script>/g,
  (full, pre, src, post) => {
    const sri = sha384ForAsset(src);
    if (!sri || full.includes('integrity=')) return full;
    return `<script${pre}src="${src}" integrity="${sri}" crossorigin="anonymous"${post}></script>`;
  },
);

html = html.replace(
  /<link([^>]*)\brel="stylesheet"([^>]*)\bhref="([^"]+)"([^>]*)>/g,
  (full, a, b, href, c) => {
    const sri = sha384ForAsset(href);
    if (!sri || full.includes('integrity=')) return full;
    return `<link${a}rel="stylesheet"${b}href="${href}" integrity="${sri}" crossorigin="anonymous"${c}>`;
  },
);

fs.writeFileSync(indexHtmlPath, html, 'utf8');
process.stdout.write('SRI hashes injected into dist/index.html\n');
