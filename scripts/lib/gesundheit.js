// gesundheit.js — erkennt ausgefallene Quellen und hält bekannte Rückrufe fest.
// Reine Funktionen ohne Netz und Dateizugriff (siehe test/quellen.test.js).
import { dedupe, kennung, attachKnownBrand } from './taxonomy.js';

// Einzelne Ausfälle (Proxy sperrt kurz, Seite antwortet nicht) heilen meist beim
// nächsten Lauf. Alarm gibt es erst, wenn eine Quelle länger als 48 h ausfällt.
export const ALARM_NACH_H = 48;

// EU-Relevanz: alle Hersteller- und Sammlungs-Einträge, CPSC nur mit bekannter,
// in Europa verkaufter Marke (verwirft US-Baumsitz-Gurte, No-Name-Ware usw.).
const isEuRelevant = (r) => r.source !== 'CPSC' || !!r.brandKey;

/** Gültiges JJJJ-MM-TT, das nicht in der Zukunft liegt (ein Tag Spielraum für Zeitzonen), sonst null. */
export function gueltigesDatum(d, jetzt) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d || '')) return null;
  const t = Date.parse(`${d}T00:00:00Z`);
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== d) return null;
  return t <= Date.parse(jetzt) + 24 * 3600e3 ? d : null;
}

// Dieselbe Meldung steht heute unter einer anderen Adresse: alt -> neu (beide von Hand verglichen).
const UMGEZOGEN = new Map([
  ['Grivel:https://grivel.com/blogs/communication/corrective-action-rambo-4-cramp-o-matic-evo',
    'Grivel:https://cdn.shopify.com/s/files/1/0030/4044/4451/files/Phase_2_Corrective_Action_Notice_EN_Rambo4.pdf?v=1768561326'],
  ['Grivel:https://grivel.com/blogs/communication/preliminary-safety-recall-rambo-4-cramp-o-matic-evo',
    'Grivel:https://cdn.shopify.com/s/files/1/0030/4044/4451/files/G-01_ENG_Preliminary_Customer_Recall_Notice_with_Identification_Rambo4Evo.pdf?v=1768376898'],
].map(([alt, neu]) => [kennung(alt), kennung(neu)]));

/**
 * Rückrufe aus dem letzten Stand, die der aktuelle Abruf nicht mehr enthält.
 * Sie bleiben in der Liste; ein Rückruf wird nie still entfernt. Nur eine umgezogene Meldung (UMGEZOGEN)
 * weicht ihrer neuen Adresse, sobald diese im Abruf steht.
 * Verglichen wird nur die Kennung, nie der Titel: ähnliche Namen sind oft verschiedene Rückrufe.
 *
 * fehltSeit („nicht mehr in der Übersicht der Quelle“) gibt es nur, wenn die Abrufstelle der Meldung
 * in diesem Lauf in Ordnung war (`checks` aus bewerteQuellen, Schlüssel ist `source`, bei den
 * Hersteller-Seiten also der einzelne Hersteller). Bei einem Ausfall weiß niemand, ob die Meldung dort
 * noch steht: Sie bleibt ohne Vermerk. Ein Vermerk von vor dem Ausfall bleibt; einer, der erst im
 * Ausfall entstand (Stand vor dem 13.12.2026), fällt wieder weg. Kein Vermerk auch bei einer Abrufstelle,
 * die nur die neuesten Beiträge zeigt (`rollend`, CAMP): Dort fällt jede Meldung irgendwann heraus,
 * auch ein älterer Vermerk verschwindet.
 */
export function uebernehmeFehlende(aktuell, vorher, jetzt, checks = []) {
  const da = new Set(aktuell.flatMap((r) => [r.id, ...(r.sources || []).map((s) => s.id)]).filter(Boolean).map(kennung));
  const stand = new Map(checks.map((c) => [c.key, c]));
  return vorher
    .filter((r) => !da.has(kennung(r.id)) && !da.has(UMGEZOGEN.get(kennung(r.id))))
    .map((r) => {
      const c = stand.get(r.source);
      const n = { ...r };
      if (c?.rollend) delete n.fehltSeit;
      else if (c?.ok) n.fehltSeit = r.fehltSeit || jetzt;
      else if (c && r.fehltSeit && r.fehltSeit >= c.failSince) delete n.fehltSeit;
      // Herstellerlinks auffrischen, sonst bliebe eine veraltete Adresse für immer stehen
      return attachKnownBrand(n, r.brandKey);
    });
}

/** Frisch gelesene und bekannte Rückrufe zu einer Liste verbinden. */
export function fuehreZusammen(raw, vorher, jetzt, checks = []) {
  // Erst filtern, dann übernehmen: Was der Filter verwirft, darf nicht als „vorhanden“ gelten.
  const alle = dedupe(raw.map((r) => {
    const n = { ...r, date: gueltigesDatum(r.date, jetzt) };
    if (!n.date) { delete n.nurJahr; delete n.nurMonat; } // ohne Datum gibt es auch keine Genauigkeit
    return n;
  }));
  const frisch = alle.filter(isEuRelevant);
  const uebernommen = uebernehmeFehlende(frisch, vorher, jetzt, checks);
  const alt = new Map(vorher.map((r) => [kennung(r.id), r.title]));
  const titelGeaendert = frisch
    .filter((r) => alt.has(kennung(r.id)) && alt.get(kennung(r.id)) !== r.title)
    .map((r) => ({ id: r.id, alt: alt.get(kennung(r.id)), neu: r.title }));
  return { records: [...frisch, ...uebernommen], uebernommen: uebernommen.length, verworfen: alle.length - frisch.length, titelGeaendert };
}

/**
 * Bewertet jede Abrufstelle. `found` zählt gelesene Einträge vor dem Themenfilter:
 * 0 heißt Ausfall oder Seitenumbau, auch wenn der Abruf technisch gelang.
 * Maßstab ist der höchste gute Wert (lastFound), damit ein schleichender Rückgang auffällt.
 * Ein sprunghafter Anstieg gilt als präparierte oder falsch gelesene Seite (verworfen).
 * Ist die neue Menge gewollt, quittiert man sie (scripts/quittiere-quelle.js).
 */
export function bewerteQuellen(checks, vorher, jetzt) {
  const alt = new Map((vorher || []).map((c) => [c.key, c]));
  return checks.map(({ key, label, found, error, minAnteil = 0.5, rollend }) => {
    const art = rollend ? { rollend: true } : {};
    const v = alt.get(key) || {};
    const ref = v.lastFound || 0;
    const sprung = ref > 0 && found > ref * 3 + 20;
    let grund = error || null;
    if (!grund && found === 0) grund = 'keine Einträge gelesen (Seite umgebaut oder gesperrt)';
    const technisch = !!grund;
    if (!grund && (sprung || (found < ref && found <= ref * minAnteil))) grund = `${found} statt zuletzt ${ref} Einträge gelesen`;
    if (!grund) return { key, label, ok: true, found, lastOk: jetzt, lastFound: Math.max(ref, found), ...art };
    return {
      ...art, key, label, ok: false, found, error: grund, lastOk: v.lastOk || null, lastFound: v.lastFound || null, failSince: v.failSince || jetzt,
      ...(technisch ? {} : { nurMenge: true }), ...(sprung ? { verworfen: true } : {}),
    };
  });
}

/** Neue Menge einer Quelle von Hand als richtig bestätigen. Geht nur, wenn der Abruf selbst gelang. */
export function quittiere(checks, key, jetzt) {
  const c = (checks || []).find((x) => x.key === key);
  if (!c) throw new Error(`Quelle ${key} unbekannt. Vorhanden: ${(checks || []).map((x) => x.key).join(', ')}`);
  if (c.ok || !c.nurMenge) throw new Error(`${key}: nichts zu quittieren (${c.ok ? 'Quelle ist in Ordnung' : c.error})`);
  return checks.map((x) => (x === c ? { key, label: c.label, ok: true, found: c.found, lastOk: jetzt, lastFound: c.found, ...(c.rollend ? { rollend: true } : {}) } : x));
}

/** Quellen, deren letzter Erfolg (oder erster Fehler) zu lange her ist. */
export function ueberfaellige(checks, jetzt, stunden = ALARM_NACH_H) {
  const t = Date.parse(jetzt);
  return (checks || []).filter((c) => !c.ok && t - Date.parse(c.lastOk || c.failSince) > stunden * 3600e3);
}
