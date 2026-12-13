// kurztitel.js — deutsche Kurztitel „Produkt: Mangel“ aus data/kurztitel.json (von Hand gepflegt).
// Jeder Eintrag ist gegen die Originalmeldung geprüft und gilt nur für genau diesen Originaltitel:
// Ändert die Quelle ihn, zeigt die App wieder das Original, bis der Kurztitel neu geprüft ist.
import { kennung } from './taxonomy.js';

const text = (s) => typeof s === 'string' && s.trim().length > 0;

/** Liest die Liste. Unbrauchbares kommt nach `fehler` und hält den Datenlauf nicht an. */
export function leseKurztitel(inhalt) {
  let daten;
  try { daten = JSON.parse(inhalt); } catch (e) { return { liste: [], fehler: [`nicht lesbar: ${e.message}`] }; }
  if (!Array.isArray(daten)) return { liste: [], fehler: ['keine Liste'] };
  const gut = (e) => !!e && text(e.id) && text(e.original) && text(e.kurz);
  return { liste: daten.filter(gut), fehler: daten.filter((e) => !gut(e)).map((e) => `unvollständig: ${JSON.stringify(e)}`) };
}

/** Setzt `kurztitel` bei jedem Lauf neu. `veraltet`: Einträge, deren Originaltitel sich geändert hat. */
export function setzeKurztitel(records, liste) {
  const nachId = new Map(liste.map((e) => [kennung(e.id), e]));
  const veraltet = [];
  for (const r of records) {
    delete r.kurztitel; // steht bei übernommenen Meldungen aus dem letzten Lauf
    const e = nachId.get(kennung(r.id));
    if (!e) continue;
    if (e.original === r.title) r.kurztitel = e.kurz;
    else veraltet.push({ kurz: e.kurz, neu: r.title });
  }
  return { veraltet };
}
