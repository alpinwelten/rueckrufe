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
import { dedupe } from './lib/taxonomy.js';
import { uebernehmeFehlende, bewerteQuellen } from './lib/gesundheit.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT = join(__dirname, '..', 'data', 'recalls.json');

const SOURCES = [
  { key: 'CPSC', label: 'US CPSC', fn: fetchCpsc },
  { key: 'Hersteller', label: 'Hersteller-Seiten', fn: fetchManufacturers },
  { key: 'SafetyGate', label: 'EU Safety Gate', fn: fetchSafetyGate },
];

function tally(arr, key) {
  const m = {};
  for (const r of arr) m[r[key]] = (m[r[key]] || 0) + 1;
  return m;
}

const groupOf = (src) => (src === 'CPSC' || src === 'SafetyGate' ? src : 'Hersteller');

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
      console.error(`[build] Quelle ${s.key} fehlgeschlagen: ${e.stack || e.message}`);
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

  const frisch = dedupe(raw);
  const uebernommen = uebernehmeFehlende(frisch, vorher.recalls, jetzt);
  const deduped = [...frisch, ...uebernommen];

  // EU-Relevanz-Filter: behalte alle Nicht-CPSC-Einträge (Hersteller-Hubs &
  // EU Safety Gate sind EU/global) sowie CPSC-Einträge mit BEKANNTER, in Europa
  // verkaufter Marke (gleiche Produkte gelten in der EU). Verwirf US-/markenlose
  // CPSC-Treffer (z. B. Jagd-Baumsitz-Gurte, No-Name-Amazon).
  const isEuRelevant = (r) => r.source !== 'CPSC' || !!r.brandKey;
  const records = deduped.filter(isEuRelevant).sort(sortRecords);
  const droppedUsOnly = deduped.length - records.length;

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
      total: records.length,
      rawTotal: raw.length,
      scope: 'eu-relevant',
      droppedUsOnly,
      uebernommen: uebernommen.length,
      sources: sourceStats,
      checks,
      bySource: tally(records, 'source'),
      byCategory: tally(records, 'category'),
      bySeverity: tally(records, 'severity'),
      disclaimer:
        'EU-relevante Auswahl: Rückrufe in Europa verkaufter Marken (Hersteller-' +
        'Rückrufseiten, EU Safety Gate sowie US-CPSC-Meldungen dieser Marken). ' +
        'Best-Effort-Aggregation öffentlicher Quellen, keine Gewähr für Vollständigkeit ' +
        'oder Aktualität – im Zweifel immer die offizielle Hersteller- bzw. Behördenmeldung prüfen.',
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
  console.log(`\n[build] ${records.length} Rückrufe -> ${OUT}`);
  console.log(`[build] Quellen:`, sourceStats.map((s) => `${s.key}=${s.count}${s.ok ? '' : '(FEHLER)'}`).join('  '));
  console.log(`[build] Kategorien:`, data.meta.byCategory);
  for (const c of checks) if (!c.ok) console.warn(`[build] Ausfall ${c.label}: ${c.error}`);
  if (uebernommen.length) console.log(`[build] ${uebernommen.length} bekannte Rückrufe aus dem letzten Stand übernommen`);
}

main().catch((e) => {
  console.error('[build] Fataler Fehler:', e);
  process.exit(1);
});
