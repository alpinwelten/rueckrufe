/* ============================================================
   Rückruf-Radar – app.js
   Lädt ./data/recalls.json und zeigt die Rückrufe als laufenden
   Bericht: nach Jahren gegliedert, neueste zuerst, Einzelheiten
   klappen in der Zeile auf. Marken wählt man im Register.

   SICHERHEIT: Rückrufdaten stammen aus externen Quellen. Es wird
   ausschließlich textContent / createElement verwendet – niemals
   roher innerHTML mit Fremddaten. URLs werden vor Verwendung auf
   http/https geprüft (sicherUrl).
   ============================================================ */

import { adressHinweis, auchHinweis, bildeKarten, formatDatum, gueltigerTag, istNeu, kartenTitel, passtZuMarken, passtZurKategorie, passtZurQuelle, passtZurStufe, passtZurSuche, registerBuchstabe, schreibeBesuchFort, sortierDatum, stoppHinweis, teileAuch, zaehle, zaehleMarken } from './karten.js';

/* ---------- Konfiguration / Konstanten ---------- */

const DATA_URL = './data/recalls.json';

// Kategorien in fester Reihenfolge
const KATEGORIEN = ['PSAgA', 'Bergsport', 'Arbeitssicherheit', 'Sonstiges'];

// Schweregrade, höchste Stufe zuerst. stufe = Anzahl gefüllter Treppenstufen.
const SCHWEREGRADE = {
  high:   { label: 'Akute Gefahr',       stufe: 3 },
  medium: { label: 'Rückruf',            stufe: 2 },
  info:   { label: 'Sicherheitsprüfung', stufe: 1 },
};

// Das Gerät merkt sich nur das: wann die App zuletzt geladen wurde, welcher Datenstand dabei zu sehen war
// und seit wann etwas als neu gilt
const SPEICHER_BESUCH = 'rueckrufRadar.besuch';

// So viele Marken zeigt das Register, bevor man es ganz aufklappt
const HAEUFIG_ANZAHL = 8;
// Schlüssel der Sammelmeldungen ohne einzelne Marke (aus herstellerKey)
const OHNE_MARKE = 'verschiedene hersteller';

/* ---------- Zustand (State) ---------- */

const state = {
  recalls: [],          // alle Meldungen (Rohliste)
  karten: [],           // Meldungen zu Karten zusammengefasst (siehe karten.js)
  marken: [],           // [{ key, label, anzahl }] fürs Register, nach Name sortiert
  meta: null,           // meta-Objekt aus der JSON
  fromCache: false,     // wurde aus Offline-Cache geladen?
  datenDa: false,       // Rückrufe geladen? (vorher zeigen Suche und Filter nichts an)
  geladen: false,       // erste Anzeige fertig? (vorher nicht scrollen)
  seitTag: null,        // 'JJJJ-MM-TT': Datenstand beim letzten Besuch, null = erster Besuch
  neu: new Set(),       // Karten, die seit dem letzten Besuch dazukamen
  filter: {
    kategorien: new Set(),   // leere Menge = alle
    schweregrade: new Set(), // leere Menge = alle
    suche: '',
    marken: new Set(),       // leere Menge = alle
    quelle: '',
    nurNeu: false,
  },
};

/* ---------- DOM-Referenzen ---------- */

const $ = (sel) => document.querySelector(sel);

const el = {
  updatedAt: $('#updatedAt'),
  standLang: $('#standLang'),
  sourceHealth: $('#sourceHealth'),
  sourceHealthBody: $('#sourceHealthBody'),
  sourceHealthHint: $('#sourceHealthHint'),
  abdeckung: $('#abdeckung'),
  abdeckungBody: $('#abdeckungBody'),
  filters: $('#filters'),
  filterKnopf: $('#filterKnopf'),
  filterKnopfText: $('#filterKnopfText'),
  filterBereich: $('#filterBereich'),
  aktiveFilter: $('#aktiveFilter'),
  register: $('#register'),
  registerZusatz: $('#registerZusatz'),
  registerHaeufig: $('#registerHaeufig'),
  registerAZ: $('#registerAZ'),
  registerToggle: $('#registerToggle'),
  filterZurListe: $('#filterZurListe'),
  categoryChips: $('#categoryChips'),
  severityChips: $('#severityChips'),
  searchInput: $('#searchInput'),
  sourceSelect: $('#sourceSelect'),
  resetBtn: $('#resetBtn'),
  resultCount: $('#resultCount'),
  neuZeile: $('#neuZeile'),
  neuText: $('#neuText'),
  nurNeuKnopf: $('#nurNeuKnopf'),
  liste: $('#liste'),
  content: $('#content'),
  stateLoading: $('#stateLoading'),
  stateError: $('#stateError'),
  errorDetail: $('#errorDetail'),
  retryBtn: $('#retryBtn'),
  stateEmpty: $('#stateEmpty'),
  emptyTitle: $('#emptyTitle'),
  emptyReset: $('#emptyReset'),
  cardList: $('#cardList'),
  disclaimerBox: $('#disclaimerBox'),
};

/* ============================================================
   Hilfsfunktionen
   ============================================================ */

/**
 * Prüft eine URL und gibt sie nur zurück, wenn sie http/https ist.
 * Schützt vor javascript:, data: u. ä. aus Fremddaten.
 */
function sicherUrl(url) {
  if (typeof url !== 'string' || url.trim() === '') return null;
  try {
    const u = new URL(url, window.location.href);
    return (u.protocol === 'http:' || u.protocol === 'https:') ? u.href : null;
  } catch {
    return null;
  }
}

/** ISO-Zeitstempel -> "12. Dezember 2026 um 19:50 Uhr" (de-DE). */
function formatZeitstempel(iso) {
  if (!iso) return '–';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '–';
  const tag = d.toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });
  const zeit = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  return `${tag} um ${zeit} Uhr`;
}

/** Kurzer Stand für den Kopf: "Stand 12. Dez., 19:50 Uhr". */
function formatStandKurz(iso) {
  const d = new Date(iso || '');
  if (Number.isNaN(d.getTime())) return 'Stand unbekannt';
  const tag = d.toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });
  const zeit = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  return `Stand ${tag}, ${zeit} Uhr`;
}

/** Lokales Datum als 'JJJJ-MM-TT'. */
function lokalerTag(d) {
  const z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}

/** Hersteller-Anzeigename: bevorzugt manufacturerName, sonst manufacturer. */
function herstellerName(r) {
  return r.manufacturerName || r.manufacturer || 'Unbekannt';
}

/**
 * Konsolidierungs-Schlüssel für den Hersteller-Filter: brandKey fasst die
 * verschiedenen Schreibweisen einer Marke zusammen (z. B. „Ortovox USA, …"
 * und „Ortovox, of Germany"); ohne brandKey dient der Anzeigename als Schlüssel.
 */
function herstellerKey(r) {
  if (r.brandKey) return r.brandKey;
  return herstellerBasis(herstellerName(r)) || herstellerName(r);
}

// Standort-/Rechtsform-Rauschen für die Hersteller-Konsolidierung (konservativ).
const HERSTELLER_RAUSCH = /\b(usa|inc|llc|gmbh|ag|ltd|limited|co|corp|corporation|company|sri|srl|spa|of)\b/gi;
function herstellerBasis(name) {
  return String(name || '')
    .split(',')[0] // alles ab erstem Komma (Standort/Rechtsform) entfernen
    .toLowerCase()
    .replace(HERSTELLER_RAUSCH, ' ')
    .replace(/[^a-z0-9äöüé ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Kürzt eine Liste sicher und liefert ein Array von Strings. */
function alsStringListe(value) {
  if (!Array.isArray(value)) return [];
  return value.filter((v) => typeof v === 'string' && v.trim() !== '');
}

/** Erzeugt ein Element mit optionalen Klassen und Textinhalt (sicher). */
function erstelle(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

/** Erzeugt einen externen Link (target=_blank, rel=noopener) – nur bei gültiger URL. */
function externLink(url, text, className) {
  const safe = sicherUrl(url);
  if (!safe) return null;
  const a = erstelle('a', className, text);
  a.href = safe;
  a.target = '_blank';
  a.rel = 'noopener';
  return a;
}

/** Treppe: drei Stufen, so viele gefüllt wie die Gefahrenstufe. Form statt nur Farbe. */
function treppe() {
  const t = erstelle('span', 'treppe');
  t.setAttribute('aria-hidden', 'true');
  t.append(erstelle('i'), erstelle('i'), erstelle('i'));
  return t;
}

/** Deutsche Mehrzahl für Rückruf. */
const rueckrufe = (n) => `${n} ${n === 1 ? 'Rückruf' : 'Rückrufe'}`;

/* ============================================================
   Letzter Besuch (ein Eintrag im Gerät)
   ============================================================ */

/**
 * Liest den letzten Besuch und schreibt ihn fort (Regel in karten.js: schreibeBesuchFort).
 * Läuft erst, wenn die Rückrufe geladen sind: Ein Besuch ohne Liste zählt nicht, und der Bezug
 * für „neu“ ist der Stand der Daten, die zu sehen waren.
 * ?seit=JJJJ-MM-TT überschreibt zum Ansehen und speichert nichts.
 */
function merkeBesuch() {
  const ausUrl = new URLSearchParams(window.location.search).get('seit');
  if (gueltigerTag(ausUrl)) {
    state.seitTag = ausUrl;
    return;
  }
  let seit = null;
  try {
    const erzeugt = state.meta && state.meta.generatedAt;
    const stand = typeof erzeugt === 'string' ? new Date(erzeugt) : null;
    const besuch = schreibeBesuchFort(localStorage.getItem(SPEICHER_BESUCH), new Date(), stand);
    localStorage.setItem(SPEICHER_BESUCH, besuch.speichern);
    seit = besuch.seit;
  } catch {
    // Speicher gesperrt (privater Modus): dann gilt jeder Besuch als erster.
  }
  state.seitTag = seit ? lokalerTag(new Date(seit)) : null;
}

function bestimmeNeue() {
  state.neu = new Set(state.karten.filter((k) => istNeu(k, state.seitTag)));
}

function renderNeuZeile() {
  const n = state.neu.size;
  const seit = state.seitTag ? formatDatum({ date: state.seitTag }) : '';
  if (!state.seitTag) {
    el.neuText.textContent = 'Beim nächsten Besuch steht hier, was seitdem neu ist.';
    el.neuZeile.dataset.art = 'erst';
    el.nurNeuKnopf.hidden = true;
  } else if (n === 0) {
    // Vorsichtig gesagt: Maßstab ist das Datum der Meldung, spät gefundene Meldungen fallen nicht auf.
    el.neuText.textContent = `Seit deinem letzten Besuch (Stand ${seit}) gibt es keine Meldung mit neuerem Datum.`;
    el.neuZeile.dataset.art = 'leer';
    el.nurNeuKnopf.hidden = true;
  } else {
    el.neuText.replaceChildren(
      erstelle('strong', null, `${n} neu`),
      document.createTextNode(` seit deinem letzten Besuch (Stand ${seit})`),
    );
    el.neuZeile.dataset.art = 'neu';
    el.nurNeuKnopf.hidden = false;
  }
  el.neuZeile.hidden = false;
}

/* ============================================================
   Daten laden
   ============================================================ */

async function ladeDaten() {
  zeigeZustand('loading');
  try {
    // cache:'no-cache' -> immer revalidieren; ein Service Worker kann
    // bei Offline-Betrieb dennoch eine zwischengespeicherte Antwort liefern.
    const res = await fetch(DATA_URL, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`Der Server meldet Fehler ${res.status}.`);

    // Der Service Worker liefert bei Offline-Betrieb eine 503-Antwort
    // ({error:'offline'}); diese fangen wir als Fehlerfall ab.
    const data = await res.json();
    if (!data || !Array.isArray(data.recalls)) {
      if (data && data.error === 'offline') {
        state.fromCache = true;
        throw new Error('');
      }
      throw new Error('Unerwartetes Datenformat.');
    }

    state.recalls = data.recalls;
    state.karten = bildeKarten(data.recalls);
    state.meta = data.meta || {};
    state.datenDa = true;

    initNachLaden();
  } catch (err) {
    zeigeFehler(err);
  }
}

/** Einmalige Initialisierung nach erfolgreichem Laden. */
function initNachLaden() {
  merkeBesuch();
  bestimmeNeue();
  renderKopf();
  renderNeuZeile();
  renderQuellenStatus();
  renderAbdeckung();
  baueSchweregradSchalter();
  baueKategorieSchalter();
  baueMarken();
  baueRegister();
  baueQuelleOptionen();
  renderDisclaimer();
  anwenden();
  state.geladen = true;
}

/* ============================================================
   Kopf / Über die Daten
   ============================================================ */

function renderKopf() {
  const m = state.meta;
  el.updatedAt.textContent = formatStandKurz(m.generatedAt);
  el.updatedAt.title = formatZeitstempel(m.generatedAt);
  const meldungen = typeof m.meldungen === 'number' ? m.meldungen : state.recalls.length;
  el.standLang.textContent = `Stand ${formatZeitstempel(m.generatedAt)}: ${rueckrufe(state.karten.length)} aus ${meldungen} Meldungen. `
    + 'Die Daten werden alle 6 Stunden aus den Quellen abgerufen. Meldet mehr als eine Quelle denselben Rückruf, '
    + 'steht er einmal in der Liste, die übrigen Meldungen stehen in den Einzelheiten. '
    + 'Das gilt auch, wenn ein Hersteller mehrmals zum selben Produkt meldet und der Radar das erkennt; dann führt seine neueste Meldung.';
}

/**
 * Quellen beim letzten Abruf: welche Quelle lief, wie viele Treffer, Ausfälle.
 * Daten aus meta.sources (Abruf), meta.checks (Abrufstellen) und meta.bySource.
 */
function renderQuellenStatus() {
  const m = state.meta;
  const groups = Array.isArray(m.sources) ? m.sources : [];
  if (!groups.length && !m.bySource) return;

  const labelMap = {};
  for (const r of state.recalls) {
    if (r.source && r.sourceLabel) labelMap[r.source] = r.sourceLabel;
  }

  el.sourceHealthBody.replaceChildren();
  const tabelle = erstelle('ul', 'quellen-status');
  let okCount = 0;

  for (const s of groups) {
    const ok = s.ok !== false;
    const count = typeof s.count === 'number' ? s.count : 0;
    if (ok) okCount++;

    const zeile = erstelle('li', ok ? 'qs-ok' : 'qs-fehler');
    zeile.append(erstelle('span', 'qs-zustand', ok ? 'lief' : 'Ausfall'), erstelle('span', 'qs-name', s.label || s.key));

    let text;
    if (!ok) text = `${count} Treffer, Abruf unvollständig` + (s.error ? `: ${s.error}` : '');
    else if (count === 0) {
      const gelesen = (Array.isArray(m.checks) ? m.checks : []).find((c) => c && c.key === s.key)?.found;
      text = (gelesen ? `${gelesen} neueste Meldungen gelesen` : 'abgerufen') + ', keine passende dabei';
    } else text = `${count} Treffer`;
    zeile.append(erstelle('span', 'qs-text', text));
    tabelle.append(zeile);
  }
  el.sourceHealthBody.append(tabelle);

  // Treffer je Herstellerseite (aus bySource, ohne die Sammelquellen)
  const by = m.bySource || {};
  const brandKeys = Object.keys(by).filter((k) => !['CPSC', 'SafetyGate', 'DAV', 'Produktwarnung'].includes(k));
  if (brandKeys.length) {
    const teile = brandKeys.sort((a, b) => (by[b] - by[a])).map((k) => `${labelMap[k] || k} ${by[k]}`);
    el.sourceHealthBody.append(erstelle('p', 'aufklapper-absatz', `Treffer je Herstellerseite: ${teile.join(', ')}.`));
  }

  // Ausgefallene Abrufstellen mit letztem Erfolg nennen
  for (const c of Array.isArray(m.checks) ? m.checks : []) {
    if (!c || c.ok) continue;
    const seit = c.lastOk ? `zuletzt vollständig abgerufen am ${formatZeitstempel(c.lastOk)}` : 'noch nie vollständig abgerufen';
    el.sourceHealthBody.append(erstelle('p', 'aufklapper-absatz qs-warnung', `${c.label}: ${seit}. Bekannte Rückrufe bleiben stehen, neue können fehlen.`));
  }

  const ausfaelle = groups.length - okCount;
  el.sourceHealthHint.textContent = ausfaelle ? `${ausfaelle} ${ausfaelle === 1 ? 'Ausfall' : 'Ausfälle'}` : 'alle liefen';
  el.sourceHealth.dataset.ausfall = String(ausfaelle > 0);
  el.sourceHealth.hidden = false;
}

/** Abdeckung: welche Marken der Radar wie weit sieht. */
function renderAbdeckung() {
  const ab = (state.meta && state.meta.abdeckung) || {};
  const gruppen = [
    ['Direkt beim Hersteller abgefragt', ab.direkt],
    ['Nur über DAV, produktwarnung.eu und Behörden', ab.sammel],
    ['Bisher ohne Meldung, ein Rückruf kann fehlen', ab.ohne],
  ];
  el.abdeckungBody.replaceChildren();
  for (const [titel, liste] of gruppen) {
    const marken = alsStringListe(liste);
    if (!marken.length) continue;
    el.abdeckungBody.append(
      erstelle('h4', 'abdeckung-titel', `${titel} (${marken.length})`),
      erstelle('p', 'aufklapper-absatz', marken.join(', ')),
    );
  }
  el.abdeckung.hidden = !el.abdeckungBody.childElementCount;
}

function renderDisclaimer() {
  const text = state.meta && state.meta.disclaimer
    ? state.meta.disclaimer
    : 'Zusammenstellung öffentlicher Quellen. Keine Gewähr für Vollständigkeit oder Aktualität; im Zweifel gilt die Meldung des Herstellers oder der Behörde.';
  el.disclaimerBox.replaceChildren();
  el.disclaimerBox.append(erstelle('strong', null, 'Ohne Gewähr. '), document.createTextNode(text));
}

/* ============================================================
   Filter-UI aufbauen
   ============================================================ */

function baueSchweregradSchalter() {
  const { bySeverity } = zaehle(state.karten);
  el.severityChips.replaceChildren();
  for (const [key, def] of Object.entries(SCHWEREGRADE)) {
    const btn = erstelleSchalter(def.label, bySeverity[key] || 0, () => {
      toggleSet(state.filter.schweregrade, key);
      anwenden();
    });
    btn.classList.add('stufe-' + def.stufe);
    btn.prepend(treppe());
    btn.dataset.sev = key;
    el.severityChips.append(btn);
  }
}

function baueKategorieSchalter() {
  const { byCategory } = zaehle(state.karten);
  el.categoryChips.replaceChildren();
  for (const cat of KATEGORIEN) {
    const btn = erstelleSchalter(cat, byCategory[cat] || 0, () => {
      toggleSet(state.filter.kategorien, cat);
      anwenden();
    });
    btn.dataset.cat = cat;
    el.categoryChips.append(btn);
  }
}

/** Umschalter (aria-pressed) mit Wort und Anzahl. */
function erstelleSchalter(text, anzahl, onClick) {
  const btn = erstelle('button', 'schalter');
  btn.type = 'button';
  btn.setAttribute('aria-pressed', 'false');
  btn.append(erstelle('span', 'schalter-wort', text), erstelle('span', 'schalter-zahl', String(anzahl)));
  btn.addEventListener('click', onClick);
  return btn;
}

/** Toggle-Helfer für ein Set. */
function toggleSet(set, value) {
  if (set.has(value)) set.delete(value);
  else set.add(value);
}

function syncSchalter() {
  el.categoryChips.querySelectorAll('.schalter').forEach((b) => {
    b.setAttribute('aria-pressed', String(state.filter.kategorien.has(b.dataset.cat)));
  });
  el.severityChips.querySelectorAll('.schalter').forEach((b) => {
    b.setAttribute('aria-pressed', String(state.filter.schweregrade.has(b.dataset.sev)));
  });
  el.nurNeuKnopf.textContent = state.filter.nurNeu ? 'Alle zeigen' : 'Nur neue zeigen';
}

/* ---------- Markenregister ---------- */

/**
 * Marken mit Anzeigename und Zahl der Rückrufe. Gruppiert über herstellerKey (eine Marke
 * statt jeder Schreibweise); als Anzeige dient der kürzeste vorkommende Name.
 */
function baueMarken() {
  const labelFuerKey = new Map();
  for (const r of state.recalls) {
    const key = herstellerKey(r);
    const name = herstellerName(r);
    const bisher = labelFuerKey.get(key);
    if (!bisher || name.length < bisher.length) labelFuerKey.set(key, name);
    for (const m of Array.isArray(r.weitereMarken) ? r.weitereMarken : []) {
      if (m && typeof m.key === 'string' && typeof m.name === 'string' && !labelFuerKey.has(m.key)) labelFuerKey.set(m.key, m.name);
    }
  }
  const zahl = zaehleMarken(state.karten, herstellerKey);
  state.marken = [...labelFuerKey.entries()]
    .map(([key, label]) => ({ key, label, anzahl: zahl.get(key) || 0 }))
    .sort((a, b) => a.label.localeCompare(b.label, 'de'));
}

const markenLabel = (key) => (state.marken.find((m) => m.key === key) || { label: key }).label;

/** Ein Eintrag im Register: Name, Zahl der Rückrufe, an- und abwählbar. */
function registerFeld(marke) {
  const btn = erstelle('button', 'reg-feld');
  btn.type = 'button';
  btn.dataset.marke = marke.key;
  btn.setAttribute('aria-pressed', 'false');
  btn.append(erstelle('span', 'reg-name', marke.label), erstelle('span', 'reg-zahl', String(marke.anzahl)));
  btn.addEventListener('click', () => {
    toggleSet(state.filter.marken, marke.key);
    anwenden();
  });
  return btn;
}

/** Register aufbauen: die häufigsten Marken, dahinter alle von A bis Z nach Anfangsbuchstaben. */
function baueRegister() {
  const echte = state.marken.filter((m) => m.key !== OHNE_MARKE);
  const ohne = state.marken.find((m) => m.key === OHNE_MARKE);

  el.registerHaeufig.replaceChildren(...[...echte]
    .sort((a, b) => b.anzahl - a.anzahl || a.label.localeCompare(b.label, 'de'))
    .slice(0, HAEUFIG_ANZAHL).map(registerFeld));

  const gruppen = new Map();
  for (const m of echte) {
    const b = registerBuchstabe(m.label);
    if (!gruppen.has(b)) gruppen.set(b, []);
    gruppen.get(b).push(m);
  }
  const frag = document.createDocumentFragment();
  for (const [b, liste] of gruppen) {
    const gruppe = erstelle('div', 'reg-gruppe');
    const felder = erstelle('div', 'reg-felder');
    felder.append(...liste.map(registerFeld));
    gruppe.append(erstelle('span', 'reg-buchstabe', b), felder);
    frag.append(gruppe);
  }
  if (ohne) {
    const gruppe = erstelle('div', 'reg-gruppe reg-gruppe-ohne');
    const feld = registerFeld({ ...ohne, label: 'Sammelmeldungen ohne einzelne Marke' });
    gruppe.append(feld);
    frag.append(gruppe);
  }
  el.registerAZ.replaceChildren(frag);
  setzeRegisterOffen(false);
  el.register.hidden = echte.length === 0;
}

function setzeRegisterOffen(offen) {
  const anzahl = state.marken.filter((m) => m.key !== OHNE_MARKE).length;
  el.registerAZ.hidden = !offen;
  el.registerHaeufig.hidden = offen;
  el.registerZusatz.textContent = offen ? 'von A bis Z' : 'häufig gemeldet';
  el.registerToggle.setAttribute('aria-expanded', String(offen));
  el.registerToggle.textContent = offen ? 'Nur häufige Marken zeigen' : `Alle ${anzahl} Marken von A bis Z`;
}

/**
 * Gewählt-Zustand und Zahlen im Register. Die Zahl folgt der Suche und den übrigen Filtern,
 * nicht der Markenwahl: Wer „Gurt“ sucht, sieht, welche Marken betroffen sind.
 */
function syncRegister(ohneMarkenwahl) {
  const zahl = zaehleMarken(ohneMarkenwahl, herstellerKey);
  const eingeschraenkt = ohneMarkenwahl.length !== state.karten.length;
  el.register.querySelectorAll('.reg-feld').forEach((btn) => {
    const key = btn.dataset.marke;
    const n = zahl.get(key) || 0;
    const gewaehlt = state.filter.marken.has(key);
    btn.setAttribute('aria-pressed', String(gewaehlt));
    btn.querySelector('.reg-zahl').textContent = String(n);
    btn.classList.toggle('reg-feld-leer', n === 0 && !gewaehlt);
    btn.setAttribute('aria-label', `${btn.querySelector('.reg-name').textContent}, ${rueckrufe(n)}${eingeschraenkt ? ' in dieser Auswahl' : ''}`);
  });
}

/** Quellen-Auswahl aus sourceLabel-Werten befüllen. */
function baueQuelleOptionen() {
  const labels = new Set();
  for (const r of state.recalls) {
    if (typeof r.sourceLabel === 'string' && r.sourceLabel.trim()) labels.add(r.sourceLabel);
  }
  const sortiert = [...labels].sort((a, b) => a.localeCompare(b, 'de'));
  while (el.sourceSelect.options.length > 1) el.sourceSelect.remove(1);
  for (const label of sortiert) {
    const opt = erstelle('option', null, label);
    opt.value = label;
    el.sourceSelect.append(opt);
  }
}

/* ============================================================
   Filterlogik
   ============================================================ */

/**
 * Liefert die Treffer (gefiltert und sortiert) und dazu die Liste ohne Markenwahl:
 * aus ihr kommen die Zahlen im Register.
 */
function gefilterteRecalls() {
  const f = state.filter;
  const ohneMarkenwahl = state.karten.filter((r) => passtZurKategorie(r, f.kategorien)
    && passtZurStufe(r, f.schweregrade)
    && passtZurQuelle(r, f.quelle)
    && (!f.nurNeu || state.neu.has(r))
    && passtZurSuche(r, f.suche));

  // Nach Datum absteigend (ISO-Text), ohne Datum ans Ende
  const treffer = ohneMarkenwahl.filter((r) => passtZuMarken(r, f.marken, herstellerKey))
    .sort((a, b) => (sortierDatum(b) || '').localeCompare(sortierDatum(a) || ''));
  return { treffer, ohneMarkenwahl };
}

/** Gesetzte Filter (ohne Suche): Wort und wie man ihn einzeln wieder löst. */
function aktiveFilterTeile() {
  const f = state.filter;
  const teile = [];
  const teil = (text, loesen) => teile.push({ text, loesen });
  for (const key of [...f.marken].sort((a, b) => markenLabel(a).localeCompare(markenLabel(b), 'de'))) teil(markenLabel(key), () => f.marken.delete(key));
  for (const [key, def] of Object.entries(SCHWEREGRADE)) if (f.schweregrade.has(key)) teil(def.label, () => f.schweregrade.delete(key));
  for (const k of KATEGORIEN) if (f.kategorien.has(k)) teil(k, () => f.kategorien.delete(k));
  if (f.quelle) teil(`gemeldet bei ${f.quelle}`, () => { f.quelle = ''; el.sourceSelect.value = ''; });
  if (f.nurNeu) teil('nur neue', () => { f.nurNeu = false; });
  return teile;
}

/** Gewählte Filter als Leiste: jeder einzeln lösbar, auch wenn das Filterfeld zu ist. */
function renderAktiveFilter(teile) {
  // Fokus nicht verlieren, wenn der gerade gedrückte Knopf verschwindet
  const fokusDrin = el.aktiveFilter.contains(document.activeElement);
  // Ersatzziel ohne Texteingabe: Im Suchfeld spränge am Handy die Tastatur auf.
  const ersatz = () => (el.filterKnopf.offsetParent ? el.filterKnopf : el.liste);
  el.aktiveFilter.replaceChildren();
  el.aktiveFilter.hidden = teile.length === 0;
  if (!teile.length) {
    if (fokusDrin) ersatz().focus({ preventScroll: true });
    return;
  }
  el.aktiveFilter.append(erstelle('span', 'gewaehlt-wort', 'Gewählt:'));
  for (const { text, loesen } of teile) {
    const b = erstelle('button', 'gewaehlt-teil');
    b.type = 'button';
    const kreuz = erstelle('span', 'gewaehlt-x', '×');
    kreuz.setAttribute('aria-hidden', 'true');
    b.append(erstelle('span', null, text), kreuz);
    b.setAttribute('aria-label', `${text}: Filter lösen`);
    b.addEventListener('click', () => { loesen(); anwenden(); });
    el.aktiveFilter.append(b);
  }
  if (teile.length > 1) {
    const alle = erstelle('button', 'knopf-text', 'Alle löschen');
    alle.type = 'button';
    alle.addEventListener('click', filterZuruecksetzen);
    el.aktiveFilter.append(alle);
  }
  if (fokusDrin) (el.aktiveFilter.querySelector('button') || ersatz()).focus({ preventScroll: true });
}

/** Filter anwenden -> Liste rendern + Trefferzahl und Filteranzeige aktualisieren. */
function anwenden() {
  // Ohne geladene Rückrufe nichts anzeigen: „Kein Rückruf gefunden“ wäre dann eine falsche Entwarnung.
  if (!state.datenDa) return;
  syncSchalter();
  const { treffer, ohneMarkenwahl } = gefilterteRecalls();
  syncRegister(ohneMarkenwahl);
  const gesamt = state.karten.length;
  const teile = aktiveFilterTeile();
  const gefiltert = teile.length > 0 || state.filter.suche.trim() !== '';

  el.resultCount.textContent = gefiltert ? `${treffer.length} von ${gesamt} Rückrufen` : rueckrufe(gesamt);
  el.filterKnopfText.textContent = teile.length ? `Filter (${teile.length})` : 'Filter';
  el.filterZurListe.textContent = treffer.length ? `${rueckrufe(treffer.length)} zeigen` : 'Liste zeigen';
  renderAktiveFilter(teile);

  if (treffer.length === 0) {
    const s = state.filter.suche.trim();
    el.emptyTitle.textContent = s ? `Kein Rückruf zu „${s}“ gefunden.` : 'Kein Rückruf zu diesen Filtern gefunden.';
    zeigeZustand('empty');
  } else {
    zeigeZustand('list');
    renderListe(treffer);
  }
  zeigeListenanfang();
}

/** Nach einer Filteränderung weit unten: zurück an den Anfang der Liste. */
function zeigeListenanfang() {
  if (!state.geladen) return;
  const oben = el.liste.getBoundingClientRect().top;
  if (oben < 0) window.scrollBy(0, oben - 8);
}

/** Setzt alle Filter und die Suche zurück. */
function filterZuruecksetzen() {
  state.filter.kategorien.clear();
  state.filter.schweregrade.clear();
  state.filter.suche = '';
  state.filter.marken.clear();
  state.filter.quelle = '';
  state.filter.nurNeu = false;
  el.searchInput.value = '';
  el.sourceSelect.value = '';
  anwenden();
}

/* ============================================================
   Liste rendern: Jahre, darin Zeilen
   ============================================================ */

function renderListe(treffer) {
  const jahrVon = (r) => {
    const d = sortierDatum(r);
    return d ? d.slice(0, 4) : '';
  };
  const proJahr = new Map();
  for (const r of treffer) proJahr.set(jahrVon(r), (proJahr.get(jahrVon(r)) || 0) + 1);

  const frag = document.createDocumentFragment();
  let jahr = null;
  let liste = null;
  for (const r of treffer) {
    const j = jahrVon(r);
    if (j !== jahr || !liste) {
      jahr = j;
      const abschnitt = erstelle('section', 'jahr');
      const kopf = erstelle('h2', 'jahr-kopf');
      kopf.append(erstelle('span', 'jahr-zahl', j || 'Ohne Datum'), erstelle('span', 'jahr-anzahl', rueckrufe(proJahr.get(j))));
      liste = erstelle('ol', 'zeilen');
      abschnitt.append(kopf, liste);
      frag.append(abschnitt);
    }
    liste.append(renderZeile(r));
  }
  el.cardList.replaceChildren(frag);
}

/** Datumsspalte: Tag und Monat; ohne genauen Tag nur, was bekannt ist. */
function renderDatumSpalte(r) {
  const spalte = erstelle('span', 'z-datum');
  const eigenes = r.date && !r.nurJahr;
  const d = eigenes ? r.date : sortierDatum(r);
  const datum = d ? new Date(d + 'T00:00:00') : null;
  if (!datum || Number.isNaN(datum.getTime()) || (r.nurJahr && !r.auch.length)) {
    spalte.append(erstelle('span', 'z-monat', r.nurJahr ? 'nur Jahr' : 'ohne'));
    return spalte;
  }
  if (!r.nurMonat) spalte.append(erstelle('span', 'z-tag', `${datum.getDate()}.`));
  spalte.append(erstelle('span', 'z-monat', datum.toLocaleDateString('de-DE', { month: 'short' })));
  if (!eigenes) spalte.classList.add('z-datum-gemeldet');
  return spalte;
}

/** Eine Zeile je Rückruf: aufklappbar über <details>. */
function renderZeile(r) {
  const def = SCHWEREGRADE[r.severity] || SCHWEREGRADE.info;
  const li = erstelle('li', `zeile stufe-${def.stufe}`);
  const neu = state.neu.has(r);
  if (neu) li.classList.add('ist-neu');

  const det = erstelle('details', 'z-details');
  const sum = erstelle('summary', 'z-kopf');

  sum.append(renderDatumSpalte(r));
  // Randspalte: Treppe als Zeichen der Stufe; bei akuter Gefahr ist die Spalte rot
  const rand = erstelle('span', 'z-rand');
  rand.append(treppe());
  sum.append(rand);

  const text = erstelle('span', 'z-text');
  const oben = erstelle('span', 'z-oben');
  oben.append(erstelle('span', 'z-stufe', def.label), erstelle('span', 'z-hersteller', herstellerName(r)));
  if (neu) oben.append(erstelle('span', 'z-neu', 'Neu'));
  text.append(oben, erstelle('span', 'z-titel', kartenTitel(r).titel));
  const weitere = auchHinweis(r);
  if (weitere) text.append(erstelle('span', 'z-auch-hinweis', weitere));
  sum.append(text);
  det.append(sum);

  // Einzelheiten erst beim ersten Aufklappen bauen: Bilder laden dann nur bei Bedarf.
  // Der Klick kommt vor dem Öffnen, so kann die Aufklapp-Bewegung schon die volle Höhe nutzen.
  let gebaut = false;
  const baue = () => {
    if (gebaut) return;
    gebaut = true;
    det.append(renderEinzelheiten(r));
  };
  sum.addEventListener('click', baue);
  det.addEventListener('toggle', () => { if (det.open) baue(); });

  li.append(det);
  return li;
}

/** Aufgeklappter Teil einer Zeile. */
function renderEinzelheiten(r) {
  const box = erstelle('div', 'z-einzel');

  // Angaben als Begriffsliste: Datum, Bereich, Quelle
  const angaben = erstelle('dl', 'z-angaben');
  const angabe = (name, wert) => {
    const zeile = erstelle('div');
    zeile.append(erstelle('dt', null, name), erstelle('dd', null, wert));
    angaben.append(zeile);
  };
  const gemeldet = !r.date && sortierDatum(r);
  angabe('Datum', gemeldet ? `ohne eigenes Datum, gemeldet ${formatDatum({ date: gemeldet })}` : formatDatum(r));
  if (typeof r.category === 'string' && r.category) angabe('Bereich', r.category);
  if (typeof r.sourceLabel === 'string' && r.sourceLabel) angabe('Quelle', r.sourceLabel);
  box.append(angaben);

  const { original } = kartenTitel(r);
  if (original) box.append(erstelle('p', 'z-klein', `Originaltitel: ${original}`));

  const hinweis = adressHinweis(r);
  if (hinweis) box.append(erstelle('p', 'z-klein', `Stichworte aus der Webadresse: ${hinweis}`));

  // Aus einem früheren Lauf übernommen: die Quelle führt die Meldung derzeit nicht
  if (typeof r.fehltSeit === 'string') {
    box.append(erstelle('p', 'z-vermerk', `Seit ${formatDatum({ date: r.fehltSeit.slice(0, 10) })} nicht mehr in der Übersicht der Quelle. Der Rückruf kann weiter gelten, bitte die Meldung prüfen.`));
  }

  const stopp = stoppHinweis(r);
  if (stopp) {
    const p = erstelle('p', 'z-gefahr');
    p.append(erstelle('strong', null, 'Nutzungsstopp: '), document.createTextNode(stopp));
    box.append(p);
  }

  if (typeof r.hazard === 'string' && r.hazard.trim()) {
    const hz = erstelle('p', 'z-gefahr');
    hz.append(erstelle('strong', null, 'Gefahr: '), document.createTextNode(r.hazard.trim()));
    box.append(hz);
  }

  if (typeof r.summary === 'string' && r.summary.trim()) {
    box.append(erstelle('p', 'z-zusammenfassung', r.summary.trim()));
  }

  const produkte = alsStringListe(r.products);
  if (produkte.length) {
    box.append(erstelle('h3', 'z-unter', produkte.length === 1 ? 'Betroffenes Produkt' : 'Betroffene Produkte'));
    const ul = erstelle('ul', 'z-produkte');
    for (const p of produkte) ul.append(erstelle('li', null, p));
    box.append(ul);
  }

  const bilder = alsStringListe(r.images).map(sicherUrl).filter(Boolean).slice(0, 3);
  if (bilder.length) {
    const reihe = erstelle('div', 'z-bilder');
    bilder.forEach((url, i) => {
      const img = erstelle('img');
      img.src = url;
      img.alt = bilder.length > 1 ? `Abbildung ${i + 1} zu: ${r.title || 'Rückruf'}` : `Abbildung zu: ${r.title || 'Rückruf'}`;
      img.loading = 'lazy';
      img.decoding = 'async';
      img.width = 112;
      img.height = 112;
      img.referrerPolicy = 'no-referrer';
      img.addEventListener('error', () => img.remove());
      reihe.append(img);
    });
    box.append(reihe);
  }

  const { eigene, andere } = teileAuch(r);
  if (eigene.length) box.append(renderAuch(eigene.length === 1 ? 'Frühere Meldung des Herstellers' : 'Frühere Meldungen des Herstellers', eigene, true));
  if (andere.length) box.append(renderAuch('Auch gemeldet bei', andere));
  box.append(renderAktionen(r));
  return box;
}

/** Weitere Meldungen zum selben Rückruf unter einer Überschrift, älteste zuerst. mitStufe: akute nennen, sonst ist unklar, woher die Stufe der Karte kommt. */
function renderAuch(titel, meldungen, mitStufe = false) {
  const box = erstelle('div', 'z-auch');
  box.append(erstelle('h3', 'z-unter', titel));
  const liste = erstelle('ul');
  for (const m of [...meldungen].sort((a, b) => (a.date || '').localeCompare(b.date || ''))) {
    const li = erstelle('li');
    li.append(erstelle('span', 'z-auch-quelle', `${m.sourceLabel || m.source}, ${formatDatum(m)}${mitStufe && m.severity === 'high' ? `, ${SCHWEREGRADE.high.label}` : ''}`));
    li.append(externLink(m.sourceUrl, m.title || 'Meldung', 'z-auch-link') || erstelle('span', null, m.title));
    // Dieselbe Meldung aus einer zweiten Quelle (dedupe) bleibt erreichbar
    for (const s of Array.isArray(m.sources) ? m.sources : []) {
      const url = sicherUrl(s && s.url);
      if (!url || url === sicherUrl(m.sourceUrl)) continue;
      li.append(erstelle('br'), externLink(url, `Meldung bei ${s.sourceLabel || 'weiterer Quelle'} lesen`, 'z-auch-link'));
    }
    if (typeof m.fehltSeit === 'string') li.append(erstelle('span', 'z-klein', 'Steht dort derzeit nicht mehr in der Übersicht.'));
    liste.append(li);
  }
  box.append(liste);
  return box;
}

/** Links: Rückrufseite des Herstellers zuerst (sie entscheidet), dann die Meldung(en). */
function renderAktionen(r) {
  const actions = erstelle('div', 'z-links');
  const name = herstellerName(r);

  const home = sicherUrl(r.manufacturerHome);
  const mfr = sicherUrl(r.manufacturerUrl);
  const nurStart = home && mfr && home === mfr;
  const quelle = r.sourceLabel || 'der Quelle';
  const zeigeQuelle = Boolean(sicherUrl(r.sourceUrl)) && sicherUrl(r.sourceUrl) !== mfr;
  // Führt der Herstellerlink nur zur Startseite, ist die Meldung der wichtigere Knopf.
  const meldungZuerst = nurStart && zeigeQuelle;
  const herstellerLink = externLink(r.manufacturerUrl, nurStart ? `Startseite von ${name} öffnen` : `Rückrufseite von ${name} öffnen`, meldungZuerst ? 'knopf knopf-rand' : 'knopf knopf-voll');
  const quelleLink = zeigeQuelle ? externLink(r.sourceUrl, teileAuch(r).eigene.length ? `Neueste Meldung bei ${quelle} lesen (${formatDatum(r)})` : `Meldung bei ${quelle} lesen`, meldungZuerst ? 'knopf knopf-voll' : 'knopf knopf-rand') : null;
  for (const link of meldungZuerst ? [quelleLink, herstellerLink] : [herstellerLink, quelleLink]) if (link) actions.append(link);

  // Weitere Quellen derselben Meldung (falls abweichend)
  const weitere = Array.isArray(r.sources) ? r.sources : [];
  if (weitere.length > 1) {
    for (const s of weitere) {
      const url = sicherUrl(s && s.url);
      if (!url || url === sicherUrl(r.sourceUrl)) continue;
      const link = externLink(url, `Meldung bei ${(s && s.sourceLabel) || 'weiterer Quelle'} lesen`, 'knopf knopf-rand');
      if (link) actions.append(link);
    }
  }

  if (nurStart) {
    actions.append(erstelle('p', 'z-klein', `Für ${name} kennt der Radar keine eigene Rückrufseite; der Link führt zur Startseite.`));
  }
  return actions;
}

/* ============================================================
   Zustands-Umschaltung (Laden / Fehler / leer / Liste)
   ============================================================ */

function zeigeZustand(modus) {
  el.stateLoading.hidden = modus !== 'loading';
  el.stateError.hidden = modus !== 'error';
  el.stateEmpty.hidden = modus !== 'empty';
  el.cardList.hidden = modus !== 'list';
}

function zeigeFehler(err) {
  zeigeZustand('error');
  el.updatedAt.textContent = 'Stand unbekannt';
  const offline = state.fromCache || (typeof navigator !== 'undefined' && navigator.onLine === false);
  const text = offline
    ? 'Das Gerät ist offline, und es liegt keine gespeicherte Liste vor. Mit Netz erneut laden.'
    : 'Prüfe die Internetverbindung und lade erneut.';
  const detail = err && err.message ? ` Fehlermeldung: ${err.message}` : '';
  el.errorDetail.textContent = text + detail;
}

/* ============================================================
   Event-Verdrahtung
   ============================================================ */

/** Einfaches Debounce für die Live-Suche. */
function debounce(fn, ms) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

function setzeFilterOffen(offen) {
  el.filterBereich.dataset.offen = String(offen);
  el.filterKnopf.setAttribute('aria-expanded', String(offen));
}

function verdrahteEvents() {
  el.searchInput.addEventListener('input', debounce((e) => {
    state.filter.suche = e.target.value;
    anwenden();
  }, 150));

  el.sourceSelect.addEventListener('change', (e) => {
    state.filter.quelle = e.target.value;
    anwenden();
  });

  el.filterKnopf.addEventListener('click', () => {
    setzeFilterOffen(el.filterBereich.dataset.offen !== 'true');
  });

  el.nurNeuKnopf.addEventListener('click', () => {
    state.filter.nurNeu = !state.filter.nurNeu;
    anwenden();
  });

  el.registerToggle.addEventListener('click', () => {
    setzeRegisterOffen(el.registerToggle.getAttribute('aria-expanded') !== 'true');
  });

  // Handy: Filterfeld schließen und zur Liste springen (nach der Auswahl im langen Register)
  el.filterZurListe.addEventListener('click', () => {
    setzeFilterOffen(false);
    // Bis zur Zeile mit „Filter (2)“ rollen: So bleiben Trefferzahl und die Leiste „Gewählt:“ im Blick.
    el.filterKnopf.parentElement.scrollIntoView({ block: 'start' });
    el.liste.focus({ preventScroll: true });
  });

  el.resetBtn.addEventListener('click', filterZuruecksetzen);
  el.emptyReset.addEventListener('click', filterZuruecksetzen);
  el.retryBtn.addEventListener('click', ladeDaten);
}

/* ============================================================
   Service Worker (PWA) – mit Fehler-Catch
   ============================================================ */

function registriereServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  // Nach dem Laden registrieren, um den Erststart nicht zu verzögern.
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((err) => {
      // Nicht kritisch – App funktioniert auch ohne SW.
      console.warn('Service Worker konnte nicht registriert werden:', err);
    });
  });
}

/* ============================================================
   Start
   ============================================================ */

verdrahteEvents();
registriereServiceWorker();
ladeDaten();
