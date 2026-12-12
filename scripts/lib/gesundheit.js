// gesundheit.js — erkennt ausgefallene Quellen und hält bekannte Rückrufe fest.
// Reine Funktionen ohne Netz und Dateizugriff (siehe test/quellen.test.js).
import { dedupeKey } from './taxonomy.js';

// Einzelne Ausfälle (Proxy sperrt kurz, Seite antwortet nicht) heilen meist beim
// nächsten Lauf. Alarm gibt es erst, wenn eine Quelle länger als 48 h ausfällt.
export const ALARM_NACH_H = 48;

/**
 * Rückrufe aus dem letzten Stand, die der aktuelle Abruf nicht mehr enthält.
 * Sie bleiben in der Liste und tragen fehltSeit; ein Rückruf wird nie still entfernt.
 */
export function uebernehmeFehlende(aktuell, vorher, jetzt) {
  const ids = new Set(aktuell.map((r) => r.id));
  const keys = new Set(aktuell.map(dedupeKey));
  return vorher
    .filter((r) => !ids.has(r.id) && !keys.has(dedupeKey(r)))
    .map((r) => ({ ...r, fehltSeit: r.fehltSeit || jetzt }));
}

/**
 * Bewertet jede Abrufstelle. `found` zählt gelesene Einträge vor dem Themenfilter:
 * 0 heißt Ausfall oder Seitenumbau, auch wenn der Abruf technisch gelang.
 * Fällt found unter minAnteil des letzten guten Werts, gilt der Abruf als lückenhaft.
 */
export function bewerteQuellen(checks, vorher, jetzt) {
  const alt = new Map((vorher || []).map((c) => [c.key, c]));
  return checks.map(({ key, label, found, error, minAnteil = 0.5 }) => {
    const v = alt.get(key) || {};
    let grund = error || null;
    if (!grund && found === 0) grund = 'keine Einträge gelesen (Seite umgebaut oder gesperrt)';
    if (!grund && v.lastFound && found < v.lastFound * minAnteil) {
      grund = `nur ${found} statt zuletzt ${v.lastFound} Einträge gelesen`;
    }
    return grund
      ? { key, label, ok: false, found, error: grund, lastOk: v.lastOk || null, lastFound: v.lastFound || null, failSince: v.failSince || jetzt }
      : { key, label, ok: true, found, lastOk: jetzt, lastFound: found };
  });
}

/** Quellen, deren letzter Erfolg (oder erster Fehler) zu lange her ist. */
export function ueberfaellige(checks, jetzt, stunden = ALARM_NACH_H) {
  const t = Date.parse(jetzt);
  return (checks || []).filter((c) => !c.ok && t - Date.parse(c.lastOk || c.failSince) > stunden * 3600e3);
}
