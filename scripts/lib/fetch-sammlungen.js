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
const MAX_GESAMT = 400; // Stand 12/2026: 98 und 56
const ZEITBUDGET_MS = 180000; // gesund rund 8 s; danach müssen die übrigen Quellen drankommen

const AKUT = /lebensgef(?:ahr|ährlich)|tödlich|todesf|schwere[rn]? verletzung|sofort/i;
const RUECKRUF = /r(?:ü|ue|u)ckruf|ruft .*zurück/i; // DAV-Adressen schreiben auch „ruckruf“
const PRUEFUNG = /überprüf|prüfung|kontroll|hinweis|update|nachrüst|information|vorsicht/i;

/** Liefert die Adresse nur, wenn sie per https auf den erwarteten Host zeigt. */
function eigeneAdresse(href, basis) {
  if (!href) return null; // sonst ergäbe sich die Adresse der Liste selbst
  try {
    const u = new URL(decodeEntities(href), basis);
    return u.origin === new URL(basis).origin && !u.username && !u.password ? u.href : null;
  } catch {
    return null;
  }
}

function eintrag(source, url, titel, date, zusatz = '', kennung = url) {
  const title = titel.slice(0, 200);
  const marke = ersteMarke(title) || ersteMarke(zusatz);
  const kategorie = classifyCategory(`${title} ${zusatz}`);
  return attachKnownBrand({
    id: `${source}:${kennung}`,
    source,
    sourceLabel: SOURCE_LABELS[source],
    date,
    manufacturer: marke?.name || 'Verschiedene Hersteller',
    title,
    summary: '',
    hazard: null,
    severity: AKUT.test(title) ? 'high' : RUECKRUF.test(`${title} ${zusatz}`) || !PRUEFUNG.test(title) ? 'medium' : 'info',
    category: kategorie === 'Sonstiges' ? 'Bergsport' : kategorie, // beide Quellen sind reine Bergsportlisten
    products: [],
    countries: ['EU'],
    sourceUrl: url,
    images: [],
  }, marke?.key);
}

/** Wörter der Adresse ohne Kennung am Ende: dort steht oft das Modell, das im Titel fehlt. */
export function adressWorte(url) {
  let s = String(url).split(/[?#]/)[0].split('/').pop() || '';
  try { s = decodeURI(s); } catch { /* ungültige %-Folge: Rohtext behalten */ }
  return s.replace(/_[0-9a-f-]{36}$/, '').replace(/-/g, ' ');
}

// Die Kennung am Ende der DAV-Adresse bleibt, auch wenn die Redaktion den lesbaren Teil berichtigt.
const davKennung = (url) => (new URL(url).pathname.match(/_([0-9a-f-]{36})$/) || [])[1] || url;

export function parseDav(html) {
  const records = [];
  for (const roh of html.split(/<article\b/i).slice(1, MAX_JE_SEITE + 1)) {
    if (!/<\/article>/i.test(roh)) continue; // abgeschnittene Antwort: Titel oder Adresse wären verstümmelt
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
    // Heute „2026.11.17“; gelesen wird auch die übliche Schreibweise mit Bindestrich, mit oder ohne Uhrzeit.
    const d = a.match(/<time\b[^>]{0,200}?\bdatetime="(\d{4})[.-](\d{2})[.-](\d{2})["T ]/);
    const iso = d && `${d[1]}-${d[2]}-${d[3]}`;
    const gueltig = iso && !Number.isNaN(Date.parse(iso)) && new Date(iso).toISOString().startsWith(iso);
    const voll = unter && !titel.toLowerCase().includes(unter.toLowerCase()) ? `${titel} – ${unter}` : titel;
    const worte = adressWorte(url);
    records.push({ ...eintrag('DAV', url, voll, gueltig ? iso : null, worte, davKennung(url)), suchworte: worte });
  }
  return { records, found: records.length };
}

const berlin = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' });

export function parseProduktwarnung(xml) {
  const records = [];
  for (const roh of xml.split('<item>').slice(1, MAX_JE_SEITE + 1)) {
    if (!roh.includes('</item>')) continue; // abgeschnittene Antwort
    const feld = (n) => ((roh.split(`<${n}>`)[1] || '').split(`</${n}>`)[0] || '').slice(0, 1000).replace(/^<!\[CDATA\[|\]\]>$/g, '');
    const url = eigeneAdresse(feld('link').trim(), PW);
    const titel = stripTags(feld('title'));
    if (!url || !titel) continue;
    const t = Date.parse(feld('pubDate'));
    records.push(eintrag('Produktwarnung', url, titel, Number.isNaN(t) ? null : berlin.format(t)));
  }
  return { records, found: records.length };
}

// istEnde(text): Seite ohne Meldungen ist das Archivende. ende404: Das Ende kommt als 404.
// Alles andere ohne Meldungen (Sperre, Wartung) ist ein Ausfall, sonst gälte ein Teil als vollständig.
async function blaettern({ key, adresse, parse, istEnde = () => false, ende404 = false, budget = ZEITBUDGET_MS }) {
  const frist = Date.now() + budget;
  let nach = new Map();
  let error;
  for (let seite = 1; ; seite++) {
    if (seite > MAX_SEITEN) { error = `mehr als ${MAX_SEITEN} Seiten, Quelle verworfen`; nach = new Map(); break; }
    if (seite > 1 && Date.now() > frist) { error = `Zeitbudget nach Seite ${seite - 1} überschritten`; break; }
    let text;
    let records;
    try {
      text = await fetchText(adresse(seite), { retries: 1 });
      ({ records } = parse(text));
    } catch (e) {
      if (seite === 1 || !ende404 || !/^HTTP 404\b/.test(e.message)) error = `Seite ${seite}: ${e.message}`;
      break;
    }
    if (!records.length) {
      if (seite === 1 || !istEnde(text)) error = `Seite ${seite} ohne Meldungen (gesperrt oder umgebaut)`;
      break;
    }
    const neu = records.filter((r) => !nach.has(r.id));
    // Derselbe Inhalt unter jeder Seitennummer würde sonst still als vollständig gelten.
    if (!neu.length) { error = `Seite ${seite} liefert dieselben Meldungen wie zuvor`; break; }
    for (const r of neu) nach.set(r.id, r);
    if (nach.size > MAX_GESAMT) { error = `zu viele Meldungen (über ${MAX_GESAMT}), Quelle verworfen`; nach = new Map(); break; }
    await sleep(700);
  }
  // Liest der Abruf das Datum nicht mehr (neue Schreibweise), verlören alle Meldungen Datum und Zuordnung.
  // Dann lieber ein gemeldeter Ausfall: Die bekannten Meldungen bleiben mit Datum stehen.
  const ohneDatum = [...nach.values()].filter((r) => !r.date).length;
  if (ohneDatum > nach.size / 2) {
    error = [error, `${ohneDatum} von ${nach.size} Meldungen ohne Datum (Schreibweise geändert?), Quelle verworfen`].filter(Boolean).join('; ');
    nach = new Map();
  }
  if (error) console.warn(`[sammlung] ${key}: ${einzeilig(error)}`);
  console.log(`[sammlung] ${key}: ${nach.size} Meldungen`);
  // Archive wachsen nur: schon ein kleiner Rückgang heißt, dass Seiten fehlen.
  return { records: [...nach.values()], checks: [{ key, label: SOURCE_LABELS[key], found: nach.size, minAnteil: 0.9, error }] };
}

export const fetchDav = (o) => blaettern({ key: 'DAV', adresse: (n) => `${DAV}?page=${n}`, parse: parseDav, istEnde: (t) => t.includes(`rel="canonical" href="${DAV}"`), ...o });
export const fetchProduktwarnung = (o) => blaettern({ key: 'Produktwarnung', adresse: (n) => `${PW}?paged=${n}`, parse: parseProduktwarnung, ende404: true, ...o });
