// Comprobación de archivos y rutas. No conecta a MySQL ni ejecuta pruebas funcionales.
import { readdir, readFile, access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = fileURLToPath(new URL('../../', import.meta.url));
const errors = [];
async function files(dir) {
  const result = [];
  for (const item of await readdir(path.join(root, dir), { withFileTypes: true })) {
    const name = path.join(dir, item.name);
    if (item.isDirectory()) result.push(...await files(name)); else result.push(name);
  }
  return result;
}
async function exists(target, context) { try { await access(target); } catch { errors.push(`${context}: falta ${path.relative(root, target)}`); } }
function publicFile(url) {
  if (url === '/js/puno.js') return 'backend/src/puno.js';
  if (url.startsWith('/vendor/leaflet/')) return `node_modules/leaflet/dist/${url.slice('/vendor/leaflet/'.length)}`;
  if (url === '/vendor/jspdf/jspdf.umd.min.js') return 'node_modules/jspdf/dist/jspdf.umd.min.js';
  if (url === '/' || url === '/index.html') return 'index.html';
  if (/^\/(?:login|registro|recuperar|donante|organizacion|administrador|ayuda|contacto|terminos)\.html$/.test(url)) return `frontend/pages${url}`;
  return `frontend${url}`;
}
const html = ['index.html', ...(await files('frontend/pages')).filter(f => f.endsWith('.html'))];
for (const file of html) {
  const source = await readFile(path.join(root, file), 'utf8');
  for (const [, , value] of source.matchAll(/\b(href|src)="([^"]+)"/g)) {
    if (/^(?:[a-z]+:|#|\/\/)/i.test(value)) continue;
    const url = new URL(value, 'http://local/index.html');
    await exists(path.join(root, publicFile(decodeURIComponent(url.pathname))), file);
  }
}
for (const file of (await files('frontend/css')).filter(f => f.endsWith('.css'))) {
  const source = await readFile(path.join(root, file), 'utf8');
  for (const [, value] of source.matchAll(/url\(["']?([^\s)'";]+)["']?\)/g)) {
    if (/^(?:[a-z]+:|#|\/\/|var\()/i.test(value)) continue;
    const url = new URL(value, `http://local/css/${path.basename(file)}`);
    await exists(path.join(root, publicFile(decodeURIComponent(url.pathname))), file);
  }
}
const sources = [...await files('backend/src'), ...await files('backend/scripts'), ...await files('frontend/js'), ...await files('tests')].filter(f => /\.(js|mjs)$/.test(f));
for (const file of sources) {
  const absolute = path.join(root, file), source = await readFile(absolute, 'utf8');
  const checked = spawnSync(process.execPath, ['--check', absolute], { encoding: 'utf8', windowsHide: true });
  if (checked.status !== 0) errors.push(`${file}: ${checked.stderr || checked.error?.message}`);
  for (const [, spec] of source.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)['"]([^'"]+)['"]/g))
    if (spec.startsWith('.')) await exists(path.resolve(path.dirname(absolute), spec), file);
}
const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
for (const [name, command] of Object.entries(pkg.scripts)) {
  const match = command.match(/^node(?: --watch)? ([^\s]+)/);
  if (match && !match[1].startsWith('-')) await exists(path.join(root, match[1]), `npm run ${name}`);
}
for (const file of ['Dockerfile', '.dockerignore', 'railway.json', 'railway.env.example', 'backend/db/schema.sql']) await exists(path.join(root, file), 'Despliegue');
JSON.parse(await readFile(path.join(root, 'railway.json'), 'utf8'));
const misplaced = (await readdir(root)).filter(f => f.endsWith('.html') && f !== 'index.html');
if (misplaced.length) errors.push(`HTML fuera de frontend/pages: ${misplaced.join(', ')}`);
if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
else console.log(`Estructura correcta: ${html.length} páginas, recursos, imports, ${sources.length} archivos JS y configuración de Railway verificados. Sin acceso a la base de datos.`);
