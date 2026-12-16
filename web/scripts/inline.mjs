// Post-build step: inline the bundled JS/CSS into a single self-contained
// dist/index.html. Browsers block external ES-module scripts on file://
// (CORS), so without this the game only runs from an HTTP server. With the
// bundle inlined, dist/index.html works when opened directly from disk,
// from a phone, or served anywhere.
import { readFileSync, writeFileSync, rmSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const htmlPath = join(dist, 'index.html');
let html = readFileSync(htmlPath, 'utf8');

const read = (ref) => readFileSync(join(dist, ref.replace(/^\.?\//, '')), 'utf8')
  .replace(/<\/script>/gi, '<\\/script>'); // never close the host tag early

let inlined = 0;
html = html.replace(/<script([^>]*)\bsrc="([^"]+)"([^>]*)><\/script>/g, (m, pre, src, post) => {
  if (!/\btype="module"|crossorigin/.test(pre + post)) return m;
  inlined++;
  return `<script${pre}>${read(src)}</script>`;
});
html = html.replace(/<link([^>]*)\brel="stylesheet"([^>]*)\bhref="([^"]+)"([^>]*)>/g, (m, a, b, href, c) => {
  inlined++;
  return `<style>${read(href)}</style>`;
});

writeFileSync(htmlPath, html);
// The hashed JS/CSS chunks are now embedded in index.html — drop the
// duplicate assets directory so dist (and Capacitor's Android asset copy)
// contains only the self-contained file instead of twice the bundle.
if (inlined > 0) rmSync(join(dist, 'assets'), { recursive: true, force: true });
console.log(`inlined ${inlined} asset(s) into dist/index.html`);