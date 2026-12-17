import { build } from 'esbuild';
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import postcss from 'postcss';
import tailwind from 'tailwindcss';
import forms from '@tailwindcss/forms';
import containers from '@tailwindcss/container-queries';

const root = new URL('../', import.meta.url);
const ground = 'node_modules/@lichess-org/chessground/';

// Keep the preview and Pages artifact on the same explicit list of public files.
export async function siteFiles({ preview = false } = {}) {
  // Keep the inline theme for the standalone demo, but ship precompiled CSS.
  const html = await readFile(new URL('code.html', root), 'utf8');
  const theme = html.match(/<script src="https:\/\/cdn\.tailwindcss\.com[^"]*"><\/script>\s*<script id="tailwind-config">([\s\S]*?)<\/script>/);
  if (!theme) throw new Error('Missing Tailwind configuration in code.html');
  const config = runInNewContext(theme[1] + '\nglobalThis.tailwind.config');
  const { css } = await postcss([tailwind({
    ...config,
    content: [{ raw: html, extension: 'html' }],
    plugins: [forms, containers],
  })]).process('@tailwind base; @tailwind components; @tailwind utilities;', { from: undefined });
  const bundles = await build({
    absWorkingDir: fileURLToPath(root),
    entryPoints: ['sync-worker.mjs', 'analysis.mjs', 'study.mjs'],
    outdir: 'dist',
    format: 'esm',
    bundle: true,
    platform: 'browser',
    define: { PREVIEW: String(preview) },
    write: false,
  });
  const files = new Map([
    ['index.html', html.replace(theme[0], '<link rel="stylesheet" href="./site.css">')],
    ['site.css', css],
  ]);
  for (const file of bundles.outputFiles) files.set(basename(file.path), file.contents);
  if (preview) {
    files.set('preview.js', await readFile(new URL('scripts/preview.js', root)));
    // Gate the first paint even while the preview script is downloading.
    files.set('index.html', files.get('index.html')
      .replace('id="welcome"', 'id="welcome" aria-busy="true"')
      .replace('</body>', '<script src="./preview.js"></script></body>'));
  }
  for (const [name, path] of Object.entries({
    'stockfish.js': 'node_modules/stockfish/bin/stockfish-19-lite-single.js',
    'stockfish.wasm': 'node_modules/stockfish/bin/stockfish-19-lite-single.wasm',
    'stockfish-license.txt': 'node_modules/stockfish/Copying.txt',
    'chessground.min.js': ground + 'dist/chessground.min.js',
    'chessground.base.css': ground + 'assets/chessground.base.css',
    'chessground-license.txt': ground + 'LICENSE',
    'chess-js-license.txt': 'node_modules/chess.js/LICENSE',
  })) files.set(name, await readFile(new URL(path, root)));
  return files;
}
