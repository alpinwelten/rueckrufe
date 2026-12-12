// Sammelquellen (DAV, produktwarnung.eu), Zuordnung doppelter Meldungen, Abdeckung.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDav, parseProduktwarnung, fetchDav, fetchProduktwarnung } from '../scripts/lib/fetch-sammlungen.js';
import { modell, ordneZu } from '../scripts/lib/zuordnung.js';
import { classifyCategory, ersteMarke } from '../scripts/lib/taxonomy.js';
import { stripTags } from '../scripts/lib/html.js';
import { abdeckung } from '../scripts/lib/abdeckung.js';
import { HUBS, parseHub, fetchHub } from '../scripts/lib/fetch-manufacturers.js';

process.env.RUECKRUFE_OHNE_PAUSE = '1';

const davArtikel = (slug, datum, titel, unter = 'Rückruf') => `
<article class="article-teaser" id="${slug}-1">
  <a href="/artikel/${slug}_ed7a952c-0631-438f-a51c-f27e9520ca8d">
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
  mitNetz(t, antwort([davArtikel('a', '2026.01.01', 'A') + davArtikel('b', '2026.01.02', 'B'), davArtikel('c', '2025.01.01', 'C'), '<main></main>']));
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
  const a = abdeckung([{ brandKey: 'petzl' }, { brandKey: 'pieps' }]);
  assert.ok(a.direkt.includes('Petzl'));
  assert.ok(a.sammel.includes('PIEPS'));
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
