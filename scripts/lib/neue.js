// neue.js — findet neue Rückrufe gegenüber dem letzten Stand und schreibt den Text der Mitteilung.
import { bildeKarten, formatDatum, kartenTitel, stoppHinweis } from '../../karten.js';
import { kennung } from './taxonomy.js';

const HOECHSTENS = 20;
const STUFE = { high: 'Akute Gefahr', medium: 'Rückruf', info: 'Sicherheitsprüfung' };
const RANG = { high: 0, medium: 1, info: 2 };
const APP = 'https://alpinwelten.github.io/rueckrufe/';

const kennungen = (r) => [r.id, ...(r.sources || []).map((q) => q.id)].filter(Boolean).map(kennung);

/**
 * Karten, die es vorher nicht gab. Meldet nur eine weitere Quelle einen bekannten Rückruf, ist das nichts Neues.
 * Meldet sich derselbe Hersteller zu einem bekannten Rückruf erneut, kommt die Karte mit `bekannt: true`.
 */
export function findeNeue(vorher, jetzt) {
  if (!vorher.length) return [];
  const da = new Set(vorher.flatMap(kennungen));
  const bekannt = (r) => kennungen(r).some((id) => da.has(id));
  return bildeKarten(jetzt).flatMap((k) => {
    if (bekannt(k)) return [];
    const alte = k.auch.filter(bekannt);
    if (!alte.length) return [{ ...k, bekannt: false }];
    return alte.some((r) => r.source === k.source) ? [{ ...k, bekannt: true }] : [];
  });
}

// Titel stammen von fremden Seiten, der Eintrag ist öffentlich: keine Erwähnungen, Verweise, Links, kein Markdown.
// Das unsichtbare Zeichen U+200B trennt, was GitHub sonst verlinken würde.
const schlicht = (s, max = 200) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
  .replace(/:\/\//g, ':​//').replace(/\bwww\./gi, 'www​.').replace(/@/g, '@​').replace(/#/g, '#​').replace(/\bGH-/gi, 'GH​-');
const imText = (s) => schlicht(s).replace(/[\\`*_{}[\]()<>|~&!]/g, '\\$&').replace(/\\</g, '&lt;').replace(/\\>/g, '&gt;').replace(/\\&/g, '&amp;');

function adresse(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && !u.username && !u.password ? u.href.replace(/[<>\s]/g, encodeURIComponent) : '';
  } catch {
    return '';
  }
}

const hersteller = (k) => k.manufacturerName || k.manufacturer || k.sourceLabel || k.source;

// Erstes hinterlegtes Bild der Karte. Bisher liefert nur die CPSC Bilder.
const produktbild = (k) => [k, ...(k.auch || [])].flatMap((r) => r.images || []).map(adresse).find(Boolean) || '';

// Text für den WhatsApp-Kanal. Zeichen, mit denen WhatsApp formatiert oder die den Textblock beenden könnten, fallen weg.
const fuerWhatsapp = (s) => schlicht(String(s ?? '').replace(/[\\`*_~[\]<>|]/g, ' '));
function whatsapp(k) {
  const url = adresse(k.sourceUrl);
  return [
    '```text',
    `⚠️ *${STUFE[k.severity] || 'Sicherheitsmeldung'}: ${fuerWhatsapp(hersteller(k))}*`,
    fuerWhatsapp(kartenTitel(k).titel),
    '',
    stoppHinweis(k) || '[ERGÄNZEN: Welche Modelle, was ist zu tun?]',
    '',
    `Datum: ${formatDatum(k)}`,
    ...(url ? [`Meldung: ${url}`] : []),
    `Alle Rückrufe: ${APP}`,
    '```',
  ].join('\n');
}

/** Titel und Text des Eintrags. */
export function mitteilung(karten, { probe = false } = {}) {
  const liste = [...karten].sort((a, b) => (RANG[a.severity] ?? 3) - (RANG[b.severity] ?? 3));
  const akut = liste.filter((k) => k.severity === 'high').length;
  const kopf = liste.length === 1
    ? `${liste[0].bekannt ? 'Neue Meldung zu bekanntem Rückruf' : akut ? 'Neuer Rückruf, akute Gefahr' : 'Neuer Rückruf'}: ${schlicht(hersteller(liste[0]), 60)}, ${schlicht(kartenTitel(liste[0]).titel, 140)}`
    : `${liste.length} neue Rückrufe${akut ? `, davon ${akut} akut` : ''}`;
  const teile = liste.slice(0, HOECHSTENS).map((k) => {
    const url = adresse(k.sourceUrl);
    const stopp = stoppHinweis(k);
    const bild = produktbild(k);
    const angaben = [
      `### ${imText(hersteller(k))}: ${imText(kartenTitel(k).titel)}`,
      `- Stufe: **${STUFE[k.severity] || 'unbekannt'}**${k.source === 'CPSC' || k.nutzungsstopp || probe ? '' : ' (Stufe laut Titel, Text der Meldung noch nicht geprüft)'}`,
      stopp && `- Nutzungsstopp: ${stopp}`,
      k.bekannt && '- Weitere Meldung des Herstellers zu einem bekannten Rückruf',
      `- Datum: ${formatDatum(k)}, Quelle: ${imText(k.sourceLabel || k.source)}`,
      url && `- Meldung: <${url}>`,
    ].filter(Boolean).join('\n');
    return [angaben, bild && `![Produktbild](<${bild}>)`, 'Text für WhatsApp:', whatsapp(k)].filter(Boolean).join('\n\n');
  });
  if (liste.length > HOECHSTENS) teile.push(`… und ${liste.length - HOECHSTENS} weitere in der App.`);
  const einleitung = probe ? ['**Probe:** Dieser Rückruf ist nicht neu. Der Eintrag zeigt nur, ob die Mitteilung ankommt.'] : [];
  return {
    titel: `${probe ? 'Probe: ' : ''}${kopf}`,
    text: [...einleitung, ...teile, `Rückruf-Radar: <${APP}>`, '@alpinwelten'].join('\n\n') + '\n',
  };
}
