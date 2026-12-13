// Sammelquellen (DAV, produktwarnung.eu), Zuordnung doppelter Meldungen, Abdeckung.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDav, parseProduktwarnung, fetchDav, fetchProduktwarnung } from '../scripts/lib/fetch-sammlungen.js';
import { modell, ordneZu } from '../scripts/lib/zuordnung.js';
import { classifyCategory, dedupe, ersteMarke, isRelevant, weitereMarken } from '../scripts/lib/taxonomy.js';
import { stripTags } from '../scripts/lib/html.js';
import { abdeckung } from '../scripts/lib/abdeckung.js';
import { HUBS, parseHub, fetchHub, fetchManufacturers } from '../scripts/lib/fetch-manufacturers.js';
import { bewerteQuellen, fuehreZusammen } from '../scripts/lib/gesundheit.js';

process.env.RUECKRUFE_OHNE_PAUSE = '1';

const davArtikel = (slug, datum, titel, unter = 'Rückruf', id = 'ed7a952c-0631-438f-a51c-f27e9520ca8d') => `
<article class="article-teaser" id="${slug}-1">
  <a href="/artikel/${slug}_${id}">
    <span class="article-teaser__subtitle">
        ${unter}
    </span>
    <div class="article-teaser__img"><img src="/img/x.jpg" alt="x"></div>
    <time datetime="${datum}" class="article-teaser__date">x</time>
    <h2 class="article-teaser__title">
        ${titel}
    </h2>
    <p class="article-teaser__text">Dieser Text darf nicht übernommen werden.</p>
  </a>
</article>`;
// Hinter der letzten Seite liefert der DAV dieselbe Seite ohne Artikel
const davEnde = '<link rel="canonical" href="https://www.alpenverein.de/thema/rueckrufe-warnhinweise" /><main></main>';
const uuid = (n) => `ed7a952c-0631-438f-a51c-${String(n).padStart(12, '0')}`;
const pwItem = (titel, datum, n = 1) => `<item>
  <title>${titel}</title>
  <link>https://www.produktwarnung.eu/2026/08/05/meldung/${n}</link>
  <pubDate>${datum}</pubDate>
  <description><![CDATA[<img src="https://www.produktwarnung.eu/x.png">Dieser Text darf nicht übernommen werden.]]></description>
</item>`;
const antwort = (seiten) => async (url) => {
  const n = +(String(url).match(/[?&]paged?=(\d+)/) || [, 1])[1];
  const text = seiten[n - 1];
  return text === undefined ? new Response('weg', { status: 404 }) : new Response(text);
};
const mitNetz = (t, fn) => { const alt = globalThis.fetch; globalThis.fetch = fn; t.after(() => { globalThis.fetch = alt; }); };

test('DAV: Titel, Datum, Link und Marke, aber weder Text noch Bild', () => {
  const { records, found } = parseDav(davArtikel('sicherheitsmaengel-beim-beal-sunrise-92-kletterseil', '2025.10.24', 'Sicherheitsmängel Kletterseil', 'Rückruf Beal Sunrise 9.2'));
  assert.equal(found, 1);
  const [r] = records;
  assert.equal(r.title, 'Sicherheitsmängel Kletterseil – Rückruf Beal Sunrise 9.2');
  assert.equal(r.date, '2025-10-24');
  assert.equal(r.brandKey, 'beal');
  assert.equal(r.source, 'DAV');
  assert.match(r.sourceUrl, /^https:\/\/www\.alpenverein\.de\/artikel\//);
  assert.equal(r.summary, '');
  assert.deepEqual(r.images, []);
});

test('DAV: Marke steht notfalls nur in der Adresse, ohne Marke bleibt die Meldung trotzdem', () => {
  const r = parseDav(davArtikel('x-blue-ice-eisschrauben', '2025.01.16', 'Mängel bei Eisschrauben')
    + davArtikel('risiko-versagen-von-bohrhaken', '2026.04.02', 'Risiko: Versagen von Bohrhaken', 'Klettern in maritimen Gebieten')).records;
  assert.equal(r[0].brandKey, 'blueice');
  assert.equal(r[1].brandKey, null);
  assert.equal(r[1].category, 'Bergsport');
});

test('Bei mehreren Marken zählt die zuerst genannte', () => {
  const r = parseDav(davArtikel('a', '2024.01.01', 'Jetforce BT (Pieps, Black Diamond)')).records[0];
  assert.equal(r.brandKey, 'pieps');
});

test('DAV: fremde Adressen und ungültige Daten kommen nicht durch', () => {
  const html = davArtikel('a', '2026.13.45', 'Titel A').replace('/artikel/', 'https://boese.example/artikel/');
  assert.equal(parseDav(html).records.length, 0);
  assert.equal(parseDav(davArtikel('b', 'morgen', 'Titel B')).records[0].date, null);
});

test('DAV: blättert bis zur leeren Seite und zählt verschiedene Meldungen', async (t) => {
  mitNetz(t, antwort([davArtikel('a', '2026.01.01', 'A', '', uuid(1)) + davArtikel('b', '2026.01.02', 'B', '', uuid(2)), davArtikel('c', '2025.01.01', 'C', '', uuid(3)), davEnde]));
  const { records, checks } = await fetchDav();
  assert.equal(records.length, 3);
  assert.equal(checks[0].found, 3);
  assert.equal(checks[0].error, undefined);
});

test('DAV: liefert das Blättern dieselbe Seite, ist das ein Fehler', async (t) => {
  mitNetz(t, async () => new Response(davArtikel('a', '2026.01.01', 'A')));
  const { records, checks } = await fetchDav();
  assert.equal(records.length, 1);
  assert.match(checks[0].error, /Seite 2/);
});

test('produktwarnung.eu: Datum nach deutscher Zeit, Zeichen aufgelöst, kein Text', () => {
  const [r] = parseProduktwarnung(pwItem('Rückruf: Decathlon ruft SIMOND Karabiner Express-Set&#8217;s zurück', 'Wed, 05 Aug 2026 22:20:22 +0000')).records;
  assert.equal(r.title, 'Rückruf: Decathlon ruft SIMOND Karabiner Express-Set’s zurück');
  assert.equal(r.date, '2026-08-06');
  assert.equal(r.brandKey, 'simond');
  assert.equal(r.summary, '');
});

test('produktwarnung.eu: 404 nach der letzten Seite ist das Ende, auf Seite 1 ein Ausfall', async (t) => {
  mitNetz(t, antwort([pwItem('Meldung A', 'Wed, 05 Aug 2026 10:00:00 +0000', 1), pwItem('Meldung B', 'Wed, 05 Aug 2025 10:00:00 +0000', 2)]));
  const ok = await fetchProduktwarnung();
  assert.equal(ok.records.length, 2);
  assert.equal(ok.checks[0].error, undefined);
  mitNetz(t, antwort([]));
  const weg = await fetchProduktwarnung();
  assert.equal(weg.records.length, 0);
  assert.ok(weg.checks[0].error);
});

const rec = (source, title, date, extra = {}) => ({ id: `${source}:${title}:${date}`, source, sourceLabel: source, title, date, brandKey: 'petzl', products: [], ...extra });
const ziel = (records, titel) => ordneZu(records).find((r) => r.title === titel).zuId;

test('Zuordnung: gleiche Marke, gleiches Modell, nahes Datum', () => {
  const h = rec('Petzl', 'RECALL OF NEWTON, NEWTON FAST, AND NEWTON EASYFIT HARNESSES - EUROPEAN VERSIONS', '2025-03-04');
  const d = rec('DAV', 'Petzl Gurte Newton, Fast und Easyfit – Rückruf', '2025-03-13');
  const p = rec('Produktwarnung', 'Rückruf: Petzl ruft bestimmte Chargen der Gurtreihe NEWTON zurück', '2025-03-14');
  assert.equal(ziel([h, d, p], d.title), h.id);
  assert.equal(ziel([h, d, p], p.title), h.id);
  assert.equal(ziel([h, d, p], h.title), undefined);
});

test('Zuordnung: anderes Modell, anderes Datum, andere Marke oder fehlendes Modell bleibt eigene Karte', () => {
  const h = rec('Petzl', 'RECALL OF NEWTON, NEWTON FAST, AND NEWTON EASYFIT HARNESSES', '2025-03-04');
  const swan = rec('Produktwarnung', 'Rückruf: Petzl ruft bestimmte Chargen der Gurtreihe SWAN EASYFIT zurück', '2025-03-14');
  const spaeter = rec('DAV', 'Petzl Gurte Newton – Rückruf', '2026-03-13');
  const beal = rec('DAV', 'Newton – Rückruf', '2025-03-13', { brandKey: 'beal' });
  const allgemein = rec('DAV', 'Sicherheitswarnung Petzl-Gurte', '2025-03-05');
  for (const r of [swan, spaeter, beal, allgemein]) assert.equal(ziel([h, r], r.title), undefined, r.title);
});

test('Zuordnung: Modellnummern unterscheiden', () => {
  const h = rec('DMM', 'Recall on the Dragon Camming device size 6', '2010-07-23', { brandKey: 'dmm' });
  const r = rec('DAV', 'DMM Dragon 4 – Rückruf', '2010-07-25', { brandKey: 'dmm' });
  assert.equal(ziel([h, r], r.title), undefined);
});

test('Zuordnung: zwei Sammelquellen ohne Herstellermeldung finden zusammen, der DAV führt', () => {
  const d = rec('DAV', 'Klettersteigset Vitalink von Simond – Decathlon Rückruf', '2020-11-01', { brandKey: 'simond' });
  const p = rec('Produktwarnung', 'Rückruf: Unfallgefahr – Decathlon ruft Klettersteigsets Vitalink der Marke Simond zurück', '2020-11-04', { brandKey: 'simond' });
  assert.equal(ziel([p, d], p.title), d.id);
  assert.equal(ziel([p, d], d.title), undefined);
});

test('Zuordnung wird jedes Mal neu bestimmt, kein Datensatz geht verloren', () => {
  const d = rec('DAV', 'Petzl Gurte Newton – Rückruf', '2025-03-13', { zuId: 'Petzl:gibt-es-nicht-mehr' });
  const out = ordneZu([d]);
  assert.equal(out.length, 1);
  assert.equal(out[0].zuId, undefined);
});

test('Nur der Monat bekannt: kein erfundener Tag', () => {
  const hub = HUBS.find((h) => h.source === 'ClimbingTechnology');
  const [a, b] = parseHub(hub, '<a href="/en/alerts/february-2015-ice-crampons">February 2015 Ice Crampons</a><a href="/en/alerts/02-november-2021-easy-speed">2 November 2021 Easy Speed</a>').records;
  assert.equal(a.date, '2015-02-01');
  assert.equal(a.nurMonat, true);
  assert.equal(b.date, '2021-11-02');
  assert.equal(b.nurMonat, undefined);
});

test('Skylotec BREASEY: Atemschutzmaske, die zwei Meldungen sind unterscheidbar', () => {
  const hub = HUBS.find((h) => h.source === 'Skylotec');
  const l = (d) => `<a href="https://cdn-dotcom-prod.skylotec.com/media/x/Product_recall_BREASEY_${d}_DE_EN.pdf">PDF</a>`;
  const r = parseHub(hub, l('20260115') + l('20260130')).records;
  assert.deepEqual(r.map((x) => x.category), ['Arbeitssicherheit', 'Arbeitssicherheit']);
  assert.notEqual(r[0].title, r[1].title);
});

test('Proxy liefert die Seite zeitweise ohne Liste: neuer Versuch ohne Zwischenspeicher', async (t) => {
  const hub = HUBS.find((h) => h.source === 'Petzl');
  const voll = '### [RECALL OF NEWTON](https://www.petzl.com/int/en/professional/safety-alerts/recall-of-newton/2025-NEWTON.html)\n\nMarch 4, 2025';
  const kopf = [];
  mitNetz(t, async (_, o) => { kopf.push(o.headers['X-No-Cache']); return new Response(kopf.length < 3 ? '2 results' : voll); });
  const r = await fetchHub(hub);
  assert.equal(r.check.found, 1);
  assert.deepEqual(kopf, [undefined, 'true', 'true']);
});

test('Abdeckung: jede Marke steht in genau einer Gruppe', () => {
  const a = abdeckung([{ brandKey: 'petzl' }, { brandKey: 'wildcountry' }]);
  assert.ok(a.direkt.includes('Petzl'));
  assert.ok(a.sammel.includes('Wild Country'));
  assert.ok(a.ohne.includes('Fritschi'));
  const alle = [...a.direkt, ...a.sammel, ...a.ohne];
  assert.equal(new Set(alle).size, alle.length);
});

const davRec = (title, slug, date, brandKey) => ({
  ...rec('DAV', title, date, { brandKey }),
  sourceUrl: `https://www.alpenverein.de/artikel/${slug}_ed7a952c-0631-438f-a51c-f27e9520ca8d`,
});

test('Zuordnung: beim DAV genügt das Modell in der Adresse, auch wenn der Titel andere Wörter hat', () => {
  const p = rec('Produktwarnung', 'Rückruf: Mammut ruft Klettersteigsets Skywalker Pro Via Ferrata zurück', '2025-03-28', { brandKey: 'mammut' });
  const d = davRec('Rückruf: Klettersteigset von Mammut – Bolzen locker', 'rueckruf-mammut-skywalker-pro-via-ferrata-set', '2025-04-02', 'mammut');
  assert.equal(ziel([p, d], p.title), d.id);
  const c = rec('CPSC', 'Black Diamond Equipment Recalls BD Recon LT Avalanche Transceivers', '2025-03-06', { brandKey: 'blackdiamond', products: ['Recon LT'] });
  const l = davRec('Rückruf: LVS-Gerät von Black Diamond – Mögliche Fehlfunktion', 'rueckruf-lvs-geraet-recon-lt-von-black-diamond', '2025-02-14', 'blackdiamond');
  assert.equal(ziel([c, l], l.title), c.id);
});

test('Zuordnung: Füllwörter sind kein Modell, zerlegte Umlaute zählen wie ganze', () => {
  for (const t of ['Sicherheitsmangel entdeckt', 'Mögliche Fehlfunktion', 'Aufruf zur Überprüfung der Firma', 'Achtung Klettersportler, Kletterer und Kletterausrüster', 'Sicherheitsüberprüfung nicht im Gerät', 'Sicherheitshinweis zu Verschlüssen vom Hersteller']) {
    assert.deepEqual([...modell(t, 'petzl')], [], t);
    assert.deepEqual([...modell(t.normalize('NFD'), 'petzl')], [], `${t} (zerlegt)`);
  }
});

test('Zuordnung: Herstellerkarte ohne Datum nur, wenn zum Modell ein einziger Vorgang bekannt ist', () => {
  const h = rec('Edelrid', 'Aufruf Zur Ueberpruefung Mega Jul', null, { brandKey: 'edelrid' });
  const d = rec('DAV', 'EDELRID Mega Jul: Aufruf zur Überprüfung', '2023-11-14', { brandKey: 'edelrid' });
  const p = rec('Produktwarnung', 'Warnung: EDELRID ruft zur Überprüfung bestimmter MEGA JUL Sicherungsgeräte auf', '2023-11-27', { brandKey: 'edelrid' });
  assert.equal(ziel([h, d, p], d.title), h.id);
  assert.equal(ziel([h, d, p], p.title), h.id);
  // Zwei Vorgänge zum selben Modell: unklar, welcher gemeint ist
  const alt = rec('DAV', 'Mega Jul: Rückruf', '2021-01-10', { brandKey: 'edelrid' });
  for (const r of [d, p, alt]) assert.notEqual(ziel([h, d, p, alt], r.title), h.id, r.title);
});

test('Zuordnung: eine Karte mit passendem Datum geht vor', () => {
  const ohne = rec('BlackDiamond', 'Neve Strap Crampons', null, { brandKey: 'blackdiamond' });
  const c = rec('CPSC', 'Black Diamond Equipment Recalls Neve Strap Crampons', '2024-06-13', { brandKey: 'blackdiamond' });
  const d = rec('DAV', 'Steigeisen Neve Strap von Black Diamond – Rückruf', '2024-05-27', { brandKey: 'blackdiamond' });
  assert.equal(ziel([ohne, c, d], d.title), c.id);
});

test('Marke BCA wird am Kürzel erkannt', () => {
  assert.equal(ersteMarke('LVS-Geräte Tracker4 von BCA – Freiwilliger Rückruf')?.key, 'bca');
});

test('Kategorie: „ppe“ zählt nur als ganzes Wort', () => {
  for (const t of ['Edelrid Topper', 'Whippet Recall', 'TRACT UP rappel du produit']) assert.notEqual(classifyCategory(t), 'Arbeitssicherheit', t);
  assert.equal(classifyCategory('PPE inspection'), 'Arbeitssicherheit');
});

test('Titel kommen mit ganzen Umlauten an', () => {
  assert.equal(stripTags('<b>Überprüfung</b>'.normalize('NFD')), 'Überprüfung');
});

test('DAV: Suchworte aus der Adresse, ohne Kennung', () => {
  const [r] = parseDav(davArtikel('rueckruf-karabiner-ocun-condor-hms-triple', '2026.03.03', 'Defekte Verschlüsse an OCUN Karabinern')).records;
  assert.equal(r.suchworte, 'rueckruf karabiner ocun condor hms triple');
});

test('Abdeckung: auch eine nur mitgenannte Marke gilt als gemeldet', () => {
  const a = abdeckung([{ source: 'DAV', brandKey: 'atomic', title: 'Skitourenbindungen von Atomic, Salomon,…' }]);
  assert.ok(a.sammel.includes('Salomon') && a.sammel.includes('Atomic'));
  // Mehrdeutige Namen gelten nur in den Bergsportlisten, nicht bei CPSC
  assert.ok(abdeckung([{ source: 'CPSC', brandKey: 'petzl', title: 'Petzl Marker Recall' }]).ohne.includes('Marker'));
});

// --- Befunde der Abnahme vom 12.12.2026 ---

test('DAV: ungültiges Prozentzeichen in einer Adresse hält die Quelle nicht auf', () => {
  const r = parseDav(davArtikel('r%FCckruf-100%-x', '2026.01.01', 'A') + davArtikel('b', '2026.01.02', 'B', '', uuid(2))).records;
  assert.equal(r.length, 2);
});

test('DAV: Kennung bleibt gleich, wenn sich der lesbare Teil der Adresse ändert', () => {
  const [a] = parseDav(davArtikel('ruckruf-petzl-newton', '2026.01.01', 'A')).records;
  const [b] = parseDav(davArtikel('rueckruf-petzl-newton', '2026.01.01', 'A')).records;
  assert.equal(a.id, b.id);
  assert.notEqual(a.sourceUrl, b.sourceUrl);
});

test('DAV: Folgeseite ohne Artikel ist nur das Ende, wenn es wirklich die Themenseite ist', async (t) => {
  mitNetz(t, antwort([davArtikel('a', '2026.01.01', 'A'), '<html>Access denied</html>']));
  const kaputt = await fetchDav();
  assert.equal(kaputt.records.length, 1);
  assert.match(kaputt.checks[0].error, /Seite 2/);
  mitNetz(t, antwort([davArtikel('a', '2026.01.01', 'A')])); // der DAV antwortet nie mit 404
  assert.match((await fetchDav()).checks[0].error, /Seite 2/);
});

test('produktwarnung.eu: Folgeseite ohne Meldungen ist ein Fehler, das Ende ist die 404', async (t) => {
  mitNetz(t, antwort([pwItem('Meldung A', 'Wed, 05 Aug 2026 10:00:00 +0000', 1), '<html>Wartung</html>']));
  assert.match((await fetchProduktwarnung()).checks[0].error, /Seite 2/);
});

test('produktwarnung.eu: Meldung ohne Link wird nicht unter der Feed-Adresse geführt', () => {
  assert.equal(parseProduktwarnung('<item><title>Rückruf A</title></item><item><title>Rückruf B</title></item>').records.length, 0);
});

test('Sammelquellen: Adressen mit Zugangsdaten oder fremdem Port kommen nicht durch', () => {
  for (const u of ['https://nutzer:pw@www.alpenverein.de/artikel/', 'https://www.alpenverein.de:8443/artikel/']) {
    assert.equal(parseDav(davArtikel('a', '2026.01.01', 'A').replace('/artikel/', u)).records.length, 0, u);
  }
});

test('Sammelquellen: langsame oder endlose Quelle wird nach Zeit und Menge begrenzt', async (t) => {
  let n = 0;
  mitNetz(t, async () => { n++; return new Response(davArtikel(`a${n}`, '2026.01.01', 'A', '', uuid(n))); });
  const r = await fetchDav({ budget: -1 });
  assert.equal(n, 1);
  assert.match(r.checks[0].error, /Zeitbudget/);
  mitNetz(t, async () => new Response(Array.from({ length: 150 }, () => davArtikel('a', '2026.01.01', 'A', '', uuid(++n))).join('')));
  const flut = await fetchDav();
  assert.equal(flut.records.length, 0);
  assert.match(flut.checks[0].error, /zu viele/);
});

test('Hersteller: nach Ablauf des Zeitbudgets wird nicht weiter abgerufen, der Ausfall steht im Check', async (t) => {
  let n = 0;
  mitNetz(t, async () => { n++; return new Response(''); });
  const r = await fetchManufacturers({ budget: -1 });
  assert.equal(n, 0);
  assert.equal(r.checks.length, HUBS.length);
  assert.ok(r.checks.every((c) => /Zeitbudget/.test(c.error)));
  assert.equal(r.checks.find((c) => c.key === 'Camp').rollend, true);
});

test('Hersteller: direkte Seiten kommen vor dem Proxy dran, die Reihenfolge der Checks bleibt', async (t) => {
  const urls = [];
  mitNetz(t, async (url) => { urls.push(String(url)); return new Response('<html></html>'); });
  process.env.RUECKRUFE_OHNE_PAUSE = '1';
  const r = await fetchManufacturers();
  const ersterProxy = urls.findIndex((u) => u.includes('r.jina.ai'));
  const letzterDirekt = urls.findLastIndex((u) => !u.includes('r.jina.ai'));
  assert.ok(ersterProxy > letzterDirekt, `${ersterProxy} > ${letzterDirekt}`);
  assert.deepEqual(r.checks.map((c) => c.key), HUBS.map((h) => h.source));
});

test('Schweregrad: Lebensgefahr im Titel ist akut, Rückruf in der DAV-Adresse ist ein Rückruf', () => {
  const pw = (titel) => parseProduktwarnung(pwItem(titel, 'Wed, 05 Aug 2026 10:00:00 +0000')).records[0].severity;
  assert.equal(pw('Rückruf: Lebensgefahr – Petzl ruft X zurück'), 'high');
  assert.equal(pw('Rückruf: Petzl ruft die Gurtreihe X zurück'), 'medium');
  assert.equal(pw('Warnung: Petzl ruft zur Überprüfung auf'), 'info');
  assert.equal(parseDav(davArtikel('sicherheitswarnung-camp-eisgeraete-rueckruf', '2026.09.24', 'Sicherheitshinweis C.A.M.P. Eisgeräte', 'Schraubverbindungen')).records[0].severity, 'medium');
});

test('Zuordnung: widersprechende Modellnummern trennen, auch wenn die Adresse passt', () => {
  const h = rec('DMM', 'Dragon 6', '2026-01-01', { brandKey: 'dmm' });
  const d = davRec('DMM Dragon 4', 'dmm-dragon', '2026-01-01', 'dmm');
  assert.equal(ziel([h, d], d.title), undefined);
});

test('Zuordnung: keine Verkettung über eine dritte Meldung', () => {
  const h = rec('DMM', 'Dragon 6', '2026-01-01', { brandKey: 'dmm' });
  const d = rec('DAV', 'DMM Dragon', '2026-02-10', { brandKey: 'dmm' });
  const p = rec('Produktwarnung', 'Rückruf DMM Dragon 4', '2026-03-22', { brandKey: 'dmm' });
  assert.equal(ziel([h, d, p], d.title), h.id);
  assert.equal(ziel([h, d, p], p.title), undefined);
  // Präparierte Adresse nennt zwei Modelle: SWAN darf nicht unter NEWTON verschwinden
  const n = rec('Petzl', 'RECALL OF NEWTON, NEWTON FAST, AND NEWTON EASYFIT HARNESSES', '2025-03-04');
  const b = davRec('Petzl Newton – Hinweis', 'hinweis-petzl-newton-gurtreihe-swan-easyfit', '2025-03-10', 'petzl');
  const s = rec('Produktwarnung', 'Rückruf: Petzl ruft bestimmte Chargen der Gurtreihe SWAN EASYFIT zurück', '2025-03-14');
  assert.notEqual(ziel([n, b, s], s.title), n.id);
});

test('Zuordnung: Karte mit bloßer Jahreszahl nimmt keinen zweiten Vorgang auf', () => {
  const bd = { brandKey: 'blackdiamond' };
  const c = rec('CPSC', 'Recon LT', '2025-03-06', bd);
  const j = rec('BlackDiamond', 'Recon LT Beacon Recall', '2025-01-01', { ...bd, nurJahr: true });
  const herbst = rec('Produktwarnung', 'Rückruf Recon LT', '2025-11-05', bd);
  const januar = rec('Produktwarnung', 'Warnung Recon LT', '2025-01-25', bd);
  assert.equal(ziel([c, j, herbst], herbst.title), undefined);
  assert.equal(ziel([c, j, januar], januar.title), c.id);
  assert.equal(ziel([j, januar], januar.title), j.id);
});

test('Zuordnung: das Datum im Skylotec-Titel ist kein Modell', () => {
  const h = rec('Skylotec', 'Produktrückruf BREASEY (Meldung vom 15.01.2026)', '2026-01-15', { brandKey: 'skylotec' });
  const p = rec('Produktwarnung', 'Skylotec ruft Atemschutzmasken BREASEY FFP2 zurück', '2026-01-20', { brandKey: 'skylotec' });
  assert.equal(ziel([h, p], p.title), h.id);
});

test('Zuordnung: viele Meldungen zum selben Modell bleiben schnell', () => {
  const b = { brandKey: 'edelrid' };
  const karten = Array.from({ length: 16 }, (_, i) => rec('Edelrid', `Mega Jul ${'abcdefghijklmnop'[i]}x`, null, b));
  const flut = Array.from({ length: 1500 }, (_, i) => rec('DAV', `Mega Jul ${'abcdefghijklmnop'.split('').map((x) => `${x}x`).join(' ')} z${i}`, i ? '2025-01-01' : '2025-03-08', b));
  const t0 = performance.now();
  ordneZu([...karten, ...flut]);
  assert.ok(performance.now() - t0 < 5000);
});

test('Sammelmeldungen verschmelzen nie, auch nicht bei gleichem Titel und Tag', () => {
  const d = rec('DAV', 'DMM Dragon 6', '2026-01-02', { brandKey: 'dmm' });
  const p = rec('Produktwarnung', 'DMM Dragon 6', '2026-01-02', { brandKey: 'dmm' });
  const c = rec('CPSC', 'DMM Dragon 6', '2026-01-02', { brandKey: 'dmm' });
  assert.equal(dedupe([c, d, p]).length, 3);
});

test('Mitgenannte Marken: für den Herstellerfilter, mehrdeutige nur in den Bergsportlisten', () => {
  const namen = (r) => weitereMarken(r).map((m) => m.key);
  assert.deepEqual(namen({ source: 'DAV', brandKey: 'atomic', title: 'Skitourenbindungen von Atomic, Salomon,…' }), ['salomon']);
  assert.deepEqual(namen({ source: 'CPSC', brandKey: 'blackdiamond', title: 'Black Diamond Recalls PIEPS DSP Avalanche Transceivers' }), ['pieps']);
  assert.deepEqual(namen({ source: 'CPSC', brandKey: 'petzl', title: 'Petzl Marker Recall' }), []);
});

test('HONOR AdventureTech wird an Firma und Gerätename erkannt, das Handy von Honor nicht', () => {
  assert.equal(ersteMarke('Rückruf HONOR AdventureTech Selbstsicherungsautomat')?.key, 'honor');
  assert.equal(ersteMarke('STAR®-belay CWD16 Auto Belay – Sicherheitshinweis')?.key, 'honor');
  assert.equal(ersteMarke('Rückruf: Honor Magic Smartphone'), null);
});

test('Ocún wird mit Akzent erkannt', () => {
  assert.equal(ersteMarke('Rückruf Ocún Captur')?.key, 'ocun');
});

test('Atemschutzmasken fremder Marken sind nicht relevant', () => {
  assert.equal(isRelevant('FFP2 particle filter mask', null), false);
  assert.equal(classifyCategory('Produktrückruf BREASEY'), 'Arbeitssicherheit');
});

test('stripTags: überlange Zeichenketten bremsen nicht, Steuerzeichen fallen weg', () => {
  const t0 = performance.now();
  stripTags(`a${'\u0315\u0300'.repeat(400000)}`);
  assert.ok(performance.now() - t0 < 1000);
  assert.equal(stripTags('Gurt &#x202E;gnp&#xD800;&#0; A\nB'), 'Gurt gnp A B');
  assert.equal(stripTags('Kletter&shy;steig\u00ADset Pet\u200Bzl'), 'Klettersteigset Petzl'); // sonst greifen Wortlisten still nicht
});

test('Abgeschnittene Antwort: der angebrochene Eintrag fällt weg, statt verstümmelt zu bleiben', () => {
  const dav = davArtikel('a', '2026.01.01', 'A') + davArtikel('b', '2026.01.02', 'Langer Titel', '', uuid(2)).split('Langer')[0] + 'Lang';
  assert.equal(parseDav(dav).records.length, 1);
  const pw = pwItem('A', 'Wed, 05 Aug 2026 10:00:00 +0000', 1) + '<item><title>B</title><link>https://www.produktwarnung.eu/2026/0';
  assert.equal(parseProduktwarnung(pw).records.length, 1);
});

test('Endloses Blättern mit wenigen Einträgen je Seite wird verworfen', async (t) => {
  let n = 0;
  mitNetz(t, async () => new Response(davArtikel('a', '2026.01.01', 'A', '', uuid(++n))));
  const r = await fetchDav();
  assert.equal(r.records.length, 0);
  assert.match(r.checks[0].error, /40 Seiten/);
});

// --- DAV-Datum (13.12.2026): zweite Schreibweise lesen, verlorenes Datum als Ausfall melden ---

test('DAV: Datum auch mit Bindestrich und mit Uhrzeit', () => {
  const datum = (d) => parseDav(davArtikel('a', d, 'Titel A')).records[0].date;
  assert.equal(datum('2026.11.17'), '2026-11-17');
  assert.equal(datum('2026-11-17'), '2026-11-17');
  assert.equal(datum('2026-11-17T08:30:00+01:00'), '2026-11-17');
  assert.equal(datum('2026-11-17 08:30'), '2026-11-17');
  assert.equal(datum('2026-13-45'), null);
  assert.equal(datum('2026-11-171'), null);
});

test('DAV: weitere Angaben vor datetime stören nicht', () => {
  const html = davArtikel('a', '2026-11-17', 'Titel A').replace('<time datetime=', '<time class="x" datetime=');
  assert.equal(parseDav(html).records[0].date, '2026-11-17');
});

test('Sammelquellen: die meisten Meldungen ohne Datum ist ein Ausfall, bekannte Meldungen behalten ihr Datum', async (t) => {
  const seite = (schreibweise) => [1, 2, 3].map((n) => davArtikel(`a${n}`, schreibweise(n), `Titel ${n}`, '', uuid(n))).join('');
  // Unbekannte Schreibweise bei allen: Quelle verworfen statt 3 Meldungen ohne Datum
  mitNetz(t, antwort([seite((n) => `1${n}.11.2026`), davEnde]));
  const kaputt = await fetchDav();
  assert.equal(kaputt.records.length, 0);
  assert.match(kaputt.checks[0].error, /3 von 3 Meldungen ohne Datum/);
  // Nur eine von dreien ohne Datum: kein Ausfall
  mitNetz(t, antwort([seite((n) => (n === 1 ? 'unbekannt' : `2026.11.1${n}`)), davEnde]));
  const gut = await fetchDav();
  assert.equal(gut.records.length, 3);
  assert.equal(gut.checks[0].error, undefined);
  // Im Datenlauf: Die Meldungen aus dem guten Lauf bleiben mit Datum stehen, ohne Vermerk
  let checks = bewerteQuellen(gut.checks, [], '2026-12-13T00:00:00.000Z');
  const stand = fuehreZusammen(gut.records, [], '2026-12-13T00:00:00.000Z', checks).records;
  checks = bewerteQuellen(kaputt.checks, checks, '2026-12-13T06:00:00.000Z');
  assert.equal(checks[0].ok, false);
  const danach = fuehreZusammen(kaputt.records, stand, '2026-12-13T06:00:00.000Z', checks).records;
  assert.deepEqual(danach.map((r) => [r.date, 'fehltSeit' in r]), [[null, false], ['2026-11-12', false], ['2026-11-13', false]]);
});

test('produktwarnung.eu: unlesbares Datum bei den meisten Meldungen ist ebenfalls ein Ausfall', async (t) => {
  mitNetz(t, antwort([pwItem('Meldung A', 'vorgestern', 1) + pwItem('Meldung B', 'gestern', 2)]));
  const r = await fetchProduktwarnung();
  assert.equal(r.records.length, 0);
  assert.match(r.checks[0].error, /ohne Datum/);
});
