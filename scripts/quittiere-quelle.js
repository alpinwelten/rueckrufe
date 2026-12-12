#!/usr/bin/env node
// quittiere-quelle.js <Schlüssel> — bestätigt von Hand, dass eine Quelle jetzt wirklich
// weniger (oder viel mehr) Einträge führt. Danach data/recalls.json committen und pushen.
import { readFileSync, writeFileSync } from 'node:fs';
import { quittiere } from './lib/gesundheit.js';

const datei = new URL('../data/recalls.json', import.meta.url);
const d = JSON.parse(readFileSync(datei, 'utf8'));
try {
  d.meta.checks = quittiere(d.meta.checks, process.argv[2], new Date().toISOString());
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
writeFileSync(datei, JSON.stringify(d, null, 2) + '\n', 'utf8');
console.log(`${process.argv[2]} quittiert.`);
