// zuordnung.js — hängt Meldungen der Sammelquellen an die Karte desselben Rückrufs.
// Jede Meldung bleibt ein eigener Datensatz und bekommt nur einen Verweis (zuId). Die App zeigt
// sie dann unter „Auch gemeldet bei“. Im Zweifel bleibt es bei zwei Karten.
import { BRANDS, normalizeBrandText } from './taxonomy.js';
import { adressWorte } from './fetch-sammlungen.js';

const SAMMEL = ['DAV', 'Produktwarnung']; // Reihenfolge = Vorrang, wenn keine Herstellermeldung da ist
const TAGE = 45; // Sammelquellen berichten bis zu einige Wochen später

// Wörter ohne Aussage über das Modell. Fehlt hier eines, bleibt es bei zwei Karten.
const ALLGEMEIN = new Set(`
  a an and as at auf aufgrund aus bei bestimmte bestimmten bestimmter by call check chargen check das dem den der des die
  due durch ein eine einer fall for from fuer gegen in int is it klettern mit mittels moeglich moegliche moeglichem moeglichen moeglicher
  modelle nach neue neuen not of on or revision risk serious sicher the to und ueber update von vor vorzeitiger wegen with zu zum zur zurueck
  achtung aktion alert austausch dringende dringender einschraenkung erneuter fehler fehlerhafter freiwillige freiwilliger gefahr gibt
  heraus hersteller herstellungsfehler hinweis important informationen informiert injury inspection kontrollaufruf korrektur korrektur
  korrekturmassnahme korrosion defekt defekte defekten maengel mangel moeglichkeit nachruestung notice precautionary produkt product
  produktrueckruf pruefung recall recalls replacement request rueckruf rueckrufaktion ruft safety serie sicherheit
  sicherheitsmaengel sicherheitsmangel sicherheitshinweis sicherheitshinweise sicherheitsinformation sicherheitsproblem
  sicherheitsrueckruf sicherheitsueberpruefung sicherheitswarnung startet sturzgefahr sturzrisiko bruchrisiko technische ueberpruefen
  ueberpruefung ueberpruefungsaufruf unfallgefahr usage user veroeffentlicht verletzungsgefahr verletzungsrisiko verschiedene
  voluntary vorsicht vorsorglich vorsorgliche vorsorglichen vorsorglicher warning warnhinweis warns warnt warnung wichtiger wichtiges
  death hazard hazards potential because versions version european versionen marke typ type size groesse model models
  abseilgeraet abseilgeraete airbag airbags ascender auffanggeraeten avalanche axe axes ice belay bohrhaken bremsgeraet
  camming canyoning carabiner carabiners climbing connector crampon crampons descender device devices eisgeraet eisgeraete eispickel
  eisschraube eisschrauben express expressset expresssets gurt gurte gurten gurtreihe gurtsysteme harness harnesses helm helme helmet
  helmets hms karabiner karabinern ketten kletterausruestung klettergurt klettergurte klettergurten kletterseil kletterseile
  klettersteig klettersteigset klettersteigsets klettersteigs klemmkeile lanyard lanyards lawinen lawinenairbag lawinenairbags
  lawinenschaufel lawinensonde lawinensonden lawinenverschuettetensuchgeraet lawinenverschuettetensuchgeraete lvs geraet geraete
  mechanical mountaineering pickel probe probes pulley quickdraw quickdraws rolle rope ropes rucksaecke rucksack schlinge schlingen
  schraubkarabiner seil seile seilrolle seilrollen set sets shovel shovels sicherungsgeraet sicherungsgeraete sling slings sonde
  steigeisen steigklemmen transceiver transceivers transmitter umlenkrolle verbindungselementen verbindungsmittel verschluesse via ferrata
  aufruf batteriekontakt entdeckt fehlfunktion firma herstellers im kletterausruester kletterer klettersportler montagefehler nicht
  verschluessen vom ruckruf zuruck gerat uberprufungsaufruf sicherheitsuberprufung freiweilliger beim
  equipment sport sports usa america group tool tools beacon beacons system systems systeme avalanche kletter elektronische
`.trim().split(/\s+/));

const falten = (s) => String(s || '').normalize('NFC').toLowerCase()
  .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Wörter, die das Modell bezeichnen, einschließlich Nummern. Leer, wenn kein Name dabei ist. */
export function modell(text, brandKey) {
  const marke = new Set((BRANDS.find((b) => b.key === brandKey)?.aliases || []).flatMap((a) => falten(normalizeBrandText(a)).split(' ')));
  const worte = (falten(text).match(/[a-z0-9]+/g) || []).filter((w) => (w.length > 1 || /\d/.test(w)) && !ALLGEMEIN.has(w) && !marke.has(w) && !/^20\d\d$/.test(w));
  return worte.some((w) => /[a-z]{2}/.test(w)) ? new Set(worte) : new Set();
}

const teilmenge = (a, b) => a.size > 0 && [...a].every((w) => b.has(w));

// Beim DAV steht das Modell oft nur in der Adresse. Titel und Adresse zählen getrennt, ein Treffer genügt.
function modelleVon(r) {
  const titel = modell([r.title, ...(r.products || [])].join(' '), r.brandKey);
  return r.source === 'DAV' ? [titel, modell(adressWorte(r.sourceUrl), r.brandKey)] : [titel];
}
const gleichesModell = (a, b) => a.some((x) => b.some((y) => teilmenge(x, y) || teilmenge(y, x)));

function nah(a, b) {
  if (!a.date || !b.date) return false;
  if (a.nurJahr || b.nurJahr) return a.date.slice(0, 4) === b.date.slice(0, 4);
  return Math.abs(Date.parse(a.date) - Date.parse(b.date)) <= (TAGE + (a.nurMonat || b.nurMonat ? 31 : 0)) * 864e5;
}

/**
 * Setzt zuId neu. Verweise zeigen immer auf eine Karte, nie auf eine zugeordnete Meldung.
 * Herstellerkarten ohne Datum (EDELRID) kommen nur in Frage, wenn keine datierte Karte passt
 * und alle datierten Meldungen zu diesem Modell denselben Vorgang betreffen können.
 */
export function ordneZu(records) {
  const alle = records.map(({ zuId, ...r }) => r);
  const rang = (r) => SAMMEL.indexOf(r.source);
  const nachMarke = new Map(); // Marke -> [{ r, m, ziel }]
  for (const r of [...alle].sort((a, b) => rang(a) - rang(b))) {
    if (!r.brandKey) continue;
    if (!nachMarke.has(r.brandKey)) nachMarke.set(r.brandKey, []);
    nachMarke.get(r.brandKey).push({ r, m: modelleVon(r), ziel: r.id });
  }
  for (const eintraege of nachMarke.values()) {
    const abstand = (a, b) => Math.abs(Date.parse(a.r.date) - Date.parse(b.r.date));
    const einVorgang = (k) => eintraege.filter((x) => x.r.date && gleichesModell(x.m, k.m)).every((x, _, l) => l.every((y) => nah(x.r, y.r)));
    eintraege.forEach((e, i) => {
      if (rang(e.r) < 0) return;
      const passend = eintraege.slice(0, i).filter((k) => k.r.source !== e.r.source && gleichesModell(k.m, e.m));
      const datiert = passend.filter((k) => nah(k.r, e.r)).sort((a, b) => abstand(a, e) - abstand(b, e))[0];
      // Eine datierte Karte kann selbst an einer undatierten hängen; ihr Ziel gilt dann mit.
      const bester = datiert || (e.r.date && passend.find((k) => !k.r.date && rang(k.r) < 0 && einVorgang(k)));
      if (bester) e.r.zuId = e.ziel = bester.ziel;
    });
  }
  return alle;
}
