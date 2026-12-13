// Mitteilung bei neuen Rückrufen (scripts/melde-neue.js): was als neu gilt und was im öffentlichen Eintrag steht.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findeNeue, mitteilung } from '../scripts/lib/neue.js';

const r = (id, title, extra = {}) => ({ id, source: 'Camp', sourceLabel: 'CAMP', manufacturerName: 'CAMP', title, date: '2026-12-01', severity: 'medium', sourceUrl: 'https://www.camp.it/x', ...extra });

test('Neu ist nur, was vorher in keiner Meldung stand', () => {
  const alt = [r('Camp:1', 'A'), r('G:https://x.de/a.pdf?v=1', 'B')];
  assert.deepEqual(findeNeue(alt, [...alt, r('Camp:2', 'C')]).map((k) => k.id), ['Camp:2']);
  assert.deepEqual(findeNeue(alt, alt), []);
  // Datei neu hochgeladen oder mit einer anderen Quelle verschmolzen: derselbe Rückruf
  assert.deepEqual(findeNeue(alt, [r('G:https://x.de/a.pdf?v=2', 'B'), r('CPSC:9', 'A', { sources: [{ id: 'CPSC:9' }, { id: 'Camp:1' }] })]), []);
});

test('Ohne früheren Stand keine Mitteilung: sonst stünde der ganze Bestand darin', () => {
  assert.deepEqual(findeNeue([], [r('Camp:1', 'A')]), []);
});

test('Bekannter Rückruf: eine weitere Quelle zählt nicht, eine neue Meldung des Herstellers schon', () => {
  const alt = [r('Camp:1', 'A')];
  assert.deepEqual(findeNeue(alt, [...alt, r('DAV:2', 'A', { source: 'DAV', zuId: 'Camp:1' })]), []);
  const folge = findeNeue(alt, [r('Camp:3', 'A Update'), r('Camp:1', 'A', { zuId: 'Camp:3' })]);
  assert.deepEqual(folge.map((k) => [k.id, k.bekannt]), [['Camp:3', true]]);
  // Der DAV meldete zuerst, jetzt führt der Hersteller die Karte: Der Rückruf ist bekannt
  const dav = [r('DAV:2', 'A', { source: 'DAV' })];
  assert.deepEqual(findeNeue(dav, [r('Camp:1', 'A'), r('DAV:2', 'A', { source: 'DAV', zuId: 'Camp:1' })]), []);
});

test('Eintrag: akute zuerst, mit Hersteller, Datum, Stufe und Link', () => {
  const { titel, text } = mitteilung(findeNeue([r('x', 'x')], [r('Camp:1', 'Gurt'), r('CPSC:2', 'Axes', { source: 'CPSC', severity: 'high', kurztitel: 'Eisgerät: Schaft kann brechen', nutzungsstopp: 'ja' })]));
  assert.match(titel, /^2 neue Rückrufe, davon 1 akut/);
  assert.ok(text.indexOf('Schaft kann brechen') < text.indexOf('Gurt'));
  for (const teil of ['CAMP', '1. Dezember 2026', 'Akute Gefahr', 'Nutzungsstopp', 'https://www.camp.it/x', 'Stufe laut Titel']) assert.ok(text.includes(teil), teil);
  assert.match(mitteilung(findeNeue([r('x', 'x')], [r('Camp:1', 'Gurt')])).titel, /^Neuer Rückruf: CAMP, Gurt$/);
});

test('Fremder Text kann niemanden anschreiben, nichts verlinken und kein Markdown einschleusen', () => {
  const { titel, text } = mitteilung(findeNeue([r('x', 'x')], [r('Camp:1', 'Gurt @torvalds #1 [klick](https://boese.de) <img src=x>\n# Kopf https://boese.de GH-1 www.boese.de', { sourceUrl: 'javascript:alert(1)' })]));
  const rest = text.replace('<https://alpinwelten.github.io/rueckrufe/>', '').replace('@alpinwelten', '');
  for (const t of [titel, rest]) assert.doesNotMatch(t, /@torvalds|#1|https:\/\/boese|www\.boese|GH-1|javascript:/);
  assert.doesNotMatch(rest, /\]\(|<img/); // Titel von Einträgen stellt GitHub ohne Markdown dar
  assert.doesNotMatch(text, /^# Kopf/m);
});

test('Viele auf einmal: höchstens 20 im Text, der Rest als Zahl', () => {
  const viele = Array.from({ length: 30 }, (_, i) => r(`Camp:${i}`, `Gurt ${i}`));
  const { text } = mitteilung(findeNeue([r('x', 'x')], viele));
  assert.equal(text.match(/^### /gm).length, 20);
  assert.match(text, /10 weitere/);
});
