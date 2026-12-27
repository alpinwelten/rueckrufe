// fetch-manufacturers.js — Hersteller-Rückrufseiten.
// Best-Effort: extrahiert Detail-Links aus den Rückruf-Hubs. Direkte Hubs
// (Edelrid, Petzl) werden per curl gelesen; JS-gerenderte / bot-geschützte Hubs
// (Mammut, Skylotec) über den r.jina.ai-Proxy als Markdown. Bricht bei
// Seitenumbau sauber ab (leeres Ergebnis), ohne den Gesamt-Build zu gefährden.
import { fetchText, fetchViaProxy, sleep } from './http.js';
import { einzeilig } from './log.js';
import { extractAllLinks, extractLinks, extractHeadings, stripTags, titleFromSlug, absUrl } from './html.js';
import { classifyCategory, classifySeverity, attachKnownBrand, kennung, NUTZUNGSVERBOT } from './taxonomy.js';

// hostMust: jeder Hub akzeptiert nur Links seiner eigenen Domain. Das verhindert
// Fehlzuordnung von Fremdmarken-Links, die manche Hub-Seiten mit aufführen
// (z. B. listet die Skylotec-Seite auch Climbing-Technology-Meldungen).
export const HUBS = [
  {
    // Direkt (curl) – DE-Hub; deutsche Zielgruppe.
    source: 'Edelrid', sourceLabel: 'EDELRID', brandKey: 'edelrid', via: 'direct', base: 'https://edelrid.com',
    url: 'https://edelrid.com/de-de/service/warnhinweis', hostMust: 'edelrid.com',
    linkRe: /\/de-de\/service\/warnhinweis\/[a-z0-9-]{6,}/i,
    // Der Link heißt immer „Jetzt ansehen“, die Überschrift steht als eigene Zeile davor in derselben Kachel.
    titelDavor: 'data-blog-article-grid-target="title"',
  },
  {
    // Direkt (seit 25.12.2026) – die Seite enthält die Liste, der Proxy ließ sie tagelang weg.
    // Seit Juli 2026 steht das Datum als Textzeile unter dem Link (/safety-alerts/<slug>/<id>.html),
    // vorher im Pfad (/safety-alerts/JJJJ-MM-TT/…). Der erste Link je Meldung ist nur das Bild.
    source: 'Petzl', sourceLabel: 'Petzl', brandKey: 'petzl', via: 'direct', base: 'https://www.petzl.com',
    url: 'https://www.petzl.com/INT/en/Professional/safety-alerts', hostMust: 'petzl.com',
    linkRe: /\/safety-alerts\/(?:\d{4}-\d{1,2}-\d{1,2}\/[a-z0-9-]{4,}|[^/?#]+\/[^/?#]+\.html)/i,
    dateFromUrl: /\/(\d{4})-(\d{1,2})-(\d{1,2})\//, dateAfterLink: true, bildlinkZuerst: true,
  },
  {
    // Proxy – Newsroom mischt Marketing & Rückrufe; Slug muss Rückruf-Begriff enthalten.
    source: 'Mammut', sourceLabel: 'Mammut', brandKey: 'mammut', via: 'proxy', base: 'https://pr.mammut.com',
    url: 'https://pr.mammut.com/', hostMust: 'mammut.com',
    linkRe: /pr\.mammut\.com\/[a-z0-9-]{8,}/i,
    // Pressebereich: meist steht dort kein Rückruf, das ist kein Ausfall. Gezählt werden die
    // Meldungen (Überschrift mit Link), nicht Menü oder Fußzeile.
    meldungRe: /^#{2,4} \[[^\]\n]{1,300}\]\(https:\/\/pr\.mammut\.com\/[^)\s]{8,2000}\)/gm,
    slugMust: /rueckruf|recall|aufruf|selbstkontrolle|kontrollaufruf|sicherheit|safety|ueberpruefung|barryvox|skywalker|warnung/i,
  },
  {
    // Direkt (curl) – saubere /alerts-Liste, Datum im Slug (en + it Monatsnamen).
    // Links stecken im JSON/Script -> Rohscan nötig.
    source: 'ClimbingTechnology', sourceLabel: 'Climbing Technology', brandKey: 'climbingtechnology', via: 'direct',
    base: 'https://www.climbingtechnology.com',
    url: 'https://www.climbingtechnology.com/en/alerts', hostMust: 'climbingtechnology.com',
    linkRe: /\/en\/alerts\/[a-z0-9-]{4,}/i,
    slugDeny: /\/alerts\/feed\b/i,
    dateFromSlug: true, rawScan: true,
  },
  {
    // Proxy – Rückruf-Seiten auf dem Shopify-Backend (black-diamond-na.myshopify.com).
    source: 'BlackDiamond', sourceLabel: 'Black Diamond', brandKey: 'blackdiamond', via: 'proxy',
    base: 'https://www.blackdiamondequipment.com',
    url: 'https://www.blackdiamondequipment.com/pages/product-recalls',
    hostMust: ['blackdiamondequipment.com', 'black-diamond-na.myshopify.com'],
    linkRe: /\/pages\/[a-z0-9-]*recall[a-z0-9-]*/i,
    slugDeny: /\/pages\/product-recalls\b/i,
  },
  {
    // Proxy – Rückrufe als PDF auf beal-planet.com (Katalog-PDFs liegen auf cdn.shopify.com -> hostMust filtert).
    source: 'Beal', sourceLabel: 'Beal', brandKey: 'beal', via: 'proxy', base: 'https://www.beal-planet.com',
    url: 'https://www.beal-planet.com/en/pages/rappel-produits', hostMust: 'beal-planet.com',
    linkRe: /beal-planet\.com\/[^)\s"']*\.pdf/i,
    slugMust: /rappel|recall|inspection|tract|birdie|alert|warn/i,
  },
  {
    // Proxy – Shopify-Hub; Detailseiten /pages/...-recall... (Dragon-Cam-Updates mit Jahr im Slug).
    source: 'DMM', sourceLabel: 'DMM', brandKey: 'dmm', via: 'proxy', base: 'https://dmmwales.com',
    url: 'https://dmmwales.com/pages/recall-info', hostMust: 'dmmwales.com',
    linkRe: /\/pages\/[a-z0-9-]*recall[a-z0-9-]*/i,
    slugDeny: /\/pages\/recall-info\b/i,
    dateFromTitle: true, // „… - 24/01/2011“ (Tag zuerst)
  },
  {
    // Proxy – Sicherheitsmeldungen unter /sterling-solid/ (nur recall/inspect/safety-Slugs).
    source: 'Sterling', sourceLabel: 'Sterling Rope', brandKey: 'sterling', via: 'proxy', base: 'https://sterlingrope.com',
    url: 'https://sterlingrope.com/sterling-solid/', hostMust: 'sterlingrope.com',
    linkRe: /\/sterling-solid\/[a-z0-9-]*(recall|inspect|safety|warn)[a-z0-9-]*/i,
    rawScan: true, // Links liegen z. T. relativ vor -> Rohscan nötig
  },
  {
    // Proxy – Sonderfall: Rückrufe als PDF (Product_recall_<Name>_<JJJJMMTT>) + /alerts/-Seiten.
    source: 'Skylotec', sourceLabel: 'SKYLOTEC', brandKey: 'skylotec', via: 'proxy', base: 'https://www.skylotec.com',
    url: 'https://www.skylotec.com/int_de/Retouren-und-Rueckrufe/', hostMust: 'skylotec.com',
    mode: 'skylotec',
  },
  // Ab hier (13.12.2026) hat jede Seite einen eigenen Leser (`lese`), weil Titel, Datum und Link
  // nicht im Linktext beisammenstehen. linkRe ist verankert und prüft die ganze Adresse.
  {
    // Proxy – direkt kommt nur eine leere Hülle. Gelesen wird der News-Streifen der Startseite: Er zeigt
    // nur die neuesten Beiträge (rollend), eine eigene Rückrufliste führt CAMP nicht.
    source: 'Camp', sourceLabel: 'CAMP', brandKey: 'camp', via: 'proxy', base: 'https://www.camp.it',
    url: 'https://www.camp.it/d/ot/en/corporate', hostMust: 'www.camp.it',
    linkRe: /^https:\/\/www\.camp\.it\/d\/ot\/en\/corporate\/content\/\d{1,9}$/,
    titleMust: /recall|safety (?:notice|alert|warning)|inspection|stop[ -]use|rückruf/i,
    rollend: true, lese: leseCamp,
  },
  {
    // Direkt – von Hand gepflegter Textblock je Rückruf; das Datum steht am Anfang des Linktexts,
    // das Produkt in der Überschrift darüber. PDF liegen im Shopify-Speicher des Grivel-Shops.
    source: 'Grivel', sourceLabel: 'Grivel', brandKey: 'grivel', via: 'direct', base: 'https://grivel.com',
    url: 'https://grivel.com/pages/safety-alerts', hostMust: ['grivel.com', 'cdn.shopify.com'],
    linkRe: /^https:\/\/(?:(?:www\.)?grivel\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?blogs\/communication\/[a-z0-9-]{4,200}|cdn\.shopify\.com\/s\/files\/1\/0030\/4044\/4451\/files\/(?:[\w.-]|%20){4,200}\.pdf(?:\?v=\d{1,12})?)$/i,
    lese: leseGrivel,
  },
  {
    // Direkt – Industrie-PSA: Die Liste führt alle Sparten (Gasmessung, Atemschutz, Helme). Übernommen
    // wird nur die Absturzsicherung (titleMust), gezählt wird die ganze Liste. Alle Ziele sind PDF.
    source: 'MSA', sourceLabel: 'MSA Safety', brandKey: 'msa', via: 'direct', base: 'https://de.msasafety.com',
    url: 'https://de.msasafety.com/product-safety?locale=en', hostMust: 'assetlibrary.msasafety.com',
    linkRe: /^https:\/\/assetlibrary\.msasafety\.com\/(?:m\/[0-9a-f]{6,24}\/original|asset\/[0-9a-f-]{36})\/[^?#]{3,300}\.pdf$/i,
    // UEBSS gehört nicht dazu: Das ist das Notatemsystem der Atemschutzgeräte.
    titleMust: /\b(?:PFLs?|SRLs?|lifelines?|latchways|v-edge|v-shock|v-tec|harness(?:es)?|workman|lanyards?|fall (?:arrest\w*|protection|limiters?)|self-retracting|energy absorbers?|anchor(?:s|ages?)?|carabiners?|descenders?|rescuers?|rope grabs?)\b/i,
    category: 'PSAgA', lese: leseMsa,
  },
  {
    // Direkt – zwei Karten mit PDF im Shopify-Speicher des Blue-Ice-Shops, ohne Datum. Das Jahr im
    // Kartentext ist der Kaufzeitraum, nicht der Meldetag: Es wird kein Datum geraten.
    source: 'BlueIce', sourceLabel: 'Blue Ice', brandKey: 'blueice', via: 'direct', base: 'https://www.blueice.com',
    url: 'https://www.blueice.com/pages/safety-alerts', hostMust: 'cdn.shopify.com',
    linkRe: /^https:\/\/cdn\.shopify\.com\/s\/files\/1\/0564\/7381\/3103\/files\/(?:[\w.-]|%20){4,200}\.pdf(?:\?v=\d{1,12})?$/i,
    lese: leseBlueIce,
  },
  {
    // Direkt – deutsche Liste neben der Black-Diamond-Seite: Jahr als Zwischenüberschrift, darunter die Links.
    source: 'Pieps', sourceLabel: 'PIEPS', brandKey: 'pieps', via: 'direct', base: 'https://www.pieps.com',
    url: 'https://www.pieps.com/produktrueckrufe/', hostMust: 'www.pieps.com',
    linkRe: /^https:\/\/www\.pieps\.com\/(?!(?:[a-z]{2}\/)?produktrueckrufe\/?(?:[?#]|$))[a-z0-9][^\s]{1,300}$/i,
    titleMust: /pieps|recall|rückruf|prüf|check|austausch|sicherheit|safety|warn/i,
    lese: lesePieps,
  },
];

// Monatsnamen (Englisch + Italienisch) -> Monatszahl, für CT-Slugs.
const MONTHS = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7,
  august: 8, september: 9, october: 10, november: 11, december: 12,
  gennaio: 1, febbraio: 2, marzo: 3, aprile: 4, maggio: 5, giugno: 6, luglio: 7,
  agosto: 8, settembre: 9, ottobre: 10, novembre: 11, dicembre: 12,
};

// Datum aus CT-Slug: "02-november-2021-…", "15-gennaio-2020-…", "august-2012-…".
function dateFromSlug(url) {
  const slug = String(url).split('/').filter(Boolean).pop() || '';
  const year = (slug.match(/\b(20[12]\d)\b/) || [])[1];
  if (!year) return null;
  let month = null;
  for (const name in MONTHS) {
    if (slug.includes(name)) { month = MONTHS[name]; break; }
  }
  if (!month) return null;
  const day = (slug.match(/^(\d{1,2})-/) || [])[1];
  // Ohne Tag: der Erste als Platzhalter, die App zeigt dann nur Monat und Jahr (nurMonat).
  return { date: `${year}-${pad(month)}-${pad(day || 1)}`, nurMonat: !day };
}

// Datum als Textzeile kurz hinter dem Link: "March 4, 2025".
// Im Markdown folgt es auf „)“, im HTML (dort steht nur der Pfad) auf das Ende des Links.
function dateAfterLink(content, url) {
  const DATUM = /^\s*([A-Z][a-z]+) (\d{1,2}), (20\d\d)\b/;
  const hinter = (s, n) => {
    const i = content.lastIndexOf(s);
    return i < 0 ? '' : content.slice(i + s.length, i + s.length + n);
  };
  const html = hinter(`href="${new URL(url).pathname}"`, 1000).match(/^[^<>]*>[^<>]*<\/a>([\s\S]*)/);
  const m = html ? stripTags(html[1]).match(DATUM) : hinter(`${url})`, 80).match(DATUM);
  const name = m && m[1].toLowerCase();
  const month = name && Object.hasOwn(MONTHS, name) && MONTHS[name];
  return month ? `${m[3]}-${pad(month)}-${pad(m[2])}` : null;
}

// Überschrift derselben Kachel: die letzte Marke zwischen dem vorigen Link und diesem.
function titelVorLink(content, url, marke) {
  const ende = content.indexOf(`href="${new URL(url).pathname}"`);
  if (ende < 0) return '';
  const davor = content.slice(Math.max(content.lastIndexOf('href="', ende - 1), ende - 20000, 0), ende);
  const i = davor.lastIndexOf(marke);
  const m = i < 0 ? null : davor.slice(i, i + 2000).match(/^[^<>]*>([^<>]*)</);
  return m ? stripTags(m[1]).slice(0, 200) : '';
}

// Generische Call-to-Action-Texte, die kein Rückruf-Titel sind.
const CTA = /^(jetzt ansehen|mehr( erfahren)?|weiterlesen|details?|hier( klicken)?|view( more)?|read more|learn more|more|zum produkt|download|pdf)$/i;
const pad = (s) => String(s).padStart(2, '0');

function dateFromTitle(text) {
  const m = String(text || '').match(/\b(\d{1,2})\/(\d{1,2})\/(20\d\d)\b/);
  return m && +m[2] <= 12 && +m[1] <= 31 ? `${m[3]}-${pad(m[2])}-${pad(m[1])}` : null;
}
// Nur das Jahr ist bekannt: 1. Januar als Platzhalter, die App zeigt dann nur das Jahr (nurJahr).
function yearGuess(text) {
  const m = String(text || '').match(/\b(20[12]\d)\b/);
  return m ? `${m[1]}-01-01` : null;
}

function cleanTitle(link, url) {
  const t = (link.text || '').trim().replace(/^(download|herunterladen|pdf)[\s:–-]+/i, '').trim();
  if (t && t.length > 10 && !CTA.test(t)) return t;
  return titleFromSlug(url);
}

function recordFrom(hub, url, title, date) {
  const text = `${hub.source} ${title}`;
  // Hub-Einträge stammen von Kletter-/Bergsport-/PSA-Marken. Greift kein
  // Schlagwort (deutsche Produktnamen wie „OHMEGA", „Mega Jul", „Conecto"),
  // wäre „Sonstiges" irreführend -> sinnvoller Default für den Hub.
  // Führt die Seite nur eine Sparte (MSA: Absturzsicherung), steht die Kategorie am Hub fest.
  let category = hub.category || classifyCategory(text);
  if (category === 'Sonstiges') category = 'Bergsport';
  const rec = {
    id: `${hub.source}:${url}`,
    source: hub.source,
    sourceLabel: hub.sourceLabel,
    date,
    // lesbarer Markenname (mit Leerzeichen) -> matchBrand findet die Marke
    manufacturer: hub.sourceLabel || hub.source,
    title: String(title || '').slice(0, 200) || titleFromSlug(url),
    summary: '',
    hazard: null,
    severity: classifySeverity(text),
    category,
    products: [],
    countries: ['EU'],
    sourceUrl: url,
    images: [],
  };
  // Marke steht beim Hub fest -> direkt per Schlüssel anhängen (umgeht ambiguous-Heuristik).
  return attachKnownBrand(rec, hub.brandKey);
}

// Prüft, ob die URL zur erwarteten Hub-Domain gehört (gegen Fremdmarken-Bleed).
// Nur https; hostMust darf String oder Array sein und gilt samt Subdomains.
function hostOk(hub, url) {
  let host;
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:') return false;
    host = u.hostname;
  } catch {
    return false;
  }
  const list = Array.isArray(hub.hostMust) ? hub.hostMust : [hub.hostMust];
  return list.some((h) => host === h || host.endsWith('.' + h));
}

// Kein Hersteller führt auch nur annähernd so viele Rückrufe (Höchststand 12/2026: 16).
const MAX_JE_HUB = 200;

// Link-basierte Hubs (Edelrid, Petzl, Mammut, Climbing Technology).
function scrapeLinks(hub, content) {
  // Kandidaten sammeln: (a) echte <a>-/Markdown-Links, (b) Rohscan nach dem
  // Pfadmuster (manche Seiten liefern Links nur im JSON/Script, nicht als <a>).
  const candidates = new Map(); // url -> Linktext
  for (const link of extractAllLinks(content)) {
    const url = absUrl(link.href, hub.base);
    if (!url) continue;
    if (!candidates.has(url) || (hub.bildlinkZuerst && !candidates.get(url))) candidates.set(url, link.text || '');
  }
  if (hub.rawScan) {
    const rawRe = new RegExp(hub.linkRe.source, 'gi');
    let rm;
    while ((rm = rawRe.exec(content))) {
      if (!rm[0].startsWith('/')) continue; // nur Pfadmuster gefahrlos absolutieren
      const url = absUrl(rm[0], hub.base);
      if (url && !candidates.has(url)) candidates.set(url, '');
    }
  }

  const out = [];
  for (const [url, linktext] of candidates) {
    if (!hostOk(hub, url)) continue;
    if (!hub.linkRe.test(url)) continue;
    if (hub.slugMust && !hub.slugMust.test(url)) continue;
    if (hub.slugDeny && hub.slugDeny.test(url)) continue;
    if (out.length >= MAX_JE_HUB) throw new Error(`zu viele Einträge (über ${MAX_JE_HUB}), Seite verworfen`);
    const text = (hub.titelDavor && titelVorLink(content, url, hub.titelDavor)) || linktext;
    let date = null;
    if (hub.dateFromUrl) {
      const m = url.match(hub.dateFromUrl);
      if (m) date = `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
    }
    if (!date && hub.dateAfterLink) date = dateAfterLink(content, url);
    let nurMonat = false;
    if (!date && hub.dateFromSlug) ({ date, nurMonat } = dateFromSlug(url) || { date: null, nurMonat: false });
    if (!date && hub.dateFromTitle) date = dateFromTitle(text);
    const jahr = date ? null : yearGuess(text) || yearGuess(url);
    const r = recordFrom(hub, url, cleanTitle({ text }, url), date || jahr);
    if (jahr) r.nurJahr = true;
    if (nurMonat) r.nurMonat = true;
    out.push(r);
  }
  return out;
}

// Datum im Dokument, wenn der Dateiname davon abweicht (am PDF nachgelesen).
const SKYLOTEC_TAG = { BREASEY_20260115: '20260114' };

// Skylotec: PDF-Rückrufe (Product_recall_<Name>_<JJJJMMTT>) + /alerts/-Seiten.
function scrapeSkylotec(hub, content) {
  const seen = new Set();
  const out = [];
  for (const link of extractAllLinks(content)) {
    const url = absUrl(link.href, hub.base);
    if (!url || !hostOk(hub, url) || seen.has(url)) continue;
    let title;
    let date = null;
    const pm = url.match(/Product_recall_([A-Za-z0-9-]+)_(\d{8})/i);
    if (pm) {
      const d = SKYLOTEC_TAG[`${pm[1]}_${pm[2]}`] || pm[2];
      // Datum im Titel: zum selben Produkt gibt es mehrere Meldungen
      title = `Produktrückruf ${pm[1].replace(/-/g, ' ')} (Meldung vom ${d.slice(6, 8)}.${d.slice(4, 6)}.${d.slice(0, 4)})`;
      date = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
    } else if (/\/alerts\/[a-z0-9-]{4,}/i.test(url)) {
      title = cleanTitle(link, url);
    } else {
      continue;
    }
    if (out.length >= MAX_JE_HUB) throw new Error(`zu viele Einträge (über ${MAX_JE_HUB}), Seite verworfen`);
    seen.add(url);
    out.push(recordFrom(hub, url, title, date));
  }
  return out;
}

// ---------------------------------------------------------------------------
// Eigene Leser (CAMP, Grivel, MSA Safety, Blue Ice, PIEPS)
// ---------------------------------------------------------------------------
const MONATE = [
  ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'],
  ['januar', 'februar', 'märz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember'],
];
// „Sept.“, „Nov“, „March“, „März“ -> Monatszahl, sonst 0.
function monat(name) {
  const n = String(name).toLowerCase();
  if (n.length < 3) return 0;
  return Math.max(...MONATE.map((namen) => namen.findIndex((m) => m.startsWith(n)) + 1));
}
const tag = (jahr, mon, t) => (mon >= 1 && mon <= 12 && +t >= 1 && +t <= 31 ? { date: `${jahr}-${pad(mon)}-${pad(+t)}` } : null);

// Erstes Datum in einem kurzen Text, in den Schreibweisen dieser Seiten. Eigene Muster statt
// Date.parse: Das liest „05.08.2026“ als 8. Mai. Ohne Tag gilt der Monatserste (nurMonat).
function datumAus(text) {
  const t = String(text || '').slice(0, 200);
  let m = t.match(/\b(\d{1,2})\.\s?(\d{1,2})\.\s?(20\d\d)\b/); // 20. 1. 2026
  if (m) return tag(m[3], +m[2], m[1]);
  m = t.match(/\b(\d{1,2})\.? ([A-Za-zä]{3,9})\.? (20\d\d)\b/); // 29 September 2026, 21 Sep 2026, 20. März 2026
  if (m && monat(m[2])) return tag(m[3], monat(m[2]), m[1]);
  m = t.match(/\b([A-Za-zä]{3,9})\.? (\d{1,2}), (20\d\d)\b/); // Jan. 4, 2021
  if (m && monat(m[1])) return tag(m[3], monat(m[1]), m[2]);
  m = t.match(/\b([A-Za-zä]{3,9})\.?,? (20\d\d)\b/); // Nov., 2026
  if (m && monat(m[1])) return { ...tag(m[2], monat(m[1]), 1), nurMonat: true };
  return null;
}

// Dateiname als Text: „Stop%20Use_Harness.pdf“ -> „Stop Use Harness pdf“.
function dateiWorte(url) {
  let name = new URL(url).pathname.split('/').pop();
  try { name = decodeURIComponent(name); } catch { /* kaputte Kodierung: roh prüfen */ }
  return name.replace(/[_.\s-]+/g, ' ');
}

// Nimmt Einträge an: nur Adressen dieser Seite (Host und Muster), jede Adresse einmal, mit Obergrenze.
// Was wie eine Meldung aussieht und trotzdem nicht übernommen wird, kommt nach `verworfen` (Log):
// `found` allein verrät nicht, dass eine Meldung fehlt.
function sammler(hub) {
  const out = [];
  const verworfen = [];
  const seen = new Set();
  const gehoert = (url) => !!url && hostOk(hub, url) && hub.linkRe.test(url);
  const neu = (url) => !seen.has(kennung(url));
  // produkt: Überschrift des Produkts auf der Seite; ordneZu() macht aus ihren Meldungen eine Karte.
  const nimm = (adresse, title, d, produkt) => {
    const url = adresse && adresse.split('#')[0]; // ein Anker ist keine eigene Meldung
    if (!gehoert(url) || !neu(url)) return;
    if (out.length >= MAX_JE_HUB) throw new Error(`zu viele Einträge (über ${MAX_JE_HUB}), Seite verworfen`);
    seen.add(kennung(url));
    const r = recordFrom(hub, url, title, d?.date || null);
    // Der Dateiname nennt die Art manchmal deutlicher als der Linktext (Grivel: „…Safety_Notice_Stop_Use…“).
    if (NUTZUNGSVERBOT.test(dateiWorte(url))) r.severity = 'high';
    if (d?.nurMonat) r.nurMonat = true;
    if (d?.nurJahr) r.nurJahr = true;
    if (produkt) r.ueberschrift = produkt;
    out.push(r);
  };
  const verwirf = (text) => { if (verworfen.length < MAX_JE_HUB) verworfen.push(String(text).slice(0, 200)); };
  return { out, verworfen, gehoert, nimm, verwirf };
}

// Liefert zu einer Textstelle die letzte Überschrift davor. Die Stellen müssen aufsteigend kommen:
// Jede Überschrift wird nur einmal angesehen, sonst wächst die Laufzeit mit Überschriften mal Links.
function kopfSucher(koepfe) {
  let i = 0;
  let text = '';
  return (pos) => {
    for (; i < koepfe.length && koepfe[i].bis <= pos; i++) text = koepfe[i].text;
    return text;
  };
}

// CAMP (Markdown über den Proxy): „### [Titel](Adresse "Titel")“, darunter Rubrik, Text und Datumszeile.
// Grenze ist jede Überschrift, auch eine nicht lesbare: Sonst fiele deren Text dem Beitrag davor zu.
function leseCamp(hub, content) {
  const s = sammler(hub);
  const koepfe = [...content.matchAll(/^### .*$/gm)];
  const beitraege = new Set();
  koepfe.forEach((k, i) => {
    const m = k[0].slice(0, 1000).match(/^### \[(.{1,300}?)\]\((https:\/\/[^)\s"]{1,300})[)\s]/);
    if (!m || !s.gehoert(m[2])) return;
    beitraege.add(m[2]);
    const von = k.index + k[0].length;
    const block = content.slice(von, Math.min(koepfe[i + 1]?.index ?? Infinity, von + 2500));
    const titel = stripTags(m[1].replace(/\\([[\]"*_()])/g, '$1'));
    if (!/^safety notices?\s*$/im.test(block) && !hub.titleMust.test(titel)) return s.verwirf(titel);
    const zeile = block.match(/^(\d{1,2} [A-Za-z]{3,9} 20\d\d)\s*$/m);
    s.nimm(m[2], titel, zeile && datumAus(zeile[1]));
  });
  return { records: s.out, found: beitraege.size, verworfen: s.verworfen };
}

// Grivel: Meldung ist jeder Link, dessen Text mit dem Datum beginnt („29 September 2026, …“).
function leseGrivel(hub, content) {
  const s = sammler(hub);
  const kopfVor = kopfSucher(extractHeadings(content, '1-6'));
  for (const l of extractLinks(content, { ort: true })) {
    const m = l.text.match(/^(\d{1,2} [A-Za-z]{3,9}\.? 20\d\d|[A-Za-z]{3,9}\.? \d{1,2}, 20\d\d)\s?[,:;–-]?\s+(.{3,})$/);
    const d = m && datumAus(m[1]);
    if (!d) continue;
    const url = absUrl(l.href, hub.base);
    if (!s.gehoert(url)) { s.verwirf(l.text); continue; }
    const art = m[2].replace(/\s*\(see official communication\)/i, '').trim();
    const produkt = kopfVor(l.von);
    s.nimm(url, produkt ? `${produkt}: ${art}` : art, d, produkt);
  }
  return { records: s.out, found: s.out.length, verworfen: s.verworfen };
}

// MSA Safety: „<a href=PDF>Titel</a> - Nov., 2026“. Gezählt wird jede Meldung der Liste, die einen
// Titel hat; sonst sähe ein Umbau auf „Download“-Knöpfe wie eine gesunde Liste ohne Treffer aus.
function leseMsa(hub, content) {
  const s = sammler(hub);
  const meldungen = new Set();
  for (const l of extractLinks(content, { ort: true })) {
    const url = absUrl(l.href, hub.base);
    if (!s.gehoert(url) || l.text.length <= 10 || CTA.test(l.text) || meldungen.has(url)) continue;
    meldungen.add(url);
    if (!hub.titleMust.test(l.text)) { s.verwirf(l.text); continue; }
    const dahinter = stripTags(content.slice(l.bis, l.bis + 300).split(/<\/li|<li\b|<a\b/i)[0]);
    s.nimm(url, l.text, datumAus(dahinter.slice(0, 40)));
  }
  const found = meldungen.size;
  if (found >= 10 && !s.out.length) throw new Error(`keine von ${found} Meldungen zur Absturzsicherung (Titel umgestellt?)`);
  const ohne = s.out.filter((r) => !r.date).length;
  if (s.out.length >= 5 && ohne > s.out.length / 2) throw new Error(`${ohne} von ${s.out.length} Meldungen ohne Datum (Schreibweise geändert?)`);
  return { records: s.out, found, verworfen: s.verworfen };
}

// Blue Ice: Der Titel steht in der Karte (card__title), nicht im Linktext, und zwar hinter dem ersten
// Link der Karte. Steht schon vor dem allerersten Link ein Titel, ist die Reihenfolge umgekehrt.
// Gesucht wird nur bis zum Link der Nachbarkarte; ohne Titel bleibt der Dateiname.
function leseBlueIce(hub, content) {
  const s = sammler(hub);
  const alle = extractLinks(content, { ort: true }).map((l) => ({ ...l, url: absUrl(l.href, hub.base) }));
  const links = alle.filter((l) => s.gehoert(l.url));
  // Ein PDF, dessen Adresse nicht passt, ist vermutlich eine Meldung: ins Log statt still übergehen.
  for (const l of alle) if (l.url && !s.gehoert(l.url) && /\.pdf(?:[?#]|$)/i.test(l.url)) s.verwirf(`${l.text} ${l.url}`);
  const karten = links.filter((l, i) => i === 0 || kennung(l.url) !== kennung(links[i - 1].url));
  const titelIn = (von, bis) => [...content.slice(Math.max(0, von), bis)
    .matchAll(/<(p|h[1-6]|div|span)\b[^<>]{0,200}card__title[^<>]{0,200}>([\s\S]{1,600}?)<\/\1\s*>/gi)].map((m) => stripTags(m[2])).filter(Boolean);
  const davor = karten.length > 0 && titelIn(karten[0].von - 1500, karten[0].von).length > 0;
  karten.forEach((l, i) => {
    const titel = davor
      ? titelIn(Math.max(l.von - 1500, karten[i - 1]?.bis ?? 0), l.von).pop()
      : titelIn(l.bis, Math.min(l.von + 1500, karten[i + 1]?.von ?? Infinity))[0];
    s.nimm(l.url, titel || titleFromSlug(l.url), null);
  });
  return { records: s.out, found: s.out.length, verworfen: s.verworfen };
}

// PIEPS: Abschnitt je Jahresüberschrift, nur im Hauptteil. Allgemeine Links („Mehr Informationen“) zählen nicht.
function lesePieps(hub, content) {
  const s = sammler(hub);
  const haupt = content.slice(Math.max(0, content.search(/<main\b/i))).split(/<\/main|<footer|<aside/i, 1)[0];
  const koepfe = extractHeadings(haupt);
  koepfe.forEach((k, i) => {
    const jahr = (k.text.match(/^(20\d\d):?$/) || [])[1];
    if (!jahr) return;
    const block = haupt.slice(k.bis, Math.min(koepfe[i + 1]?.von ?? Infinity, k.bis + 6000));
    for (const l of extractLinks(block)) {
      if (l.text.length > 10 && hub.titleMust.test(l.text)) s.nimm(absUrl(l.href, hub.base), l.text, { date: `${jahr}-01-01`, nurJahr: true });
      else if (l.text) s.verwirf(l.text);
    }
  });
  return { records: s.out, found: s.out.length, verworfen: s.verworfen };
}

/** Wertet einen Hub-Inhalt aus. found = gelesene Einträge (0 = Ausfall/Seitenumbau). */
export function parseHub(hub, content) {
  if (hub.lese) return hub.lese(hub, String(content || ''));
  const records = hub.mode === 'skylotec' ? scrapeSkylotec(hub, content) : scrapeLinks(hub, content);
  const found = hub.meldungRe ? (content.match(hub.meldungRe) || []).length : records.length;
  return { records, found };
}

// Manche Seiten liefert der Proxy zeitweise ohne die Meldungsliste (so Petzl am 12.12.2026,
// deshalb seit dem 25.12. direkt gelesen). Nach einer Pause kommt sie meist vollständig.
const PROXY_VERSUCHE = 4;
// Gesund dauern alle Hubs zusammen rund 40 s. Hängt der Proxy, müssen die übrigen Quellen
// trotzdem drankommen: erst fallen die Wiederholungen weg, dann die restlichen Hubs.
const ZEITBUDGET_MS = 420000;

const leererCheck = (hub) => ({ key: hub.source, label: hub.sourceLabel, found: 0, ...(hub.rollend ? { rollend: true } : {}) });

export async function fetchHub(hub, { wiederholenBis = Infinity } = {}) {
  const check = leererCheck(hub);
  try {
    let records = [];
    let found = 0;
    let verworfen = [];
    for (let v = 1; v <= (hub.via === 'proxy' ? PROXY_VERSUCHE : 1) && !found; v++) {
      if (v > 1 && Date.now() > wiederholenBis) break;
      if (v > 1) await sleep(10000);
      const content = hub.via === 'proxy'
        ? await fetchViaProxy(hub.url, v > 1 ? { headers: { 'X-No-Cache': 'true' } } : {})
        : await fetchText(hub.url, { timeout: 30000, retries: 1 });
      ({ records, found, verworfen = [] } = parseHub(hub, content));
    }
    console.log(`[hersteller] ${hub.source}: ${records.length} Einträge (${hub.via})`);
    // Neueste stehen oben: Die ersten genügen, um eine fehlende Meldung zu bemerken.
    if (verworfen.length) console.log(`[hersteller] ${hub.source}: ${verworfen.length} nicht übernommen, zuerst: ${einzeilig(verworfen.slice(0, 5).join(' | '))}`);
    return { records, check: { ...check, found } };
  } catch (e) {
    console.warn(`[hersteller] ${hub.source} fehlgeschlagen (${hub.url}): ${einzeilig(e.message)}`);
    return { records: [], check: { ...check, error: e.message } };
  }
}

export async function fetchManufacturers({ budget = ZEITBUDGET_MS } = {}) {
  const start = Date.now();
  const ergebnis = new Map();
  // Direkte Seiten zuerst: Hängt der Proxy, verbraucht er sonst das Zeitbudget, das sie gar nicht brauchen.
  for (const hub of [...HUBS].sort((a, b) => (a.via === 'proxy') - (b.via === 'proxy'))) {
    if (Date.now() > start + budget) {
      ergebnis.set(hub, { records: [], check: { ...leererCheck(hub), error: 'Zeitbudget überschritten' } });
      continue;
    }
    ergebnis.set(hub, await fetchHub(hub, { wiederholenBis: start + budget / 2 }));
    await sleep(500); // höflich zum Proxy bleiben
  }
  const alle = HUBS.map((h) => ergebnis.get(h));
  return { records: alle.flatMap((r) => r.records), checks: alle.map((r) => r.check) };
}
