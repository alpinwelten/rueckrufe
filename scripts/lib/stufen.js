// stufen.js — geprüfte Gefahrenstufen aus data/gefahrenstufen.json (von Hand gepflegt).
// Hersteller, DAV und produktwarnung.eu liefern dem Datenlauf nur den Titel. Ein Nutzungsstopp steht oft erst
// im Text der Meldung. Die Liste hält mit Zitat fest, was dort steht. Regel (Markus, 13.12.2026): Akute Gefahr ist
// ein sofortiger Nutzungsstopp UND genannte Lebensgefahr oder schwere Verletzung. Die Liste senkt die Stufe nie.
import { kennung } from './taxonomy.js';

const text = (s) => typeof s === 'string' && s.trim().length > 0;

// Sofort nicht mehr benutzen: ganz oder bis zur bestandenen Prüfung. Alles andere ist kein Nutzungsstopp.
const STOPP = new Set(['ja', 'bis-pruefung']);
const WERTE = new Set([...STOPP, 'erst-pruefen', 'nein', 'unklar']);

const istAkut = (e) => STOPP.has(e.stopp) && e.lebensgefahr;
const gewicht = (e) => (istAkut(e) ? 2 : STOPP.has(e.stopp) ? 1 : 0);

function mangel(e) {
  if (!e || !text(e.id) || !text(e.original) || !WERTE.has(e.stopp) || typeof e.lebensgefahr !== 'boolean') return 'unvollständig';
  if (STOPP.has(e.stopp) && !text(e.beleg)) return 'Nutzungsstopp ohne Beleg';
  if (istAkut(e) && !text(e.belegGefahr)) return 'Lebensgefahr ohne Beleg';
  return '';
}

/** Liest die Liste. Unbrauchbares kommt nach `fehler` und hält den Datenlauf nicht an. */
export function leseStufen(inhalt) {
  let daten;
  try { daten = JSON.parse(inhalt); } catch (e) { return { liste: [], fehler: [`nicht lesbar: ${e.message}`] }; }
  if (!Array.isArray(daten)) return { liste: [], fehler: ['keine Liste'] };
  const nachId = new Map();
  const fehler = [];
  for (const e of daten) {
    const grund = mangel(e);
    if (grund) { fehler.push(`${grund}: ${JSON.stringify(e)}`); continue; }
    const da = nachId.get(kennung(e.id));
    if (da) fehler.push(`mehrere Einträge zur selben Meldung: ${JSON.stringify(e)}`);
    // Im Zweifel gilt der strengere Eintrag, bis die Liste berichtigt ist.
    if (!da || gewicht(e) > gewicht(da)) nachId.set(kennung(e.id), e);
  }
  return { liste: [...nachId.values()], fehler };
}

/**
 * Ist die Liste fehlerhaft, gilt der letzte Lauf weiter: Ein Tippfehler darf keine Warnung löschen.
 * Rot wird der Lauf trotzdem (scripts/pruefe-stufen.js).
 */
export function mitLetztemStand({ liste, fehler }, vorher) {
  if (!fehler.length) return liste;
  const da = new Set(liste.map((e) => kennung(e.id)));
  return [...liste, ...vorher.filter((r) => STOPP.has(r.nutzungsstopp) && !da.has(kennung(r.id)))
    .map((r) => ({ id: r.id, original: r.title, stopp: r.nutzungsstopp, lebensgefahr: Boolean(r.stufeQuelle) }))];
}

/**
 * Setzt `nutzungsstopp` und die Stufe bei jedem Lauf neu; `stufeQuelle` ist die Stufe, die ohne die Liste gälte.
 * `veraltet`: Titel oder Datei haben sich seit der Prüfung geändert. Anders als beim Kurztitel bleibt die
 * Einstufung dann bestehen: Eine zu hohe Stufe schadet weniger als eine verschwundene Warnung.
 * `ungeprueft`: Meldungen, deren Stufe allein aus dem Titel stammt. CPSC liefert den Text mit.
 */
export function setzeStufen(records, liste) {
  const nachId = new Map(liste.map((e) => [kennung(e.id), e]));
  const veraltet = [];
  const ungeprueft = [];
  for (const r of records) {
    if (r.stufeQuelle) r.severity = r.stufeQuelle; // steht bei übernommenen Meldungen aus dem letzten Lauf
    delete r.stufeQuelle;
    delete r.nutzungsstopp;
    const e = nachId.get(kennung(r.id));
    if (!e) {
      if (r.severity !== 'high' && r.source !== 'CPSC') ungeprueft.push(r);
      continue;
    }
    if (e.original !== r.title || e.id !== r.id) veraltet.push({ alt: e.original, neu: r.title });
    if (STOPP.has(e.stopp)) r.nutzungsstopp = e.stopp;
    if (istAkut(e) && r.severity !== 'high') {
      r.stufeQuelle = r.severity;
      r.severity = 'high';
    }
  }
  return { veraltet, ungeprueft };
}
