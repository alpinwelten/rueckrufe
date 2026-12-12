// Prüft, dass Ausfälle auffallen und bekannte Rückrufe nicht verschwinden.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HUBS, parseHub } from '../scripts/lib/fetch-manufacturers.js';
import { parseSafetyGate } from '../scripts/lib/fetch-safetygate.js';
import { uebernehmeFehlende, bewerteQuellen, ueberfaellige } from '../scripts/lib/gesundheit.js';

const hub = (s) => HUBS.find((h) => h.source === s);
const H = 3600e3;
const T0 = Date.parse('2026-12-12T00:00:00Z');
const iso = (h) => new Date(T0 + h * H).toISOString();
const TITEL = { a: 'Newton harness recall', b: 'Astro ventral ring alert' };
const rec = (id, extra = {}) => ({ id, source: 'Petzl', brandKey: 'petzl', title: TITEL[id], date: '2026-01-01', products: [], ...extra });

test('Petzl: heutige Adressform wird erkannt, Menü-Links nicht', () => {
  const b = 'https://www.petzl.com/int/en/professional/safety-alerts';
  const md = `[Skip](${b}#maincontent)
### [RECALL OF NEWTON, NEWTON FAST, AND NEWTON EASYFIT HARNESSES - EUROPEAN VERSIONS](${b}/recall-of-newton-newton-fast-and-newton-easyfit-harnesses---european-versions/-2025--NEWTON_PRO_a7CTx0000000Ch7MAE.html)

March 4, 2025

### [ASTRO and CANYON GUIDE harness safety alert](${b}/astro-and-canyon-guide-harness-safety-alert/2026-ASTRO-CANYON-PRO_PRO_a7CbK0000000cy9UAA.html)`;
  const r = parseHub(hub('Petzl'), md);
  assert.equal(r.records.length, 2);
  assert.match(r.records[0].title, /NEWTON/);
  assert.deepEqual(r.records.map((x) => x.date), ['2025-03-04', '2026-01-01']); // ohne Datumszeile: nur Jahr
});

test('Petzl: frühere Adressform mit Datum bleibt lesbar', () => {
  const r = parseHub(hub('Petzl'), '[Some harness alert](https://www.petzl.com/INT/en/Professional/safety-alerts/2026-2-23/ASTRO-and-CANYON)');
  assert.equal(r.records[0].date, '2026-02-23');
});

test('Fremde Domain mit ähnlichem Namen wird verworfen', () => {
  const r = parseHub(hub('Petzl'), '[Some harness alert](https://www.petzl.com.boese.example/safety-alerts/2026-2-23/ASTRO-and-CANYON)');
  assert.equal(r.records.length, 0);
});

test('Mammut: Pressebereich ohne Rückruf ist gesund, leere Seite nicht', () => {
  const ok = parseHub(hub('Mammut'), '[Neue Schuhe sind jetzt da](https://pr.mammut.com/neue-schuhe-sind-da)');
  assert.equal(ok.records.length, 0);
  assert.ok(ok.found > 0);
  assert.equal(parseHub(hub('Mammut'), 'Just a moment...').found, 0);
});

test('Safety Gate: gelesene Meldungen zählen, auch wenn keine passt', () => {
  const r = parseSafetyGate('| 12/06/2026\nAlert number SR/03719/26 Product Fitness kit Brand X');
  assert.equal(r.records.length, 0);
  assert.equal(r.found, 1);
  assert.equal(parseSafetyGate('Access denied').found, 0);
});

test('Bekannte Rückrufe bleiben stehen, wenn die Quelle sie nicht liefert', () => {
  const alt = [rec('a'), rec('b')];
  const r = uebernehmeFehlende([rec('a')], alt, iso(0));
  assert.deepEqual(r.map((x) => x.id), ['b']);
  assert.equal(r[0].fehltSeit, iso(0));
  // zweiter Lauf: Beginn bleibt erhalten
  assert.equal(uebernehmeFehlende([rec('a')], r, iso(9))[0].fehltSeit, iso(0));
});

test('Wieder gelieferter Rückruf verliert die Markierung, keine Dublette', () => {
  assert.deepEqual(uebernehmeFehlende([rec('b')], [rec('b', { fehltSeit: iso(0) })], iso(9)), []);
});

test('Ausfall: Zeitpunkt des letzten Erfolgs bleibt stehen', () => {
  const alt = [{ key: 'Petzl', label: 'Petzl', ok: true, found: 2, lastOk: iso(0), lastFound: 2 }];
  const [c] = bewerteQuellen([{ key: 'Petzl', label: 'Petzl', found: 0, error: 'HTTP 401' }], alt, iso(12));
  assert.equal(c.ok, false);
  assert.equal(c.error, 'HTTP 401');
  assert.equal(c.lastOk, iso(0));
  assert.equal(c.lastFound, 2);
});

test('Null Treffer ohne Fehler gilt als Ausfall', () => {
  const [c] = bewerteQuellen([{ key: 'Petzl', label: 'Petzl', found: 0 }], [], iso(0));
  assert.equal(c.ok, false);
  assert.match(c.error, /keine/i);
});

test('Deutlicher Einbruch gilt als Ausfall (CPSC 28 statt 55 am 16.10.)', () => {
  const alt = [{ key: 'CPSC', label: 'CPSC', ok: true, found: 137, lastOk: iso(0), lastFound: 137 }];
  const [c] = bewerteQuellen([{ key: 'CPSC', label: 'CPSC', found: 90, minAnteil: 0.9 }], alt, iso(12));
  assert.equal(c.ok, false);
  assert.equal(bewerteQuellen([{ key: 'CPSC', label: 'CPSC', found: 136, minAnteil: 0.9 }], alt, iso(12))[0].ok, true);
});

test('Alarm erst nach 48 Stunden, Einzelausfall bleibt still', () => {
  const c = [{ key: 'Petzl', label: 'Petzl', ok: false, error: 'x', lastOk: iso(0) }];
  assert.equal(ueberfaellige(c, iso(40)).length, 0);
  assert.equal(ueberfaellige(c, iso(49)).length, 1);
});

test('Quelle, die nie gelingt, löst ebenfalls Alarm aus', () => {
  let c = bewerteQuellen([{ key: 'Neu', label: 'Neu', found: 0 }], [], iso(0));
  assert.equal(ueberfaellige(c, iso(1)).length, 0);
  c = bewerteQuellen([{ key: 'Neu', label: 'Neu', found: 0 }], c, iso(50));
  assert.equal(ueberfaellige(c, iso(50)).length, 1);
});
