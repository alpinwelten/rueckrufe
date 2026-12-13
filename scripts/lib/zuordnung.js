// zuordnung.js — hängt Meldungen zum selben Rückruf an eine Karte: die der Sammelquellen und mehrere
// Meldungen eines Herstellers zum selben Produkt. Jede Meldung bleibt ein eigener Datensatz und bekommt
// nur einen Verweis (zuId). Im Zweifel bleibt es bei zwei Karten.
import { BRANDS, SAMMEL, normalizeBrandText } from './taxonomy.js';
import { adressWorte } from './fetch-sammlungen.js';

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
  screw screws
`.trim().split(/\s+/));

const falten = (s) => String(s || '').normalize('NFC').toLowerCase()
  .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .normalize('NFD').replace(/[̀-ͯ]/g, '');

function modellworte(text, brandKey) {
  const marke = new Set((BRANDS.find((b) => b.key === brandKey)?.aliases || []).flatMap((a) => falten(normalizeBrandText(a)).split(' ')));
  const ohneMeldetag = String(text || '').replace(/\(Meldung vom [\d.]+\)/, ' '); // Skylotec-Titel
  return (falten(ohneMeldetag).match(/[a-z0-9]+/g) || []).filter((w) => (w.length > 1 || /\d/.test(w)) && !ALLGEMEIN.has(w) && !marke.has(w) && !/^20\d\d$/.test(w));
}

/** Wörter, die das Modell bezeichnen, einschließlich Nummern. Leer, wenn kein Name dabei ist. */
export function modell(text, brandKey) {
  const worte = modellworte(text, brandKey);
  return worte.some((w) => /[a-z]{2}/.test(w)) ? new Set(worte) : new Set();
}

const teilmenge = (a, b) => a.size > 0 && [...a].every((w) => b.has(w));

// Beim DAV steht das Modell oft nur in der Adresse. Titel und Adresse zählen getrennt, ein Treffer genügt.
function modelleVon(r) {
  const titel = modell([r.title, ...(r.products || [])].join(' '), r.brandKey);
  return r.source === 'DAV' ? [titel, modell(adressWorte(r.sourceUrl), r.brandKey)] : [titel];
}
const nummern = (m) => new Set([...m].filter((w) => /\d/.test(w)));
// „Dragon 4“ und „Dragon 6“ bleiben getrennt, auch wenn die Adresse nur „dragon“ nennt.
function widerspruch(a, b) {
  const x = nummern(a[0]);
  const y = nummern(b[0]);
  return x.size > 0 && y.size > 0 && !teilmenge(x, y) && !teilmenge(y, x);
}
const gleichesModell = (a, b) => !widerspruch(a, b) && a.some((x) => b.some((y) => teilmenge(x, y) || teilmenge(y, x)));

const TAG = 864e5;
const PAUSE = 365 * TAG; // schweigt der Hersteller länger zu einem Produkt, ist die nächste Meldung ein neuer Vorgang
const STUFE = { high: 3, medium: 2, info: 1 };
// Wörter allgemeiner Überschriften. Die eigentliche Sicherung ist nenntProdukt(); die Liste fängt nur ab, was auch in Dateinamen steht.
const SEITENWORTE = new Set(`affected alerts all archive archived care communication communications current customer document documents
  end info information latest more news notices official previous products read service technical updates users warnings`.trim().split(/\s+/));

const genau = (r) => !!r.date && !r.nurJahr; // ein Monat genügt, ein Jahr nicht
const beginn = (r) => Date.parse(r.date);
const ende = (r) => beginn(r) + (r.nurMonat ? 30 * TAG : 0);
const abstand = (a, b) => Math.max(0, beginn(a) - ende(b), beginn(b) - ende(a));

// Steht das Produkt der Überschrift auch im Linktext oder im Dateinamen der Meldung? Nur dann ist belegt, dass die
// Überschrift ein Produkt nennt und die Meldung dazu gehört. Es zählen Wörter ab vier Buchstaben und Kürzel mit Ziffer (G20).
function nenntProdukt(r) {
  const produkt = modellworte(r.ueberschrift, r.brandKey).filter((w) => !SEITENWORTE.has(w) && (/^[a-z]{4,}$/.test(w) || (/[a-z]/.test(w) && /\d/.test(w))));
  const art = r.title.startsWith(`${r.ueberschrift}: `) ? r.title.slice(r.ueberschrift.length + 2) : '';
  const datei = String(r.sourceUrl || '').split(/[?#]/)[0].split('/').pop();
  const belege = [art, datei].map((t) => falten(t).replace(/[^a-z0-9]+/g, ''));
  return produkt.some((w) => belege.some((b) => b.includes(w)));
}

/**
 * Mehrere Meldungen desselben Herstellers unter derselben Produktüberschrift (`ueberschrift`, bisher nur Grivel):
 * Map von der id jeder älteren Meldung zur id der jüngsten, die die Karte führt (sie nennt den aktuellen Stand).
 * Am selben Tag führt, was noch auf der Seite steht, dann die höhere Stufe.
 * Der Titelanfang zählt nie: „Important Safety Notice“ steht bei DMM vor verschiedenen Rückrufen.
 */
function folgemeldungen(records) {
  const gruppen = new Map();
  for (const r of records) {
    if (!r.ueberschrift || !genau(r) || !nenntProdukt(r)) continue;
    const k = `${r.source}|${r.ueberschrift.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim()}`; // „RAMBO4“ ist nicht „RAMBO4+“
    if (!gruppen.has(k)) gruppen.set(k, []);
    gruppen.get(k).push(r);
  }
  const fuehrt = new Map();
  for (const g of gruppen.values()) {
    g.sort((a, b) => beginn(b) - beginn(a) || !!a.fehltSeit - !!b.fehltSeit
      || (STUFE[b.severity] || 0) - (STUFE[a.severity] || 0) || (a.id < b.id ? -1 : 1));
    let kopf = g[0];
    for (let i = 1; i < g.length; i++) {
      if (beginn(g[i - 1]) - beginn(g[i]) > PAUSE) kopf = g[i];
      else fuehrt.set(g[i].id, kopf.id);
    }
  }
  return fuehrt;
}

/**
 * Setzt zuId neu. Verglichen wird immer mit der Karte selbst, nie mit einer schon zugeordneten
 * Meldung: Sonst reichte eine dritte Meldung als Brücke zwischen zwei verschiedenen Rückrufen.
 * Herstellerkarten ohne genaues Datum (EDELRID, bloße Jahreszahl) kommen nur in Frage, wenn keine
 * datierte Karte passt und alle datierten Meldungen zu diesem Modell denselben Vorgang betreffen können.
 */
export function ordneZu(records) {
  const alle = records.map(({ zuId, ...r }) => r);
  const rang = (r) => SAMMEL.indexOf(r.source);
  const fuehrt = folgemeldungen(alle);
  for (const r of alle) if (fuehrt.has(r.id)) r.zuId = fuehrt.get(r.id);
  const nachMarke = new Map(); // Marke -> [{ r, m }]
  for (const r of [...alle].sort((a, b) => rang(a) - rang(b))) {
    if (!r.brandKey) continue;
    if (!nachMarke.has(r.brandKey)) nachMarke.set(r.brandKey, []);
    nachMarke.get(r.brandKey).push({ r, m: modelleVon(r) });
  }
  for (const eintraege of nachMarke.values()) {
    const datierte = eintraege.filter((x) => genau(x.r));
    // Je Karte einmal rechnen: früheste und späteste Meldung genügen, sonst wächst die Laufzeit mit der dritten Potenz.
    const gemerkt = new Map();
    const einVorgang = (k) => {
      if (!gemerkt.has(k)) {
        let von = -Infinity;
        let bis = Infinity;
        for (const x of datierte) {
          if ((k.r.nurJahr && x.r.date.slice(0, 4) !== k.r.date?.slice(0, 4)) || !gleichesModell(x.m, k.m)) continue;
          von = Math.max(von, beginn(x.r));
          bis = Math.min(bis, ende(x.r));
        }
        gemerkt.set(k, von - bis <= TAGE * TAG);
      }
      return gemerkt.get(k);
    };
    const karten = [];
    for (const e of eintraege) {
      if (rang(e.r) >= 0 && genau(e.r)) {
        const passend = karten.filter((k) => k.r.source !== e.r.source && gleichesModell(k.m, e.m));
        const datiert = passend.filter((k) => genau(k.r) && abstand(k.r, e.r) <= TAGE * TAG)
          .sort((a, b) => Math.abs(beginn(a.r) - beginn(e.r)) - Math.abs(beginn(b.r) - beginn(e.r)))[0];
        const bester = datiert || passend.find((k) => !genau(k.r) && rang(k.r) < 0
          && (!k.r.nurJahr || k.r.date?.slice(0, 4) === e.r.date.slice(0, 4)) && einVorgang(k));
        // Passt sie zu einer älteren Meldung des Herstellers, gehört sie auf die Karte der jüngsten.
        if (bester) { e.r.zuId = fuehrt.get(bester.r.id) || bester.r.id; continue; }
      }
      karten.push(e);
    }
  }
  return alle;
}
