import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HUBS, parseHub } from '../scripts/lib/fetch-manufacturers.js';
import { normalizeCpsc } from '../scripts/lib/fetch-cpsc.js';
import { uebernehmeFehlende } from '../scripts/lib/gesundheit.js';

const hub = (source) => HUBS.find((h) => h.source === source);
const kachel = (titel, slug) => `<div class="h4" data-blog-article-grid-target="title" style="--clamp-lines: 8;">${titel}</div>
  <div data-blog-article-grid-target="text">Text</div><a class="uk-button" href="/de-de/service/warnhinweis/${slug}"><span>Jetzt ansehen</span></a>`;

test('EDELRID: Titel ist die Überschrift der Kachel, nicht die Adresse', () => {
  const { records } = parseHub(hub('Edelrid'), kachel('Aufruf zur Überprüfung des EDELRID Mega&nbsp;Jul', 'aufruf-zur-ueberpruefung-mega-jul')
    + kachel('08.2020 - Überprüfung der Steigeisen-Softbindung', 'ueberpruefung-der-steigeisen-softbindung')
    + '<a href="/de-de/service/warnhinweis/ohne-eigene-ueberschrift"><span>Jetzt ansehen</span></a>');
  assert.equal(records[0].title, 'Aufruf zur Überprüfung des EDELRID Mega Jul');
  assert.equal(records[1].title, '08.2020 - Überprüfung der Steigeisen-Softbindung');
  assert.deepEqual([records[1].date, records[1].nurJahr], ['2020-01-01', true]);
  // Ohne eigene Überschrift nie die der Nachbarkachel, sondern wie bisher aus der Adresse
  assert.match(records[2].title, /Ohne Eigene/);
});

test('Skylotec BREASEY: Das Datum steht im Dokument, der Dateiname liegt einen Tag daneben', () => {
  const pdf = (tag) => `<a href="https://cdn-dotcom-prod.skylotec.com/media/x/Product_recall_BREASEY_${tag}_DE_EN.pdf">PDF</a>`;
  const { records } = parseHub(hub('Skylotec'), pdf('20260115') + pdf('20260130'));
  assert.deepEqual(records.map((r) => [r.date, r.title]), [
    ['2026-01-14', 'Produktrückruf BREASEY (Meldung vom 14.01.2026)'],
    ['2026-01-30', 'Produktrückruf BREASEY (Meldung vom 30.01.2026)'],
  ]);
});

test('CPSC: „X-brand“ im Produktnamen geht dem Auftragsfertiger vor', () => {
  const roh = (produkt) => normalizeCpsc({ RecallID: 1, Title: 'CPSC, Wild Country Ltd. Announce Recall of Helium Carabiners', RecallDate: '2004-09-21',
    Products: [{ Name: produkt }], Manufacturers: [{ Name: 'DMM Engineering, of Gwynedd, U.K.' }] });
  assert.equal(roh('Wild Country-brand Helium carabiners used in rock climbing').brandKey, 'wildcountry');
  assert.equal(roh('Helium carabiners').brandKey, 'dmm');
  assert.equal(roh('Unknown-brand carabiners').brandKey, 'dmm');
});

test('Umgezogene Meldung: alte Adresse fällt nur weg, wenn die neue da ist', () => {
  const alt = { id: 'Grivel:https://grivel.com/blogs/communication/corrective-action-rambo-4-cramp-o-matic-evo', source: 'Grivel', brandKey: 'grivel', sources: [] };
  const neu = { id: 'Grivel:https://cdn.shopify.com/s/files/1/0030/4044/4451/files/Phase_2_Corrective_Action_Notice_EN_Rambo4.pdf?v=1768561326', source: 'Grivel', sources: [] };
  assert.equal(uebernehmeFehlende([neu], [alt], '2026-12-27T00:00:00Z').length, 0);
  assert.equal(uebernehmeFehlende([], [alt], '2026-12-27T00:00:00Z').length, 1);
});

test('Erhebliche Verletzungsgefahr mit Nutzungsstopp ist akut (Vitalink, Rapex 2019)', () => {
  const liste = JSON.parse(readFileSync(new URL('../data/gefahrenstufen.json', import.meta.url), 'utf8'));
  for (const teil of ['d4e4328a', '2020/11/04/', '2019/01/11/rapex']) {
    const e = liste.find((x) => x.id.includes(teil));
    assert.ok(e.stopp === 'ja' && e.lebensgefahr && /erhebliche Verletzungsgefahr/.test(e.belegGefahr), teil);
  }
});
