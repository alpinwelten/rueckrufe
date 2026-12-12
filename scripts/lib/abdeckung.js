// abdeckung.js — welche Marken der Radar direkt, nur über andere Quellen oder bisher gar nicht sieht.
import { BRANDS, markenIn } from './taxonomy.js';
import { HUBS } from './fetch-manufacturers.js';

export function abdeckung(records) {
  const direkt = new Set(HUBS.map((h) => h.brandKey));
  // Sammelquellen nennen oft mehrere Marken („Atomic, Salomon“), brandKey ist nur die erste.
  const gemeldet = new Set(records.flatMap((r) => [
    r.brandKey,
    ...(['DAV', 'Produktwarnung'].includes(r.source) ? markenIn(`${r.title} ${r.suchworte || ''}`).map((b) => b.key) : []),
  ]));
  const namen = (fn) => BRANDS.filter(fn).map((b) => b.name).sort((a, b) => a.localeCompare(b, 'de'));
  return {
    direkt: namen((b) => direkt.has(b.key)),
    sammel: namen((b) => !direkt.has(b.key) && gemeldet.has(b.key)),
    ohne: namen((b) => !direkt.has(b.key) && !gemeldet.has(b.key)),
  };
}
