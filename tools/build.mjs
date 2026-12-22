import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import { execSync } from 'child_process';
// build number: commits on this branch, +1 when building uncommitted changes (the build that the next commit will hold)
const sh = (c) => { try { return execSync(c, { encoding: 'utf8' }).trim(); } catch { return ''; } };
const buildNo = (parseInt(sh('git rev-list --count HEAD'), 10) || 0) + (sh('git status --porcelain -- src tools') ? 1 : 0);
const buildTag = `Build ${buildNo} · ${new Date().toISOString().slice(0, 10)}`;
const r = await build({ entryPoints: ['src/main.js'], bundle: true, loader: { '.glb': 'binary', '.mp3': 'binary', '.webp': 'dataurl' }, minify: true, format: 'iife', write: false, target: 'es2020', legalComments: 'none' });
const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const html = readFileSync('src/index.html', 'utf8').replace('__POSTER__', () => 'data:image/jpeg;base64,' + readFileSync('src/assets/poster.jpg').toString('base64'))
  .replace(/__ASSET_([\w.-]+)__/g, (_, f) => 'data:image/jpeg;base64,' + readFileSync('src/assets/' + f).toString('base64'))
  .replace('__BUILD__', buildTag)
  .replace('<script>/*__BUNDLE__*/</script>', () => '<script>' + js + '</script>');
mkdirSync('dist', { recursive: true }); writeFileSync('dist/index.html', html);
// GitHub Pages copy (https://5panners.github.io/gridline67/): the playable game, committed with each change
writeFileSync('docs/index.html', html);
console.log(buildTag, 'dist/index.html', (html.length / 1024).toFixed(0), 'KiB');
// studio viewer for model work (not part of the game)
const v = await build({ entryPoints: ['src/tools/viewer.js'], bundle: true, loader: { '.glb': 'binary', '.webp': 'dataurl' }, minify: true, format: 'iife', write: false, target: 'es2020' });
writeFileSync('dist/viewer.html', '<!DOCTYPE html><meta charset="utf-8"><body><script>' + v.outputFiles[0].text.replace(/<\/script/gi, '<\\/script') + '</script>');
// showroom: the high-detail car model on its own (also copied to GitHub Pages)
const s = await build({ entryPoints: ['src/tools/showroom.js'], bundle: true, loader: { '.glb': 'binary' }, minify: true, format: 'iife', write: false, target: 'es2020', legalComments: 'none' });
const room = readFileSync('src/tools/showroom.html', 'utf8').replace('<script>/*__BUNDLE__*/</script>', () => '<script>' + s.outputFiles[0].text.replace(/<\/script/gi, '<\\/script') + '</script>');
writeFileSync('dist/showroom.html', room); writeFileSync('docs/showroom.html', room);
console.log('dist/showroom.html', (room.length / 1024).toFixed(0), 'KiB');
