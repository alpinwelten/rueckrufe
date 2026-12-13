#!/usr/bin/env node
// melde-neue.js <vorher.json> [--probe] [--trocken] — nach dem Speichern der Daten: legt bei neuen Rückrufen EINEN
// Eintrag (Issue) im Repo an. GitHub benachrichtigt den erwähnten und zugewiesenen Inhaber an die Adresse seines Kontos.
// --probe: Eintrag zum jüngsten bekannten Rückruf, um die Zustellung zu prüfen. --trocken: nur anzeigen.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { bildeKarten } from '../karten.js';
import { findeNeue, mitteilung } from './lib/neue.js';
import { einzeilig } from './lib/log.js';

const [datei, ...schalter] = process.argv.slice(2);
const lies = (p) => JSON.parse(readFileSync(p, 'utf8')).recalls;
const jetzt = lies(new URL('../data/recalls.json', import.meta.url));
const probe = schalter.includes('--probe');

const neue = findeNeue(lies(datei), jetzt);
console.log(`${neue.length} neue Rückrufe.`);
for (const k of neue) console.log(`- ${einzeilig(`${k.id} ${k.title}`)}`);

function melde(karten, optionen) {
  const { titel, text } = mitteilung(karten, optionen);
  if (schalter.includes('--trocken')) { console.log(`\n${titel}\n\n${text}`); return; }
  // Ohne Shell, der Text geht über die Standardeingabe: Fremde Titel werden nie als Befehl gelesen.
  const url = execFileSync('gh', ['issue', 'create', '--title', titel, '--body-file', '-', '--assignee', 'alpinwelten'], { input: text, encoding: 'utf8' });
  console.log(`Eintrag angelegt: ${url.trim()}`);
}

if (neue.length) melde(neue);
if (probe) melde(bildeKarten(jetzt).slice(0, 1), { probe: true });
