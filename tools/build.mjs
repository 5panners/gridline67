import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'fs';
const r = await build({ entryPoints: ['src/main.js'], bundle: true, loader: { '.glb': 'binary', '.mp3': 'binary', '.webp': 'dataurl' }, minify: true, format: 'iife', write: false, target: 'es2020', legalComments: 'none' });
const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const html = readFileSync('src/index.html', 'utf8').replace('__POSTER__', () => 'data:image/jpeg;base64,' + readFileSync('src/assets/poster.jpg').toString('base64'))
  .replace(/__ASSET_([\w.-]+)__/g, (_, f) => 'data:image/jpeg;base64,' + readFileSync('src/assets/' + f).toString('base64'))
  .replace('<script>/*__BUNDLE__*/</script>', () => '<script>' + js + '</script>');
mkdirSync('dist', { recursive: true }); writeFileSync('dist/index.html', html);
console.log('dist/index.html', (html.length / 1024).toFixed(0), 'KiB');
// studio viewer for model work (not part of the game)
const v = await build({ entryPoints: ['src/tools/viewer.js'], bundle: true, minify: true, format: 'iife', write: false, target: 'es2020' });
writeFileSync('dist/viewer.html', '<!DOCTYPE html><meta charset="utf-8"><body><script>' + v.outputFiles[0].text.replace(/<\/script/gi, '<\\/script') + '</script>');
