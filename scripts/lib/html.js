// html.js — abhängigkeitsfreie HTML-Helfer (Link-Extraktion, Entities, Tags).
const ENTITIES = {
  '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&apos;': "'",
  '&nbsp;': ' ', '&shy;': '', '&auml;': 'ä', '&ouml;': 'ö', '&uuml;': 'ü', '&Auml;': 'Ä',
  '&Ouml;': 'Ö', '&Uuml;': 'Ü', '&szlig;': 'ß', '&eacute;': 'é', '&ndash;': '–', '&mdash;': '—',
  '&reg;': '®', '&trade;': '™', '&copy;': '©', '&deg;': '°', '&hellip;': '…', '&bdquo;': '„', '&ldquo;': '“', '&rdquo;': '”', '&lsquo;': '‘', '&rsquo;': '’',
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
  const schluss = /<\/a\s*>/gi; // Blue Ice schreibt „</a >“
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

// Liefert [{ text, von, bis }] aller Überschriften der genannten Stufen (bis = hinter dem Endtag).
// Ist eine nicht lesbar (Tag oder Inhalt zu lang, kein Ende), kommt sie mit leerem Text: Sie beendet
// trotzdem den Abschnitt davor, sonst bekäme ihre Meldung den Titel des vorigen Produkts.
export function extractHeadings(html, stufen = '2') {
  const out = [];
  const re = new RegExp(`<h[${stufen}]\\b(?:[^<>]{0,2000}>)?`, 'gi');
  const schluss = new RegExp(`</h[${stufen}]\\s*>`, 'gi');
  let ende = null; // nächstes Endtag; wird nur weitergesucht, wenn es überholt ist (sonst quadratisch)
  let m;
  while ((m = re.exec(html))) {
    if (ende !== false && (!ende || ende.index < re.lastIndex)) {
      schluss.lastIndex = re.lastIndex;
      ende = schluss.exec(html) || false;
    }
    const lesbar = m[0].endsWith('>') && ende && ende.index - re.lastIndex <= 3000;
    if (lesbar) {
      const text = stripTags(html.slice(re.lastIndex, ende.index));
      re.lastIndex = ende.index + ende[0].length;
      out.push({ text, von: m.index, bis: re.lastIndex });
    } else out.push({ text: '', von: m.index, bis: re.lastIndex });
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
