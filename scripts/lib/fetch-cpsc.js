// fetch-cpsc.js — US Consumer Product Safety Commission (saferproducts.gov).
// Öffentliche REST-API, kein Key. Bestätigte Filter:
//   RecallTitle=<Marke>   -> Treffer per Substring im Titel ("Petzl America Recalls …")
//   ProductName=<Kategorie> -> Treffer per Produktbegriff ("harness" …)
// Wir kombinieren beides und deduplizieren über RecallID.
import { fetchJson, sleep } from './http.js';
import { einzeilig } from './log.js';
import { classifyCategory, classifySeverity, summarize, attachManufacturer, matchBrand, isRelevant, SOURCE_LABELS } from './taxonomy.js';

const BASE = 'https://www.saferproducts.gov/RestWebServices/Recall?format=json';

// Produkt-/Kategoriebegriffe aus unserer Domäne (PSAgA / Bergsport / Arbeitssicherheit).
// 'helmet'/'pulley' bewusst NICHT als Einzelabfrage: dominiert von Fahrradhelmen
// u. Ä. Kletterhelme kommen über Marken- und 'climbing'-Abfragen herein.
const PRODUCT_QUERIES = [
  'lanyard', 'carabiner', 'climbing', 'mountaineering', 'via ferrata', 'crampon',
  'ice axe', 'belay', 'descender', 'ascender', 'fall protection', 'fall arrest',
  'energy absorber', 'climbing harness', 'avalanche', 'rope access',
];

// Markenname-Titel-Abfragen (die Titel lauten meist "<Marke> … Recalls …").
const BRAND_QUERIES = [
  'Petzl', 'Edelrid', 'Mammut', 'Black Diamond', 'Beal', 'Skylotec',
  'Climbing Technology', 'DMM', 'Sterling', 'Mad Rock', 'CAMP', 'Metolius',
  'Singing Rock', 'Grivel', 'Wild Country', 'Kong',
];

function pick(arr, ...keys) {
  if (!Array.isArray(arr)) return [];
  return arr.map((o) => keys.map((k) => o?.[k]).find(Boolean)).filter(Boolean);
}

function brandFromTitle(title) {
  // "Petzl America Recalls X …" -> "Petzl America"
  const m = String(title || '').match(/^(.+?)\s+Recalls?\b/i);
  return m ? m[1].trim() : '';
}

// Links und Bilder nur von der Behörde selbst, sonst null.
function nurCpsc(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && /(^|\.)cpsc\.gov$/.test(u.hostname) ? u.href : null;
  } catch {
    return null;
  }
}

export function normalizeCpsc(raw) {
  const title = String(raw.Title || '').slice(0, 500);
  const desc = String(raw.Description || '').slice(0, 10000);
  const products = pick(raw.Products, 'Name').filter((n) => n && n.length > 1);
  // „Wild Country-brand Helium carabiners“: Die Marke am Produkt zählt, Manufacturers nennt den Auftragsfertiger (DMM).
  const eigen = products.map((p) => p.match(/^(.{2,40}?)-brand\b/i)?.[1]).find((m) => m && matchBrand(m));
  const manufacturer = eigen || pick(raw.Manufacturers, 'Name')[0] || brandFromTitle(title) || 'Unbekannt';
  const hazards = pick(raw.Hazards, 'Name', 'HazardType');
  const countries = pick(raw.ManufacturerCountries, 'Country');
  const images = pick(raw.Images, 'URL').map(nurCpsc).filter(Boolean);
  const text = [title, desc, products.join(' '), hazards.join(' ')].join(' ');

  const rec = {
    id: `CPSC:${raw.RecallID}`,
    source: 'CPSC',
    sourceLabel: SOURCE_LABELS.CPSC,
    date: String(raw.RecallDate || raw.LastPublishDate || '').slice(0, 10) || null,
    manufacturer,
    title,
    summary: summarize(desc || title),
    hazard: hazards[0] || (title.match(/Due to ([^.;]+?Hazard)/i)?.[1] || '').trim() || null,
    severity: classifySeverity(text),
    category: classifyCategory(text),
    products: [...new Set(products)].slice(0, 12),
    countries: countries.length ? [...new Set(countries)] : ['US'],
    sourceUrl: nurCpsc(raw.URL),
    images: images.slice(0, 4),
  };
  // Fast jede CPSC-Meldung verlangt das; die Stufe hängt deshalb nicht daran (docs/spec.md, Geprüfte Gefahrenstufen).
  if (pick(raw.Remedies, 'Name').some((t) => /\b(?:stop|cease|discontinue) (?:using|use|all use)\b/i.test(t))) rec.nutzungsstopp = 'ja';
  return attachManufacturer(rec);
}

// Ein gesunder Abruf dauert rund 10 s. Antwortet die Behörde nur schleppend, müssen die
// übrigen Quellen trotzdem noch drankommen, bevor die Action ihr Zeitlimit erreicht.
const ZEITBUDGET_MS = 240000;

export async function fetchCpsc({ budget = ZEITBUDGET_MS } = {}) {
  const ende = Date.now() + budget;
  const seen = new Map(); // RecallID -> raw
  const errors = [];
  const queries = [
    ...PRODUCT_QUERIES.map((q) => `&ProductName=${encodeURIComponent(q)}`),
    ...BRAND_QUERIES.map((q) => `&RecallTitle=${encodeURIComponent(q)}`),
  ];
  for (const qs of queries) {
    if (Date.now() > ende) {
      errors.push('Zeitbudget überschritten');
      continue;
    }
    try {
      const arr = await fetchJson(BASE + qs, { timeout: 30000, retries: 1 });
      if (!Array.isArray(arr)) throw new Error('Antwort ist keine Liste');
      for (const r of arr) if (r?.RecallID && !seen.has(r.RecallID)) seen.set(r.RecallID, r);
    } catch (e) {
      console.warn(`[cpsc] query failed ${qs}: ${einzeilig(e.message)}`);
      errors.push(e.message);
    }
    await sleep(250); // höflich bleiben
  }

  const out = [];
  let defekt = 0;
  let lesbar = 0; // mit Titel und Datum; ändert die API ihre Felder, fällt dieser Wert
  for (const raw of seen.values()) {
    let rec;
    try {
      rec = normalizeCpsc(raw);
    } catch (e) {
      defekt++; // ein kaputter Datensatz darf die übrigen nicht aufhalten
      console.warn(`[cpsc] Datensatz ${einzeilig(raw.RecallID)} unlesbar: ${einzeilig(e.message)}`);
      continue;
    }
    if (rec.title && /^\d{4}-\d{2}-\d{2}$/.test(rec.date || '')) lesbar++;
    if (!rec.date) continue;
    // Domänen-Filter: eindeutiger Domänenbegriff ODER bekannte Marke.
    const text = [rec.title, rec.summary, rec.products.join(' ')].join(' ');
    if (!isRelevant(text, rec.brandKey)) continue;
    out.push(rec);
  }
  console.log(`[cpsc] ${out.length} relevante Rückrufe (von ${seen.size} Treffern)`);
  return {
    records: out,
    checks: [{
      key: 'CPSC',
      label: SOURCE_LABELS.CPSC,
      found: lesbar,
      minAnteil: 0.9, // amtlicher Bestand schrumpft nicht; die API liefert zeitweise nur Teile
      error: errors.length ? `${errors.length} von ${queries.length} Abfragen fehlgeschlagen: ${errors[0]}`
        : defekt ? `${defekt} Datensätze unlesbar` : undefined,
    }],
  };
}
