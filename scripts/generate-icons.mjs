// generate-icons.mjs — erzeugt alle App-Icon-PNGs aus icons/icon.svg.
// Methode: Rendering per Headless-Chrome (kein npm-Dependency nötig).
// Voraussetzung: Google Chrome installiert, oder Umgebungsvariable CHROME
// zeigt auf das Browser-Binary. Aufruf:  node scripts/generate-icons.mjs
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, rmSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const svg = join(root, 'icons', 'icon.svg');
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

// Apple-Touch + PWA + Favicon-Größen
const SIZES = { 'icon-512.png': 512, 'icon-192.png': 192, 'apple-touch-icon.png': 180, 'favicon-32.png': 32 };
const tmp = mkdtempSync(join(tmpdir(), 'rr-icons-'));

function render(html, out, w, h) {
  const f = join(tmp, 'r.html');
  writeFileSync(f, html);
  execFileSync(CHROME, [
    '--headless=new', '--disable-gpu', '--force-device-scale-factor=1',
    `--window-size=${w},${h}`, `--screenshot=${out}`, 'file://' + f,
  ], { stdio: 'ignore' });
}

for (const [name, n] of Object.entries(SIZES)) {
  render(
    `<!doctype html><meta charset=utf-8><body style="margin:0"><img src="file://${svg}" width=${n} height=${n} style="display:block"></body>`,
    join(root, 'icons', name), n, n);
  console.log(name);
}

// Maskable: Android schneidet rund zu. Größerer Ausschnitt statt Rand: Das Motiv steht bei 80 %,
// Grund und angeschnittene Teile laufen in icon.svg über die 512er-Fläche hinaus.
const weit = join(tmp, 'maskable.svg');
writeFileSync(weit, readFileSync(svg, 'utf8').replace('viewBox="0 0 512 512"', 'viewBox="-64 -64 640 640"'));
render(
  `<!doctype html><meta charset=utf-8><body style="margin:0"><img src="file://${weit}" width=512 height=512 style="display:block"></body>`,
  join(root, 'icons', 'icon-maskable-512.png'), 512, 512);
console.log('icon-maskable-512.png');

rmSync(tmp, { recursive: true, force: true });
console.log('Fertig.');
