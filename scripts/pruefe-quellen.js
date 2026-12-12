#!/usr/bin/env node
// pruefe-quellen.js — letzter Schritt des Laufs, nach dem Speichern der Daten.
// Endet mit Fehler, wenn eine Quelle zu lange ausfällt. Der Lauf wird dann rot
// und GitHub schickt eine Mail. Die Daten sind zu diesem Zeitpunkt schon gesichert.
import { readFileSync } from 'node:fs';
import { ueberfaellige, ALARM_NACH_H } from './lib/gesundheit.js';

const { meta } = JSON.parse(readFileSync(new URL('../data/recalls.json', import.meta.url), 'utf8'));
const einzeilig = (s) => String(s).replace(/[\r\n%]+/g, ' ').slice(0, 300);

const spaet = ueberfaellige(meta.checks, new Date().toISOString());
for (const c of meta.checks.filter((c) => !c.ok)) {
  const art = spaet.includes(c) ? 'error' : 'warning';
  console.log(`::${art}::${einzeilig(`${c.label}: ${c.error}. Letzter Erfolg: ${c.lastOk || 'nie'}`)}`);
}
if (spaet.length) {
  console.log(`${spaet.length} Quelle(n) seit über ${ALARM_NACH_H} Stunden ohne Erfolg.`);
  process.exit(1);
}
console.log('Keine Quelle ist überfällig.');
