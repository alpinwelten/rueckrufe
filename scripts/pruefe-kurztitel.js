#!/usr/bin/env node
// pruefe-kurztitel.js — prüft data/kurztitel.json: vor dem Push von Hand, im Lauf nach dem Speichern der Daten.
// Fehlerhafte Einträge lässt der Datenlauf aus; hier wird er rot und GitHub schickt eine Mail.
import { readFileSync } from 'node:fs';
import { leseKurztitel } from './lib/kurztitel.js';
import { einzeilig } from './lib/log.js';

const { liste, fehler } = leseKurztitel(readFileSync(new URL('../data/kurztitel.json', import.meta.url), 'utf8'));
for (const f of fehler) console.log(`::error::${einzeilig(`Kurztitel ${f}`)}`);
console.log(`${liste.length} Kurztitel in Ordnung, ${fehler.length} fehlerhaft.`);
if (fehler.length) process.exit(1);
