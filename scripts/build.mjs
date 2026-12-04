// Bundle src/main.js and inline it into dist/index.html
import { build } from 'esbuild';
import { readFile, writeFile, mkdir } from 'fs/promises';
import fs from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

try {
  const result = await build({
    entryPoints: [path.join(root, 'src/main.js')],
    bundle: true,
    format: 'iife',
    minify: true,
    // three.js DRACOLoader 등이 쓰는 import.meta.url을 같은 버전 CDN 경로로 고정 (단일 HTML 번들용)
    define: { 'import.meta.url': JSON.stringify('https://cdn.jsdelivr.net/npm/three@0.187.0/examples/jsm/loaders/DRACOLoader.js') },
    // Draco 디코더를 번들에 내장 (외부 CDN 의존 제거)
    plugins: [{
      name: 'embed-draco',
      setup(b) {
        const dir = path.join(root, 'node_modules/three/examples/jsm/libs/draco/gltf');
        b.onResolve({ filter: /^embed:draco-/ }, (a) => ({ path: a.path.slice(6), namespace: 'embed' }));
        b.onResolve({ filter: /^embed:basis-/ }, (a) => ({ path: a.path.slice(6), namespace: 'embed' }));
        const basis = path.join(root, 'node_modules/three/examples/jsm/libs/basis');
        const files = {
          'draco-wasm': [path.join(dir, 'draco_decoder.wasm'), 'binary'],
          'draco-wrapper': [path.join(dir, 'draco_wasm_wrapper.js'), 'text'],
          'basis-wasm': [path.join(basis, 'basis_transcoder.wasm'), 'binary'],
          'basis-js': [path.join(basis, 'basis_transcoder.js'), 'text'],
        };
        b.onLoad({ filter: /.*/, namespace: 'embed' }, (a) => {
          const [f, loader] = files[a.path];
          return { contents: loader === 'text' ? fs.readFileSync(f, 'utf8') : fs.readFileSync(f), loader };
        });
      },
    }],
    target: 'es2020',
    write: false,
    legalComments: 'none',
    logLevel: 'warning',
  });
  const code = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  const html = await readFile(path.join(root, 'src/index.html'), 'utf8');
  if (!html.includes('<!--APP-->')) throw new Error('src/index.html is missing the <!--APP--> placeholder');
  // function replacer avoids "$&"-style patterns in code being interpreted
  const out = html.replace('<!--APP-->', () => `<script>${code}</script>`);
  await mkdir(path.join(root, 'dist'), { recursive: true });
  const outPath = path.join(root, 'dist/index.html');
  await writeFile(outPath, out);
  console.log(`built ${path.relative(root, outPath)}: ${(Buffer.byteLength(out) / 1024).toFixed(1)} KB`);
} catch (err) {
  console.error('BUILD FAILED:', err && err.message ? err.message : err);
  process.exit(1);
}
