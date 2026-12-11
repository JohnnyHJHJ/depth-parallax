import { defineConfig, type Plugin } from 'vitest/config';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { createRequire } from 'node:module';

// The ONNX Runtime build that Transformers.js itself uses (nested or hoisted), so its wasm can be self-hosted.
const require = createRequire(import.meta.url);
const tfOrtDist = dirname(require.resolve('onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm', { paths: [dirname(require.resolve('@huggingface/transformers'))] }));

/** Dev-only: POST /__shot?name=x.png with a PNG body saves it to .superpowers/shots for inspection. */
function devShots(): Plugin {
  return {
    name: 'dev-shots',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__shot', (req, res) => {
        const name = new URL(req.url ?? '', 'http://x').searchParams.get('name')?.replace(/[^\w.-]/g, '') || 'shot.png';
        const chunks: Buffer[] = [];
        req.on('data', c => chunks.push(c));
        req.on('end', () => {
          const dir = resolve(__dirname, '.superpowers/shots');
          mkdirSync(dir, { recursive: true });
          writeFileSync(resolve(dir, name), Buffer.concat(chunks));
          res.end('ok');
        });
      });
    },
  };
}

export default defineConfig({
  // GitHub Pages serves the site from /<repo>/; set BASE_PATH for that build.
  base: process.env.BASE_PATH ?? '/',
  plugins: [devShots()],
  resolve: { alias: { 'tf-ort-dist': tfOrtDist } },
  test: { globals: true, environment: 'node', include: ['tests/**/*.test.ts'] },
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['onnxruntime-web'] },
});
