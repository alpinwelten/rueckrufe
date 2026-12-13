// karten.js — Anzeige-Logik ohne DOM, damit sie mit „node --test“ prüfbar ist (test/karten.test.js).

/**
 * Macht aus Meldungen Karten. Eine Meldung mit zuId steht in `auch` auf ihrer Zielkarte.
 * Fehlt das Ziel oder ist es selbst zugeordnet, bleibt sie eine eigene Karte: nichts verschwindet.
 */
export function bildeKarten(meldungen) {
  const ziele = new Map(meldungen.filter((r) => !r.zuId).map((r) => [r.id, { ...r, auch: [] }]));
  const karten = [];
  for (const r of meldungen) {
    if (!r.zuId) karten.push(ziele.get(r.id));
    else if (ziele.has(r.zuId)) ziele.get(r.zuId).auch.push(r);
    else karten.push({ ...r, auch: [] });
  }
  // Nennt eine Quelle den Rückruf nur „Überprüfung“, gilt die höhere Stufe der anderen.
  for (const k of karten) {
    for (const r of k.auch) if ((STUFEN[r.severity] || 0) > (STUFEN[k.severity] || 0)) k.severity = r.severity;
    // Ebenso der Nutzungsstopp: Er kann in einer früheren Meldung stehen, etwa wenn die jüngste nur eine Montageanleitung ist.
    const stopp = [k, ...k.auch].map((r) => r.nutzungsstopp);
    if (stopp.includes('ja')) k.nutzungsstopp = 'ja';
    else if (stopp.includes('bis-pruefung')) k.nutzungsstopp = 'bis-pruefung';
  }
  return karten;
}

const STUFEN = { info: 1, medium: 2, high: 3 };

/** Satz zum geprüften Nutzungsstopp; leer, wenn keiner verlangt ist. Betroffen sind oft nur einzelne Chargen. */
export function stoppHinweis(karte) {
  const wo = `Welche das sind, steht in ${karte.auch?.length ? 'den Meldungen' : 'der Meldung'}.`;
  if (karte.nutzungsstopp === 'ja') return `Betroffene Produkte sofort nicht mehr benutzen. ${wo}`;
  if (karte.nutzungsstopp === 'bis-pruefung') return `Betroffene Produkte sofort nicht mehr benutzen, erst nach bestandener Prüfung wieder. ${wo}`;
  return '';
}

/** Zugeordnete Meldungen getrennt: frühere des Herstellers selbst (gleiche Quelle wie die Karte) und die anderer Quellen. */
export function teileAuch(karte) {
  return { eigene: karte.auch.filter((r) => r.source === karte.source), andere: karte.auch.filter((r) => r.source !== karte.source) };
}

/** Hinweis in der zugeklappten Zeile; leer, wenn es nur eine Meldung gibt. */
export function auchHinweis(karte) {
  const { eigene, andere } = teileAuch(karte);
  const quellen = new Set(andere.map((r) => r.source)).size; // zwei Meldungen des DAV sind eine Quelle
  const bei = quellen === 1 ? 'bei einer weiteren Quelle gemeldet' : `bei ${quellen} weiteren Quellen gemeldet`;
  if (!eigene.length) return andere.length ? `Auch ${bei}` : '';
  const selbst = eigene.length === 1 ? 'Eine frühere Meldung des Herstellers' : `${eigene.length} frühere Meldungen des Herstellers`;
  return andere.length ? `${selbst}, auch ${bei}` : selbst;
}

/** Titel einer Karte: der geprüfte deutsche Kurztitel, sonst der Originaltitel. `original` nur, wenn es einen Kurztitel gibt. */
export function kartenTitel(karte) {
  const original = karte.title || 'Ohne Titel';
  const kurz = typeof karte.kurztitel === 'string' && karte.kurztitel.trim();
  return kurz ? { titel: kurz, original } : { titel: original, original: '' };
}

/** Datum einer Karte für die Reihenfolge: ohne eigenes Datum (oder nur mit Jahr) zählt die früheste zugeordnete Meldung. */
export function sortierDatum(karte) {
  const eigenes = karte.nurJahr ? null : karte.date;
  return eigenes || karte.auch.map((r) => r.date).filter(Boolean).sort()[0] || karte.date || null;
}

// Umlaute wie in Adressen (ae, oe, ue), Akzente weg: „Gerät“ findet „geraet“, „Ocun“ findet „Ocún“.
const falten = (s) => String(s || '').normalize('NFC').toLowerCase()
  .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .normalize('NFD').replace(/[̀-ͯ]/g, '');

const texte = (r) => [r.kurztitel, r.title, r.manufacturerName || r.manufacturer, r.summary, r.suchworte, ...(Array.isArray(r.products) ? r.products : [])];

/** Der DAV kürzt lange Titel mitten im Satz; das Produkt steht dann oft nur in der Adresse. Leer, wenn sie nichts Neues sagt. */
export function adressHinweis({ title, suchworte }) {
  if (!suchworte || !/…/.test(title)) return '';
  const imTitel = new Set(falten(title).match(/[a-z0-9]+/g));
  return (falten(suchworte).match(/[a-z0-9]+/g) || []).some((w) => !imTitel.has(w)) ? suchworte : '';
}

/** Jedes Wort muss vorkommen, egal wo auf der Karte und in welcher Reihenfolge („Petzl Newton“). */
export function passtZurSuche(karte, suche) {
  const heuhaufen = falten([karte, ...karte.auch].flatMap(texte).filter(Boolean).join(' '));
  // Zahlen nur als ganze Zahl: „Dragon 4“ soll nicht „24/01/2011“ treffen
  const zahlen = heuhaufen.match(/\d+/g) || [];
  return falten(suche).split(/\s+/).filter(Boolean)
    .every((w) => (/^\d+$/.test(w) ? zahlen.includes(w) : heuhaufen.includes(w)));
}

// Alle Filter treffen auch zugeordnete Meldungen; leere Auswahl = alle.
export function passtZurQuelle(karte, label) {
  return !label || [karte, ...karte.auch].some((r) => r.sourceLabel === label);
}

/** Alle Marken einer Karte: eigene, nur mitgenannte („Atomic, Salomon“) und die der zugeordneten Meldungen. schluessel(r): Markenschlüssel einer Meldung. */
const markenDerKarte = (karte, schluessel) => new Set([karte, ...karte.auch]
  .flatMap((r) => [schluessel(r), ...(Array.isArray(r.weitereMarken) ? r.weitereMarken : []).map((m) => m.key)]));

/** Markenregister: mehrere Marken wählbar, eine davon genügt. */
export function passtZuMarken(karte, marken, schluessel) {
  if (!marken.size) return true;
  for (const m of markenDerKarte(karte, schluessel)) if (marken.has(m)) return true;
  return false;
}

/** Zahl der Karten je Marke, so wie der Markenfilter sie zeigt. */
export function zaehleMarken(karten, schluessel) {
  const zahl = new Map();
  for (const k of karten) for (const m of markenDerKarte(k, schluessel)) zahl.set(m, (zahl.get(m) || 0) + 1);
  return zahl;
}

/** Anfangsbuchstabe fürs Register: „Ocún“ und „Ödlund“ unter O, alles andere unter „0–9“. */
export function registerBuchstabe(name) {
  const c = String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').charAt(0).toUpperCase();
  return /^[A-Z]$/.test(c) ? c : '0–9';
}

export const passtZurStufe = (karte, stufen) => !stufen.size || stufen.has(karte.severity);

const kategorien = (karte) => new Set([karte, ...karte.auch].map((r) => r.category));
export const passtZurKategorie = (karte, gewaehlt) => !gewaehlt.size || [...kategorien(karte)].some((k) => gewaehlt.has(k));

/** Zähler für die Kopfzeile: so viele Karten, wie der jeweilige Filter zeigt. */
export function zaehle(karten) {
  const byCategory = {};
  const bySeverity = {};
  for (const k of karten) {
    for (const c of kategorien(k)) byCategory[c] = (byCategory[c] || 0) + 1;
    bySeverity[k.severity] = (bySeverity[k.severity] || 0) + 1;
  }
  return { byCategory, bySeverity };
}

/** „14. Juni 2026“; ist nur Monat oder Jahr bekannt, kein erfundener Tag. */
export function formatDatum({ date, nurJahr, nurMonat }) {
  if (!date) return 'Datum unbekannt';
  if (nurJahr) return date.slice(0, 4);
  const d = new Date(date + 'T00:00:00');
  if (Number.isNaN(d.getTime())) return 'Datum unbekannt';
  return d.toLocaleDateString('de-DE', { ...(nurMonat ? {} : { day: 'numeric' }), month: 'long', year: 'numeric' });
}

/* ---------- Neu seit dem letzten Besuch ---------- */

/**
 * Tag (JJJJ-MM-TT), an dem ein Rückruf zum ersten Mal gemeldet war: das früheste Datum der Karte und ihrer
 * zugeordneten Meldungen. Nur Daten mit genauem Tag; ohne ein solches Datum null (gilt nie als neu).
 * Meldet eine zweite Stelle später nach, bleibt es beim ersten Datum. Meldet der Hersteller selbst nach
 * (etwa erst Warnung, dann Austausch), zählt seine jüngste Meldung: Sie führt die Karte.
 */
export function neuDatum(karte) {
  const tage = [karte, ...(teileAuch(karte).eigene.length ? [] : karte.auch)]
    .filter((r) => typeof r.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.date) && !r.nurJahr && !r.nurMonat)
    .map((r) => r.date);
  return tage.length ? tage.sort()[0] : null;
}

/**
 * Neu seit dem letzten Besuch (seitTag als JJJJ-MM-TT, null = erster Besuch). Der Besuchstag zählt mit: Die Daten
 * kennen nur den Tag, und was am selben Tag nach dem Besuch dazukam, soll lieber zweimal als gar nicht markiert sein.
 */
export function istNeu(karte, seitTag) {
  const d = neuDatum(karte);
  return Boolean(seitTag && d && d >= seitTag);
}

/** Echter Kalendertag in der Form JJJJ-MM-TT (für ?seit=); „2026-02-31“ fällt durch. */
export function gueltigerTag(text) {
  if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const d = new Date(text + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text;
}

/** So lange gilt wiederholtes Laden als derselbe Besuch (Neuladen, kurz die App gewechselt). */
export const BESUCH_PAUSE_MS = 30 * 60 * 1000;

/**
 * Schreibt den Besuch fort. gespeichert: Text aus dem Gerät (JSON mit drei Zeitstempeln) oder null; jetzt: Date;
 * stand: Date, Stand der Daten, die gerade zu sehen sind (meta.generatedAt).
 * Liefert { seit, speichern }: seit ist der Bezug für „neu“ (ISO-Zeit, null beim ersten Besuch), speichern der
 * neue Text fürs Gerät. Innerhalb eines Besuchs bleibt der Bezug stehen, sonst wäre die Markierung nach dem
 * Neuladen weg. Nach der Pause wird der zuletzt gesehene Datenstand zum Bezug, nicht die Uhrzeit des Besuchs:
 * Wer ohne Netz einen alten Stand sah, hat nichts Neueres gesehen.
 */
export function schreibeBesuchFort(gespeichert, jetzt, stand, pauseMs = BESUCH_PAUSE_MS) {
  let alt = null;
  try { alt = JSON.parse(gespeichert); } catch { /* unlesbar: wie erster Besuch */ }
  if (!alt || typeof alt !== 'object') alt = {};
  const jetztMs = jetzt.getTime();
  // Zeit aus dem Gerät lesen; nie in der Zukunft (Uhr verstellt, Eintrag beschädigt)
  const zeit = (s) => {
    const t = typeof s === 'string' ? Date.parse(s) : NaN;
    return Number.isFinite(t) ? Math.min(t, jetztMs) : null;
  };
  const letzter = zeit(alt.letzter);
  const gesehen = zeit(alt.stand);
  let seit = null;
  if (letzter !== null) {
    const laeuft = Date.parse(alt.letzter) <= jetztMs && jetztMs - letzter < pauseMs;
    seit = laeuft ? zeit(alt.seit) : (gesehen ?? letzter);
  }
  const standMs = stand instanceof Date && Number.isFinite(stand.getTime()) ? Math.min(stand.getTime(), jetztMs) : jetztMs;
  const iso = (ms) => (ms === null ? null : new Date(ms).toISOString());
  return {
    seit: iso(seit),
    speichern: JSON.stringify({ letzter: jetzt.toISOString(), seit: iso(seit), stand: iso(Math.max(gesehen ?? 0, standMs)) }),
  };
}
