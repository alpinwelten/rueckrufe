// Anzeige-Logik der App (karten.js): Karten bilden, suchen, Datum.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BESUCH_PAUSE_MS, adressHinweis, auchHinweis, bildeKarten, formatDatum, gueltigerTag, istNeu, neuDatum, passtZuMarken, passtZurKategorie, passtZurQuelle, passtZurSuche, passtZurStufe, registerBuchstabe, schreibeBesuchFort, sortierDatum, teileAuch, zaehle, zaehleMarken } from '../karten.js';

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

test('Der Service Worker hält alle Skripte und Schriften der App vor', () => {
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  for (const f of ['app.js', 'karten.js']) assert.ok(sw.includes(`'./${f}'`), f);
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  const schriften = [...css.matchAll(/url\("(\.\/fonts\/[^"]+\.woff2)"\)/g)].map((m) => m[1]);
  assert.ok(schriften.length >= 1, 'styles.css bindet Schriften aus ./fonts ein');
  for (const f of schriften) {
    assert.ok(sw.includes(`'${f}'`), `${f} fehlt in APP_SHELL`);
    assert.ok(readFileSync(new URL(`../${f.slice(2)}`, import.meta.url)).length > 1000, `${f} fehlt im Repo`);
  }
  // Nichts von fremden Servern: keine Schrift, kein Stil, kein Skript
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(!/url\(\s*["']?https?:/i.test(css), 'styles.css lädt nichts von fremden Servern');
  assert.ok(!/<(script|link)[^>]+(src|href)="https?:/i.test(html), 'index.html lädt nichts von fremden Servern');
});

test('Manifest: nennt alle Quellen, kein Türkis mehr', () => {
  const m = JSON.parse(readFileSync(new URL('../manifest.webmanifest', import.meta.url), 'utf8'));
  for (const q of ['DAV', 'produktwarnung.eu', 'CPSC', 'Safety Gate']) assert.ok(m.description.includes(q), q);
  assert.notEqual(m.theme_color.toLowerCase(), '#006064');
  assert.notEqual(m.background_color.toLowerCase(), '#f0fafa');
});

test('Schweregrad und Kategorie: zugeordnete Meldungen zählen mit, es gilt die höchste Stufe', () => {
  const [k] = bildeKarten([{ ...h, severity: 'info', category: 'Bergsport' }, { ...d, severity: 'medium', category: 'PSAgA' }]);
  assert.equal(k.severity, 'medium');
  assert.ok(passtZurStufe(k, new Set(['medium'])) && passtZurStufe(k, new Set()) && !passtZurStufe(k, new Set(['high'])));
  assert.ok(passtZurKategorie(k, new Set(['PSAgA'])) && passtZurKategorie(k, new Set(['Bergsport'])) && !passtZurKategorie(k, new Set(['Arbeitssicherheit'])));
  // Die Zähler zeigen, was der Filter liefert
  assert.deepEqual(zaehle([k]), { byCategory: { Bergsport: 1, PSAgA: 1 }, bySeverity: { medium: 1 } });
});

test('Markenfilter: mitgenannte Marken zählen, mehrere gewählte Marken ergänzen sich', () => {
  const [k] = bildeKarten([{ ...h, brandKey: 'atomic', weitereMarken: [{ key: 'salomon', name: 'Salomon' }] }]);
  const key = (r) => r.brandKey;
  for (const m of ['salomon', 'atomic']) assert.ok(passtZuMarken(k, new Set([m]), key), m);
  assert.ok(passtZuMarken(k, new Set(), key), 'leere Auswahl zeigt alle');
  assert.ok(!passtZuMarken(k, new Set(['petzl']), key));
  assert.ok(passtZuMarken(k, new Set(['petzl', 'salomon']), key), 'eine der gewählten Marken genügt');
});

test('Markenregister: jede Karte zählt je Marke einmal, auch über zugeordnete Meldungen', () => {
  const key = (r) => r.brandKey;
  const karten = bildeKarten([
    { ...h, brandKey: 'petzl' },
    { ...d, brandKey: 'petzl' },                       // gleiche Marke auf derselben Karte: zählt nicht doppelt
    { ...h, id: 'a', brandKey: 'atomic', weitereMarken: [{ key: 'salomon', name: 'Salomon' }] },
    { ...d, id: 'a2', zuId: 'a', brandKey: 'armada' }, // zugeordnete Meldung nennt eine weitere Marke
    { ...h, id: 'p2', brandKey: 'petzl' },
  ]);
  assert.deepEqual(Object.fromEntries(zaehleMarken(karten, key)), { petzl: 2, atomic: 1, salomon: 1, armada: 1 });
  // Die Zahl im Register ist die Zahl, die der Filter zeigt
  for (const [m, n] of zaehleMarken(karten, key)) assert.equal(karten.filter((k) => passtZuMarken(k, new Set([m]), key)).length, n, m);
});

test('Register: Anfangsbuchstabe ohne Akzent, Ziffern und Zeichen unter „0–9“', () => {
  assert.equal(registerBuchstabe('Ocún'), 'O');
  assert.equal(registerBuchstabe('Ödlund'), 'O');
  assert.equal(registerBuchstabe('edelrid'), 'E');
  assert.equal(registerBuchstabe('5.10'), '0–9');
  assert.equal(registerBuchstabe(''), '0–9');
});

test('Neu seit dem letzten Besuch: es zählt das früheste bekannte Datum mit genauem Tag', () => {
  // Karte ohne eigenes Datum: das Datum der zugeordneten Meldung zählt (Edelrid-Hinweis, nur beim DAV datiert)
  const [ohne] = bildeKarten([{ ...h, date: null }, { ...d, date: '2026-05-08' }]);
  assert.equal(neuDatum(ohne), '2026-05-08');
  assert.ok(istNeu(ohne, '2026-05-01'));
  // Meldet eine zweite Stelle später nach, wird ein alter Rückruf nicht wieder neu
  const [nach] = bildeKarten([{ ...h, date: '2026-03-03' }, { ...d, date: '2026-03-26' }]);
  assert.equal(neuDatum(nach), '2026-03-03');
  assert.ok(!istNeu(nach, '2026-03-10'));
  // Hat die zugeordnete Meldung das frühere Datum, zählt dieses: der Rückruf stand schon in der Liste
  const [frueher] = bildeKarten([{ ...h, date: '2026-05-10' }, { ...d, date: '2026-05-08' }]);
  assert.equal(neuDatum(frueher), '2026-05-08');
  assert.ok(!istNeu(frueher, '2026-05-09'));
});

test('Neu: nur Jahr, nur Monat oder kein Datum gilt nie als neu; der Tag des Besuchs zählt mit', () => {
  const karte = (r) => bildeKarten([{ ...h, ...r }])[0];
  assert.equal(neuDatum(karte({ date: '2026-01-01', nurJahr: true })), null);
  assert.equal(neuDatum(karte({ date: '2026-06-01', nurMonat: true })), null);
  assert.equal(neuDatum(karte({ date: null })), null);
  assert.ok(!istNeu(karte({ date: '2026-06-01', nurMonat: true }), '2026-01-01'));
  // Karte nur mit Jahr, zugeordnete Meldung mit genauem Tag: der genaue Tag zählt
  const [k] = bildeKarten([{ ...h, date: '2026-01-01', nurJahr: true }, { ...d, date: '2026-04-02' }]);
  assert.equal(neuDatum(k), '2026-04-02');
  // Die Daten kennen nur den Tag: Was am Besuchstag nach dem Besuch dazukam, darf nicht untergehen
  const heute = karte({ date: '2026-12-12' });
  assert.ok(istNeu(heute, '2026-12-12'));
  assert.ok(istNeu(heute, '2026-12-11'));
  assert.ok(!istNeu(heute, '2026-12-13'));
  // Erster Besuch: nichts ist neu
  assert.ok(!istNeu(heute, null));
});

test('Besuch: erster Besuch ohne Bezug, Neuladen behält den Bezug, danach zählt der zuletzt gesehene Datenstand', () => {
  const t = (s) => new Date(s);
  const erster = schreibeBesuchFort(null, t('2026-12-01T08:00:00Z'), t('2026-12-01T06:50:00Z'));
  assert.equal(erster.seit, null);
  // Neuladen kurz danach: weiter erster Besuch, nichts wird fälschlich neu
  const neuGeladen = schreibeBesuchFort(erster.speichern, t('2026-12-01T08:05:00Z'), t('2026-12-01T06:50:00Z'));
  assert.equal(neuGeladen.seit, null);
  // Nächster Tag: Bezug ist der Stand der Daten, die am Vortag zu sehen waren, nicht die Uhrzeit des Besuchs
  const zweiter = schreibeBesuchFort(neuGeladen.speichern, t('2026-12-02T07:00:00Z'), t('2026-12-02T06:50:00Z'));
  assert.equal(zweiter.seit, '2026-12-01T06:50:00.000Z');
  // Neuladen im selben Besuch: Markierung bleibt, der Bezug wandert nicht auf „gerade eben“
  const wieder = schreibeBesuchFort(zweiter.speichern, t('2026-12-02T07:20:00Z'), t('2026-12-02T06:50:00Z'));
  assert.equal(wieder.seit, '2026-12-01T06:50:00.000Z');
  // Nach der Pause beginnt ein neuer Besuch
  const dritter = schreibeBesuchFort(wieder.speichern, new Date(t('2026-12-02T07:20:00Z').getTime() + BESUCH_PAUSE_MS), t('2026-12-02T06:50:00Z'));
  assert.equal(dritter.seit, '2026-12-02T06:50:00.000Z');
});

test('Besuch ohne Netz mit altem Datenstand: was dazwischen dazukam, bleibt beim nächsten Besuch neu', () => {
  const t = (s) => new Date(s);
  const online = schreibeBesuchFort(null, t('2026-12-01T08:00:00Z'), t('2026-12-01T06:50:00Z'));
  // 10.12. ohne Netz: zu sehen ist weiter der Stand vom 1.12.
  const offline = schreibeBesuchFort(online.speichern, t('2026-12-10T08:00:00Z'), t('2026-12-01T06:50:00Z'));
  assert.equal(offline.seit, '2026-12-01T06:50:00.000Z');
  // 12.12. wieder mit Netz: Bezug bleibt der 1.12., nicht der Besuch vom 10.12.
  const wieder = schreibeBesuchFort(offline.speichern, t('2026-12-12T08:00:00Z'), t('2026-12-12T06:50:00Z'));
  assert.equal(wieder.seit, '2026-12-01T06:50:00.000Z');
  assert.equal(JSON.parse(wieder.speichern).stand, '2026-12-12T06:50:00.000Z');
  // Ein älterer Stand (Cache) setzt den schon gesehenen Stand nicht zurück
  const alt = schreibeBesuchFort(wieder.speichern, t('2026-12-13T08:00:00Z'), t('2026-12-05T06:50:00Z'));
  assert.equal(JSON.parse(alt.speichern).stand, '2026-12-12T06:50:00.000Z');
});

test('Besuch: kaputter Speicherinhalt und verstellte Uhr brechen nichts', () => {
  const jetzt = new Date('2026-12-12T10:00:00Z');
  const stand = new Date('2026-12-12T07:00:00Z');
  for (const kaputt of ['', 'kein json', '{"letzter":"gestern"}', '[]', '42', '{"letzter":17}']) {
    const e = schreibeBesuchFort(kaputt, jetzt, stand);
    assert.equal(e.seit, null, kaputt);
    assert.deepEqual(JSON.parse(e.speichern), { letzter: '2026-12-12T10:00:00.000Z', seit: null, stand: '2026-12-12T07:00:00.000Z' }, kaputt);
  }
  // Letzter Besuch liegt in der Zukunft (Uhr zurückgestellt): Bezug höchstens jetzt, nie später
  const zukunft = schreibeBesuchFort(JSON.stringify({ letzter: '2027-01-01T00:00:00.000Z', seit: null }), jetzt, stand);
  assert.equal(zukunft.seit, '2026-12-12T10:00:00.000Z');
  // Laufender Besuch mit Bezug oder Stand in der Zukunft (Eintrag beschädigt): beides höchstens jetzt
  const kaputterBezug = schreibeBesuchFort(JSON.stringify({ letzter: '2026-12-12T09:55:00Z', seit: '2027-01-01T00:00:00Z', stand: '2027-01-01T00:00:00Z' }), jetzt, stand);
  assert.equal(kaputterBezug.seit, '2026-12-12T10:00:00.000Z');
  assert.equal(JSON.parse(kaputterBezug.speichern).stand, '2026-12-12T10:00:00.000Z');
  // Stand der Daten fehlt, ist unlesbar oder liegt in der Zukunft: es gilt die Uhrzeit des Besuchs
  for (const s of [undefined, null, new Date('unsinn'), new Date('2027-01-01T00:00:00Z')]) {
    assert.equal(JSON.parse(schreibeBesuchFort(null, jetzt, s).speichern).stand, '2026-12-12T10:00:00.000Z');
  }
  // Eintrag ohne Stand: Bezug ist das letzte Laden
  assert.equal(schreibeBesuchFort(JSON.stringify({ letzter: '2026-12-01T08:00:00.000Z', seit: null }), jetzt, stand).seit, '2026-12-01T08:00:00.000Z');
});

test('Tag aus der Adresszeile: nur echte Kalendertage', () => {
  assert.ok(gueltigerTag('2026-05-01'));
  assert.ok(gueltigerTag('2024-02-29'));
  for (const s of ['2026-02-31', '2026-13-01', '2026-5-1', '01.05.2026', '', null, undefined, '2026-05-01T10:00']) assert.ok(!gueltigerTag(s), String(s));
});

test('Service Worker: hält die Icons des Manifests vor und räumt nur eigene Caches auf', async () => {
  const quelltext = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  const manifest = JSON.parse(readFileSync(new URL('../manifest.webmanifest', import.meta.url), 'utf8'));
  for (const icon of manifest.icons) assert.ok(quelltext.includes(`'${icon.src}'`), `${icon.src} fehlt in APP_SHELL`);

  // Aktivierung nachstellen: Cache Storage gilt für die ganze Adresse, also auch für andere Apps dort
  const lager = new Map([
    ['rueckrufe-v4', new Map([['./data/recalls.json', 'alte daten'], ['./app.js', 'alt']])],
    ['andere-app', new Map([['./index.html', 'fremd'], ['./data/recalls.json', 'fremde daten']])],
  ]);
  const caches = {
    keys: async () => [...lager.keys()],
    open: async (name) => {
      if (!lager.has(name)) lager.set(name, new Map());
      const c = lager.get(name);
      return { match: async (k) => c.get(k), put: async (k, v) => { c.set(k, v); }, add: async () => {} };
    },
    delete: async (name) => lager.delete(name),
  };
  const lauscher = {};
  const self = { addEventListener: (art, fn) => { lauscher[art] = fn; }, skipWaiting() {}, clients: { claim: async () => {} }, location: { origin: 'https://beispiel.invalid' } };
  new Function('self', 'caches', quelltext)(self, caches);
  let fertig;
  lauscher.activate({ waitUntil: (p) => { fertig = p; } });
  await fertig;
  const name = quelltext.match(/const CACHE = '([^']+)'/)[1];
  assert.deepEqual([...lager.keys()].sort(), ['andere-app', name].sort());
  assert.equal(lager.get(name).get('./data/recalls.json'), 'alte daten');
});

test('Karte mit bloßer Jahreszahl: sortiert nach der frühesten Meldung', () => {
  const [k] = bildeKarten([{ ...h, date: '2025-01-01', nurJahr: true }, d]);
  assert.equal(sortierDatum(k), '2025-03-13');
});

test('Adresszeile nur bei gekürztem Titel und nur, wenn sie etwas Neues sagt', () => {
  const r = (title, suchworte) => adressHinweis({ title, suchworte });
  assert.equal(r('UIAA warnt vor starkem Verschleiß bei… – Warnhinweis', 'uiaa warnt vor starkem verschleiss bei canyoning gurten'), 'uiaa warnt vor starkem verschleiss bei canyoning gurten');
  assert.equal(r('GRIVEL Steigeisen: Sicherheitswarnung zu EVO-Kipphebel und…', 'sicherheitswarnung grivel steigeisen'), '');
  assert.equal(r('Skitourenbindungen von Atomic – Rückruf', 'rueckruf atomic armada'), '');
  assert.equal(r('Update…'), '');
});

test('Frühere Meldungen des Herstellers stehen getrennt von denen anderer Quellen', () => {
  const eigen = { ...h, id: 'h1', zuId: 'h', date: '2025-02-20' };
  const karte = (...auch) => bildeKarten([h, ...auch])[0];
  const t = teileAuch(karte(eigen, d));
  assert.deepEqual([t.eigene.map((r) => r.id), t.andere.map((r) => r.id)], [['h1'], ['d']]);
  assert.equal(auchHinweis(karte()), '');
  assert.equal(auchHinweis(karte(d)), 'Auch bei einer weiteren Quelle gemeldet');
  assert.equal(auchHinweis(karte(d, { ...d, id: 'd2', source: 'Produktwarnung' })), 'Auch bei 2 weiteren Quellen gemeldet');
  // Zwei Meldungen derselben Stelle sind eine Quelle
  assert.equal(auchHinweis(karte(d, { ...d, id: 'd2' })), 'Auch bei einer weiteren Quelle gemeldet');
  assert.equal(auchHinweis(karte(eigen)), 'Eine frühere Meldung des Herstellers');
  assert.equal(auchHinweis(karte(eigen, { ...eigen, id: 'h2' })), '2 frühere Meldungen des Herstellers');
  assert.equal(auchHinweis(karte(eigen, d)), 'Eine frühere Meldung des Herstellers, auch bei einer weiteren Quelle gemeldet');
});

test('Neu: meldet der Hersteller selbst nach, gilt die Karte wieder als neu', () => {
  const erste = { ...h, id: 'h1', zuId: 'h', date: '2026-09-29' };
  const [k] = bildeKarten([{ ...h, date: '2026-10-06' }, erste, { ...d, date: '2026-09-30' }]);
  assert.equal(neuDatum(k), '2026-10-06');
  assert.ok(istNeu(k, '2026-10-02'));
  assert.ok(!istNeu(k, '2026-10-07'));
});
