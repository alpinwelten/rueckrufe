// abdeckung.js — welche Marken der Radar direkt, nur über andere Quellen oder bisher gar nicht sieht.
import { BRANDS } from './taxonomy.js';
import { HUBS } from './fetch-manufacturers.js';

export function abdeckung(records) {
  const direkt = new Set(HUBS.map((h) => h.brandKey));
  const gemeldet = new Set(records.map((r) => r.brandKey));
  const namen = (fn) => BRANDS.filter(fn).map((b) => b.name).sort((a, b) => a.localeCompare(b, 'de'));
  return {
    direkt: namen((b) => direkt.has(b.key)),
    sammel: namen((b) => !direkt.has(b.key) && gemeldet.has(b.key)),
    ohne: namen((b) => !direkt.has(b.key) && !gemeldet.has(b.key)),
  };
}
