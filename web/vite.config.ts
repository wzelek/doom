import { defineConfig } from 'vite';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';

const root = dirname(fileURLToPath(import.meta.url));
const lite = process.env.LITE === '1';

// Full build embeds the CC0 HDRI/PBR payloads (src/assets-data.ts) so
// dist/index.html stays self-contained. `LITE=1` swaps in an empty data
// module before bundling: the procedural sky/floor/wall textures remain and
// the single-file output stays small.
export default defineConfig({
  base: './',
  plugins: [
    {
      name: 'doomcraft-lite-assets',
      enforce: 'pre',
      resolveId(source, importer) {
        if (lite && source === './assets-data.js' &&
            importer && importer.replace(/\\/g, '/').includes('/src/')) {
          return resolve(root, 'src/assets-lite-data.ts');
        }
        return null;
      },
    },
  ],
});
