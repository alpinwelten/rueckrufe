// html.js — abhängigkeitsfreie HTML-Helfer (Link-Extraktion, Entities, Tags).
const ENTITIES = {
  '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&apos;': "'",
  '&nbsp;': ' ', '&shy;': '', '&auml;': 'ä', '&ouml;': 'ö', '&uuml;': 'ü', '&Auml;': 'Ä',
  '&Ouml;': 'Ö', '&Uuml;': 'Ü', '&szlig;': 'ß', '&eacute;': 'é', '&ndash;': '–', '&mdash;': '—',
};

const zeichen = (n) => (n <= 0x10ffff ? String.fromCodePoint(n) : '');

export function decodeEntities(s) {
  return String(s || '')
    .replace(/&#(\d+);/g, (_, n) => zeichen(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => zeichen(parseInt(n, 16)))
    .replace(/&[a-z]+;/gi, (m) => ENTITIES[m] ?? m);
}

export function stripTags(s) {
  // NFC: manche Seiten liefern Umlaute zerlegt (u + Trema), dann greifen Wortlisten und Suche nicht.
  // Vorher kürzen: normalize() braucht bei präparierten Zeichenketten quadratisch lange.
  return decodeEntities(String(s || '').replace(/<[^<>]{1,2000}>/g, ' ')).slice(0, 2000).normalize('NFC')
    .replace(/[\p{Cs}\p{Cf}]/gu, '') // halbe und unsichtbare Zeichen (Trennstelle, Nullbreite, Schreibrichtung)
    .replace(/[\s\p{Cc}]+/gu, ' ').trim();
}

// Liefert [{ href, text }] aller <a>-Tags. Längen sind begrenzt und das Tag-Ende wird per
// indexOf gesucht, damit eine präparierte Seite den Lauf nicht über die Laufzeit blockiert.
// Mit ort: true kommen die Stellen im Text dazu (von = Beginn des Tags, bis = hinter </a>).
export function extractLinks(html, { ort = false } = {}) {
  const out = [];
  const re = /<a\b([^<>]{0,2000})>/gi;
  const schluss = /<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const href = m[1].match(/\bhref\s*=\s*["']([^"']+)["']/i);
    if (!href) continue; // vor der Suche nach </a>, sonst wird der Rest je Tag neu durchsucht
    schluss.lastIndex = re.lastIndex;
    const ende = schluss.exec(html);
    if (!ende) break;
    const link = { href: decodeEntities(href[1]), text: stripTags(html.slice(re.lastIndex, ende.index)) };
    out.push(ort ? { ...link, von: m.index, bis: schluss.lastIndex } : link);
    re.lastIndex = schluss.lastIndex;
  }
  return out;
}

// Liefert [{ text, von, bis }] aller <h2>-Überschriften (bis = hinter </h2>). Das Ende wird nur in
// einem begrenzten Fenster gesucht, damit viele offene Tags den Lauf nicht aufhalten.
export function extractHeadings(html) {
  const out = [];
  const re = /<h2\b[^<>]{0,300}>/gi;
  let m;
  while ((m = re.exec(html))) {
    const ende = html.slice(re.lastIndex, re.lastIndex + 600).search(/<\/h2>/i);
    if (ende < 0) continue;
    out.push({ text: stripTags(html.slice(re.lastIndex, re.lastIndex + ende)), von: m.index, bis: re.lastIndex + ende + 5 });
    re.lastIndex += ende + 5;
  }
  return out;
}

// Liefert [{ href, text }] aller Markdown-Links [Text](URL).
// Bild-Links (![alt](url)) werden übersprungen.
export function extractMarkdownLinks(md) {
  const out = [];
  const re = /\[([^\]]{1,200})\]\((https?:\/\/[^)\s]{1,2000})\)/g;
  let m;
  while ((m = re.exec(md))) {
    if (md[m.index - 1] === '!') continue; // Bild-Markdown auslassen
    out.push({ href: decodeEntities(m[2]), text: stripTags(m[1]) });
  }
  return out;
}

// Vereint <a>- und Markdown-Links (für HTML- wie Proxy-/Markdown-Inhalte).
export function extractAllLinks(content) {
  return [...extractLinks(content), ...extractMarkdownLinks(content)];
}

// Slug -> lesbarer Titel ("vorsorglicher-rueckruf" -> "Vorsorglicher Rueckruf").
// Robust gegen Query (?v=…), Dateiendung und eingebettete Shopify-UUIDs.
export function titleFromSlug(slug) {
  const last = String(slug || '').split('?')[0].split('/').filter(Boolean).pop() || '';
  let lesbar = last;
  try { lesbar = decodeURIComponent(last); } catch { /* ungültige %-Folge: Rohtext behalten */ }
  const s = lesbar
    .replace(/\.[a-z0-9]{2,4}$/i, '') // Dateiendung
    .replace(/[-_][0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '') // UUID
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return s.replace(/\b\w/g, (c) => c.toUpperCase());
}

export function absUrl(href, base) {
  try {
    return new URL(href, base).href;
  } catch {
    return null;
  }
}
