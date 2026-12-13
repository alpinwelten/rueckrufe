// Prüft, dass Ausfälle auffallen und bekannte Rückrufe nicht verschwinden.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HUBS, parseHub } from '../scripts/lib/fetch-manufacturers.js';
import { parseSafetyGate, fetchSafetyGate } from '../scripts/lib/fetch-safetygate.js';
import { uebernehmeFehlende, bewerteQuellen, ueberfaellige, fuehreZusammen, gueltigesDatum, quittiere } from '../scripts/lib/gesundheit.js';
import { dedupe, kennung } from '../scripts/lib/taxonomy.js';
import { extractLinks, stripTags, titleFromSlug } from '../scripts/lib/html.js';
import { normalizeCpsc, fetchCpsc } from '../scripts/lib/fetch-cpsc.js';
import { fetchText } from '../scripts/lib/http.js';
import { einzeilig } from '../scripts/lib/log.js';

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
  const ok = parseHub(hub('Mammut'), '### [Neue Schuhe sind jetzt da](https://pr.mammut.com/neue-schuhe-sind-da)\n\n08.10.2026');
  assert.equal(ok.records.length, 0);
  assert.ok(ok.found > 0);
  assert.equal(parseHub(hub('Mammut'), 'Just a moment...').found, 0);
  // Nur Menü und Fußzeile: die Meldungsliste fehlt, das ist ein Ausfall.
  assert.equal(parseHub(hub('Mammut'), '[Datenschutz](https://pr.mammut.com/datenschutz) [Impressum](https://pr.mammut.com/impressum-kontakt)').found, 0);
});

test('Safety Gate: gelesene Meldungen zählen, auch wenn keine passt', () => {
  const r = parseSafetyGate('| 12/06/2026\nAlert number SR/03719/26 Product Fitness kit Brand X');
  assert.equal(r.records.length, 0);
  assert.equal(r.found, 1);
  assert.equal(parseSafetyGate('Access denied').found, 0);
});

// Bewertete Prüfungen eines Laufs (wie aus bewerteQuellen): in Ordnung oder ausgefallen
const inOrdnung = (...keys) => keys.map((key) => ({ key, label: key, ok: true }));
const ausgefallen = (key, failSince, extra = {}) => ({ key, label: key, ok: false, error: 'HTTP 401', failSince, ...extra });

test('Bekannte Rückrufe bleiben stehen, wenn die Quelle sie nicht liefert', () => {
  const alt = [rec('a'), rec('b')];
  const r = uebernehmeFehlende([rec('a')], alt, iso(0), inOrdnung('Petzl'));
  assert.deepEqual(r.map((x) => x.id), ['b']);
  assert.equal(r[0].fehltSeit, iso(0));
  // zweiter Lauf: Beginn bleibt erhalten
  assert.equal(uebernehmeFehlende([rec('a')], r, iso(9), inOrdnung('Petzl'))[0].fehltSeit, iso(0));
});

test('Wieder gelieferter Rückruf verliert die Markierung, keine Dublette', () => {
  assert.deepEqual(uebernehmeFehlende([rec('b')], [rec('b', { fehltSeit: iso(0) })], iso(9), inOrdnung('Petzl')), []);
});

// --- Falscher Hinweis bei Ausfall (13.12.2026): fehltSeit nur, wenn die Quelle im selben Lauf in Ordnung war ---

test('Ausfall der Quelle: ihre Rückrufe bleiben stehen, aber ohne Vermerk', () => {
  const r = uebernehmeFehlende([], [rec('a'), rec('b')], iso(6), [ausgefallen('Petzl', iso(6))]);
  assert.deepEqual(r.map((x) => x.id), ['a', 'b']);
  assert.deepEqual(r.map((x) => 'fehltSeit' in x), [false, false]);
});

test('Einbruch der Menge und verworfene Quelle gelten ebenfalls als Ausfall, kein Vermerk', () => {
  const menge = uebernehmeFehlende([rec('a')], [rec('a'), rec('b')], iso(6), [ausgefallen('Petzl', iso(6), { nurMenge: true })]);
  assert.equal('fehltSeit' in menge[0], false);
  const verworfen = uebernehmeFehlende([], [rec('a')], iso(6), [ausgefallen('Petzl', iso(6), { nurMenge: true, verworfen: true })]);
  assert.equal('fehltSeit' in verworfen[0], false);
});

test('Maßgeblich ist die Prüfung des einzelnen Herstellers, nicht die Sammelquelle', () => {
  const edelrid = rec('e', { source: 'Edelrid', brandKey: 'edelrid', title: 'Rückruf Klettersteigset' });
  const r = uebernehmeFehlende([], [rec('a'), edelrid], iso(6), [ausgefallen('Petzl', iso(6)), ...inOrdnung('Edelrid')]);
  assert.equal('fehltSeit' in r.find((x) => x.id === 'a'), false);
  assert.equal(r.find((x) => x.id === 'e').fehltSeit, iso(6));
});

test('Ohne Prüfung der Quelle im Lauf kein Vermerk (ganze Sammelquelle gescheitert)', () => {
  // build.js meldet dann nur die Gruppe „Hersteller“, keine Prüfung je Hersteller
  const r = uebernehmeFehlende([], [rec('a')], iso(6), [{ key: 'Hersteller', label: 'Hersteller-Seiten', ok: false, error: 'x', failSince: iso(6) }]);
  assert.equal('fehltSeit' in r[0], false);
  assert.equal('fehltSeit' in uebernehmeFehlende([], [rec('a')], iso(6))[0], false);
});

test('Vermerk aus der Zeit vor dem Ausfall bleibt stehen', () => {
  const [r] = uebernehmeFehlende([], [rec('b', { fehltSeit: iso(0) })], iso(12), [ausgefallen('Petzl', iso(6))]);
  assert.equal(r.fehltSeit, iso(0));
});

test('Vermerk, der im Ausfall gesetzt wurde, verschwindet wieder (Petzl am 12.12.)', () => {
  const alt = [rec('a', { fehltSeit: iso(6) }), rec('b', { fehltSeit: iso(12) })];
  const r = uebernehmeFehlende([], alt, iso(18), [ausgefallen('Petzl', iso(6))]);
  assert.deepEqual(r.map((x) => x.id), ['a', 'b']);
  assert.deepEqual(r.map((x) => 'fehltSeit' in x), [false, false]);
});

test('Ablauf über drei Läufe: Ausfall setzt nichts, der Lauf danach vermerkt nur wirklich Fehlendes', () => {
  const roh = (found) => [{ key: 'Petzl', label: 'Petzl', found }];
  // Lauf 1: beide Meldungen da
  let checks = bewerteQuellen(roh(2), [], iso(0));
  let stand = fuehreZusammen([rec('a'), rec('b')], [], iso(0), checks).records;
  // Lauf 2: Petzl liefert nichts
  checks = bewerteQuellen(roh(0), checks, iso(6));
  stand = fuehreZusammen([], stand, iso(6), checks).records;
  assert.deepEqual(stand.map((x) => [x.id, x.fehltSeit]), [['a', undefined], ['b', undefined]]);
  // Lauf 3: Petzl liefert wieder, führt aber nur noch eine Meldung
  checks = bewerteQuellen(roh(1), checks, iso(12));
  assert.equal(checks[0].ok, false); // 1 statt 2: Einbruch, noch kein Vermerk
  checks = quittiere(checks, 'Petzl', iso(12));
  stand = fuehreZusammen([rec('a')], stand, iso(12), checks).records;
  assert.deepEqual(stand.map((x) => [x.id, x.fehltSeit]), [['a', undefined], ['b', iso(12)]]);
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

// --- Befunde aus Review und Sicherheitsprüfung vom 12.12.2026 ---

const sky = (d) => rec(`https://x/Product_recall_BREASEY_${d}.pdf?ts=1`, { source: 'Skylotec', brandKey: 'skylotec', title: 'Produktrückruf BREASEY', date: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}` });

test('Zwei Meldungen derselben Quelle mit gleichem Titel bleiben beide (Skylotec BREASEY)', () => {
  assert.equal(dedupe([sky('20260115'), sky('20260130')]).length, 2);
});

test('Ähnliche Modelle derselben Marke sind nicht derselbe Rückruf (PIEPS)', () => {
  const bd = (id, title) => rec(id, { source: 'BlackDiamond', brandKey: 'blackdiamond', title, date: '2024-01-01' });
  assert.equal(dedupe([bd('1', 'PIEPS Pro IPS'), { ...bd('2', 'PIEPS DSP'), source: 'CPSC' }]).length, 2);
  assert.deepEqual(uebernehmeFehlende([bd('2', 'PIEPS DSP')], [bd('1', 'PIEPS Pro IPS')], iso(0)).map((r) => r.id), ['1']);
});

test('Geänderter Zeitstempel in der Adresse erzeugt keine Dublette', () => {
  const neu = { ...sky('20260115'), id: 'https://x/Product_recall_BREASEY_20260115.pdf?ts=2' };
  assert.deepEqual(uebernehmeFehlende([neu], [sky('20260115')], iso(0)), []);
});

test('Gleicher Rückruf aus zwei Quellen wird zusammengeführt und bleibt erhalten, wenn eine ausfällt', () => {
  const cpsc = () => rec('CPSC:1', { source: 'CPSC', title: 'Vision Climbing Harness', severity: 'high', summary: 'Text' });
  const hubR = () => rec('Petzl:x', { title: 'Vision Climbing Harness', severity: 'medium', summary: '' });
  const beide = fuehreZusammen([cpsc(), hubR()], [], iso(0)).records;
  assert.equal(beide.length, 1);
  // Vorher nur beim Hersteller, jetzt zusammengeführt: keine zweite Karte
  assert.equal(fuehreZusammen([cpsc(), hubR()], [hubR()], iso(0)).records.length, 1);
  // CPSC fällt aus: die vollständige Fassung bleibt stehen
  const r = fuehreZusammen([hubR()], beide, iso(9), [ausgefallen('CPSC', iso(9)), ...inOrdnung('Petzl')]).records.find((x) => x.id === 'CPSC:1');
  assert.equal(r.severity, 'high');
  assert.equal(r.summary, 'Text');
  assert.equal('fehltSeit' in r, false);
});

test('Bekannter CPSC-Rückruf bleibt, wenn die Marke nicht mehr erkannt wird', () => {
  const alt = rec('CPSC:1', { source: 'CPSC', title: 'C.A.M.P. Nimbus Lock Carabiner' });
  const r = fuehreZusammen([{ ...alt, title: 'Notice 1', brandKey: null }], [alt], iso(0));
  assert.deepEqual(r.records.map((x) => x.title), ['C.A.M.P. Nimbus Lock Carabiner']);
});

test('Geänderter Titel bei gleicher Meldung wird gemeldet', () => {
  const r = fuehreZusammen([rec('a', { title: 'Entwarnung' })], [rec('a')], iso(0));
  assert.deepEqual(r.titelGeaendert, [{ id: 'a', alt: TITEL.a, neu: 'Entwarnung' }]);
});

test('Datum: Unsinn und Zukunft werden verworfen', () => {
  assert.equal(gueltigesDatum('2026-02-23', iso(0)), '2026-02-23');
  for (const d of ['2099-12-31', '2026-13-01', '2026-02-31', '2025-function-04', null]) assert.equal(gueltigesDatum(d, iso(0)), null);
  const b = 'https://www.petzl.com/int/en/professional/safety-alerts/some-harness-alert/x.html';
  assert.equal(parseHub(hub('Petzl'), `[Some harness alert](${b})\n\nConstructor 4, 2025`).records[0].date, null);
});

const quelle = (found, extra = {}) => ({ key: 'Q', label: 'Q', found, ...extra });
const lauf = (found, vorher, h = 0) => bewerteQuellen([quelle(found)], vorher, iso(h));

test('Schleichender Rückgang senkt den Maßstab nicht', () => {
  let c = lauf(16, []);
  for (const n of [12, 9]) { c = lauf(n, c); assert.equal(c[0].ok, true); }
  assert.equal(lauf(8, c)[0].ok, false); // genau die Hälfte zählt als Ausfall
  assert.equal(lauf(1, lauf(2, []))[0].ok, false);
});

test('Sprunghafter Anstieg wird verworfen und nicht zum Maßstab', () => {
  const c = lauf(1000, lauf(16, []));
  assert.equal(c[0].ok, false);
  assert.equal(c[0].verworfen, true);
  assert.equal(lauf(16, c)[0].ok, true);
});

test('Gewollte Verkleinerung lässt sich quittieren, ein Abruffehler nicht', () => {
  const c = lauf(3, lauf(16, []), 1);
  assert.equal(lauf(3, quittiere(c, 'Q', iso(2)), 3)[0].ok, true);
  assert.throws(() => quittiere(lauf(0, lauf(16, [])), 'Q', iso(2)));
  assert.throws(() => quittiere(c, 'Tippfehler', iso(2)));
});

test('Petzl: kurzer Produktname in der Adresse wird erkannt', () => {
  const r = parseHub(hub('Petzl'), '[GRIGRI safety alert](https://www.petzl.com/int/en/professional/safety-alerts/grigri/2026-GRIGRI_PRO_xyz.html)');
  assert.equal(r.records.length, 1);
});

test('Hersteller-Links nur über https, Flut wird verworfen', () => {
  const js = '<a href="javascript://www.petzl.com/safety-alerts/gefaelscht/1.html%0aalert(1)">Some harness alert</a>';
  assert.equal(parseHub(hub('Petzl'), js).records.length, 0);
  const flut = Array.from({ length: 201 }, (_, i) => `[Some harness alert](https://www.petzl.com/safety-alerts/fake-${i}/1.html)`).join('\n');
  assert.throws(() => parseHub(hub('Petzl'), flut), /zu viele/);
});

test('CPSC: fremde Adressen werden verworfen, kaputte Felder stören nicht', () => {
  const r = normalizeCpsc({ RecallID: 1, Title: 'Petzl Recalls Harness', RecallDate: '2026-01-01', URL: 'https://phishing.example/', Images: [{ URL: 'https://tracker.example/p.png' }, { URL: 'https://www.cpsc.gov/a.png' }] });
  assert.equal(r.sourceUrl, null);
  assert.deepEqual(r.images, ['https://www.cpsc.gov/a.png']);
  assert.equal(normalizeCpsc({ RecallID: 2, Title: 5, RecallDate: '2026-01-01' }).title, '5');
});

test('CPSC: Antwort, die keine Liste ist, gilt als Fehler', async (t) => {
  process.env.RUECKRUFE_OHNE_PAUSE = '1';
  t.mock.method(globalThis, 'fetch', async (u) => new Response(String(u).includes('RecallTitle=Petzl') ? '{"error":"x"}' : '[{"RecallID":1,"Title":"Petzl Recalls Harness","RecallDate":"2026-01-01"}]'));
  t.mock.method(console, 'warn', () => {});
  const { checks } = await fetchCpsc();
  assert.match(checks[0].error, /1 von/);
});

test('Präparierte Seiten: kein Absturz, keine lange Laufzeit', () => {
  assert.equal(titleFromSlug('/a/%E0%A4%A'), '%E0%A4%A');
  assert.equal(stripTags('a&#99999999999;b'), 'ab');
  const t0 = Date.now();
  extractLinks('<a href="x" '.repeat(20000));
  extractLinks('<a href="x">'.repeat(20000));
  stripTags('<'.repeat(200000));
  parseSafetyGate('Alert number A/11/11 Product' + ' '.repeat(200000));
  assert.ok(Date.now() - t0 < 2000, `${Date.now() - t0} ms`);
  assert.deepEqual(extractLinks('<a class="b" href="/x">Te<b>xt</b></a>'), [{ href: '/x', text: 'Te xt' }]);
});

test('Abruf: Größe begrenzt, Zeitlimit gilt auch für den Inhalt', async (t) => {
  const strom = (n, ms) => new ReadableStream({ async pull(c) { if (n-- <= 0) return c.close(); if (ms) await new Promise((r) => setTimeout(r, ms)); c.enqueue(new Uint8Array(1e6)); } });
  t.mock.method(globalThis, 'fetch', async () => new Response(strom(50, 0)));
  await assert.rejects(fetchText('https://x', { retries: 0 }), /zu groß/);
  t.mock.method(globalThis, 'fetch', async () => new Response(strom(3, 200)));
  await assert.rejects(fetchText('https://x', { retries: 0, timeout: 50 }), /Zeitlimit/);
});

test('Fremder Text im Log bleibt einzeilig', () => {
  assert.equal(einzeilig('a\n::error::b'), 'a ::error::b');
});

// --- Befunde des Codex-Gegenlesers vom 12.12.2026 ---

test('Kennung: nur Zeitstempel fallen weg, unterscheidende Parameter bleiben', () => {
  assert.equal(kennung('https://x/a.pdf?ts=1'), kennung('https://x/a.pdf?ts=2'));
  assert.equal(kennung('https://x/a.pdf?v=1&id=7'), kennung('https://x/a.pdf?v=2&id=7'));
  const b = 'https://www.petzl.com/safety-alerts/notice/detail.html';
  const { records } = parseHub(hub('Petzl'), `[Some harness alert](${b}?id=1)\n[Other harness alert](${b}?id=2)`);
  assert.equal(fuehreZusammen(records, [], iso(0)).records.length, 2);
});

test('Meldungen verschiedener Quellen: anderes Datum, fehlendes Datum oder anderer Name bleibt getrennt', () => {
  const paar = (a, b) => dedupe([rec('CPSC:1', { source: 'CPSC', title: 'Petzl Harness', ...a }), rec('SafetyGate:1', { source: 'SafetyGate', title: 'Petzl Harness', ...b })]).length;
  assert.equal(paar({}, {}), 1);
  assert.equal(paar({ date: '2026-02-01' }, { date: '2026-12-10' }), 2);
  assert.equal(paar({ date: null }, { date: null }), 2);
  assert.equal(paar({}, { title: 'Petzl Sport Harness' }), 2);
});

const cpscMock = (t, antwort) => {
  process.env.RUECKRUFE_OHNE_PAUSE = '1';
  t.mock.method(globalThis, 'fetch', antwort);
  for (const m of ['warn', 'log']) t.mock.method(console, m, () => {});
};

test('CPSC: Datensätze ohne lesbares Datum zählen nicht als gelesen', async (t) => {
  cpscMock(t, async () => new Response('[{"RecallID":1,"Title":"Petzl Recalls Harness"},{"RecallID":2,"Title":"Petzl Recalls Harness","RecallDate":"2026-01-01T00:00:00"}]'));
  assert.equal((await fetchCpsc()).checks[0].found, 1);
});

test('CPSC: nach Ablauf des Zeitbudgets wird nicht weiter abgefragt', async (t) => {
  let n = 0;
  cpscMock(t, async () => { n++; await new Promise((r) => setTimeout(r, 30)); return new Response('[]'); });
  const { checks } = await fetchCpsc({ budget: 50 });
  assert.ok(n < 5, `${n} Abfragen`);
  assert.match(checks[0].error, /Zeitbudget/);
});

test('Safety Gate: dieselbe Seite zweimal zählt nur einmal', async (t) => {
  cpscMock(t, async () => new Response('| 12/06/2026 Alert number SR/01000/26 Product Toy Risks x Alert number SR/01001/26 Product Doll Risks x'));
  assert.equal((await fetchSafetyGate()).checks[0].found, 2);
});

test('Viele Links ohne href blockieren den Lauf nicht', () => {
  const t0 = Date.now();
  extractLinks('<a>'.repeat(300000) + '</a>');
  assert.ok(Date.now() - t0 < 2000, `${Date.now() - t0} ms`);
});

test('DMM: Tagesdatum steht im Titel, sonst ist nur das Jahr bekannt', () => {
  const b = 'https://dmmwales.com/pages';
  const { records: r } = parseHub(hub('DMM'), `[Dragon 6 recall update - 24/01/2011](${b}/dragon-6-recall-update-24-01-2011)\n[Dragon 6 recall update](${b}/dragon-6-recall-2010)`);
  assert.deepEqual(r.map((x) => [x.date, !!x.nurJahr]), [['2011-01-24', false], ['2010-01-01', true]]);
});

test('Übernommene Rückrufe bekommen die aktuelle Herstelleradresse', () => {
  const [r] = uebernehmeFehlende([], [rec('a', { manufacturerUrl: 'https://www.petzl.com/alt-404' })], iso(0));
  assert.match(r.manufacturerUrl, /safety-alerts/);
  assert.equal(uebernehmeFehlende([], [rec('b', { brandKey: null })], iso(0)).length, 1);
});
