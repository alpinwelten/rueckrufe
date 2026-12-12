// Anzeige-Logik der App (karten.js): Karten bilden, suchen, Datum.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bildeKarten, formatDatum, passtZurQuelle, passtZurSuche, sortierDatum } from '../karten.js';

const h = { id: 'h', source: 'Petzl', sourceLabel: 'Petzl', title: 'RECALL OF NEWTON HARNESSES', date: '2025-03-04', manufacturerName: 'Petzl', products: [] };
const d = { id: 'd', zuId: 'h', source: 'DAV', sourceLabel: 'DAV', title: 'Gurte Fast und Easyfit', date: '2025-03-13', suchworte: 'rueckruf petzl gurtreihe', products: [] };

test('Zugeordnete Meldungen stehen auf der Zielkarte, nicht als eigene Karte', () => {
  const k = bildeKarten([d, h]);
  assert.deepEqual(k.map((x) => x.id), ['h']);
  assert.deepEqual(k[0].auch.map((x) => x.id), ['d']);
});

test('Fehlt das Ziel oder ist es selbst zugeordnet, bleibt die Meldung eine eigene Karte', () => {
  assert.deepEqual(bildeKarten([d]).map((x) => x.id), ['d']);
  const kette = { ...d, id: 'x', zuId: 'd' };
  assert.deepEqual(bildeKarten([h, d, kette]).map((x) => x.id).sort(), ['h', 'x']);
  const selbst = { ...d, id: 's', zuId: 's' };
  assert.deepEqual(bildeKarten([selbst]).map((x) => x.id), ['s']);
});

test('Suche und Quellenfilter treffen auch zugeordnete Meldungen', () => {
  const [k] = bildeKarten([h, d]);
  for (const s of ['easyfit', 'Petzl Newton', 'gurtreihe newton']) assert.ok(passtZurSuche(k, s), s);
  assert.ok(!passtZurSuche(k, 'grigri'));
  assert.ok(passtZurQuelle(k, 'DAV') && passtZurQuelle(k, 'Petzl') && passtZurQuelle(k, ''));
  assert.ok(!passtZurQuelle(k, 'US CPSC'));
});

test('Suche: Zahlen nur ganz, Umlaute auch als ae, oe, ue', () => {
  const [k] = bildeKarten([{ ...h, title: 'Dragon 6 recall – 24/01/2011', suchworte: 'geraet' }]);
  assert.ok(passtZurSuche(k, 'dragon 6'));
  assert.ok(!passtZurSuche(k, 'dragon 4'));
  assert.ok(passtZurSuche(k, 'Gerät'));
});

test('Karte ohne Datum: sortiert nach der frühesten Meldung', () => {
  const [k] = bildeKarten([{ ...h, date: null }, d, { ...d, id: 'e', date: '2025-03-20' }]);
  assert.equal(sortierDatum(k), '2025-03-13');
  assert.equal(sortierDatum(bildeKarten([{ ...h, date: null }])[0]), null);
});

test('Datum: Tag, nur Monat, nur Jahr, unbekannt', () => {
  assert.equal(formatDatum({ date: '2025-03-04' }), '4. März 2025');
  assert.equal(formatDatum({ date: '2015-02-01', nurMonat: true }), 'Februar 2015');
  assert.equal(formatDatum({ date: '2014-01-01', nurJahr: true }), '2014');
  assert.equal(formatDatum({ date: null }), 'Datum unbekannt');
});

test('Der Service Worker hält alle Skripte der App vor', () => {
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  for (const f of ['app.js', 'karten.js']) assert.ok(sw.includes(`'./${f}'`), f);
});
