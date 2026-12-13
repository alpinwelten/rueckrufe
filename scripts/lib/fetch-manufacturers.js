// fetch-manufacturers.js — Hersteller-Rückrufseiten.
// Best-Effort: extrahiert Detail-Links aus den Rückruf-Hubs. Direkte Hubs
// (Edelrid) werden per curl gelesen; JS-gerenderte / bot-geschützte Hubs
// (Petzl, Mammut, Skylotec) über den r.jina.ai-Proxy als Markdown. Bricht bei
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
  },
  {
    // Proxy – Liste ist JS-gerendert. Seit Juli 2026 steht das Datum als Textzeile unter
    // dem Link (/safety-alerts/<slug>/<id>.html), vorher im Pfad (/safety-alerts/JJJJ-MM-TT/…).
    source: 'Petzl', sourceLabel: 'Petzl', brandKey: 'petzl', via: 'proxy', base: 'https://www.petzl.com',
    url: 'https://www.petzl.com/INT/en/Professional/safety-alerts', hostMust: 'petzl.com',
    linkRe: /\/safety-alerts\/(?:\d{4}-\d{1,2}-\d{1,2}\/[a-z0-9-]{4,}|[^/?#]+\/[^/?#]+\.html)/i,
    dateFromUrl: /\/(\d{4})-(\d{1,2})-(\d{1,2})\//, dateAfterLink: true,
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
    linkRe: /^https:\/\/(?:grivel\.com\/blogs\/communication\/[a-z0-9-]{4,200}|cdn\.shopify\.com\/s\/files\/1\/0030\/4044\/4451\/files\/[\w.-]{4,200}\.pdf(?:\?v=\d{1,12})?)$/i,
    lese: leseGrivel,
  },
  {
    // Direkt – deutsche Seite: Überschrift, Datum im Absatz darunter, dann der Link zur Meldung.
    source: 'Ocun', sourceLabel: 'Ocún', brandKey: 'ocun', via: 'direct', base: 'https://www.ocun.com',
    url: 'https://www.ocun.com/de/service/recalls', hostMust: 'www.ocun.com',
    linkRe: /^https:\/\/www\.ocun\.com\/(?:(?:de\/)?sites\/recall-[a-z0-9-]{3,200}|data\/files\/[\w/-]{3,200}\.pdf)$/i,
    lese: leseOcun,
  },
  {
    // Direkt – Industrie-PSA: Die Liste führt alle Sparten (Gasmessung, Atemschutz, Helme). Übernommen
    // wird nur die Absturzsicherung (titleMust), gezählt wird die ganze Liste. Alle Ziele sind PDF.
    source: 'MSA', sourceLabel: 'MSA Safety', brandKey: 'msa', via: 'direct', base: 'https://de.msasafety.com',
    url: 'https://de.msasafety.com/product-safety?locale=en', hostMust: 'assetlibrary.msasafety.com',
    linkRe: /^https:\/\/assetlibrary\.msasafety\.com\/(?:m\/[0-9a-f]{6,24}\/original|asset\/[0-9a-f-]{36})\/[^?#]{3,300}\.pdf$/i,
    titleMust: /\b(?:PFLs?|SRLs?|lifelines?|latchways|v-edge|v-shock|v-tec|uebss|harness(?:es)?|workman|lanyards?|fall arrest\w*)\b/i,
    defaultCategory: 'PSAgA', lese: leseMsa,
  },
  {
    // Direkt – zwei Karten mit PDF im Shopify-Speicher des Blue-Ice-Shops, ohne Datum. Das Jahr im
    // Kartentext ist der Kaufzeitraum, nicht der Meldetag: Es wird kein Datum geraten.
    source: 'BlueIce', sourceLabel: 'Blue Ice', brandKey: 'blueice', via: 'direct', base: 'https://www.blueice.com',
    url: 'https://www.blueice.com/pages/safety-alerts', hostMust: 'cdn.shopify.com',
    linkRe: /^https:\/\/cdn\.shopify\.com\/s\/files\/1\/0564\/7381\/3103\/files\/[\w.-]{4,200}\.pdf(?:\?v=\d{1,12})?$/i,
    lese: leseBlueIce,
  },
  {
    // Direkt – deutsche Liste neben der Black-Diamond-Seite: Jahr als Zwischenüberschrift, darunter die Links.
    source: 'Pieps', sourceLabel: 'PIEPS', brandKey: 'pieps', via: 'direct', base: 'https://www.pieps.com',
    url: 'https://www.pieps.com/produktrueckrufe/', hostMust: 'www.pieps.com',
    linkRe: /^https:\/\/www\.pieps\.com\/(?!(?:[a-z]{2}\/)?produktrueckrufe\/?(?:[?#]|$))[a-z0-9][^\s]{1,300}$/i,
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
function dateAfterLink(content, url) {
  const i = content.lastIndexOf(url);
  if (i < 0) return null;
  const m = content.slice(i + url.length, i + url.length + 80).match(/^\)\s+([A-Z][a-z]+) (\d{1,2}), (20\d\d)\b/);
  const name = m && m[1].toLowerCase();
  const month = name && Object.hasOwn(MONTHS, name) && MONTHS[name];
  return month ? `${m[3]}-${pad(month)}-${pad(m[2])}` : null;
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
  let category = classifyCategory(text);
  if (category === 'Sonstiges') category = hub.defaultCategory || 'Bergsport';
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
    if (url && !candidates.has(url)) candidates.set(url, link.text || '');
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
  for (const [url, text] of candidates) {
    if (!hostOk(hub, url)) continue;
    if (!hub.linkRe.test(url)) continue;
    if (hub.slugMust && !hub.slugMust.test(url)) continue;
    if (hub.slugDeny && hub.slugDeny.test(url)) continue;
    if (out.length >= MAX_JE_HUB) throw new Error(`zu viele Einträge (über ${MAX_JE_HUB}), Seite verworfen`);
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
      const d = pm[2];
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
// Eigene Leser (CAMP, Grivel, Ocún, MSA Safety, Blue Ice, PIEPS)
// ---------------------------------------------------------------------------
const MONATE_EN = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
// „Sept.“, „Nov“, „March“ -> Monatszahl, sonst 0.
function monat(name) {
  const n = String(name).toLowerCase();
  return n.length < 3 ? 0 : MONATE_EN.findIndex((m) => m.startsWith(n)) + 1;
}
const tag = (jahr, mon, t) => (mon >= 1 && mon <= 12 && +t >= 1 && +t <= 31 ? { date: `${jahr}-${pad(mon)}-${pad(+t)}` } : null);

// Erstes Datum in einem kurzen Text, in den Schreibweisen dieser Seiten. Eigene Muster statt
// Date.parse: Das liest „05.08.2026“ als 8. Mai. Ohne Tag gilt der Monatserste (nurMonat).
function datumAus(text) {
  const t = String(text || '').slice(0, 200);
  let m = t.match(/\b(\d{1,2})\.\s?(\d{1,2})\.\s?(20\d\d)\b/); // 20. 1. 2026
  if (m) return tag(m[3], +m[2], m[1]);
  m = t.match(/\b(\d{1,2}) ([A-Za-z]{3,9})\.? (20\d\d)\b/); // 29 September 2026, 21 Sep 2026
  if (m && monat(m[2])) return tag(m[3], monat(m[2]), m[1]);
  m = t.match(/\b([A-Za-z]{3,9})\.? (\d{1,2}), (20\d\d)\b/); // Jan. 4, 2021
  if (m && monat(m[1])) return tag(m[3], monat(m[1]), m[2]);
  m = t.match(/\b([A-Za-z]{3,9})\.?,? (20\d\d)\b/); // Nov., 2026
  if (m && monat(m[1])) return { ...tag(m[2], monat(m[1]), 1), nurMonat: true };
  return null;
}

// Nimmt Einträge an: nur Adressen dieser Seite (Host und Muster), jede Adresse einmal, mit Obergrenze.
function sammler(hub) {
  const out = [];
  const seen = new Set();
  const passt = (url) => !!url && hostOk(hub, url) && hub.linkRe.test(url) && !seen.has(kennung(url));
  const nimm = (url, title, d) => {
    if (!passt(url)) return;
    if (out.length >= MAX_JE_HUB) throw new Error(`zu viele Einträge (über ${MAX_JE_HUB}), Seite verworfen`);
    seen.add(kennung(url));
    const r = recordFrom(hub, url, title, d?.date || null);
    // Der Dateiname nennt die Art manchmal deutlicher als der Linktext (Grivel: „…Safety_Notice_Stop_Use…“).
    if (NUTZUNGSVERBOT.test(new URL(url).pathname.split('/').pop().replace(/[_.-]+/g, ' '))) r.severity = 'high';
    if (d?.nurMonat) r.nurMonat = true;
    if (d?.nurJahr) r.nurJahr = true;
    out.push(r);
  };
  return { out, passt, nimm };
}

// Letzte Überschrift vor einer Textstelle.
function kopfVor(koepfe, pos) {
  let text = '';
  for (const k of koepfe) {
    if (k.bis > pos) break;
    text = k.text;
  }
  return text;
}

// CAMP (Markdown über den Proxy): „### [Titel](Adresse "Titel")“, darunter Rubrik, Text und Datumszeile.
function leseCamp(hub, content) {
  const s = sammler(hub);
  const beitraege = [...content.matchAll(/^### \[([^\]\n]{1,300})\]\((https:\/\/[^)\s"]{1,300})(?: "[^"\n]{0,400}")?\)/gm)]
    .filter((m) => hostOk(hub, m[2]) && hub.linkRe.test(m[2]));
  beitraege.forEach((m, i) => {
    const von = m.index + m[0].length;
    const block = content.slice(von, Math.min(beitraege[i + 1]?.index ?? Infinity, von + 2500));
    const titel = stripTags(m[1]);
    if (!/^safety notices?\s*$/im.test(block) && !hub.titleMust.test(titel)) return;
    const zeile = block.match(/^(\d{1,2} [A-Za-z]{3,9} 20\d\d)\s*$/m);
    s.nimm(m[2], titel, zeile && datumAus(zeile[1]));
  });
  return { records: s.out, found: beitraege.length };
}

// Grivel: Meldung ist jeder Link, dessen Text mit dem Datum beginnt („29 September 2026, …“).
function leseGrivel(hub, content) {
  const s = sammler(hub);
  const koepfe = extractHeadings(content);
  for (const l of extractLinks(content, { ort: true })) {
    const m = l.text.match(/^(\d{1,2} [A-Za-z]{3,9} 20\d\d),?\s+(.{3,})$/);
    const d = m && datumAus(m[1]);
    const url = absUrl(l.href, hub.base);
    if (!d || !s.passt(url)) continue;
    const art = m[2].replace(/\s*\(see official communication\)/i, '').trim();
    const produkt = kopfVor(koepfe, l.von);
    s.nimm(url, produkt ? `${produkt}: ${art}` : art, d);
  }
  return { records: s.out, found: s.out.length };
}

// Ocún: je Überschrift ein Eintrag. Datum steht direkt darunter, Meldung ist der erste passende Link
// bis zur nächsten Überschrift. Ohne Datum zählt nur eine Rückrufseite (/sites/recall-…), kein PDF.
function leseOcun(hub, content) {
  const s = sammler(hub);
  const koepfe = extractHeadings(content);
  koepfe.forEach((k, i) => {
    const block = content.slice(k.bis, Math.min(koepfe[i + 1]?.von ?? Infinity, k.bis + 6000));
    const d = datumAus(stripTags(block.slice(0, 400)).slice(0, 16));
    const url = extractLinks(block).map((l) => absUrl(l.href, hub.base)).find((u) => s.passt(u));
    if (k.text && url && (d || /\/sites\/recall-/.test(url))) s.nimm(url, k.text, d);
  });
  return { records: s.out, found: s.out.length };
}

// MSA Safety: „<a href=PDF>Titel</a> - Nov., 2026“. Gezählt wird jede Meldung der Liste.
function leseMsa(hub, content) {
  const s = sammler(hub);
  let found = 0;
  for (const l of extractLinks(content, { ort: true })) {
    const url = absUrl(l.href, hub.base);
    if (!s.passt(url)) continue;
    found++;
    if (hub.titleMust.test(l.text)) s.nimm(url, l.text, datumAus(content.slice(l.bis, l.bis + 60).split('<')[0]));
  }
  return { records: s.out, found };
}

// Blue Ice: Titel steht in der Karte hinter dem Link (card__title), nicht im Linktext.
function leseBlueIce(hub, content) {
  const s = sammler(hub);
  for (const l of extractLinks(content, { ort: true })) {
    const url = absUrl(l.href, hub.base);
    if (!s.passt(url)) continue;
    const karte = content.slice(l.von, l.von + 1500).match(/<p\b[^<>]{0,200}card__title[^<>]{0,200}>([^<]{1,200})</);
    s.nimm(url, (karte && stripTags(karte[1])) || titleFromSlug(url), null);
  }
  return { records: s.out, found: s.out.length };
}

// PIEPS: Abschnitt je Jahresüberschrift, bis zur nächsten Überschrift oder zum Ende des Hauptteils.
function lesePieps(hub, content) {
  const s = sammler(hub);
  const koepfe = extractHeadings(content);
  koepfe.forEach((k, i) => {
    if (!/^20\d\d$/.test(k.text)) return;
    const block = content.slice(k.bis, Math.min(koepfe[i + 1]?.von ?? Infinity, k.bis + 6000)).split(/<\/main|<footer|<aside/i)[0];
    for (const l of extractLinks(block)) {
      if (l.text.length > 10) s.nimm(absUrl(l.href, hub.base), l.text, { date: `${k.text}-01-01`, nurJahr: true });
    }
  });
  return { records: s.out, found: s.out.length };
}

/** Wertet einen Hub-Inhalt aus. found = gelesene Einträge (0 = Ausfall/Seitenumbau). */
export function parseHub(hub, content) {
  if (hub.lese) return hub.lese(hub, String(content || ''));
  const records = hub.mode === 'skylotec' ? scrapeSkylotec(hub, content) : scrapeLinks(hub, content);
  const found = hub.meldungRe ? (content.match(hub.meldungRe) || []).length : records.length;
  return { records, found };
}

// Manche Seiten liefert der Proxy zeitweise ohne die Meldungsliste (Petzl: „2 results“ ohne
// Einträge, gemessen 12.12.2026). Nach einer Pause kommt sie meist vollständig.
const PROXY_VERSUCHE = 4;
// Gesund dauern alle Hubs zusammen rund 40 s. Hängt der Proxy, müssen die übrigen Quellen
// trotzdem drankommen: erst fallen die Wiederholungen weg, dann die restlichen Hubs.
const ZEITBUDGET_MS = 420000;

export async function fetchHub(hub, { wiederholenBis = Infinity } = {}) {
  const check = { key: hub.source, label: hub.sourceLabel, found: 0, ...(hub.rollend ? { rollend: true } : {}) };
  try {
    let records = [];
    let found = 0;
    for (let v = 1; v <= (hub.via === 'proxy' ? PROXY_VERSUCHE : 1) && !found; v++) {
      if (v > 1 && Date.now() > wiederholenBis) break;
      if (v > 1) await sleep(10000);
      const content = hub.via === 'proxy'
        ? await fetchViaProxy(hub.url, v > 1 ? { headers: { 'X-No-Cache': 'true' } } : {})
        : await fetchText(hub.url, { timeout: 30000, retries: 1 });
      ({ records, found } = parseHub(hub, content));
    }
    console.log(`[hersteller] ${hub.source}: ${records.length} Einträge (${hub.via})`);
    return { records, check: { ...check, found } };
  } catch (e) {
    console.warn(`[hersteller] ${hub.source} fehlgeschlagen (${hub.url}): ${einzeilig(e.message)}`);
    return { records: [], check: { ...check, error: e.message } };
  }
}

export async function fetchManufacturers({ budget = ZEITBUDGET_MS } = {}) {
  const start = Date.now();
  const records = [];
  const checks = [];
  for (const hub of HUBS) {
    if (Date.now() > start + budget) {
      checks.push({ key: hub.source, label: hub.sourceLabel, found: 0, error: 'Zeitbudget überschritten' });
      continue;
    }
    const r = await fetchHub(hub, { wiederholenBis: start + budget / 2 });
    records.push(...r.records);
    checks.push(r.check);
    await sleep(500); // höflich zum Proxy bleiben
  }
  return { records, checks };
}
