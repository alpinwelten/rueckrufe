// taxonomy.js — Marken-Verzeichnis, Klassifikation (Kategorie + Schweregrad),
// Normalisierung und Deduplizierung. Geteilt von allen Fetchern und vom Build.
//
// Eine "Recall"-Einheit hat dieses Schema (siehe docs/spec.md):
//   { id, source, sourceLabel, date, manufacturer, title, summary, hazard,
//     severity, category, products[], countries[], sourceUrl,
//     manufacturerUrl, manufacturerName, images[] }

// ---------------------------------------------------------------------------
// Marken: Hersteller von PSAgA / Bergsport / Arbeitssicherheit.
// home   = offizielle Startseite (Fallback-Link, "Auf Hersteller-Startseite")
// recall = konkrete Rückruf-/Sicherheitsseite, falls bekannt
// aliases= Schreibweisen, wie sie in Quelldaten auftauchen (lowercase-Vergleich)
// ---------------------------------------------------------------------------
export const BRANDS = [
  { key: 'edelrid', name: 'EDELRID', home: 'https://edelrid.com/de-de', recall: 'https://edelrid.com/de-de/service/warnhinweis', aliases: ['edelrid'] },
  { key: 'petzl', name: 'Petzl', home: 'https://www.petzl.com', recall: 'https://www.petzl.com/INT/en/Professional/safety-alerts', aliases: ['petzl'] },
  { key: 'mammut', name: 'Mammut', home: 'https://www.mammut.com', recall: 'https://www.mammut.com', aliases: ['mammut'] },
  { key: 'blackdiamond', name: 'Black Diamond', home: 'https://www.blackdiamondequipment.com', recall: 'https://www.blackdiamondequipment.com/pages/product-recalls', aliases: ['black diamond', 'blackdiamond', 'black diamond equipment'] },
  { key: 'beal', name: 'Beal', home: 'https://www.beal-planet.com', recall: 'https://www.beal-planet.com', aliases: ['beal'] },
  { key: 'camp', name: 'CAMP', home: 'https://www.camp.it', recall: 'https://www.camp.it', aliases: ['camp', 'c a m p', 'camp safety'], denies: ['camp rockers'], ambiguous: true },
  { key: 'skylotec', name: 'SKYLOTEC', home: 'https://www.skylotec.com', recall: 'https://www.skylotec.com/int_de/Retouren-und-Rueckrufe/', aliases: ['skylotec'] },
  { key: 'austrialpin', name: 'AustriAlpin', home: 'https://www.austrialpin.at', recall: 'https://www.austrialpin.at', aliases: ['austrialpin', 'austri alpin'] },
  { key: 'singingrock', name: 'Singing Rock', home: 'https://www.singingrock.com', recall: 'https://www.singingrock.com', aliases: ['singing rock', 'singingrock'] },
  { key: 'climbingtechnology', name: 'Climbing Technology', home: 'https://www.climbingtechnology.com', recall: 'https://www.climbingtechnology.com/en/alerts', aliases: ['climbing technology', 'aludesign'] },
  { key: 'dmm', name: 'DMM', home: 'https://dmmwales.com', recall: 'https://dmmwales.com/pages/recall-info', aliases: ['dmm', 'dmm wales', 'dmm climbing'] },
  { key: 'grivel', name: 'Grivel', home: 'https://www.grivel.com', recall: 'https://grivel.com/pages/safety-alerts', aliases: ['grivel'] },
  { key: 'kong', name: 'KONG', home: 'https://www.kong.it', recall: 'https://www.kong.it', aliases: ['kong'], denies: ['hong kong', 'kong maxx'], ambiguous: true },
  { key: 'salewa', name: 'Salewa', home: 'https://www.salewa.com', recall: 'https://www.salewa.com', aliases: ['salewa', 'oberalp'] },
  { key: 'ocun', name: 'Ocún', home: 'https://www.ocun.com', recall: 'https://www.ocun.com/de/service/recalls', aliases: ['ocun', 'ocún', 'rp climbing'] },
  { key: 'wildcountry', name: 'Wild Country', home: 'https://www.wildcountry.com', recall: 'https://www.wildcountry.com', aliases: ['wild country', 'wildcountry'] },
  { key: 'sterling', name: 'Sterling Rope', home: 'https://sterlingrope.com', recall: 'https://sterlingrope.com/sterling-solid/all-articles/', aliases: ['sterling', 'sterling rope'], ambiguous: true },
  { key: 'tendon', name: 'Tendon', home: 'https://www.mytendon.com', recall: 'https://www.mytendon.com', aliases: ['tendon', 'lanex'], ambiguous: true },
  { key: 'metolius', name: 'Metolius', home: 'https://www.metoliusclimbing.com', recall: 'https://www.metoliusclimbing.com', aliases: ['metolius'] },
  { key: 'ortovox', name: 'ORTOVOX', home: 'https://www.ortovox.com', recall: 'https://www.ortovox.com', aliases: ['ortovox'] },
  { key: 'arva', name: 'Arva', home: 'https://www.arva-equipment.com', recall: 'https://www.arva-equipment.com', aliases: ['arva'] },
  { key: 'bca', name: 'Backcountry Access', home: 'https://backcountryaccess.com', recall: 'https://backcountryaccess.com', aliases: ['backcountry access', 'bca'] },
  { key: 'omegapacific', name: 'Omega Pacific', home: 'https://www.omegapacific.com', recall: 'https://www.omegapacific.com', aliases: ['omega pacific'] },
  { key: 'smc', name: 'SMC (Seattle Manufacturing)', home: 'https://www.smcgear.net', recall: 'https://www.smcgear.net', aliases: ['seattle manufacturing', 'smc gear'] },
  { key: 'madrock', name: 'Mad Rock', home: 'https://www.madrock.com', recall: 'https://www.madrock.com', aliases: ['mad rock', 'madrock'] },
  { key: 'msa', name: 'MSA Safety', home: 'https://www.msasafety.com', recall: 'https://de.msasafety.com/product-safety?locale=en', aliases: ['msa', 'msa safety'], ambiguous: true },
  { key: '3m', name: '3M', home: 'https://www.3m.com', recall: 'https://www.3m.com', aliases: ['3m', 'capital safety', 'dbi sala', 'protecta'], ambiguous: true },
  { key: 'honeywell', name: 'Honeywell', home: 'https://www.honeywell.com', recall: 'https://www.honeywell.com', aliases: ['honeywell', 'miller'], ambiguous: true },
  // Ohne eigene Abfrage: Meldungen kommen über DAV, produktwarnung.eu oder Behörden (Adressen geprüft 12.12.2026).
  { key: 'pieps', name: 'PIEPS', home: 'https://www.pieps.com', recall: 'https://www.pieps.com/produktrueckrufe/', aliases: ['pieps'] },
  { key: 'simond', name: 'Simond / Decathlon', home: null, recall: null, aliases: ['simond', 'decathlon'] },
  { key: 'namah', name: 'Namah', home: 'https://www.namahropes.com', recall: 'https://www.namahropes.com', aliases: ['namah'] },
  { key: 'blueice', name: 'Blue Ice', home: 'https://www.blueice.com', recall: 'https://www.blueice.com/pages/safety-alerts', aliases: ['blue ice'] },
  { key: 'stubai', name: 'Stubai', home: 'https://www.stubai.com', recall: 'https://www.stubai.com', aliases: ['stubai'] },
  { key: 'trango', name: 'Trango', home: 'https://trango.com', recall: 'https://trango.com', aliases: ['trango'] },
  { key: 'fixe', name: 'Fixe', home: 'https://www.fixeclimbing.com', recall: 'https://www.fixeclimbing.com', aliases: ['fixe', 'fixe climbing'] },
  { key: 'rockempire', name: 'Rock Empire', home: 'https://www.rockempire.cz', recall: 'https://www.rockempire.cz', aliases: ['rock empire'] },
  { key: 'rockexotica', name: 'Rock Exotica', home: 'https://www.rockexotica.com', recall: 'https://www.rockexotica.com/pages/omni-recall', aliases: ['rock exotica'] },
  { key: 'peguet', name: 'Peguet (Maillon Rapide)', home: 'https://www.peguet.com', recall: 'https://www.peguet.com', aliases: ['peguet'] },
  { key: 'lappas', name: 'Lappas', home: null, recall: null, aliases: ['lappas'] },
  { key: 'teufelberger', name: 'Teufelberger', home: 'https://www.teufelberger.com', recall: 'https://www.teufelberger.com', aliases: ['teufelberger'] },
  { key: 'raumer', name: 'Raumer', home: 'https://www.raumerclimbing.com', recall: 'https://www.raumerclimbing.com', aliases: ['raumer'] },
  { key: 'totem', name: 'Totem', home: 'https://www.totemmt.com', recall: 'https://www.totemmt.com', aliases: ['totem'], ambiguous: true },
  { key: 'lacd', name: 'LACD', home: 'https://www.lacd.de', recall: 'https://www.lacd.de', aliases: ['lacd'] },
  { key: 'perfectdescent', name: 'Perfect Descent', home: 'https://perfectdescent.com', recall: 'https://perfectdescent.com', aliases: ['perfect descent'] },
  { key: 'trublue', name: 'TRUBLUE', home: 'https://www.headrushtech.com', recall: 'https://www.headrushtech.com', aliases: ['trublue', 'true blue', 'head rush', 'headrush'] },
  // Nur mit Zusatz: „Honor“ allein ist auch ein Handyhersteller.
  { key: 'honor', name: 'HONOR AdventureTech', home: 'https://honor-adventuretech.com', recall: 'https://honor-adventuretech.com', aliases: ['honor adventuretech', 'honor adventure tech', 'honor safety', 'star belay', 'starbelay'] },
  { key: 'marker', name: 'Marker', home: 'https://markerbindings.com', recall: 'https://markerbindings.com/de-de/recall', aliases: ['marker'], ambiguous: true },
  { key: 'atomic', name: 'Atomic', home: 'https://www.atomic.com', recall: 'https://www.atomic.com/de-de/pages/policies/safety-notice', aliases: ['atomic'], ambiguous: true },
  { key: 'salomon', name: 'Salomon', home: 'https://www.salomon.com', recall: 'https://www.salomon.com/de-de/safety-notice', aliases: ['salomon'] },
  { key: 'dynafit', name: 'Dynafit', home: 'https://www.dynafit.com', recall: 'https://www.dynafit.com', aliases: ['dynafit'] },
  { key: 'fritschi', name: 'Fritschi', home: 'https://fritschi.swiss', recall: 'https://fritschi.swiss', aliases: ['fritschi'] },
  { key: 'g3', name: 'G3 Genuine Guide Gear', home: 'https://genuineguidegear.com', recall: 'https://genuineguidegear.com/blogs/service-announcements', aliases: ['genuine guide gear'] },
  { key: 'scott', name: 'Scott', home: 'https://www.scott-sports.com', recall: 'https://www.scott-sports.com', aliases: ['scott'], ambiguous: true },
  { key: 'absairbag', name: 'ABS Lawinenairbag', home: 'https://abs-airbag.com', recall: 'https://abs-airbag.com', aliases: ['abs airbag', 'abs lawinenairbag'] },
  { key: 'alpride', name: 'Alpride', home: 'https://www.alpride.com', recall: 'https://www.alpride.com', aliases: ['alpride'] },
  { key: 'arcteryx', name: "Arc'teryx", home: 'https://arcteryx.com', recall: 'https://arcteryx.com', aliases: ['arcteryx', 'arc teryx'] },
  { key: 'scarpa', name: 'Scarpa', home: 'https://www.scarpa.com', recall: 'https://www.scarpa.com', aliases: ['scarpa'] },
  { key: 'lasportiva', name: 'La Sportiva', home: 'https://www.lasportiva.com', recall: 'https://www.lasportiva.com', aliases: ['la sportiva'] },
  { key: 'osprey', name: 'Osprey', home: 'https://www.osprey.com', recall: 'https://www.osprey.com', aliases: ['osprey'], ambiguous: true },
  { key: 'deuter', name: 'Deuter', home: 'https://www.deuter.com', recall: 'https://www.deuter.com', aliases: ['deuter'] },
  { key: 'lupine', name: 'Lupine', home: 'https://www.lupinelights.com', recall: 'https://www.lupinelights.com', aliases: ['lupine'], ambiguous: true },
];

// Suffixe/Zusätze, die beim Markenabgleich entfernt werden.
const BRAND_NOISE = /\b(america|usa|inc\.?|llc|gmbh|co\.?|ltd\.?|limited|ag|equipment|sport|sports|s\.?p\.?a\.?|s\.?r\.?l\.?|corp\.?|corporation|company)\b/gi;

export function normalizeBrandText(s) {
  return String(s || '')
    .normalize('NFC')
    .toLowerCase()
    .replace(BRAND_NOISE, ' ')
    .replace(/[^\p{L}\p{N} ]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Findet die Marke in einem freien Text (Titel/Hersteller/Produkt).
// Ganzwort-Vergleich (vermeidet "camping"->CAMP). denies blockt Fehltreffer
// (z. B. "Hong Kong" != KONG). Gibt das BRANDS-Objekt zurück oder null.
export function matchBrand(...texts) {
  const joined = texts.join(' ');
  const hay = ' ' + normalizeBrandText(joined) + ' ';
  // Mehrdeutige Marken (CAMP, KONG, 3M …) nur akzeptieren, wenn zusätzlich ein
  // eindeutiger Domänenbegriff vorkommt – sonst "Camp Chef", "Hong Kong" usw.
  const strong = hasStrongTerm(joined);
  for (const b of BRANDS) {
    if (b.denies && b.denies.some((d) => hay.includes(' ' + normalizeBrandText(d) + ' '))) continue;
    if (b.ambiguous && !strong) continue;
    for (const a of b.aliases) {
      if (hay.includes(' ' + a + ' ')) return b;
    }
  }
  return null;
}

/** Alle im Text genannten Marken, in der Reihenfolge der Nennung. Nur für reine Bergsportquellen: mehrdeutige Namen gelten hier. */
export function markenIn(text) {
  const hay = ` ${normalizeBrandText(text)} `;
  const funde = [];
  for (const b of BRANDS) {
    if (b.denies?.some((d) => hay.includes(` ${normalizeBrandText(d)} `))) continue;
    const stellen = b.aliases.map((a) => hay.indexOf(` ${a} `)).filter((i) => i >= 0);
    if (stellen.length) funde.push({ b, i: Math.min(...stellen) });
  }
  return funde.sort((x, y) => x.i - y.i).map((f) => f.b);
}

export const ersteMarke = (text) => markenIn(text)[0] || null;

/** Sammelquellen mit Meldungen vieler Marken. Reihenfolge = Vorrang, wenn keine Herstellermeldung da ist. */
export const SAMMEL = ['DAV', 'Produktwarnung'];

/** Außer brandKey genannte Marken („Atomic, Salomon“) als [{ key, name }]. Mehrdeutige Namen zählen nur in den Bergsportlisten. */
export function weitereMarken(r) {
  const sammel = SAMMEL.includes(r.source);
  return markenIn(`${r.title} ${sammel ? r.suchworte || '' : ''}`)
    .filter((b) => b.key !== r.brandKey && (sammel || !b.ambiguous))
    .map(({ key, name }) => ({ key, name }));
}

// ---------------------------------------------------------------------------
// Kategorisierung: PSAgA (PSA gegen Absturz) | Bergsport | Arbeitssicherheit | Sonstiges
// Priorität: PSAgA > Bergsport > Arbeitssicherheit. Mehrfachtreffer -> höchste Priorität.
//
// STRONG  = eindeutige Domänenbegriffe (genügen allein, um relevant zu sein)
// WEAK    = mehrdeutige Begriffe (helmet, rope …) – zählen nur, wenn zusätzlich
//           eine bekannte Marke erkannt wurde (sonst: Fahrrad-/Baby-/Bauhelm-Lärm)
// ---------------------------------------------------------------------------
const STRONG = {
  PSAgA: [
    'fall arrest', 'fall protection', 'fall hazard', 'self-retracting', 'energy absorber',
    'shock absorber', 'lanyard', 'fall arrester', 'work positioning', 'lifeline',
    'climbing harness', 'safety harness', 'full body harness',
    'auffanggurt', 'verbindungsmittel', 'falldämpfer', 'höhensicherung', 'absturzsicherung',
    'psa gegen absturz', 'psaga', 'anschlagpunkt', 'höhensicherungsgerät', 'abseilgerät', 'auffanggurte',
    // deutsche Produktbegriffe / Arboristik
    'baumpflege', 'baumpflegegurt', 'd-ring', 'd ring', 'rückhaltesystem',
  ],
  Bergsport: [
    'climbing', 'mountaineering', 'via ferrata', 'belay', 'quickdraw', 'carabiner', 'karabiner',
    'crampon', 'ice axe', 'ice tool', 'piolet', 'descender', 'ascender', 'avalanche',
    'klettersteig', 'klettern', 'kletter', 'klettergurt', 'steigeisen', 'eispickel',
    'eisgerät', 'kletterseil', 'sicherungsgerät', 'expressset', 'lawine', 'lawinen', 'transceiver',
    // Sicherungs-/Abseilgeräte & Kletter-Hardware (Modell-/Fachbegriffe)
    'ohmega', 'mega jul', 'micro jul', 'giga jul', 'grigri', 'reverso', 'klettersteigset',
    'hms', 'bulletproof', 'cable comfort', 'seilbremse', 'maillon', 'umlenkrolle',
    'schraubkarabiner', 'bandschlinge', 'eisschraube',
  ],
  Arbeitssicherheit: [
    'rope access', 'industrial fall', 'scaffold', 'work at height',
    'arbeitsschutz', 'höhenarbeit', 'industrieklettern', 'arbeitssicherheit',
  ],
};
const WEAK = {
  PSAgA: ['harness', 'anchor device', 'connector', 'restraint', 'abseil'],
  Bergsport: ['helmet', 'helm', 'rope', 'seil', 'pulley', 'rolle', 'sling', 'bandschlinge', 'cam ', 'belay device'],
  Arbeitssicherheit: ['ppe', 'safety footwear', 'hard hat', 'occupational', 'schutzausrüstung',
    'breasey', 'ffp2', 'ffp3', 'atemschutz'], // BREASEY: FFP2-Masken von Skylotec; fremde Masken sind nicht unser Thema
};
const ORDER = ['PSAgA', 'Bergsport', 'Arbeitssicherheit'];

// Kürzel nur als ganzes Wort: „ppe“ steckt sonst in „Topper“, „Whippet“ und „rappel“.
const trifft = (t, k) => (k === 'ppe' ? /\bppe\b/.test(t) : t.includes(k));

function hitsIn(t, set) {
  for (const cat of ORDER) if (set[cat].some((k) => trifft(t, k))) return cat;
  return null;
}

// Enthält der Text mindestens einen eindeutigen Domänenbegriff?
export function hasStrongTerm(...texts) {
  const t = texts.join(' ').toLowerCase();
  return ORDER.some((cat) => STRONG[cat].some((k) => t.includes(k)));
}

// Ist der Eintrag für uns relevant? Eindeutiger Begriff ODER bekannte Marke.
export function isRelevant(text, hasBrand) {
  return hasStrongTerm(text) || !!hasBrand;
}

export function classifyCategory(...texts) {
  const t = texts.join(' ').toLowerCase();
  return hitsIn(t, STRONG) || hitsIn(t, WEAK) || 'Sonstiges';
}

// ---------------------------------------------------------------------------
// Schweregrad: high (akute Gefahr / sofort stoppen) | medium (Rückruf) | info (Prüfung)
// ---------------------------------------------------------------------------
const SEV_HIGH = ['fatal', 'death', 'suffocat', 'drown', 'no braking', 'serious risk', 'stop using', 'serious injury',
  'lebensgefahr', 'tödlich', 'todesfolge', 'schwere verletzung', 'sofort', 'lebensgefährlich'];
const SEV_INFO = ['safety check', 'call for inspection', 'user inspection', 'precautionary',
  'safety notice', 'sicherheitsüberprüfung', 'sicherheitshinweis', 'warnhinweis', 'überprüfung',
  'inspection', 'check your'];

// „Stop Use“ als ganze Wörter: Als Teilwort träfe es auch „fail to stop users from sliding“.
// „die“ nur als englisches Verb: Als Teilwort träfe es „Birdie “, als Wort jeden deutschen Artikel.
const STERBEN = /\b(?:can|could|may|might|to|will|would) die\b|\bdie (?:from|if|in a)\b/;
export const NUTZUNGSVERBOT = /\bstop[ -]use\b/i;

export function classifySeverity(...texts) {
  const t = texts.join(' ').toLowerCase();
  if (SEV_HIGH.some((k) => t.includes(k)) || STERBEN.test(t) || NUTZUNGSVERBOT.test(t)) return 'high';
  if (/\brecall\b|\brückruf\b|\bzurückgerufen\b/.test(t)) return 'medium';
  if (SEV_INFO.some((k) => t.includes(k))) return 'info';
  return 'medium';
}

export const SOURCE_LABELS = {
  CPSC: 'US CPSC',
  Edelrid: 'EDELRID',
  Petzl: 'Petzl',
  DAV: 'DAV',
  Produktwarnung: 'produktwarnung.eu',
};

// Setzt manufacturerUrl/Name anhand der erkannten Marke.
// Fallback laut Nutzerwunsch: offizielle Hersteller-Startseite.
export function attachManufacturer(rec) {
  const b = matchBrand(rec.manufacturer || '', rec.title || '', (rec.products || []).join(' '));
  if (b) {
    rec.manufacturerName = b.name;
    rec.manufacturerUrl = b.recall || b.home || null;
    rec.manufacturerHome = b.home || null;
    rec.brandKey = b.key;
  } else {
    rec.manufacturerName = rec.manufacturer || null;
    rec.manufacturerUrl = null;
    rec.manufacturerHome = null;
    rec.brandKey = null;
  }
  return rec;
}

// Hängt eine BEKANNTE Marke direkt per Schlüssel an (für Hersteller-Hubs, bei
// denen die Marke feststeht – umgeht die ambiguous-Heuristik von matchBrand).
export function attachKnownBrand(rec, key) {
  const b = BRANDS.find((x) => x.key === key);
  if (b) {
    rec.manufacturerName = b.name;
    rec.manufacturerUrl = b.recall || b.home || null;
    rec.manufacturerHome = b.home || null;
    rec.brandKey = b.key;
  } else {
    rec.manufacturerName = rec.manufacturer || null;
    rec.manufacturerUrl = null;
    rec.manufacturerHome = null;
    rec.brandKey = null;
  }
  return rec;
}

/** Kennung einer Meldung ohne v= und ts=: die wechseln bei jedem Hochladen derselben Datei. Andere Parameter (id=…) unterscheiden Meldungen. */
export const kennung = (id) => String(id).replace(/([?&])(?:v|ts)=[^&#]*/g, '$1').replace(/[?&]+$/, '');

// Schlüssel für denselben Rückruf aus verschiedenen Quellen: Marke, Tag und alle Wörter,
// auch „Sport“ oder „Equipment“. Ohne Datum gibt es keinen Schlüssel.
// Bewusst streng: „PIEPS DSP“ und „PIEPS Pro IPS“ oder „Dragon 4“ und „Dragon 6“ sind
// verschiedene Rückrufe. Eine doppelte Karte schadet weniger als eine fehlende.
export function dedupeKey(rec) {
  const brand = rec.brandKey || normalizeBrandText(rec.manufacturer).split(' ')[0] || 'x';
  const text = (rec.products || []).join(' ') || rec.title || '';
  const words = (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).sort().join('-');
  return rec.date && words ? `${brand}|${rec.date}|${words}` : null;
}

// Merge: gleiche Kennung, oder gleicher Schlüssel aus einer ANDEREN Quelle. Zwei Meldungen
// derselben Quelle bleiben getrennt, auch bei gleichem Titel (z. B. Rückruf und Nachtrag).
// Sammelquellen verschmelzen nie, ihre Meldungen hängt ordneZu() an (siehe zuordnung.js).
export function dedupe(records) {
  const out = [];
  const nachId = new Map();
  const nachKey = new Map();
  for (const r of records) {
    const id = kennung(r.id);
    const k = SAMMEL.includes(r.source) ? null : dedupeKey(r);
    let existing = nachId.get(id);
    if (!existing && k) existing = (nachKey.get(k) || []).find((e) => !e.sources.some((s) => s.source === r.source));
    const quelle = { id: r.id, source: r.source, sourceLabel: r.sourceLabel, url: r.sourceUrl };
    if (!existing) {
      r.sources = [quelle];
      out.push(r);
      nachId.set(id, r);
      if (!nachKey.has(k)) nachKey.set(k, []);
      nachKey.get(k).push(r);
      continue;
    }
    // Quelle ergänzen
    if (!nachId.has(id)) {
      existing.sources.push(quelle);
      nachId.set(id, existing);
    }
    // Reichhaltigere Felder übernehmen
    if ((r.summary || '').length > (existing.summary || '').length) existing.summary = r.summary;
    if (!existing.images?.length && r.images?.length) existing.images = r.images;
    if (!existing.manufacturerUrl && r.manufacturerUrl) {
      existing.manufacturerUrl = r.manufacturerUrl;
      existing.manufacturerHome = r.manufacturerHome;
      existing.manufacturerName = r.manufacturerName;
      existing.brandKey = r.brandKey;
    }
    // Höchste Severity gewinnt
    const rank = { high: 3, medium: 2, info: 1 };
    if (rank[r.severity] > rank[existing.severity]) existing.severity = r.severity;
  }
  return out;
}

// Kürzt Text auf eine sinnvolle Zusammenfassung.
export function summarize(text, max = 320) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  return t.slice(0, max - 1).replace(/\s+\S*$/, '') + '…';
}
