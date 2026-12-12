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
  return karten;
}

/** Datum einer Karte für die Reihenfolge: ohne eigenes Datum zählt die früheste zugeordnete Meldung. */
export function sortierDatum(karte) {
  return karte.date || karte.auch.map((r) => r.date).filter(Boolean).sort()[0] || null;
}

// Umlaute wie in Adressen (ae, oe, ue), Akzente weg: „Gerät“ findet „geraet“, „Ocun“ findet „Ocún“.
const falten = (s) => String(s || '').normalize('NFC').toLowerCase()
  .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .normalize('NFD').replace(/[̀-ͯ]/g, '');

const texte = (r) => [r.title, r.manufacturerName || r.manufacturer, r.summary, r.suchworte, ...(Array.isArray(r.products) ? r.products : [])];

/** Jedes Wort muss vorkommen, egal wo auf der Karte und in welcher Reihenfolge („Petzl Newton“). */
export function passtZurSuche(karte, suche) {
  const heuhaufen = falten([karte, ...karte.auch].flatMap(texte).filter(Boolean).join(' '));
  // Zahlen nur als ganze Zahl: „Dragon 4“ soll nicht „24/01/2011“ treffen
  const zahlen = heuhaufen.match(/\d+/g) || [];
  return falten(suche).split(/\s+/).filter(Boolean)
    .every((w) => (/^\d+$/.test(w) ? zahlen.includes(w) : heuhaufen.includes(w)));
}

export function passtZurQuelle(karte, label) {
  return !label || [karte, ...karte.auch].some((r) => r.sourceLabel === label);
}

/** „14. Juni 2026“; ist nur Monat oder Jahr bekannt, kein erfundener Tag. */
export function formatDatum({ date, nurJahr, nurMonat }) {
  if (!date) return 'Datum unbekannt';
  if (nurJahr) return date.slice(0, 4);
  const d = new Date(date + 'T00:00:00');
  if (Number.isNaN(d.getTime())) return 'Datum unbekannt';
  return d.toLocaleDateString('de-DE', { ...(nurMonat ? {} : { day: 'numeric' }), month: 'long', year: 'numeric' });
}
