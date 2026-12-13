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
const RANG = { ja: 2, 'bis-pruefung': 1 };

// Zwei Einträge zu einem Rückruf: je Angabe die strengere, mit ihrem Zitat.
function strenger(a, b) {
  const s = (RANG[b.stopp] || 0) > (RANG[a.stopp] || 0) ? b : a;
  const g = b.lebensgefahr && !a.lebensgefahr ? b : a;
  return { ...a, stopp: s.stopp, beleg: s.beleg, lebensgefahr: g.lebensgefahr, belegGefahr: g.belegGefahr };
}

function mangel(e) {
  if (!e || !text(e.id) || !text(e.original) || !WERTE.has(e.stopp) || typeof e.lebensgefahr !== 'boolean') return 'unvollständig';
  if (e.id !== e.id.trim()) return 'Leerzeichen in der Kennung';
  if (STOPP.has(e.stopp) && !text(e.beleg)) return 'Nutzungsstopp ohne Beleg';
  if (istAkut(e) && !text(e.belegGefahr)) return 'Lebensgefahr ohne Beleg';
  return '';
}

/** Liest die Liste. Unbrauchbares kommt nach `fehler` und hält den Datenlauf nicht an. */
export function leseStufen(inhalt) {
  let daten;
  try { daten = JSON.parse(inhalt); } catch (e) { return { liste: [], fehler: [`nicht lesbar: ${e.message}`] }; }
  if (!Array.isArray(daten)) return { liste: [], fehler: ['keine Liste'] };
  if (!daten.length) return { liste: [], fehler: ['Liste ist leer'] };
  const nachId = new Map();
  const fehler = [];
  for (const e of daten) {
    const grund = mangel(e);
    if (grund) { fehler.push(`${grund}: ${JSON.stringify(e)}`); continue; }
    const da = nachId.get(kennung(e.id));
    if (da) fehler.push(`mehrere Einträge zur selben Meldung: ${JSON.stringify(e)}`);
    // Im Zweifel gilt die strengere Angabe, bis die Liste berichtigt ist.
    nachId.set(kennung(e.id), da ? strenger(da, e) : e);
  }
  return { liste: [...nachId.values()], fehler };
}

const kennungen = (r) => [...new Set([r.id, ...(r.sources || []).map((q) => q.id)].filter(Boolean).map(kennung))];

/** Einträge, zu denen es keine Meldung gibt: meist ein Tippfehler in der Kennung, denn Meldungen verschwinden nicht. */
export function verwaiste(liste, records) {
  const da = new Set(records.flatMap(kennungen));
  return liste.filter((e) => !da.has(kennung(e.id)));
}

/**
 * Ist die Liste fehlerhaft, gilt der letzte Lauf weiter, auch gegen einen schwächeren Eintrag: Ein Tippfehler
 * darf keine Warnung löschen. Rot wird der Lauf trotzdem (scripts/pruefe-stufen.js).
 */
export function mitLetztemStand({ liste, fehler }, vorher) {
  if (!fehler.length) return liste;
  const nachId = new Map(liste.map((e) => [kennung(e.id), e]));
  for (const r of vorher) {
    if (r.source === 'CPSC' || !STOPP.has(r.nutzungsstopp)) continue;
    const alt = { id: r.id, original: r.title, stopp: r.nutzungsstopp, lebensgefahr: r.severity === 'high' };
    const da = nachId.get(kennung(r.id));
    nachId.set(kennung(r.id), da ? strenger(da, alt) : alt);
  }
  return [...nachId.values()];
}

/**
 * Setzt `nutzungsstopp` und die Stufe bei jedem Lauf neu; `stufeQuelle` ist die Stufe, die ohne die Liste gälte.
 * `veraltet`: Titel oder Datei haben sich seit der Prüfung geändert. Anders als beim Kurztitel bleibt die
 * Einstufung dann bestehen: Eine zu hohe Stufe schadet weniger als eine verschwundene Warnung.
 * `ungeprueft`: Meldungen ohne Eintrag, deren Stufe allein aus dem Titel stammt. CPSC liefert den Text mit.
 * Verschmilzt eine Meldung mit der einer anderen Quelle (dedupe), steht ihre Kennung nur noch in `sources`.
 */
export function setzeStufen(records, liste) {
  const nachId = new Map(liste.map((e) => [kennung(e.id), e]));
  const veraltet = [];
  const ungeprueft = [];
  for (const r of records) {
    if (r.stufeQuelle) r.severity = r.stufeQuelle; // steht bei übernommenen Meldungen aus dem letzten Lauf
    delete r.stufeQuelle;
    if (r.source !== 'CPSC') delete r.nutzungsstopp; // bei CPSC stammt er aus der Meldung selbst
    const eigener = nachId.get(kennung(r.id));
    const treffer = kennungen(r).map((id) => nachId.get(id)).filter(Boolean);
    if (!treffer.length) {
      if (r.source !== 'CPSC') ungeprueft.push(r);
      continue;
    }
    const e = treffer.reduce(strenger);
    if (eigener && (eigener.original !== r.title || eigener.id !== r.id)) veraltet.push({ alt: eigener.original, neu: r.title });
    if ((RANG[e.stopp] || 0) > (RANG[r.nutzungsstopp] || 0)) r.nutzungsstopp = e.stopp;
    if (istAkut(e) && r.severity !== 'high') {
      r.stufeQuelle = r.severity;
      r.severity = 'high';
    }
  }
  return { veraltet, ungeprueft };
}
