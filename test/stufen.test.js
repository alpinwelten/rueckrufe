// Geprüfte Gefahrenstufen (data/gefahrenstufen.json): heben die Stufe an, senken sie nie.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leseStufen, mitLetztemStand, setzeStufen, verwaiste } from '../scripts/lib/stufen.js';
import { normalizeCpsc } from '../scripts/lib/fetch-cpsc.js';
import { bildeKarten, stoppHinweis } from '../karten.js';

const r = (id, title, extra = {}) => ({ id, source: 'Camp', sourceLabel: 'CAMP', title, date: '2026-01-01', severity: 'info', products: [], ...extra });
const e = (id, original, extra = {}) => ({ id, original, stopp: 'ja', beleg: 'immediately stop using', lebensgefahr: true, belegGefahr: 'fatal fall', ...extra });
const NICHT = { stopp: 'nein', beleg: '', lebensgefahr: false, belegGefahr: '' };

test('Akut geprüft: Stufe steigt, die Stufe laut Titel bleibt als stufeQuelle erhalten', () => {
  const recs = [r('Camp:1', 'SAFETY NOTICE: AXES'), r('Camp:2', 'Andere')];
  const { veraltet } = setzeStufen(recs, [e('Camp:1', 'SAFETY NOTICE: AXES')]);
  assert.equal(recs[0].severity, 'high');
  assert.equal(recs[0].stufeQuelle, 'info');
  assert.equal(recs[1].severity, 'info');
  assert.equal('stufeQuelle' in recs[1], false);
  assert.deepEqual(veraltet, []);
});

test('Nie senken: „nicht akut“ geprüft lässt eine akute Stufe aus dem Titel stehen', () => {
  const recs = [r('Camp:1', 'A', { severity: 'high' }), r('Camp:2', 'B', { severity: 'high' })];
  setzeStufen(recs, [e('Camp:1', 'A', NICHT), e('Camp:2', 'B')]);
  assert.deepEqual(recs.map((x) => x.severity), ['high', 'high']);
  assert.equal(recs.some((x) => 'stufeQuelle' in x), false);
});

test('Übernommene Meldung: Anhebung bleibt, aus der Liste gestrichen fällt sie auf die Stufe der Quelle zurück', () => {
  const alt = () => r('Camp:1', 'A', { severity: 'high', stufeQuelle: 'medium' });
  const bleibt = [alt()];
  setzeStufen(bleibt, [e('Camp:1', 'A')]);
  assert.deepEqual([bleibt[0].severity, bleibt[0].stufeQuelle], ['high', 'medium']);
  const weg = [alt()];
  setzeStufen(weg, []);
  assert.equal(weg[0].severity, 'medium');
  assert.equal('stufeQuelle' in weg[0], false);
});

test('Titel oder Datei geändert: Anhebung bleibt sicherheitshalber, das Log nennt die Meldung', () => {
  const recs = [r('Camp:1', 'Neu'), r('Grivel:https://x.de/a.pdf?v=2', 'B'), r('Camp:3', 'Neu')];
  const { veraltet } = setzeStufen(recs, [e('Camp:1', 'Alt'), e('Grivel:https://x.de/a.pdf?v=1', 'B'), e('Camp:3', 'Alt', NICHT)]);
  assert.deepEqual(recs.map((x) => x.severity), ['high', 'high', 'info']);
  assert.equal(veraltet.length, 3);
});

test('Ungeprüft: Meldungen, deren Stufe nur aus dem Titel stammt, stehen im Ergebnis, auch akute; CPSC und geprüfte nicht', () => {
  const recs = [r('Camp:1', 'A'), r('Camp:2', 'B'), r('Camp:3', 'C', { severity: 'high' }), r('CPSC:4', 'D', { source: 'CPSC' })];
  const { ungeprueft } = setzeStufen(recs, [e('Camp:1', 'A', NICHT)]);
  assert.deepEqual(ungeprueft.map((x) => x.id), ['Camp:2', 'Camp:3']);
});

test('Karte zeigt die angehobene Stufe einer zugeordneten Meldung', () => {
  const recs = [r('Camp:1', 'A'), r('DAV:2', 'B', { source: 'DAV', zuId: 'Camp:1' })];
  setzeStufen(recs, [e('DAV:2', 'B')]);
  assert.equal(bildeKarten(recs)[0].severity, 'high');
});

test('Liste: Unbrauchbares wird gemeldet und hält den Datenlauf nicht an', () => {
  // Auch eine geleerte Liste ist ein Fehler: Sonst verschwänden alle geprüften Warnungen bei grünem Lauf.
  for (const text of ['', '{', '{}', 'null', '[]']) {
    assert.deepEqual(leseStufen(text).liste, [], text);
    assert.equal(leseStufen(text).fehler.length, 1, text);
  }
  assert.equal(leseStufen(JSON.stringify([e('Camp:1 ', 'A')])).fehler.length, 1, 'Leerzeichen in der Kennung');
  const gut = e('Camp:1', 'A');
  const { liste, fehler } = leseStufen(JSON.stringify([gut, e('Camp:2', 'B', { stopp: 'vielleicht' }), e('Camp:3', 'C', { beleg: ' ' }), null, { id: 'Camp:5' }]));
  assert.deepEqual(liste, [gut]);
  assert.equal(fehler.length, 4);
  assert.equal(leseStufen(JSON.stringify([e('Camp:1', 'A', { belegGefahr: '' })])).fehler.length, 1);
  // „nicht akut“ braucht kein Zitat: Dass nichts dasteht, lässt sich nicht zitieren.
  assert.equal(leseStufen(JSON.stringify([e('Camp:1', 'A', NICHT)])).fehler.length, 0);
});

test('Liste: Widersprechen sich zwei Einträge zur selben Meldung, gilt der akute, gemeldet wird es trotzdem', () => {
  const { liste, fehler } = leseStufen(JSON.stringify([e('G:a.pdf?v=1', 'A', NICHT), e('G:a.pdf?v=2', 'A')]));
  assert.deepEqual(liste.map((x) => x.stopp), ['ja']);
  assert.equal(fehler.length, 1);
});

test('Fehlerhafte Liste: Anhebungen des letzten Laufs gelten weiter, bei heiler Liste nicht', () => {
  const vorher = [r('Camp:1', 'A', { severity: 'high', stufeQuelle: 'info', nutzungsstopp: 'ja' }), r('Camp:2', 'B', { severity: 'high' }), r('Camp:4', 'D', { nutzungsstopp: 'bis-pruefung' }), r('Camp:3', 'C')];
  const kaputt = [r('Camp:1', 'A'), r('Camp:3', 'C'), r('Camp:4', 'D')];
  setzeStufen(kaputt, mitLetztemStand(leseStufen('{'), vorher));
  assert.deepEqual(kaputt.map((x) => x.severity), ['high', 'info', 'info']);
  assert.deepEqual(kaputt.map((x) => x.nutzungsstopp), ['ja', undefined, 'bis-pruefung']);
  assert.equal(kaputt[0].stufeQuelle, 'info');
  assert.deepEqual(mitLetztemStand({ liste: [], fehler: [] }, vorher), []);
});

test('Regel: rot nur bei Stopp UND genannter Lebensgefahr, der Stopp steht auch ohne sie in den Daten', () => {
  const recs = ['1', '2', '3', '4'].map((n) => r(`Camp:${n}`, n));
  setzeStufen(recs, [
    e('Camp:1', '1', { stopp: 'bis-pruefung' }),
    e('Camp:2', '2', { lebensgefahr: false, belegGefahr: '' }),
    e('Camp:3', '3', { stopp: 'erst-pruefen' }),
    e('Camp:4', '4', { stopp: 'unklar', beleg: '' }),
  ]);
  assert.deepEqual(recs.map((x) => x.severity), ['high', 'info', 'info', 'info']);
  assert.deepEqual(recs.map((x) => x.nutzungsstopp), ['bis-pruefung', 'ja', undefined, undefined]);
  setzeStufen(recs, []); // aus der Liste gestrichen: beides verschwindet
  assert.equal(recs.some((x) => 'nutzungsstopp' in x || 'stufeQuelle' in x), false);
});

test('Karte: Nutzungsstopp einer zugeordneten Meldung gilt für die Karte, der strengere gewinnt', () => {
  const recs = [r('Grivel:1', 'Anleitung'), r('Grivel:2', 'Recall', { zuId: 'Grivel:1' }), r('DAV:3', 'C', { source: 'DAV', zuId: 'Grivel:1' }), r('Camp:4', 'D')];
  setzeStufen(recs, [e('Grivel:2', 'Recall', { stopp: 'bis-pruefung' }), e('DAV:3', 'C')]);
  const karten = bildeKarten(recs);
  assert.deepEqual(karten.map((k) => k.nutzungsstopp), ['ja', undefined]);
  assert.match(stoppHinweis(karten[0]), /sofort nicht mehr benutzen/);
  assert.equal(stoppHinweis(karten[1]), '');
  assert.equal('nutzungsstopp' in recs[0], false, 'die Meldung selbst bleibt unverändert');
});

test('Mit einer anderen Quelle verschmolzen: Der Eintrag gilt über die Kennung in sources weiter', () => {
  const recs = [r('CPSC:9', 'Camp Recalls Axes', { source: 'CPSC', severity: 'medium', sources: [{ id: 'CPSC:9' }, { id: 'Camp:1' }] })];
  const { veraltet } = setzeStufen(recs, [e('Camp:1', 'SAFETY NOTICE: AXES')]);
  assert.deepEqual([recs[0].severity, recs[0].stufeQuelle, recs[0].nutzungsstopp], ['high', 'medium', 'ja']);
  assert.deepEqual(veraltet, [], 'der Titel der anderen Quelle ist keine Änderung');
});

test('Fehlerhafte Liste: auch eine schon laut Titel akute Meldung bleibt akut, wenn sich der Titel ändert', () => {
  const vorher = [r('Camp:1', 'Stop Use', { severity: 'high', nutzungsstopp: 'ja' })];
  const recs = [r('Camp:1', 'Product Recall', { severity: 'medium' })];
  setzeStufen(recs, mitLetztemStand(leseStufen('{'), vorher));
  assert.equal(recs[0].severity, 'high');
});

test('Liste: Von zwei Einträgen gilt je Angabe die strengere, unabhängig von der Reihenfolge', () => {
  const a = e('Camp:1', 'A', { stopp: 'bis-pruefung' });
  const b = e('Camp:1', 'A', { lebensgefahr: false, belegGefahr: '' });
  for (const paar of [[a, b], [b, a]]) {
    const { liste, fehler } = leseStufen(JSON.stringify(paar));
    assert.deepEqual(liste.map((x) => [x.stopp, x.lebensgefahr]), [['ja', true]]);
    assert.equal(fehler.length, 1);
  }
});

test('Fehlerhafte Liste: ein schwächerer gültiger Eintrag verdeckt den letzten Stand nicht', () => {
  const vorher = [r('Camp:1', 'A', { severity: 'high', stufeQuelle: 'medium', nutzungsstopp: 'ja' })];
  const recs = [r('Camp:1', 'A', { severity: 'medium' })];
  setzeStufen(recs, mitLetztemStand(leseStufen(JSON.stringify([e('Camp:1', 'A', NICHT), e('Camp:1', 'A', { beleg: '' })])), vorher));
  assert.deepEqual([recs[0].severity, recs[0].nutzungsstopp], ['high', 'ja']);
});

test('Verwaiste Einträge: Kennung passt zu keiner Meldung, auch nicht zu einer verschmolzenen', () => {
  const recs = [r('CPSC:9', 'A', { sources: [{ id: 'CPSC:9' }, { id: 'Camp:1' }] }), r('Grivel:https://x.de/a.pdf?v=2', 'B')];
  const liste = [e('Camp:1', 'A'), e('Grivel:https://x.de/a.pdf?v=1', 'B'), e('Camp:11', 'C')];
  assert.deepEqual(verwaiste(liste, recs).map((x) => x.id), ['Camp:11']);
});

test('CPSC: der Nutzungsstopp kommt aus der Abhilfe der Behörde und ändert die Stufe nicht', () => {
  const roh = (name) => normalizeCpsc({ RecallID: 1, Title: 'Petzl Recalls Axes', Description: 'x', Remedies: [{ Name: name }] });
  const recs = [roh('Consumers should immediately stop using the recalled axes.'), roh('Contact Petzl for a free repair.')];
  const stufen = recs.map((x) => x.severity);
  setzeStufen(recs, []);
  assert.deepEqual(recs.map((x) => x.nutzungsstopp), ['ja', undefined]);
  assert.deepEqual(recs.map((x) => x.severity), stufen);
});

test('Satz zum Nutzungsstopp: „sofort“ auch bis zur Prüfung, bei mehreren Meldungen Mehrzahl', () => {
  assert.match(stoppHinweis({ nutzungsstopp: 'bis-pruefung', auch: [] }), /sofort nicht mehr benutzen, erst nach bestandener Prüfung wieder.*in der Meldung\.$/);
  assert.match(stoppHinweis({ nutzungsstopp: 'ja', auch: [{}] }), /in den Meldungen\.$/);
});
