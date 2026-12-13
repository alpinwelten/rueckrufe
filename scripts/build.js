#!/usr/bin/env node
// build.js — Datenpipeline: holt alle Quellen, normalisiert, dedupliziert,
// sortiert und schreibt data/recalls.json. Jede Quelle ist isoliert; fällt eine
// aus, läuft der Build mit den übrigen weiter (graceful degradation).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { fetchCpsc } from './lib/fetch-cpsc.js';
import { fetchManufacturers } from './lib/fetch-manufacturers.js';
import { fetchSafetyGate } from './lib/fetch-safetygate.js';
import { fetchDav, fetchProduktwarnung } from './lib/fetch-sammlungen.js';
import { ordneZu } from './lib/zuordnung.js';
import { abdeckung } from './lib/abdeckung.js';
import { weitereMarken } from './lib/taxonomy.js';
import { bildeKarten, zaehle } from '../karten.js';
import { einzeilig } from './lib/log.js';
import { fuehreZusammen, bewerteQuellen } from './lib/gesundheit.js';
import { leseKurztitel, setzeKurztitel } from './lib/kurztitel.js';
import { leseStufen, mitLetztemStand, setzeStufen, verwaiste } from './lib/stufen.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT = join(__dirname, '..', 'data', 'recalls.json');
const KURZTITEL = join(__dirname, '..', 'data', 'kurztitel.json');
const STUFEN = join(__dirname, '..', 'data', 'gefahrenstufen.json');

const SOURCES = [
  { key: 'CPSC', label: 'US CPSC', fn: fetchCpsc },
  { key: 'Hersteller', label: 'Hersteller-Seiten', fn: fetchManufacturers },
  { key: 'DAV', label: 'DAV (alpenverein.de)', fn: fetchDav },
  { key: 'Produktwarnung', label: 'produktwarnung.eu', fn: fetchProduktwarnung },
  { key: 'SafetyGate', label: 'EU Safety Gate', fn: fetchSafetyGate },
];

function tally(arr, key) {
  const m = {};
  for (const r of arr) m[r[key]] = (m[r[key]] || 0) + 1;
  return m;
}

const groupOf = (src) => (SOURCES.some((s) => s.key === src) ? src : 'Hersteller');

function sortRecords(a, b) {
  if (a.date && b.date) return a.date < b.date ? 1 : a.date > b.date ? -1 : 0;
  if (a.date) return -1;
  if (b.date) return 1;
  return (a.title || '').localeCompare(b.title || '');
}

// Letzter Stand. Ist die Datei unlesbar, bricht der Lauf ab, statt bekannte Rückrufe zu verlieren.
function ladeVorherige() {
  let text;
  try {
    text = readFileSync(OUT, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return { meta: {}, recalls: [] };
    throw e;
  }
  const d = JSON.parse(text);
  if (!Array.isArray(d.recalls)) throw new Error('data/recalls.json ohne recalls-Liste');
  return d;
}

// Fehlt die Liste, zeigt die App die Originaltitel; der Lauf geht weiter.
function ladeListe(datei, lies) {
  try {
    return lies(readFileSync(datei, 'utf8'));
  } catch (e) {
    return { liste: [], fehler: [e.message] };
  }
}

async function main() {
  const jetzt = new Date().toISOString();
  const vorher = ladeVorherige();
  const raw = [];
  const roheChecks = [];
  const sourceStats = [];
  for (const s of SOURCES) {
    const t0 = Date.now();
    try {
      const { records: recs, checks } = await s.fn();
      raw.push(...recs);
      roheChecks.push(...checks);
      sourceStats.push({ key: s.key, label: s.label, count: recs.length, ok: true, ms: Date.now() - t0 });
    } catch (e) {
      console.error(`[build] Quelle ${s.key} fehlgeschlagen: ${einzeilig(e.stack || e.message)}`);
      sourceStats.push({ key: s.key, label: s.label, count: 0, ok: false, error: String(e.message) });
      roheChecks.push({ key: s.key, label: s.label, found: 0, error: String(e.message) });
    }
  }
  const checks = bewerteQuellen(roheChecks, vorher.meta?.checks, jetzt);
  // Gruppe ist nur ok, wenn alle ihre Abrufstellen ok sind.
  for (const s of sourceStats) {
    const defekt = checks.filter((c) => !c.ok && groupOf(c.key) === s.key);
    if (defekt.length && s.ok) {
      s.ok = false;
      s.error = defekt.map((c) => c.label).join(', ');
    }
  }

  // Quellen mit sprunghaftem Anstieg tragen in diesem Lauf nichts bei (präparierte Seite).
  const gesperrt = new Set(checks.filter((c) => c.verworfen).map((c) => c.key));
  const { records: gelesen, uebernommen, verworfen: droppedUsOnly, titelGeaendert } =
    fuehreZusammen(raw.filter((r) => !gesperrt.has(r.source)), vorher.recalls, jetzt, checks);
  const stufen = ladeListe(STUFEN, leseStufen);
  for (const e of verwaiste(stufen.liste, gelesen)) stufen.fehler.push(`keine Meldung zur Kennung: ${e.id}`);
  const geprueft = setzeStufen(gelesen, mitLetztemStand(stufen, vorher.recalls)); // vor der Zuordnung, sie vergleicht Stufen
  const records = ordneZu(gelesen).sort(sortRecords);
  for (const r of records) {
    const weitere = weitereMarken(r);
    if (weitere.length) r.weitereMarken = weitere;
    else delete r.weitereMarken; // steht bei übernommenen Meldungen aus dem letzten Lauf
  }
  const kurz = ladeListe(KURZTITEL, leseKurztitel);
  const { veraltet } = setzeKurztitel(records, kurz.liste);
  const karten = bildeKarten(records); // zugeordnete Meldungen stehen mit auf der Karte

  // Quellen-Zähler auf das TATSÄCHLICH angezeigte (gefilterte) Ergebnis ausrichten,
  // damit das Quellen-Status-Panel zu den Karten passt; Roh-Abrufzahl als .fetched.
  const finalByGroup = {};
  for (const r of records) finalByGroup[groupOf(r.source)] = (finalByGroup[groupOf(r.source)] || 0) + 1;
  for (const s of sourceStats) {
    s.fetched = s.count;
    s.count = finalByGroup[s.key] || 0;
  }

  const data = {
    meta: {
      generatedAt: jetzt,
      total: karten.length,
      meldungen: records.length,
      rawTotal: raw.length,
      scope: 'eu-relevant',
      droppedUsOnly,
      uebernommen,
      sources: sourceStats,
      checks,
      bySource: tally(records, 'source'),
      ...zaehle(karten),
      abdeckung: abdeckung(records),
      disclaimer:
        'Auswahl für Europa: Rückrufe von Marken, die in Europa verkauft werden, aus den ' +
        'Rückrufseiten der Hersteller, den Sammlungen von DAV und produktwarnung.eu, dem EU Safety Gate ' +
        'und den Meldungen der US-Behörde CPSC zu diesen Marken. ' +
        'Zusammenstellung öffentlicher Quellen, keine Gewähr für Vollständigkeit oder Aktualität. ' +
        'Im Zweifel gilt die Meldung des Herstellers oder der Behörde.',
    },
    recalls: records,
  };

  // Leeres Ergebnis nie über einen vorhandenen Stand schreiben.
  if (records.length === 0) {
    console.error('[build] FEHLER: 0 Rückrufe – Quellen prüfen. Datei bleibt unverändert.');
    process.exitCode = 2;
    return;
  }

  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(data, null, 2) + '\n', 'utf8');
  console.log(`\n[build] ${karten.length} Rückrufe aus ${records.length} Meldungen -> ${OUT}`);
  console.log(`[build] Quellen:`, sourceStats.map((s) => `${s.key}=${s.count}${s.ok ? '' : '(FEHLER)'}`).join('  '));
  console.log(`[build] Kategorien:`, data.meta.byCategory);
  for (const c of checks) if (!c.ok) console.warn(`[build] Ausfall ${c.label}: ${einzeilig(c.error)}`);
  for (const g of titelGeaendert) console.warn(`[build] Titel geändert: ${einzeilig(`${g.alt} -> ${g.neu}`)}`);
  for (const f of kurz.fehler) console.warn(`[build] Kurztitel: ${einzeilig(f)}`);
  for (const v of veraltet) console.warn(`[build] Kurztitel neu prüfen, Originaltitel oder Datei geändert: ${einzeilig(`${v.kurz} -> ${v.neu}`)}`);
  for (const f of stufen.fehler) console.warn(`[build] Gefahrenstufe: ${einzeilig(f)}`);
  for (const v of geprueft.veraltet) console.warn(`[build] Gefahrenstufe neu prüfen, Originaltitel oder Datei geändert: ${einzeilig(`${v.alt} -> ${v.neu}`)}`);
  for (const r of geprueft.ungeprueft) console.log(`[build] Gefahrenstufe nur aus dem Titel: ${einzeilig(`${r.id} ${r.title}`)}`);
  for (const k of karten) if (k.severity === 'high' && !k.kurztitel) console.log(`[build] Akut ohne Kurztitel: ${einzeilig(`${k.id} ${k.title}`)}`);
  if (uebernommen) console.log(`[build] ${uebernommen} bekannte Rückrufe aus dem letzten Stand übernommen`);
}

main().catch((e) => {
  console.error('[build] Fataler Fehler:', e);
  process.exit(1);
});
