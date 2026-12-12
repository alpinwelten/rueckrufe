// fetch-sammlungen.js — Sammelquellen, die Rückrufe vieler Marken führen:
//   DAV               alpenverein.de, Themenseite „Rückrufe & Warnhinweise“ (HTML, ?page=n)
//   produktwarnung.eu Rubrik Bergsport/Klettern (RSS, ?paged=n)
// Übernommen werden nur Titel, Datum und Link, keine Texte und keine Bilder.
// Beide Archive werden bei jedem Lauf ganz gelesen (zusammen rund 14 Abrufe).
import { fetchText, sleep } from './http.js';
import { einzeilig } from './log.js';
import { decodeEntities, stripTags } from './html.js';
import { SOURCE_LABELS, attachKnownBrand, classifyCategory, ersteMarke } from './taxonomy.js';

const DAV = 'https://www.alpenverein.de/thema/rueckrufe-warnhinweise';
const PW = 'https://www.produktwarnung.eu/rubrik/produktrueckrufe-und-verbraucherwarnungen/sport-freizeit/bergsport/feed';
const MAX_SEITEN = 40; // Stand 12/2026: 7 und 6
const MAX_JE_SEITE = 200;

const PRUEFUNG = /überprüf|prüfung|kontroll|hinweis|update|nachrüst|information|vorsicht/i;

/** Liefert die Adresse nur, wenn sie per https auf den erwarteten Host zeigt. */
function eigeneAdresse(href, basis) {
  try {
    const u = new URL(decodeEntities(href), basis);
    return u.protocol === 'https:' && u.hostname === new URL(basis).hostname ? u.href : null;
  } catch {
    return null;
  }
}

function eintrag(source, url, titel, date, zusatz = '') {
  const title = titel.slice(0, 200);
  const marke = ersteMarke(title) || ersteMarke(zusatz);
  const kategorie = classifyCategory(`${title} ${zusatz}`);
  return attachKnownBrand({
    id: `${source}:${url}`,
    source,
    sourceLabel: SOURCE_LABELS[source],
    date,
    manufacturer: marke?.name || 'Verschiedene Hersteller',
    title,
    summary: '',
    hazard: null,
    severity: /rückruf|ruft .*zurück/i.test(title) || !PRUEFUNG.test(title) ? 'medium' : 'info',
    category: kategorie === 'Sonstiges' ? 'Bergsport' : kategorie, // beide Quellen sind reine Bergsportlisten
    products: [],
    countries: ['EU'],
    sourceUrl: url,
    images: [],
  }, marke?.key);
}

/** Wörter der Adresse ohne Kennung am Ende: dort steht oft das Modell, das im Titel fehlt. */
export const adressWorte = (url) => decodeURI(String(url).split(/[?#]/)[0].split('/').pop() || '').replace(/_[0-9a-f-]{36}$/, '').replace(/-/g, ' ');

export function parseDav(html) {
  const records = [];
  for (const roh of html.split(/<article\b/i).slice(1, MAX_JE_SEITE + 1)) {
    const a = roh.split(/<\/article>/i)[0].slice(0, 20000);
    const url = eigeneAdresse((a.match(/href="([^"]{1,500})"/) || [])[1], DAV);
    if (!url || !new URL(url).pathname.startsWith('/artikel/')) continue;
    const feld = (klasse) => {
      const i = a.indexOf(`article-teaser__${klasse}">`);
      return i < 0 ? '' : stripTags(a.slice(a.indexOf('>', i) + 1).split(/<\/(?:h2|span)>/)[0]).replace(/\.\.\.$/, '…');
    };
    const titel = feld('title');
    if (!titel) continue;
    const unter = feld('subtitle');
    const d = a.match(/<time datetime="(\d{4})\.(\d{2})\.(\d{2})"/);
    const iso = d && `${d[1]}-${d[2]}-${d[3]}`;
    const gueltig = iso && !Number.isNaN(Date.parse(iso)) && new Date(iso).toISOString().startsWith(iso);
    const voll = unter && !titel.toLowerCase().includes(unter.toLowerCase()) ? `${titel} – ${unter}` : titel;
    records.push({ ...eintrag('DAV', url, voll, gueltig ? iso : null, adressWorte(url)), suchworte: adressWorte(url) });
  }
  return { records, found: records.length };
}

const berlin = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' });

export function parseProduktwarnung(xml) {
  const records = [];
  for (const roh of xml.split('<item>').slice(1, MAX_JE_SEITE + 1)) {
    const feld = (n) => ((roh.split(`<${n}>`)[1] || '').split(`</${n}>`)[0] || '').slice(0, 1000).replace(/^<!\[CDATA\[|\]\]>$/g, '');
    const url = eigeneAdresse(feld('link').trim(), PW);
    const titel = stripTags(feld('title'));
    if (!url || !titel) continue;
    const t = Date.parse(feld('pubDate'));
    records.push(eintrag('Produktwarnung', url, titel, Number.isNaN(t) ? null : berlin.format(t)));
  }
  return { records, found: records.length };
}

async function blaettern({ key, adresse, parse }) {
  const nach = new Map();
  let error;
  for (let seite = 1; ; seite++) {
    if (seite > MAX_SEITEN) { error = `mehr als ${MAX_SEITEN} Seiten`; break; }
    let text;
    try {
      text = await fetchText(adresse(seite), { retries: 1 });
    } catch (e) {
      // WordPress antwortet hinter der letzten Seite mit 404
      if (seite === 1 || !/^HTTP 404\b/.test(e.message)) error = `Seite ${seite}: ${e.message}`;
      break;
    }
    const { records } = parse(text);
    if (!records.length) break; // Ende der Liste; auf Seite 1 meldet die Bewertung den Ausfall
    const neu = records.filter((r) => !nach.has(r.id));
    // Derselbe Inhalt unter jeder Seitennummer würde sonst still als vollständig gelten.
    if (!neu.length) { error = `Seite ${seite} liefert dieselben Meldungen wie zuvor`; break; }
    for (const r of neu) nach.set(r.id, r);
    await sleep(700);
  }
  if (error) console.warn(`[sammlung] ${key}: ${einzeilig(error)}`);
  console.log(`[sammlung] ${key}: ${nach.size} Meldungen`);
  // Archive wachsen nur: schon ein kleiner Rückgang heißt, dass Seiten fehlen.
  return { records: [...nach.values()], checks: [{ key, label: SOURCE_LABELS[key], found: nach.size, minAnteil: 0.9, error }] };
}

export const fetchDav = () => blaettern({ key: 'DAV', adresse: (n) => `${DAV}?page=${n}`, parse: parseDav });
export const fetchProduktwarnung = () => blaettern({ key: 'Produktwarnung', adresse: (n) => `${PW}?paged=${n}`, parse: parseProduktwarnung });
