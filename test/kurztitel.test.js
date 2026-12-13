// Deutsche Kurztitel (data/kurztitel.json): nur geprüfte, und nur solange der Originaltitel derselbe ist.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leseKurztitel, setzeKurztitel } from '../scripts/lib/kurztitel.js';
import { bildeKarten, kartenTitel, passtZurSuche } from '../karten.js';

const r = (id, title, extra = {}) => ({ id, source: 'CPSC', sourceLabel: 'US CPSC', title, date: '2026-01-01', severity: 'high', products: [], ...extra });
const liste = [{ id: 'CPSC:1', original: 'Petzl Recalls Axes', kurz: 'Eisgerät Nomic: Schaft kann brechen' }];

test('Kurztitel wird gesetzt, der Originaltitel bleibt', () => {
  const recs = [r('CPSC:1', 'Petzl Recalls Axes'), r('CPSC:2', 'Other')];
  const { veraltet } = setzeKurztitel(recs, liste);
  assert.equal(recs[0].kurztitel, 'Eisgerät Nomic: Schaft kann brechen');
  assert.equal(recs[0].title, 'Petzl Recalls Axes');
  assert.equal('kurztitel' in recs[1], false);
  assert.deepEqual(veraltet, []);
});

test('Geänderter Originaltitel: kein Kurztitel, auch kein alter aus dem letzten Stand, und ein Hinweis fürs Log', () => {
  const recs = [r('CPSC:1', 'Petzl Expands Recall of Axes', { kurztitel: 'Eisgerät Nomic: Schaft kann brechen' })];
  const { veraltet } = setzeKurztitel(recs, liste);
  assert.equal('kurztitel' in recs[0], false);
  assert.equal(veraltet.length, 1);
  // Aus der Liste gestrichen: verschwindet ebenfalls
  const weg = [r('CPSC:1', 'Petzl Recalls Axes', { kurztitel: 'alt' })];
  setzeKurztitel(weg, []);
  assert.equal('kurztitel' in weg[0], false);
});

test('Neu hochgeladene Datei (anderes v=): kein Kurztitel, bis der Inhalt neu geprüft ist', () => {
  const recs = [r('Grivel:https://x.de/a.pdf?v=2', 'A', { kurztitel: 'Steg: kann brechen' })];
  const { veraltet } = setzeKurztitel(recs, [{ id: 'Grivel:https://x.de/a.pdf?v=1', original: 'A', kurz: 'Steg: kann brechen' }]);
  assert.equal('kurztitel' in recs[0], false);
  assert.equal(veraltet.length, 1);
});

test('Unlesbare oder unvollständige Liste hält den Datenlauf nicht an', () => {
  for (const text of ['', '{', '{}', 'null', '[]']) assert.deepEqual(leseKurztitel(text).liste, [], text);
  const { liste: l, fehler } = leseKurztitel(JSON.stringify([liste[0], { id: 'x', kurz: 'Y: Z' }, null, { id: 'y', original: 'O', kurz: '  ' }]));
  assert.deepEqual(l, [liste[0]]);
  assert.equal(fehler.length, 3);
});

test('Karte zeigt den Kurztitel, die Suche findet beide Titel', () => {
  const [k] = bildeKarten([r('CPSC:1', 'Petzl Recalls Axes', { kurztitel: 'Eisgerät Nomic: Schaft kann brechen' })]);
  assert.deepEqual(kartenTitel(k), { titel: 'Eisgerät Nomic: Schaft kann brechen', original: 'Petzl Recalls Axes' });
  for (const s of ['schaft nomic', 'recalls axes', 'eisgeraet']) assert.ok(passtZurSuche(k, s), s);
  assert.deepEqual(kartenTitel(bildeKarten([r('CPSC:2', 'Other')])[0]), { titel: 'Other', original: '' });
  assert.deepEqual(kartenTitel({ auch: [] }), { titel: 'Ohne Titel', original: '' });
});

test('Falsche Form fällt einzeln heraus, die übrigen Einträge bleiben', () => {
  const mit = (id, kurz) => ({ id, original: 'O', kurz });
  const { liste: l, fehler } = leseKurztitel(JSON.stringify([
    mit('a', 'Gurt: Naht kann reißen'), mit('b', 'Gurt ohne Doppelpunkt'), mit('c', 'Gurt: Naht: kann reißen'), mit('d', `Gurt: ${'x'.repeat(110)}`),
  ]));
  assert.deepEqual(l.map((e) => e.id), ['a']);
  assert.equal(fehler.length, 3);
});

test('Zwei Einträge zur selben Meldung, auch mit anderem v=: keiner gilt, statt dass der letzte gewinnt', () => {
  const e = (id, kurz) => ({ id, original: 'O', kurz });
  const { liste: l, fehler } = leseKurztitel(JSON.stringify([
    e('G:https://x.de/a.pdf?v=1', 'Steg: kann brechen'), e('G:https://x.de/a.pdf?v=2', 'Steg: kann sich lösen'), e('b', 'Gurt: Naht kann reißen'),
  ]));
  assert.deepEqual(l.map((x) => x.id), ['b']);
  assert.equal(fehler.length, 2);
});

// Die Liste selbst prüft scripts/pruefe-kurztitel.js. Als Test hielte ein Tippfehler darin den Datenlauf an,
// denn der Workflow führt die Tests vor dem Abruf aus.
