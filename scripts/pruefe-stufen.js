#!/usr/bin/env node
// pruefe-stufen.js — prüft data/gefahrenstufen.json: vor dem Push von Hand, im Lauf nach dem Speichern der Daten.
import { readFileSync } from 'node:fs';
import { leseStufen, verwaiste } from './lib/stufen.js';
import { einzeilig } from './lib/log.js';

const { liste, fehler } = leseStufen(readFileSync(new URL('../data/gefahrenstufen.json', import.meta.url), 'utf8'));
const { recalls } = JSON.parse(readFileSync(new URL('../data/recalls.json', import.meta.url), 'utf8'));
for (const e of verwaiste(liste, recalls)) fehler.push(`keine Meldung zur Kennung: ${e.id}`);
for (const f of fehler) console.log(`::error::${einzeilig(`Gefahrenstufe ${f}`)}`);
console.log(`${liste.length} geprüfte Gefahrenstufen in Ordnung (${liste.filter((e) => /^(ja|bis-pruefung)$/.test(e.stopp)).length} mit Nutzungsstopp), ${fehler.length} fehlerhaft.`);
if (fehler.length) process.exit(1);
