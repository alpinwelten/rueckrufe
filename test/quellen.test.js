// Prüft, dass Ausfälle auffallen und bekannte Rückrufe nicht verschwinden.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HUBS, parseHub } from '../scripts/lib/fetch-manufacturers.js';
import { uebernehmeFehlende, bewerteQuellen, ueberfaellige, fuehreZusammen, gueltigesDatum, quittiere } from '../scripts/lib/gesundheit.js';
import { BRANDS, dedupe, kennung, classifySeverity } from '../scripts/lib/taxonomy.js';
import { ordneZu } from '../scripts/lib/zuordnung.js';
import { extractLinks, stripTags, titleFromSlug } from '../scripts/lib/html.js';
import { normalizeCpsc, fetchCpsc } from '../scripts/lib/fetch-cpsc.js';
import { fetchText } from '../scripts/lib/http.js';
import { einzeilig } from '../scripts/lib/log.js';
import { abdeckung } from '../scripts/lib/abdeckung.js';
import { bildeKarten } from '../karten.js';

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

test('Petzl: direkt abgerufene Seite liefert Titel und Datum aus der Kachel', () => {
  // Aufbau vom 25.12.2026: Bildlink ohne Text, dann zweimal der Titel, darunter das Datum
  const kachel = (pfad, titel, datum) => `<div class="safety-tile">
    <a href="${pfad}" role="presentation" tabindex="-1" aria-hidden="true" ><img alt="${titel}" /></a>
    <h3 class="pdp-link "><a class="link" href="${pfad}" >
        ${titel}
    </a></h3>
    <p class="pdp-link "><a class="link" href="${pfad}">
        ${titel}
    </a></p>
    ${datum && `<p class="text-body2-font gray33 mb-0">${datum}</p>`}
  </div>`;
  const b = '/int/en/professional/safety-alerts';
  const html = kachel(`${b}/astro-alert/2026-ASTRO_PRO_a7CbK0000000cy9UAA.html`, 'ASTRO harness safety alert', '')
    + kachel(`${b}/recall-of-newton/-2025--NEWTON_PRO_a7CTx0000000Ch7MAE.html`, 'RECALL OF NEWTON HARNESSES', 'March 4, 2025');
  assert.equal(hub('Petzl').via, 'direct');
  const { records, found } = parseHub(hub('Petzl'), html);
  assert.equal(found, 2);
  assert.deepEqual(records.map((x) => x.title), ['ASTRO harness safety alert', 'RECALL OF NEWTON HARNESSES']);
  // Ohne Datumszeile nur das Jahr, nie das Datum der nächsten Kachel
  assert.deepEqual(records.map((x) => [x.date, !!x.nurJahr]), [['2026-01-01', true], ['2025-03-04', false]]);
  assert.equal(records[1].id, `Petzl:https://www.petzl.com${b}/recall-of-newton/-2025--NEWTON_PRO_a7CTx0000000Ch7MAE.html`);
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
  assert.equal(einzeilig('a\n::error::b'), 'a :error:b');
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
  const paar = (a, b) => dedupe([rec('CPSC:1', { source: 'CPSC', title: 'Petzl Harness', ...a }), rec('Petzl:1', { source: 'Petzl', title: 'Petzl Harness', ...b })]).length;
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

// --- Hersteller direkt: CAMP, Grivel, MSA Safety, Blue Ice, PIEPS (13.12.2026) ---

test('CAMP: Sicherheitsmeldungen aus dem News-Streifen mit Datum, Firmennachrichten nicht', () => {
  const b = 'https://www.camp.it/d/ot/en/corporate/content';
  const md = `## News

[](${b}/3168 "SAFETY NOTICE: REPLACEMENT OF SCREWS ON X-DREAM ICE AXES")

### [SAFETY NOTICE: REPLACEMENT OF SCREWS ON X-DREAM ICE AXES](${b}/3168 "SAFETY NOTICE: REPLACEMENT OF SCREWS ON X-DREAM ICE AXES")

Safety notices

C.A.M.P. has received reports concerning the loosening of the screw, manufactured after October 2024.

21 Sep 2026

[VIEW](${b}/3168 "SAFETY NOTICE: REPLACEMENT OF SCREWS ON X-DREAM ICE AXES")

### [PRODUCT RECALL - WIZARD PRO (ref. 3500) DESCENDERS](${b}/3098 "PRODUCT RECALL - WIZARD PRO (ref. 3500) DESCENDERS")

Safety notices

14 May 2026

### [C.A.M.P. PUBLISHES ITS FIRST SUSTAINABILITY REPORT](${b}/3214 "C.A.M.P. PUBLISHES ITS FIRST SUSTAINABILITY REPORT")

Latest news

2 Dec 2026

### [CORPORATE](https://www.camp.it/d/ot/en/corporate "corporate")`;
  const r = parseHub(hub('Camp'), md);
  assert.deepEqual(r.records.map((x) => [x.sourceUrl, x.date]), [[`${b}/3168`, '2026-09-21'], [`${b}/3098`, '2026-05-14']]);
  assert.match(r.records[0].title, /^SAFETY NOTICE: REPLACEMENT OF SCREWS/);
  assert.equal(r.records[0].brandKey, 'camp');
  assert.equal(r.found, 3); // gezählt werden alle Beiträge des Streifens, auch die Firmennachricht
  assert.equal(parseHub(hub('Camp'), 'Just a moment...').found, 0);
  // Nur Firmennachrichten: gesund, aber kein Rückruf.
  const ohne = parseHub(hub('Camp'), `### [NEW HELMET](${b}/3300 "NEW HELMET")\n\nLatest news\n\n1 Dec 2026`);
  assert.equal(ohne.records.length, 0);
  assert.equal(ohne.found, 1);
});

test('CAMP: Streifen zeigt nur die neuesten Beiträge, Herausgefallenes bekommt keinen Vermerk', () => {
  assert.equal(hub('Camp').rollend, true);
  const [c] = bewerteQuellen([{ key: 'Camp', label: 'CAMP', found: 3, rollend: true }], [], iso(0));
  assert.equal(c.ok, true);
  assert.equal(c.rollend, true);
  const alt = rec('camp-alt', { source: 'Camp', brandKey: 'camp' });
  const [r] = uebernehmeFehlende([], [alt], iso(6), [c]);
  assert.equal(r.id, 'camp-alt');
  assert.equal('fehltSeit' in r, false);
  // Ohne das Kennzeichen bleibt es beim Vermerk.
  const [p] = uebernehmeFehlende([], [rec('a')], iso(6), inOrdnung('Petzl'));
  assert.equal(p.fehltSeit, iso(6));
});

test('Grivel: nur Links mit Datum im Text, Produkt aus der Überschrift, fremde Shop-Dateien nicht', () => {
  const cdn = 'https://cdn.shopify.com/s/files/1/0030/4044/4451/files';
  const html = `<h2>Customer care</h2><a href="https://grivel.com/pages/warranty">Warranty</a>
<section><h2 class="x">BI-FOLD BAR 16 / 19 / 22 crampon bar</h2></section>
<div class="rich-text"><p>Please find all official communications:&nbsp;</p>
<p><a href="${cdn}/20260929_R-01-Safety_Notice_Stop_Use_BiFoldBar_EN.pdf?v=1790769838" target="_blank"><strong>29 September 2026, PRELIMINARY SAFETY NOTICE Bi-FOLD BARS (SEE OFFICIAL COMMUNICATION)</strong></a><br/>Initial notification.</p>
<p><a href="${cdn}/Manual_BiFold.pdf?v=1">Instruction manual</a></p>
<p><a href="https://cdn.shopify.com/s/files/1/9999/9999/9999/files/Fremd.pdf"><strong>30 September 2026, FREMDER SHOP</strong></a></p></div>
<section><h2>RAMBO4 CRAMP-O-MATIC EVO&nbsp;</h2></section>
<p><a href="https://grivel.com/blogs/communication/corrective-action-rambo-4-cramp-o-matic-evo" target="_blank"><strong>16 January 2026, CORRECTIVE ACTION NOTICE (SEE OFFICIAL COMMUNICATION)</strong></a></p>`;
  const r = parseHub(hub('Grivel'), html);
  assert.deepEqual(r.records.map((x) => x.date), ['2026-09-29', '2026-01-16']);
  assert.equal(r.records[0].title, 'BI-FOLD BAR 16 / 19 / 22 crampon bar: PRELIMINARY SAFETY NOTICE Bi-FOLD BARS');
  assert.equal(r.records[1].title, 'RAMBO4 CRAMP-O-MATIC EVO: CORRECTIVE ACTION NOTICE');
  assert.equal(r.records[1].sourceUrl, 'https://grivel.com/blogs/communication/corrective-action-rambo-4-cramp-o-matic-evo');
  assert.equal(r.found, 2);
  assert.equal(parseHub(hub('Grivel'), '<h2>Safety alerts</h2><p>No alerts.</p>').found, 0);
});

test('MSA Safety: nur Absturzsicherung wird übernommen, gezählt wird die ganze Liste', () => {
  const a = 'https://assetlibrary.msasafety.com';
  const html = `<h3>Product Safety Notices</h3><ul>
<li><a target="_blank" href="${a}/asset/6aa1605d-f5c3-4b14-9cd5-8c36ec69a715/Inspection-Advisory-MSA-V-SHOCK.pdf">Inspection Advisory - MSA V-SHOCK&reg; and V-SHOCK&reg; EDGE Single and Twin Leg PFLs</a> - Nov., 2026</li>
<li><a target="_blank" href="${a}/m/d9a6aa7eb7448071/original/Service-Advisory-MSA-motionSCOUT-PASS-Device-Feb-2026.pdf">Service Advisory - MSA motionSCOUT PASS Device</a> - Feb., 2026</li>
<li><a target="_blank" href="${a}/m/2957f4ac222ddfce/original/User-Safety-Notice-Latchways-Standard-Self-Retracting-Lifeline-Jan-4-2021.pdf">User Safety Notice - Latchways Standard Self-Retracting Lifeline</a> - Jan. 4, 2021</li>
<li><a target="_blank" href="${a}/m/377886c5366decc3/original/Recall-Notice-V-Gard-Arc-Flash-Visors-Sept-21-2015.pdf">Recall Notice - V-Gard&reg; Arc Flash Visors</a> - Sept. 21, 2015</li>
<li><a target="_blank" href="${a}/m/1f8854e250d660f1/original/User-Safety-Notice-30-ft-Workman-Self-Retracting-Lanyard-Oct-28-2015.pdf">User Safety Notice - 30 ft. / 9 m. Workman&reg; Self-Retracting Lanyard</a> - Oct. 28, 2015</li>
</ul><a href="https://de.msasafety.com/fall-protection/harnesses">Harnesses</a>`;
  const r = parseHub(hub('MSA'), html);
  assert.deepEqual(r.records.map((x) => [x.date, !!x.nurMonat]), [['2026-11-01', true], ['2021-01-04', false], ['2015-10-28', false]]);
  assert.match(r.records[0].title, /^Inspection Advisory - MSA V-SHOCK/);
  assert.equal(r.records[0].category, 'PSAgA');
  assert.equal(r.records[0].brandKey, 'msa');
  assert.equal(r.found, 5);
});

test('Blue Ice: ein Eintrag je PDF, Titel von der Karte, kein geratenes Datum', () => {
  const cdn = 'https://cdn.shopify.com/s/files/1/0564/7381/3103/files';
  const karte = (datei, titel, text) => `<div><img src="//www.blueice.com/cdn/shop/files/x.png?v=1736517509"></div><a href="${cdn}/${datei}" class="full-unstyled-link" >&nbsp;</a ></use-animate><div class="multicolumn-card__info"> <p class="multicolumn-card__title h3"> ${titel} </p> <div class="rte"><p>${text}</p></div><a class="button button--tertiary" href="${cdn}/${datei}">Download</a></div>`;
  const html = karte('BLUE_ICE_AERO_Recall_CONSO_EN.pdf?v=1736506835', 'AERO ice screws', 'AERO ice screws, sold in Europe and purchased since 1 October 2024, are being recalled.')
    + karte('harfang-alpine-100349-recall-dtc-eng-2.pdf?v=1710495841', 'Harfang alpine crampons', 'Pairs bought from December 2022.')
    + '<a href="https://cdn.shopify.com/s/files/1/0000/0000/0000/files/fremd-recall.pdf">Fremder Shop</a>';
  const r = parseHub(hub('BlueIce'), html);
  assert.deepEqual(r.records.map((x) => [x.title, x.date, !!x.nurJahr]), [['AERO ice screws', null, false], ['Harfang alpine crampons', null, false]]);
  assert.equal(r.records[0].sourceUrl, `${cdn}/BLUE_ICE_AERO_Recall_CONSO_EN.pdf?v=1736506835`);
  assert.equal(r.found, 2);
});

test('PIEPS: Einträge unter den Jahresüberschriften, Menü und Fußzeile nicht', () => {
  const html = `<header><a href="https://www.pieps.com/produkte/">Produkte</a></header><main><h1 class="">PRODUKTRÜCKRUFE</h1>
<h2><img src="banner.png" /></h2> <h2>2024</h2> <p><a href="https://www.pieps.com/2024-pieps-pro-ips-recall/">PIEPS PRO IPS &#8211; Freiwilliger Produktrückruf</a></p>
<h2>2022</h2> <p><a href="https://www.pieps.com/safety-check-mode-failure/?lang=de">PIEPS PRO BT | PIEPS POWDER BT | PIEPS MICRO &#8211; Aufruf zur Produktüberprüfung</a></p>
<p>&nbsp;</p></div></main><footer><a href="https://www.pieps.com/impressum/">Impressum</a></footer>`;
  const r = parseHub(hub('Pieps'), html);
  assert.deepEqual(r.records.map((x) => [x.title, x.date, x.nurJahr]), [
    ['PIEPS PRO IPS – Freiwilliger Produktrückruf', '2024-01-01', true],
    ['PIEPS PRO BT | PIEPS POWDER BT | PIEPS MICRO – Aufruf zur Produktüberprüfung', '2022-01-01', true],
  ]);
  assert.equal(r.records[1].sourceUrl, 'https://www.pieps.com/safety-check-mode-failure/?lang=de');
  assert.equal(r.found, 2);
  assert.equal(parseHub(hub('Pieps'), '<main><h1>PRODUKTRÜCKRUFE</h1></main><footer><a href="https://www.pieps.com/impressum/">Impressum</a></footer>').found, 0);
});

test('Neue Hersteller: fremde Hosts, http und Flut werden verworfen', () => {
  assert.equal(parseHub(hub('Pieps'), '<h2>2026</h2><p><a href="https://www.pieps.com.boese.example/recall/">PIEPS Rückruf</a></p>').records.length, 0);
  assert.equal(parseHub(hub('Pieps'), '<h2>2026</h2><p><a href="http://www.pieps.com/recall/">PIEPS Rückruf</a></p>').records.length, 0);
  assert.equal(parseHub(hub('MSA'), '<li><a href="https://assetlibrary.msasafety.com.boese.example/m/1f8854e250d660f1/original/Harness.pdf">Harness Notice</a> - Jan. 4, 2021</li>').records.length, 0);
  const flut = Array.from({ length: 250 }, (_, i) => `<li><a href="https://assetlibrary.msasafety.com/m/${String(i).padStart(8, '0')}/original/Harness-${i}.pdf">Harness Notice ${i}</a> - Jan. 4, 2021</li>`).join('');
  assert.throws(() => parseHub(hub('MSA'), flut), /zu viele/);
  const t0 = Date.now();
  for (const s of ['Camp', 'Grivel', 'MSA', 'BlueIce', 'Pieps']) {
    parseHub(hub(s), '<h2>'.repeat(100000));
    parseHub(hub(s), '### ['.repeat(100000));
    parseHub(hub(s), '<a href="https://www.pieps.com/x">'.repeat(20000));
  }
  assert.ok(Date.now() - t0 < 3000, `${Date.now() - t0} ms`);
});

test('Neue Hersteller: jede Abrufstelle hat ihren eigenen Schlüssel, die Marke gilt als direkt abgerufen', () => {
  const neu = ['Camp', 'Grivel', 'MSA', 'BlueIce', 'Pieps'];
  for (const s of neu) {
    const { records } = parseHub(hub(s), '');
    assert.deepEqual(records, []);
    assert.equal(hub(s).via, s === 'Camp' ? 'proxy' : 'direct');
  }
  assert.equal(new Set(HUBS.map((h) => h.source)).size, HUBS.length);
  const a = abdeckung([]);
  for (const name of ['CAMP', 'Grivel', 'MSA Safety', 'Blue Ice', 'PIEPS']) assert.ok(a.direkt.includes(name), name);
  assert.ok(!a.direkt.includes('Ocún')); // im Lauf auf GitHub leer, kommt über Sammelquellen
});

// --- Befunde aus dem Probelauf vom 13.12.2026 ---

test('Schweregrad: „stop use“ nur als ganze Wörter, „stop users“ ist kein Nutzungsverbot', () => {
  assert.equal(classifySeverity('Safety Notice – Stop Use - MSA Gravity Welder Harness'), 'high');
  assert.equal(classifySeverity('STOP-USE NOTICE'), 'high');
  assert.equal(classifySeverity('Black Diamond Recalls Whippet Ski Poles', 'The pick can break and fail to slow or stop users from sliding downhill.'), 'medium');
});

test('Grivel: Nutzungsverbot steht nur im Dateinamen der Meldung und gilt trotzdem als akut', () => {
  const cdn = 'https://cdn.shopify.com/s/files/1/0030/4044/4451/files';
  const html = `<h2>BI-FOLD BAR 16 / 19 / 22 crampon bar</h2>
<p><a href="${cdn}/20260929_R-01-Safety_Notice_Stop_Use_BiFoldBar_EN.pdf?v=1790769838"><strong>29 September 2026, PRELIMINARY SAFETY NOTICE Bi-FOLD BARS (SEE OFFICIAL COMMUNICATION)</strong></a></p>
<p><a href="${cdn}/R-05-Recall_CorrectiveAction_BiFoldBar_End_Users_EN.pdf?v=1791362778"><strong>6 October 2026, CORRECTIVE ACTION NOTICE (SEE OFFICIAL COMMUNICATION)</strong></a></p>`;
  assert.deepEqual(parseHub(hub('Grivel'), html).records.map((x) => x.severity), ['high', 'medium']);
});

const meldung = (source, title, date, brandKey, sourceUrl) => ({ id: `${source}:${title}`, source, sourceLabel: source, title, date, brandKey, products: [], sourceUrl });
const karteVon = (records, titel) => ordneZu(records).find((r) => r.title === titel).zuId;

test('Zuordnung Ocún Torq 2: DAV und produktwarnung.eu stehen beide auf der Karte des Herstellers', () => {
  const h = meldung('Ocun', 'VF Torq 2 BATCH NR. 800940', '2019-03-28', 'ocun', 'https://www.ocun.com/data/files/1/16xf2jxo.pdf');
  const d = meldung('DAV', 'Klettersteigset Torq 2 von Ocun – Rückruf', '2019-03-12', 'ocun', 'https://www.alpenverein.de/artikel/rueckruf-klettersteigset-torq-2-von-ocun_4285e099-8063-4b5e-afad-12daa1f5e7d4');
  const p = meldung('Produktwarnung', 'Rückruf: RP Climbing ruft Ocun VIA FERRATA TORQ 2 Klettersteig-Set zurück', '2019-03-13', 'ocun', 'https://www.produktwarnung.eu/2019/03/13/rueckruf-rp-climbing-ruft-ocun-via-ferrata-torq-2-klettersteig-set-zurueck/13101');
  assert.equal(karteVon([h, d, p], d.title), h.id);
  assert.equal(karteVon([h, d, p], p.title), h.id);
});

test('Zuordnung Blue Ice Aero: die DAV-Meldung steht auf der Herstellerkarte ohne Datum', () => {
  const h = meldung('BlueIce', 'AERO ice screws', null, 'blueice', 'https://cdn.shopify.com/s/files/1/0564/7381/3103/files/BLUE_ICE_AERO_Recall_CONSO_EN.pdf?v=1736506835');
  const andere = meldung('BlueIce', 'Harfang alpine crampons', null, 'blueice', 'https://cdn.shopify.com/s/files/1/0564/7381/3103/files/harfang-alpine-100349-recall-dtc-eng-2.pdf?v=1710495841');
  const d = meldung('DAV', 'Rückruf von Blue Ice Eisschrauben – Mängel bei Stahleisschraube Aero', '2025-01-16', 'blueice', 'https://www.alpenverein.de/artikel/rueckruf-von-blue-ice-eisschrauben_14fb5bb0-80a8-4aa1-b445-c3337441b962');
  assert.equal(karteVon([h, andere, d], d.title), h.id);
});

// --- Befunde der Abnahme vom 13.12.2026 (Codex, Code-Review) ---

const MSA_M = 'https://assetlibrary.msasafety.com/m/1f8854e250d660f1/original';
const msaZeile = (datei, text, dahinter = ' - Jan. 4, 2021') => `<li><a target="_blank" href="${MSA_M}/${datei}.pdf">${text}</a>${dahinter}</li>`;

test('Jahr in der Zukunft bricht den Lauf nicht ab: ohne Datum auch kein nurJahr und nurMonat', () => {
  const { records } = parseHub(hub('Pieps'), '<h2>2099</h2><a href="https://www.pieps.com/recall/">PIEPS PRO IPS – Freiwilliger Produktrückruf</a>');
  const dav = { ...rec('DAV:ips'), source: 'DAV', brandKey: 'pieps', title: 'Rückruf: LVS-Gerät PIEPS PRO IPS', date: '2024-11-22', sourceUrl: 'https://www.alpenverein.de/artikel/pieps-pro-ips' };
  const { records: r } = fuehreZusammen([...records, dav], [], iso(0));
  const h = r.find((x) => x.source === 'Pieps');
  assert.equal(h.date, null);
  assert.equal('nurJahr' in h, false);
  assert.doesNotThrow(() => ordneZu(r));
  // Auch ein schon gespeicherter Datensatz in diesem Zustand darf nicht abbrechen.
  assert.doesNotThrow(() => ordneZu([{ ...h, nurJahr: true }, dav]));
});

test('CAMP: jede Überschrift beendet den Beitrag davor, Anführungszeichen und Klammern im Titel stören nicht', () => {
  const b = 'https://www.camp.it/d/ot/en/corporate/content';
  const fremd = parseHub(hub('Camp'), `### [Company news](${b}/123)\nLatest news\n\n### [Recall](${b}/456?x=1)\nSafety notices\n\n21 Sep 2026\n`);
  assert.deepEqual(fremd.records, []);
  const titel = parseHub(hub('Camp'), `### [SAFETY NOTICE: "WIZARD"](${b}/1 "SAFETY NOTICE: "WIZARD"")\n\n21 Sep 2026\n\n### [RECALL \\[ref. 3500\\]](${b}/2 "x")\n\n14 May 2026\n`);
  assert.deepEqual(titel.records.map((x) => [x.title, x.date]), [['SAFETY NOTICE: "WIZARD"', '2026-09-21'], ['RECALL [ref. 3500]', '2026-05-14']]);
});

test('Blue Ice: nie der Titel der Nachbarkarte', () => {
  const cdn = 'https://cdn.shopify.com/s/files/1/0564/7381/3103/files';
  const link = (d) => `<a href="${cdn}/${d}.pdf">Download</a>`;
  const titel = (t) => `<p class="multicolumn-card__title h3">${t}</p>`;
  const lies = (html) => parseHub(hub('BlueIce'), html).records.map((x) => x.title);
  assert.deepEqual(lies(link('aero') + titel('<strong>AERO ice screws</strong>') + link('harfang') + titel('Harfang alpine crampons')), ['AERO ice screws', 'Harfang alpine crampons']);
  // Titel vor dem Link
  assert.deepEqual(lies(titel('AERO ice screws') + link('aero') + titel('Harfang alpine crampons') + link('harfang')), ['AERO ice screws', 'Harfang alpine crampons']);
  // Karte ohne Titel: Dateiname statt Nachbar
  const ohne = lies(link('aero-ice-screws-recall') + link('harfang') + titel('Harfang alpine crampons'));
  assert.match(ohne[0], /aero/i);
  assert.equal(ohne[1], 'Harfang alpine crampons');
});

test('MSA Safety: Umbau der Liste fällt auf, statt als gesund zu gelten', () => {
  // Nur noch „Download“ als Linktext, auch derselbe Link mehrfach
  assert.equal(parseHub(hub('MSA'), msaZeile('Harness', 'Download').repeat(54)).found, 0);
  // Titel da, aber keiner mehr zur Absturzsicherung
  const gas = Array.from({ length: 30 }, (_, i) => msaZeile(`Gas-${i}`, `Safety Notice - Gas Detector ${i}`)).join('');
  assert.throws(() => parseHub(hub('MSA'), gas), /Absturzsicherung/);
  // Datum nicht mehr lesbar: sonst verlöre der Bestand seine Daten
  const ohneDatum = Array.from({ length: 10 }, (_, i) => msaZeile(`Harness-${i}`, `Safety Notice - Harness ${i}`, '')).join('');
  assert.throws(() => parseHub(hub('MSA'), ohneDatum), /ohne Datum/);
  // Datum in eigenem Tag oder mit geschütztem Leerzeichen bleibt lesbar
  const r = parseHub(hub('MSA'), msaZeile('a-Harness', 'Safety Notice - Harness A', ' <span class="d">Oct. 28, 2015</span>') + msaZeile('b-Harness', 'Safety Notice - Harness B', ' - Jan.&nbsp;4, 2021'));
  assert.deepEqual(r.records.map((x) => x.date), ['2015-10-28', '2021-01-04']);
});

test('MSA Safety: Themenfilter trifft Absturzsicherung, nicht Atemschutz; Kategorie immer PSAgA', () => {
  const ja = ['Fall Protection Anchor Device', 'Stop Use - Fall Protection Energy Absorber', 'Personal Fall Limiter', 'Self-Retracting Device', 'PointGuard Carabiners', 'V-EDGE Carabiner', 'Rescuer Descender'];
  const nein = ['User Inspection Advisory - UEBSS Fitting', 'User Safety Notice - M1 SCBA Hose Crimp'];
  const r = parseHub(hub('MSA'), [...ja, ...nein].map((t, i) => msaZeile(`Datei-${i}`, t)).join(''));
  assert.deepEqual(r.records.map((x) => x.title), ja);
  assert.ok(r.records.every((x) => x.category === 'PSAgA'));
  assert.equal(r.found, 9);
});

test('Nutzungsverbot im Dateinamen zählt auch mit kodierten Leerzeichen, kaputte Kodierung stört nicht', () => {
  const r = parseHub(hub('MSA'), msaZeile('MSA%20Harness%20Stop%20Use', 'User Safety Notice - Gravity Harness') + msaZeile('Harness%E0%A4%A', 'User Safety Notice - Workman Harness'));
  assert.deepEqual(r.records.map((x) => x.severity), ['high', 'info']);
});

test('Titel: benannte Zeichen wie &reg; und &trade; werden aufgelöst', () => {
  const r = parseHub(hub('MSA'), msaZeile('Workman', 'User Safety Notice - Workman&reg; V-EDGE&trade; Lanyard'));
  assert.equal(r.records[0].title, 'User Safety Notice - Workman® V-EDGE™ Lanyard');
});

test('PIEPS: nur Meldungen im Hauptteil, keine allgemeinen Links', () => {
  const html = `<main><h2>2024</h2><a href="/2024-pieps-pro-ips-recall/">PIEPS PRO IPS – Freiwilliger Produktrückruf</a>
<a href="/kontakt/">Mehr Informationen</a></main><footer><h2>2026</h2><a href="/privacy/">PIEPS Datenschutzerklärung</a></footer>`;
  assert.deepEqual(parseHub(hub('Pieps'), html).records.map((x) => x.sourceUrl), ['https://www.pieps.com/2024-pieps-pro-ips-recall/']);
  assert.equal(parseHub(hub('Pieps'), '<main><h2>2024</h2></main><footer><h2>2026</h2><a href="/privacy/">PIEPS Datenschutzerklärung</a></footer>').found, 0);
});

test('Grivel: auch unlesbar lange Überschriften beenden den Abschnitt, übliche Datumsformen gelten', () => {
  const n = (text, adresse = '/blogs/communication/rambo4') => `<a href="${adresse}">${text}</a>`;
  const lies = (html) => parseHub(hub('Grivel'), html).records;
  const zwei = (kopf) => lies(`<h2>Bar</h2>${n('29 September 2026, SAFETY NOTICE', '/blogs/communication/notice')}${kopf}${n('16 January 2026, CORRECTIVE ACTION')}`)[1].title;
  assert.equal(zwei(`<h2 class="${'a'.repeat(310)}">Rambo4</h2>`), 'Rambo4: CORRECTIVE ACTION');
  assert.equal(zwei(`<h2><span style="${'a'.repeat(700)}">Rambo4</span></h2>`), 'Rambo4: CORRECTIVE ACTION');
  assert.equal(zwei(`<h2 class="${'a'.repeat(2500)}">Rambo4</h2>`), 'CORRECTIVE ACTION');
  assert.equal(zwei(`<h2>${'<b></b>'.repeat(1000)}Rambo4</h2>`), 'CORRECTIVE ACTION');
  for (const t of ['September 29, 2026, NOTICE', '29 Sept. 2026, NOTICE', '29 September 2026: NOTICE', '29 September 2026 – NOTICE']) {
    assert.deepEqual(lies(n(t)).map((x) => [x.date, x.title]), [['2026-09-29', 'NOTICE']], t);
  }
  for (const a of ['https://www.grivel.com/blogs/communication/rambo4', 'https://grivel.com/en/blogs/communication/rambo4']) assert.equal(lies(n('29 September 2026, NOTICE', a)).length, 1, a);
});

test('Rollend: Kennzeichen bleibt beim Quittieren, alter Vermerk fällt weg', () => {
  const [c] = quittiere([{ key: 'Camp', label: 'CAMP', ok: false, found: 2, nurMenge: true, rollend: true }], 'Camp', iso(0));
  assert.equal(c.rollend, true);
  const [r] = uebernehmeFehlende([], [rec('camp-alt', { source: 'Camp', brandKey: 'camp', fehltSeit: iso(0) })], iso(6), [c]);
  assert.equal('fehltSeit' in r, false);
});

test('CAMP hat keine Rückrufliste: die App verlinkt die Startseite als Startseite', () => {
  const camp = BRANDS.find((b) => b.key === 'camp');
  assert.equal(camp.recall, camp.home);
});

// --- Befunde der Abnahme vom 13.12.2026 (Prüfung als Angreifer) ---

test('Verworfene Einträge stehen im Ergebnis, damit der Lauf sie ins Log schreiben kann', () => {
  const msa = parseHub(hub('MSA'), msaZeile('Datei-a', 'Safety Notice - Harness A') + msaZeile('Datei-b', 'Safety Notice - Gas Detector B'));
  assert.deepEqual(msa.verworfen, ['Safety Notice - Gas Detector B']);
  const grivel = parseHub(hub('Grivel'), '<a href="https://grivel.com/andere/seite">29 September 2026, NOTICE</a>');
  assert.equal(grivel.verworfen.length, 1);
  const camp = parseHub(hub('Camp'), '### [NEW HELMET](https://www.camp.it/d/ot/en/corporate/content/1 "x")\n\nLatest news\n');
  assert.deepEqual(camp.verworfen, ['NEW HELMET']);
});

test('MSA Safety: derselbe Link zählt einmal', () => {
  assert.equal(parseHub(hub('MSA'), msaZeile('Datei-a', 'Safety Notice - Harness A').repeat(5)).found, 1);
});

test('Überschrift-Varianten verlieren keine Meldung', () => {
  assert.equal(parseHub(hub('Pieps'), '<main><h2>2026:</h2><a href="/recall/">PIEPS Rückruf Test</a></main>').records[0].date, '2026-01-01');
  const g = parseHub(hub('Grivel'), '<h2>BI-FOLD BAR</h2><h3>RAMBO4</h3><a href="/blogs/communication/rambo4">May 1, 2026, RECALL</a>').records[0];
  assert.deepEqual([g.title, g.date], ['RAMBO4: RECALL', '2026-05-01']);
});

test('Anker machen aus einer Seite keine zwei Rückrufe, </a > schließt einen Link', () => {
  const r = parseHub(hub('Pieps'), '<main><h2>2026</h2><a href="/recall/">PIEPS Rückruf Test</a><a href="/recall/#n1">PIEPS Rückruf Test 1</a><a href="/recall/#n2">PIEPS Rückruf Test 2</a></main>');
  assert.deepEqual(r.records.map((x) => x.sourceUrl), ['https://www.pieps.com/recall/']);
  assert.deepEqual(extractLinks('<a href="/a">A</a ><a href="/b">B</a>').map((l) => l.text), ['A', 'B']);
});

test('Überschriften: Flut offener Tags hält den Lauf nicht auf', () => {
  const t0 = Date.now();
  for (const s of ['Grivel', 'Pieps']) {
    for (const x of ['<h2>', '<h2 ', '<h2></h2>', '<h2>2026</h2>', `<h2 ${'a'.repeat(2100)}`]) {
      try { parseHub(hub(s), x.repeat(Math.floor(2e6 / x.length))); } catch { /* zu viele Einträge */ }
    }
  }
  assert.ok(Date.now() - t0 < 5000, `${Date.now() - t0} ms`);
});

test('Log: fremder Text kann auch mitten in der Zeile kein Kommando auslösen', () => {
  const t = einzeilig('x ##[error]a ::add-mask::b\n::error::c');
  assert.doesNotMatch(t, /##\[|::|\n/);
  assert.match(einzeilig('Fehler: 503 bei https://www.grivel.com/a'), /^Fehler: 503 bei https:\/\/www\.grivel\.com\/a$/);
});

// Befunde des Angriffstests vom 13.12.2026
test('Grivel und Blue Ice: PDF mit Leerzeichen im Dateinamen gehen nicht verloren', () => {
  const grivel = 'https://cdn.shopify.com/s/files/1/0030/4044/4451/files/';
  for (const name of ['Stop%20Use_Harness.pdf?v=1', 'Stop Use_Harness.pdf?v=1']) {
    const r = parseHub(hub('Grivel'), `<h2>HARNESS</h2><a href="${grivel}${name}">29 September 2026, SAFETY NOTICE</a>`);
    assert.equal(r.records.length, 1, name);
    assert.equal(r.records[0].sourceUrl, `${grivel}Stop%20Use_Harness.pdf?v=1`);
    assert.equal(r.records[0].severity, 'high');
  }
  const blau = 'https://cdn.shopify.com/s/files/1/0564/7381/3103/files/';
  const b = parseHub(hub('BlueIce'), `<a href="${blau}New%20Recall%20Notice.pdf?v=1">Download</a>`);
  assert.equal(b.records.length, 1);
  assert.equal(b.records[0].title.includes('%20'), false);
  for (const boese of ['..%2fevil.pdf', '%2e%2e%2fevil.pdf', 'a%00b-evil.pdf', 'a%5cevil.pdf']) {
    assert.equal(parseHub(hub('Grivel'), `<a href="${grivel}${boese}">29 September 2026, SAFETY NOTICE</a>`).records.length, 0, boese);
    assert.equal(parseHub(hub('BlueIce'), `<a href="${blau}${boese}">Download</a>`).records.length, 0, boese);
  }
});

test('Blue Ice: ein PDF mit unerwarteter Adresse steht im Log', () => {
  const r = parseHub(hub('BlueIce'), '<a href="https://cdn.shopify.com/s/files/1/0564/7381/3103/files/Recall%C3%A9.pdf">Download</a><a href="https://www.blueice.com/products/aero">Aero</a>');
  assert.equal(r.records.length, 0);
  assert.equal(r.verworfen.length, 1);
});

test('Grivel: viele Überschriften mal viele Links bremsen den Lauf nicht', () => {
  const seite = '<h2'.repeat(200000) + '<a href="/blogs/communication/abcd">1 May 2026 xxx</a>'.repeat(40000);
  const start = Date.now();
  parseHub(hub('Grivel'), seite);
  const ms = Date.now() - start;
  assert.ok(ms < 2500, `${ms} ms`);
});

// --- Mehrere Meldungen des Herstellers zum selben Produkt: eine Karte (13.12.2026) ---

const GRIVEL_CDN = 'https://cdn.shopify.com/s/files/1/0030/4044/4451/files';
const grivelSeite = (...abschnitte) => parseHub(hub('Grivel'), abschnitte
  .map(([kopf, ...links]) => `<h2>${kopf}</h2>${links.map(([datei, text]) => `<p><a href="${GRIVEL_CDN}/${datei}.pdf"><strong>${text}</strong></a></p>`).join('')}`).join('')).records;
const zielVon = (records) => Object.fromEntries(ordneZu(records).map((r) => [r.date, r.zuId && records.find((x) => x.id === r.zuId).date]));

test('Grivel: Meldungen unter derselben Produktüberschrift werden eine Karte, die jüngste führt', () => {
  const r = grivelSeite(
    ['BI-FOLD BAR 16 / 19 / 22 crampon bar', ['Stop_Use_BiFold', '29 September 2026, PRELIMINARY SAFETY NOTICE'], ['R-05-BiFoldBar_End_Users', '6 October 2026, CORRECTIVE ACTION NOTICE']],
    ['RAMBO4 CRAMP-O-MATIC EVO&nbsp;', ['rambo-4-recall', '13 January 2026, PRELIMINARY SAFETY RECALL'], ['corrective-rambo-4', '16 January 2026, CORRECTIVE ACTION NOTICE'], ['IS_A_RAMBO_4_kit', '29 January 2026, CORRECTIVE ACTION INSTRUCTIONS']],
  );
  assert.deepEqual(zielVon(r), {
    '2026-09-29': '2026-10-06', '2026-10-06': undefined,
    '2026-01-13': '2026-01-29', '2026-01-16': '2026-01-29', '2026-01-29': undefined,
  });
  const karten = bildeKarten(ordneZu(r));
  assert.equal(karten.length, 2);
  assert.equal(karten.reduce((n, k) => n + 1 + k.auch.length, 0), 5); // keine Meldung verschwindet
  assert.equal(karten.find((k) => k.date === '2026-10-06').severity, 'high'); // Nutzungsverbot der ersten Meldung bleibt
});

test('Doppelkarten: nur dieselbe Produktüberschrift zählt, nie der Titelanfang', () => {
  // DMM: zwei verschiedene Rückrufe, beide Titel beginnen mit „Important Safety Notice“
  const a = meldung('DMM', 'Important Safety Notice: Revolver', '2022-03-01', 'dmm', 'https://dmmwales.com/a');
  const b = meldung('DMM', 'Important Safety Notice: Vault', '2022-03-20', 'dmm', 'https://dmmwales.com/b');
  assert.deepEqual(bildeKarten(ordneZu([a, b])).length, 2);
  const zwei = grivelSeite(['BI-FOLD BAR', ['bifold', '1 May 2026, NOTICE']], ['RAMBO4', ['rambo4', '2 May 2026, NOTICE']]);
  assert.equal(bildeKarten(ordneZu(zwei)).length, 2);
});

test('Doppelkarten: allgemeine Überschrift ohne Produktnamen fasst nichts zusammen', () => {
  // Baut Grivel die Seite um, stünden sonst alle Rückrufe auf einer Karte
  for (const kopf of ['Safety alerts', 'Safety Notices', 'Grivel recalls 2026', 'Customer care', 'Official communications', 'News', '', 'Safety Updates', 'Safety Warnings', 'Safety alerts 2025/26',
    'Current recalls', 'Previous recalls', 'Affected products', 'Technical notices', 'Archived notices', 'Documents', 'End users', 'Read more']) {
    const r = grivelSeite([kopf, ['Recall_End_Users_a', '1 May 2026, RAMBO4 RECALL'], ['Recall_End_Users_b', '20 May 2026, BI-FOLD RECALL']]);
    assert.equal(r.length, 2, kopf);
    assert.equal(bildeKarten(ordneZu(r)).length, 2, kopf);
  }
});

test('Doppelkarten: nach über einem Jahr Pause ist es ein neuer Vorgang', () => {
  const r = grivelSeite(['RAMBO4', ['rambo4_a', '13 January 2024, RECALL'], ['rambo4_b', '29 October 2024, INSTRUCTIONS'], ['rambo4_c', '1 March 2026, RECALL']]);
  assert.deepEqual(zielVon(r), { '2024-01-13': '2024-10-29', '2024-10-29': undefined, '2026-03-01': undefined });
});

test('Doppelkarten: gleicher Tag, die höhere Stufe führt, unabhängig von der Reihenfolge', () => {
  const r = grivelSeite(['RAMBO4', ['rambo4_a', '1 May 2026, NOTICE'], ['rambo4_Stop_Use', '1 May 2026, NOTICE']]);
  for (const liste of [r, [...r].reverse()]) assert.deepEqual(bildeKarten(ordneZu(liste)).map((k) => k.sourceUrl), [`${GRIVEL_CDN}/rambo4_Stop_Use.pdf`]);
});

test('Doppelkarten: eine Sammelmeldung zur ersten Meldung hängt an der führenden Karte, nicht in einer Kette', () => {
  const r = grivelSeite(['RAMBO4 CRAMP-O-MATIC EVO', ['rambo4_a', '13 January 2026, RECALL'], ['rambo4_b', '29 June 2026, INSTRUCTIONS']]);
  const dav = meldung('DAV', 'Rückruf: Grivel Rambo4', '2026-01-20', 'grivel', 'https://www.alpenverein.de/artikel/rueckruf-grivel-rambo4_1');
  const karten = bildeKarten(ordneZu([dav, ...r]));
  assert.deepEqual(karten.map((k) => k.date), ['2026-06-29']);
  assert.deepEqual(karten[0].auch.map((x) => x.source).sort(), ['DAV', 'Grivel']);
});

test('Doppelkarten: aus dem letzten Stand übernommene Meldungen bleiben auf der Karte', () => {
  const r = grivelSeite(['RAMBO4', ['rambo4_a', '13 January 2026, RECALL'], ['rambo4_b', '29 January 2026, INSTRUCTIONS']]);
  const { records } = fuehreZusammen([r[1]], JSON.parse(JSON.stringify(r)), iso(0));
  assert.equal(records.length, 2);
  assert.equal(bildeKarten(ordneZu(records)).length, 1);
});

test('Doppelkarten: nennt eine Meldung das Produkt der Überschrift nicht, bleibt sie eine eigene Karte', () => {
  const r = grivelSeite(['RAMBO4', ['rambo4_a', '1 May 2026, RECALL'], ['R-07', '20 May 2026, NOTICE'], ['R-08', '21 May 2026, RAMBO 4 NOTICE']]);
  assert.deepEqual(zielVon(r), { '2026-05-01': '2026-05-21', '2026-05-20': undefined, '2026-05-21': undefined });
});

test('Doppelkarten: kurze Produktnamen wie G20 zählen, ähnliche Überschriften bleiben getrennt', () => {
  const g20 = grivelSeite(['G20', ['G20_a', '1 May 2026, RECALL'], ['G20_b', '20 May 2026, CORRECTIVE ACTION']]);
  assert.equal(bildeKarten(ordneZu(g20)).length, 1);
  const plus = grivelSeite(['RAMBO4', ['rambo4_a', '1 May 2026, RECALL']], ['RAMBO4+', ['rambo4_b', '20 May 2026, RECALL']]);
  assert.equal(bildeKarten(ordneZu(plus)).length, 2);
});

test('Doppelkarten: gleicher Tag, eine ersetzte Datei führt die Karte nicht an', () => {
  const r = grivelSeite(['RAMBO4', ['rambo4_EN', '1 May 2026, RECALL'], ['rambo4_EN_1', '1 May 2026, RECALL']]);
  r[0].fehltSeit = iso(0);
  for (const liste of [r, [...r].reverse()]) assert.deepEqual(bildeKarten(ordneZu(liste)).map((k) => k.id), [r[1].id]);
});
