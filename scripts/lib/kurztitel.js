// kurztitel.js — deutsche Kurztitel „Produkt: Mangel“ aus data/kurztitel.json (von Hand gepflegt).
// Jeder Eintrag ist gegen die Originalmeldung geprüft und gilt nur für genau diesen Originaltitel:
// Ändert die Quelle ihn, zeigt die App wieder das Original, bis der Kurztitel neu geprüft ist.
import { kennung } from './taxonomy.js';

const text = (s) => typeof s === 'string' && s.trim().length > 0;

const FORM = /^[^:]{3,}: [^:]{8,}$/;
const MAX_ZEICHEN = 110;

function mangel(e) {
  if (!e || !text(e.id) || !text(e.original) || !text(e.kurz)) return 'unvollständig';
  if (!FORM.test(e.kurz)) return 'nicht in der Form „Produkt: Mangel“';
  if (e.kurz.length > MAX_ZEICHEN) return `${e.kurz.length} Zeichen, erlaubt sind ${MAX_ZEICHEN}`;
  return '';
}

/** Liest die Liste. Unbrauchbares kommt nach `fehler` und hält den Datenlauf nicht an. */
export function leseKurztitel(inhalt) {
  let daten;
  try { daten = JSON.parse(inhalt); } catch (e) { return { liste: [], fehler: [`nicht lesbar: ${e.message}`] }; }
  if (!Array.isArray(daten)) return { liste: [], fehler: ['keine Liste'] };
  const anzahl = new Map();
  for (const e of daten) if (text(e?.id)) anzahl.set(kennung(e.id), (anzahl.get(kennung(e.id)) || 0) + 1);
  const liste = [];
  const fehler = [];
  for (const e of daten) {
    // Bei zwei Einträgen zur selben Meldung ist offen, welcher stimmt: dann gilt keiner.
    const grund = mangel(e) || (anzahl.get(kennung(e.id)) > 1 ? 'mehrere Einträge zur selben Meldung' : '');
    if (grund) fehler.push(`${grund}: ${JSON.stringify(e)}`);
    else liste.push({ ...e, kurz: e.kurz.normalize('NFC') });
  }
  return { liste, fehler };
}

/**
 * Setzt `kurztitel` bei jedem Lauf neu. `veraltet`: Einträge, deren Originaltitel sich geändert hat oder
 * deren Datei der Hersteller neu hochgeladen hat (anderes `v=`, der Inhalt kann ein anderer sein).
 */
export function setzeKurztitel(records, liste) {
  const nachId = new Map(liste.map((e) => [kennung(e.id), e]));
  const veraltet = [];
  for (const r of records) {
    delete r.kurztitel; // steht bei übernommenen Meldungen aus dem letzten Lauf
    const e = nachId.get(kennung(r.id));
    if (!e) continue;
    if (e.original === r.title && e.id === r.id) r.kurztitel = e.kurz;
    else veraltet.push({ kurz: e.kurz, neu: r.title });
  }
  return { veraltet };
}
