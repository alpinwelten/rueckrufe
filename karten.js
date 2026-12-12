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
  }
  return karten;
}

const STUFEN = { info: 1, medium: 2, high: 3 };

/** Datum einer Karte für die Reihenfolge: ohne eigenes Datum (oder nur mit Jahr) zählt die früheste zugeordnete Meldung. */
export function sortierDatum(karte) {
  const eigenes = karte.nurJahr ? null : karte.date;
  return eigenes || karte.auch.map((r) => r.date).filter(Boolean).sort()[0] || karte.date || null;
}

// Umlaute wie in Adressen (ae, oe, ue), Akzente weg: „Gerät“ findet „geraet“, „Ocun“ findet „Ocún“.
const falten = (s) => String(s || '').normalize('NFC').toLowerCase()
  .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .normalize('NFD').replace(/[̀-ͯ]/g, '');

const texte = (r) => [r.title, r.manufacturerName || r.manufacturer, r.summary, r.suchworte, ...(Array.isArray(r.products) ? r.products : [])];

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

/** schluessel(r): Markenschlüssel einer Meldung. Auch nur mitgenannte Marken zählen („Atomic, Salomon“). */
export function passtZurMarke(karte, marke, schluessel) {
  return !marke || [karte, ...karte.auch].some((r) => schluessel(r) === marke || (r.weitereMarken || []).some((m) => m.key === marke));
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
