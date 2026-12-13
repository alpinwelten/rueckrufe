# Rückruf-Radar – Designdokument

**Datum:** 2026-06-14, nachgezogen 2026-12-12

Dieses Dokument beschreibt Ziel, Architektur und Datenmodell von Rückruf-Radar und bleibt dabei faktentreu zum tatsächlichen Code unter `scripts/`.

## Ziel & Scope

Rückruf-Radar aggregiert öffentlich zugängliche **Produktrückrufe und Sicherheitshinweise** für die Domänen

- **PSAgA** – Persönliche Schutzausrüstung gegen Absturz (Auffanggurte, Verbindungsmittel, Falldämpfer, Höhensicherungsgeräte …),
- **Bergsport** – Klettern, Bergsteigen, Klettersteig, Lawinensicherheit (Karabiner, Sicherungsgeräte, Steigeisen, Eisgeräte, Seile …),
- **Arbeitssicherheit** – Höhenarbeit / Rope Access / Industrieklettern,

und macht sie in einer einzigen, durchsuchbaren Oberfläche auffindbar. Jeder Eintrag verlinkt auf die Originalmeldung und – wenn die Marke erkannt wurde – auf die Rückruf-/Sicherheitsseite des Herstellers.

## Nicht-Ziele

- **Kein** Anspruch auf Vollständigkeit – es ist eine Best-Effort-Aggregation.
- **Kein** rechtsverbindlicher Rückruf-Dienst; maßgeblich bleibt die Originalmeldung.
- **Kein** Live-Scraping im Browser, kein Backend-Server, keine Datenbank.
- **Kein** Build-Schritt für das Frontend (build-free PWA) und **keine** npm-Dependencies.
- **Keine** Benachrichtigungen/Abos/Accounts – reine Lese-Oberfläche.

## Architektur

Zwei klar getrennte Hälften: eine serverseitige Datenpipeline und ein rein statisches Frontend.

```
  GitHub Actions (Cron, alle 6 h)              GitHub Pages (statisch)
  ┌────────────────────────────┐              ┌──────────────────────┐
  │ node scripts/build.js      │   commit     │ PWA liest             │
  │  → fetch CPSC / Hersteller │ ───────────▶ │ data/recalls.json     │
  │    / Sammelquellen / EU SG │  recalls.json│ Filter·Suche·Karten   │
  │  → dedupe · zuordnen       │              └──────────────────────┘
  └────────────────────────────┘
```

**Warum kein Live-Scrape im Browser?** Die Quellen (CPSC, Safety Gate, Hersteller-Hubs) setzen **keine CORS-Header** für Cross-Origin-Fetches; ein Browser dürfte ihre Antworten gar nicht lesen. Außerdem wäre Scraping pro Seitenaufruf langsam, fragil und würde die Quellen unnötig belasten. Deshalb läuft das Holen serverseitig im Cron, das Ergebnis wird als statische JSON committet, und das Frontend lädt nur diese eine Datei – schnell, cachebar, offlinefähig.

## Datenquellen

### US CPSC – bestätigt als REST-JSON

`https://www.saferproducts.gov/RestWebServices/Recall?format=json`, ohne API-Key. Zwei Filter werden kombiniert (`scripts/lib/fetch-cpsc.js`):

- `ProductName=<Kategorie>` für Domänenbegriffe (`lanyard`, `carabiner`, `climbing`, `crampon`, `fall arrest` …),
- `RecallTitle=<Marke>` für Marken (die Titel lauten meist „<Marke> … Recalls …").

Treffer werden über `RecallID` dedupliziert; `helmet`/`pulley` sind bewusst **keine** Einzelabfragen (würden von Fahrradhelmen u. Ä. dominiert). Die zuverlässigste Quelle.

### EU Safety Gate – POST/WAF → Proxy, best-effort

Die aktuelle Safety-Gate-API (RAPEX) ist **POST-only hinter einer WAF**, die CI-Clients blockt. Workaround (`scripts/lib/fetch-safetygate.js`): die gerenderten Such-Screens

```
https://ec.europa.eu/safety-gate-alerts/screen/search?sortType=PUBLICATION_DATE_DESC&page=0|1
```

werden über den **`r.jina.ai`-Proxy** als Markdown abgerufen (der Proxy rendert die Angular-SPA wie ein echter Browser). Aus dem Markdown werden Links extrahiert und **strikt** auf bekannte Marken bzw. relevante Kategorien gefiltert. Ein Datum lässt sich aus dem gerenderten Text nicht zuverlässig ziehen (`date: null`). Ausdrücklich best-effort und lückenhaft: Beide Seiten liefern derzeit (Stand 12.12.2026) dieselben 9 neuesten Meldungen; gezählt werden nur verschiedene.

### Hersteller-Hubs

Die Warnhinweis-/Safety-Alert-Übersichtsseiten der Hersteller (`scripts/lib/fetch-manufacturers.js`), aktuell:

- **EDELRID** – `https://edelrid.com/de-de/service/warnhinweis` (nur DE-Hub; der EN-Hub spiegelt dieselben Rückrufe),
- **Petzl** – `https://www.petzl.com/INT/en/Professional/safety-alerts` (Datum aus der URL, Muster `YYYY-M-D`).

Aus den Hubs werden Detail-Links per Regex (`linkRe`) extrahiert und zu Einträgen normalisiert. Best-effort: bricht eine Seite ihren Aufbau, liefert der Scraper `[]` zurück, ohne den Build zu gefährden. Ebenso gelesen werden Climbing Technology (direkt) sowie Mammut, SKYLOTEC, Black Diamond, Beal, DMM und Sterling Rope (Proxy); Adressen und Muster stehen in `HUBS`.

Fünf Seiten (seit 13.12.2026) haben einen eigenen Leser (`lese`), weil Titel, Datum und Link dort nicht im Linktext beisammenstehen:

| Hersteller | Adresse | Abruf | Titel | Datum | Filter |
|---|---|---|---|---|---|
| **CAMP** | `https://www.camp.it/d/ot/en/corporate` (News-Streifen der Startseite) | Proxy | Überschrift des Beitrags | Datumszeile des Beitrags („21 Sep 2026“) | nur Beiträge der Rubrik „Safety notices“ oder mit Titelwort (recall, safety notice, inspection, stop use, Rückruf); gezählt werden alle Beiträge des Streifens. `rollend`: Der Streifen zeigt nur die neuesten Beiträge |
| **Grivel** | `https://grivel.com/pages/safety-alerts` | direkt | nächste Überschrift über dem Link (Produkt, jede Stufe) plus Linktext (Art der Meldung) | Anfang des Linktexts („29 September 2026, …“) | nur Links, deren Text mit einem Datum beginnt; Ziele nur `grivel.com/blogs/communication/…` (auch mit `www.` oder Sprachkürzel) und PDF im Shopify-Speicher des Grivel-Shops (`cdn.shopify.com/s/files/1/0030/4044/4451/…`) |
| **MSA Safety** | `https://de.msasafety.com/product-safety?locale=en` | direkt | Linktext | Text hinter dem Link („Nov., 2026“ gibt `nurMonat`, „Jan. 4, 2021“ den Tag) | nur Absturzsicherung (Titelwörter wie PFL, SRL, lifeline, fall protection, Latchways, V-EDGE, harness, lanyard, carabiner; nicht UEBSS, das ist Atemschutz); gezählt wird jede Meldung der Liste mit eigenem Titel (derzeit 54, übernommen 13). Als Ausfall gilt auch, wenn kein Titel mehr zur Absturzsicherung passt oder die Mehrheit der übernommenen Meldungen kein Datum hat. Kategorie PSAgA. Ziele nur PDF auf `assetlibrary.msasafety.com` |
| **Blue Ice** | `https://www.blueice.com/pages/safety-alerts` | direkt | Kartentitel (`card__title`) der eigenen Karte, sonst der Dateiname | keines (`date: null`): Die Seite nennt keinen Meldetag, die Hochladezeit des PDF springt beim Neuhochladen | nur PDF im Shopify-Speicher des Blue-Ice-Shops (`cdn.shopify.com/s/files/1/0564/7381/3103/…`) |
| **PIEPS** | `https://www.pieps.com/produktrueckrufe/` | direkt | Linktext | Jahr der `<h2>`-Zwischenüberschrift (`nurJahr`) | nur Links unter einer Jahresüberschrift bis zum Ende des Hauptteils, Linktext über 10 Zeichen und mit PIEPS oder einem Meldungswort, Ziel auf `www.pieps.com` |

**Ocún** wird nicht direkt abgerufen: `https://www.ocun.com/de/service/recalls` liefert die Rückrufliste aus Deutschland, im Lauf auf GitHub aber keine Einträge, und über den Proxy kommt der US-Shop ohne Rückrufliste (geprüft 13.12.2026, vermutlich eine Umleitung nach Land). Rückrufe von Ocún kommen deshalb über DAV, produktwarnung.eu und CPSC; die App verlinkt weiterhin die Rückrufseite des Herstellers.

Für diese Leser gilt gemeinsam (`sammler`): nur `https`, Host aus `hostMust`, Adresse muss `linkRe` ganz erfüllen (verankert), jede Adresse einmal (Anker zählen nicht), höchstens `MAX_JE_HUB` Einträge, sonst wird die Seite verworfen. Abgerufen wird nur die Übersichtsseite; die verlinkten PDF und Unterseiten lädt der Lauf nicht. `cdn.shopify.com` ist ein von allen Shopify-Shops geteilter Host, deshalb steht die Shop-Kennung im Adressmuster. Im Dateinamen des PDF sind Leerzeichen (`%20`) erlaubt, andere kodierte Zeichen nicht. Nennt der Dateiname der Meldung ein Nutzungsverbot („…Safety_Notice_Stop_Use…“ bei Grivel), gilt die Meldung als akut, auch wenn der Linktext es nicht sagt. Was wie eine Meldung aussieht und trotzdem nicht übernommen wird, steht mit Anzahl und den ersten fünf Titeln im Log des Laufs. Eine nicht lesbare Überschrift beendet den Abschnitt davor, damit keine Meldung den Titel des vorigen Produkts bekommt.

### Sammelquellen

`scripts/lib/fetch-sammlungen.js` liest bei jedem Lauf beide Archive ganz (zusammen rund 14 Abrufe):

- **DAV** – `https://www.alpenverein.de/thema/rueckrufe-warnhinweise?page=n` als HTML, bis zur ersten Seite ohne Meldungen. Als Archivende zählt sie nur, wenn sie die kanonische Adresse der Themenseite trägt. Das Datum steht in `<time datetime>` als `JJJJ.MM.TT`; gelesen wird auch `JJJJ-MM-TT`, mit oder ohne Uhrzeit. Nicht per RSS: Das liefert nur die neuesten 10 und das Datum in UTC, also einen Tag zu früh.
- **produktwarnung.eu** – RSS der Rubrik Bergsport, `?paged=n`, bis zur 404 hinter der letzten Seite. Nur die 404 zählt als Archivende.

Übernommen werden nur Titel (beim DAV mit Unterzeile), Datum und Link. Die Kennung einer DAV-Meldung ist die UUID am Ende der Adresse; sie bleibt gleich, wenn die Redaktion den lesbaren Teil berichtigt. Abgeschnittene Einträge werden übergangen.

Jede andere Seite ohne Meldungen (Sperre, Wartung, Umbau) gilt als Ausfall, ebenso eine Seite, die nur schon gelesene Meldungen liefert. Grenzen je Sammelquelle: 3 Minuten, 40 Seiten, 400 Meldungen, 200 je Seite. Wird die Seiten- oder Mengengrenze überschritten oder hat mehr als die Hälfte der Meldungen kein lesbares Datum (neue Schreibweise), wird die Quelle für diesen Lauf ganz verworfen und als Ausfall gemeldet, die bekannten Meldungen bleiben mit Datum stehen; nach Ablauf der Zeit bleibt das bis dahin Gelesene. Beide Archive wachsen nur, deshalb meldet schon ein Rückgang um 10 % einen Ausfall (`minAnteil: 0.9`).

## Datenpipeline & -schema

`scripts/build.js` orchestriert die Quellen aus dem `SOURCES`-Array. Jede Quelle ist isoliert in `try/catch` (graceful degradation); pro Quelle werden `count`, `ok` und Laufzeit in `meta.sources` protokolliert. Ablauf:

1. **Sammeln** – alle Quellen-Fetcher liefern normalisierte Recall-Objekte.
2. **Deduplizieren** – `dedupe()` aus `taxonomy.js` (siehe unten).
3. **Zuordnen** – `ordneZu()` aus `zuordnung.js` (siehe unten), danach `weitereMarken` setzen.
4. **Sortieren** – nach `date` absteigend; Einträge ohne Datum ans Ende, dann alphabetisch nach Titel.
5. **Schreiben** – `data/recalls.json` mit `meta` + `recalls`. Bei 0 Treffern `process.exitCode = 2` als Warnung.

Schema eines Recall-Objekts:

| Feld | Typ | Bedeutung |
|------|-----|-----------|
| `id` | string | z. B. `CPSC:10774`, `Petzl:<url>`, `SafetyGate:<ref|url>` |
| `source` / `sourceLabel` | string | Quell-Key bzw. Anzeigename |
| `date` | string\|null | `YYYY-MM-DD` |
| `manufacturer` | string | Rohname aus der Quelle |
| `title`, `summary`, `hazard` | string\|null | Titel, gekürzte Beschreibung, Gefahrenart |
| `severity` | enum | `high` · `medium` · `info` |
| `category` | enum | `PSAgA` · `Bergsport` · `Arbeitssicherheit` · `Sonstiges` |
| `products`, `countries`, `images` | string[] | betroffene Produkte / Länder / Bild-URLs |
| `sourceUrl` | string\|null | Originalmeldung |
| `manufacturerName`, `manufacturerUrl`, `manufacturerHome`, `brandKey` | string\|null | erkannte Marke + Links (Fallback: Hersteller-Startseite) |
| `sources` | object[] | nach Dedup gesammelte Quellen `{ source, sourceLabel, url }` |
| `reference` | string | nur Safety Gate: Meldungsreferenz (z. B. `A12/0318/13`) |
| `nurJahr`, `nurMonat` | boolean | `date` ist ein Platzhalter, die App zeigt nur Jahr bzw. Monat und Jahr |
| `zuId` | string | `id` der Karte, zu der diese Meldung gehört |
| `kurztitel` | string | geprüfter deutscher Titel „Produkt: Mangel“ aus `data/kurztitel.json`; die App zeigt ihn statt `title` |
| `nutzungsstopp` | string | geprüfter Nutzungsstopp laut `data/gefahrenstufen.json`: `ja` oder `bis-pruefung` |
| `stufeQuelle` | string | Stufe ohne die Liste, nur wenn sie angehoben wurde |
| `ueberschrift` | string | Produktüberschrift der Herstellerseite, unter der die Meldung steht (nur Grivel); Maßstab für „eine Karte je Produkt“ |
| `weitereMarken` | object[] | außer `brandKey` genannte Marken `{ key, name }` („Atomic, Salomon“), für Herstellerfilter und Abdeckung |
| `suchworte` | string | nur DAV: Wörter der Adresse, für Suche und Zuordnung; die App zeigt sie bei gekürzten Titeln, wenn sie etwas Neues sagen |
| `fehltSeit` | string | aus einem früheren Lauf übernommen, die Quelle führt die Meldung nicht mehr. Gesetzt nur in einem Lauf, in dem die Abrufstelle der Meldung in Ordnung war (`meta.checks`, Schlüssel `source`); bei einem Ausfall bleibt die Meldung ohne Vermerk stehen. Nie gesetzt bei einer Abrufstelle mit `rollend` (CAMP), die nur die neuesten Beiträge zeigt |

Der `meta`-Block enthält `generatedAt`, `total` (Karten), `meldungen` (alle Datensätze), `rawTotal`, `sources`, `checks`, `abdeckung` (`direkt` / `sammel` / `ohne`, aus `abdeckung.js`), die Tallies `bySource` (Meldungen) und `byCategory` / `bySeverity` (Karten) sowie den `disclaimer`. `byCategory` zählt je Kategorie die Karten, die der Filter zeigt. Eine Karte mit Meldungen aus zwei Kategorien zählt in beiden, die Summe kann also über `total` liegen.

## Taxonomie

Die gesamte Klassifikation lebt in `scripts/lib/taxonomy.js` und wird von allen Fetchern geteilt.

**Marken (`BRANDS`).** Verzeichnis von rund 60 Herstellern (EDELRID, Petzl, Mammut, Black Diamond, Beal, CAMP, SKYLOTEC, DMM, Sterling, MSA, 3M, Honeywell …) mit `name`, `home`, optionaler `recall`-Seite und `aliases` (Schreibweisen, lowercase-Vergleich). `matchBrand()` erkennt Marken per **Ganzwort-Vergleich** im normalisierten Text (`normalizeBrandText()` entfernt Rechtsformen/Rauschwörter wie `inc`, `gmbh`, `equipment`).

- **`ambiguous`-Marken** (CAMP, KONG, Sterling, Tendon, MSA, 3M, Honeywell): mehrdeutige Namen, die nur akzeptiert werden, **wenn zusätzlich ein eindeutiger Domänenbegriff** vorkommt – sonst „Camp Chef", „Hong Kong" usw.
- **`denies`**: blockt explizite Fehltreffer (z. B. `hong kong` ≠ KONG).

**STRONG- vs. WEAK-Begriffe.**

- **STRONG** = eindeutige Domänenbegriffe (`fall arrest`, `lanyard`, `via ferrata`, `crampon`, `auffanggurt`, `klettersteig` …). Sie genügen **allein**, um einen Eintrag als relevant einzustufen.
- **WEAK** = mehrdeutige Begriffe (`harness`, `helmet`, `rope`, `connector`, `ppe` …). Sie zählen **nur dann**, wenn zusätzlich eine bekannte Marke erkannt wurde – sonst Fahrrad-/Baby-/Bauhelm-Lärm.

`isRelevant(text, hasBrand)` = ein STRONG-Begriff **oder** eine bekannte Marke.

**Kategorien.** `classifyCategory()` ordnet nach Priorität **PSAgA > Bergsport > Arbeitssicherheit** zu (zuerst STRONG, dann WEAK); kein Treffer → `Sonstiges`.

**Schweregrad-Ampel.** `classifySeverity()`:

- **`high`** (rot) – akute Gefahr / sofort stoppen (`fatal`, `death`, `stop using`, „stop use“ als ganze Wörter, `lebensgefahr`, `tödlich`, `schwere verletzung` …),
- **`medium`** (gelb) – regulärer Rückruf (Wort `recall`/`rückruf`/`zurückgerufen`); auch der Default,
- **`info`** (grün/neutral) – Prüfung/Sicherheitshinweis (`safety check`, `inspection`, `sicherheitshinweis`, `warnhinweis` …).

**Geprüfte Gefahrenstufen.** Bei Herstellern, DAV und produktwarnung.eu sieht `classifySeverity()` nur den Titel. `data/gefahrenstufen.json` hält je Meldung mit Zitat fest, ob der Text einen Nutzungsstopp verlangt und Lebensgefahr oder schwere Verletzung nennt; `setzeStufen()` (`scripts/lib/stufen.js`) wendet das bei jedem Lauf vor der Zuordnung an.

- **Regel:** Stopp und Lebensgefahr zusammen ergeben `high`. Der bloße Stopp steht in fast jedem zweiten Rückruf, allein würde er Rot entwerten. Er erscheint deshalb als Satz in der aufgeklappten Zeile (`stoppHinweis()` in `karten.js`), auf der Karte auch dann, wenn er nur in einer zugeordneten Meldung steht.
- **Nur anheben:** Die Liste senkt eine Stufe nie. CPSC-Meldungen brauchen keinen Eintrag: Ihr Text liegt dem Lauf vor. `nutzungsstopp` kommt dort aus dem Feld `Remedies`, ändert aber die Stufe nicht, weil fast jede Meldung den Stopp verlangt.
- **Im Zweifel warnen:** Ändert die Quelle Titel oder Datei, bleibt die Einstufung und das Log meldet „neu prüfen“. Ist die Liste fehlerhaft, leer oder nennt sie eine unbekannte Kennung, gelten die Einstufungen des letzten Laufs weiter, der Lauf wird nach dem Speichern rot (`scripts/pruefe-stufen.js`).
- **Verschmolzene Meldungen:** Legt `dedupe()` zwei Quellen zusammen, gilt der Eintrag über `sources` weiter; von mehreren Einträgen gilt je Angabe die strengere.
- **Grenze:** Eine neue Meldung zeigt bis zur Prüfung die Stufe laut Titel.

## Deduplizierung

Quellenübergreifend über einen stabilen Schlüssel `dedupeKey()` = `brand | datum | alle wörter` aus Produkten/Titel. Ohne Datum gibt es keinen Schlüssel, und Meldungen derselben Quelle werden nur bei gleicher Adresse zusammengelegt: Eine doppelte Karte schadet weniger als eine fehlende. Meldungen der Sammelquellen verschmelzen nie mit anderen, sie laufen über die Zuordnung. `dedupe()` behält je Schlüssel den **reichhaltigsten** Eintrag und merged dabei:

- alle **Quellen** in `sources[]` (kein Verlust der Herkunft),
- die **längere** `summary`, vorhandene `images`, fehlende Hersteller-Links,
- die **höchste** `severity` (`high` > `medium` > `info`).

## Mitteilung bei neuen Rückrufen

`scripts/melde-neue.js` vergleicht nach dem Speichern den Stand vor dem Lauf mit dem neuen (`findeNeue()` in `scripts/lib/neue.js`, verglichen wird über `kennung()` und `sources`) und legt höchstens einen Eintrag (Issue) je Lauf an, akute Rückrufe zuerst, höchstens 20 im Text. Der Workflow hat dafür `issues: write`.

- **Fremde Titel:** Sie stehen in einem öffentlichen Eintrag. `neue.js` entschärft Erwähnungen, Verweise, Links und Markdown; `gh` läuft ohne Shell, der Text geht über die Standardeingabe.
- **Ausfall:** Scheitert die Mitteilung, wird der Lauf rot, die Daten sind schon gespeichert. Der nächste Lauf holt die Mitteilung nicht nach. Ohne früheren Stand kommt keine.

## Kurztitel

`data/kurztitel.json` ist von Hand gepflegt: je Meldung `id`, `original` (Originaltitel zum Zeitpunkt der Prüfung) und `kurz` („Produkt: Mangel“). `setzeKurztitel()` (`scripts/lib/kurztitel.js`) überträgt sie bei jedem Lauf als `kurztitel` in die Rückrufdaten. Die App zeigt ihn als Titel, das Original steht aufgeklappt darunter; die Suche findet beide.

- **Für jede Stufe:** Ein Eintrag wirkt bei akuter Gefahr, Rückruf und Sicherheitsprüfung gleich. Vollständig gepflegt werden die akuten Karten, bei den anderen Stufen nur einzelne neuere Meldungen mit englischem Titel.
- **Nur geprüft:** Jeder Kurztitel ist gegen die Originalmeldung geprüft. Ist der Mangel dort unklar, gibt es keinen.
- **Nur für diesen Stand:** Ändert die Quelle den Titel, lädt sie die Datei neu hoch (anderes `v=` in der Adresse) oder führt eine neuere Meldung die Karte an, erscheint wieder der Originaltitel, bis ein neuer Kurztitel geprüft ist. Das gilt auch für neue Rückrufe.
- **Im Log des Laufs:** akute Karten ohne Kurztitel und Einträge, deren Originaltitel oder Datei sich geändert hat. Fehlt der Kurztitel bei einer anderen Stufe, steht das nicht im Log.
- **Fehler in der Liste halten die Daten nicht an:** Einträge mit falscher Form, über 110 Zeichen oder doppelt zur selben Meldung lässt der Lauf aus, eine unlesbare Liste ganz. Er speichert die Rückrufe und wird erst danach rot (`scripts/pruefe-kurztitel.js`). Deshalb prüft kein Test die Liste: Die Tests laufen vor dem Abruf.

## Zuordnung

`dedupe()` verschmilzt nur fast gleiche Meldungen. Berichten Sammelquellen über denselben Rückruf mit anderem Titel und späterem Datum, hängt `ordneZu()` (`scripts/lib/zuordnung.js`) sie per `zuId` an die passende Karte. Jede Meldung bleibt ein eigener Datensatz: Fällt eine Quelle aus oder ist eine Zuordnung falsch, geht nichts verloren. `zuId` wird bei jedem Lauf neu bestimmt.

**Mehrere Meldungen des Herstellers.** Stehen Meldungen derselben Herstellerseite unter derselben Produktüberschrift (`ueberschrift`), werden sie eine Karte. Die jüngste führt, weil sie den aktuellen Stand nennt; die älteren hängen per `zuId` an ihr, die Karte behält die höchste Stufe aller Meldungen. Der Titelanfang zählt nie: Bei DMM beginnen verschiedene Rückrufe mit „Important Safety Notice“. Das Produkt der Überschrift muss zusätzlich im Linktext oder Dateinamen jeder Meldung stehen (`nenntProdukt`). Sonst kämen nach einem Seitenumbau unter „Current recalls“ verschiedene Rückrufe auf eine Karte. Getrennt bleiben auch Meldungen ohne genaues Datum, nach mehr als 365 Tagen Pause und unter ähnlichen Überschriften („RAMBO4“, „RAMBO4+“). Am selben Tag führt die Meldung, die noch auf der Seite steht, danach die mit der höheren Stufe. Das Feld setzt bisher nur der Leser für Grivel.

**Sammelquellen.** Meldungen aus DAV und produktwarnung.eu werden nur zugeordnet, wenn alles zutrifft:

- gleiche Marke (`brandKey`) und andere Quelle,
- alle Modellwörter der einen Meldung stehen in der anderen. Füllwörter (`ALLGEMEIN`) zählen nicht. Beim DAV werden Titel und Adresse getrennt verglichen, ein Treffer genügt,
- die Nummern in den Titeln widersprechen sich nicht („Dragon 4“ und „Dragon 6“ bleiben getrennt),
- höchstens 45 Tage Abstand (bei `nurMonat` 30 Tage mehr).

Verglichen wird immer direkt mit der Karte, nie mit einer schon zugeordneten Sammelmeldung. Ältere Meldungen des Herstellers zählen dabei mit; passt eine, hängt die Sammelmeldung an der jüngsten. Eine dritte Meldung könnte sonst zwei verschiedene Rückrufe verbinden. Dafür fällt manche richtige Zuordnung weg.

Herstellerkarten ohne Datum (vor allem EDELRID) oder nur mit Jahr (`nurJahr`) kommen nur in Frage, wenn keine datierte Karte passt und alle datierten Meldungen zu diesem Modell höchstens 45 Tage auseinanderliegen. Bei `nurJahr` muss außerdem das Jahr stimmen, und es zählen nur Meldungen aus diesem Jahr. Sonst wäre unklar, welcher Vorgang gemeint ist (z. B. Mammut Skywalker: Rückruf im Frühjahr, Selbstkontrolle im Herbst 2025).

Im Zweifel bleiben zwei Karten. Fehlt ein Wort in `ALLGEMEIN`, ist die Folge eine doppelte Karte, keine fehlende.

## Frontend

Statische PWA ohne Build-Schritt (reines HTML, CSS, JavaScript-Module), die `data/recalls.json` lädt und rendert. Am Handy stehen zuerst die Suche und der Anfang der Liste; Stand, Quellen-Status, Abdeckung, Haftungshinweis und Quellenliste stehen darunter in „Über die Daten“.

- **Liste als Zeitachse:** Abschnitte je Jahr (Jahreszahl und Anzahl, bleibt beim Scrollen oben stehen), darin eine aufklappbare Zeile je Rückruf (`<details>`), neueste zuerst. Zugeklappt: Datum, Gefahrenstufe als Wort, Hersteller, Titel (höchstens 5 Zeilen), Hinweis auf weitere Quellen. Aufgeklappt: Datum, Bereich, Quelle, Zusammenfassung, Gefahr, Produkte, Bilder, „Frühere Meldungen des Herstellers“ (akute mit Stufe), „Auch gemeldet bei“, Links (zuerst die Rückrufseite des Herstellers; kennt der Radar nur dessen Startseite, steht die Meldung der Quelle zuerst und als gefüllter Knopf). Die Einzelheiten werden erst beim Aufklappen gebaut, Bilder laden also nur bei Bedarf. Zeilen ohne Datum stehen beim Datum der frühesten zugeordneten Meldung; ist nur das Jahr bekannt, steht „nur Jahr“.
- **Randspalte:** Neben dem Datum läuft eine Spalte über die ganze Höhe der Zeile, auch aufgeklappt. Sie zeigt die Gefahrenstufe: Sicherheitsprüfung nur mit Linien, Rückruf grau, akute Gefahr rot. Darin steht die Treppe, ein Zeichen aus drei Stufen, von denen so viele gefüllt sind wie die Gefahrenstufe (bei akuter Gefahr weiß auf Rot). Es gibt eine Signalfarbe (Rot, nur akute Gefahr); die Stufe ist nie nur Farbe, sondern immer auch Wort und Form. Die Zeile zeigt die höchste Stufe aller ihrer Meldungen, danach filtert auch der Stufenfilter.
- **Markenregister:** erste Gruppe im Filterfeld, ersetzt das frühere Auswahlfeld für Hersteller. Zeigt die 8 am häufigsten gemeldeten Marken, hinter dem Knopf „Alle … Marken von A bis Z“ alle Marken nach Anfangsbuchstaben und am Ende die Sammelmeldungen ohne einzelne Marke. Mehrere Marken sind gleichzeitig wählbar (ODER). Die Zahl an jeder Marke folgt der Suche und den übrigen Filtern, nicht der Markenwahl: Wer „Gurt“ sucht, sieht, welche Marken betroffen sind. Eine Zeile zählt bei ihrer Marke, bei `weitereMarken` und bei den Marken ihrer zugeordneten Meldungen, die Summe kann also über der Zahl der Rückrufe liegen.
- **Weitere Filter:** Gefahrenstufe, Bereich (Kategorie) und Quelle („Gemeldet bei“). Bereich und Quelle treffen auch zugeordnete Meldungen. Am Handy ist das Filterfeld hinter dem Knopf „Filter“ eingeklappt und endet mit dem Knopf „… Rückrufe zeigen“, der es schließt und zur Liste springt; ab 1024 px Breite steht es fest neben der Liste.
- **Leiste „Gewählt:“:** Jeder gewählte Filter steht als Knopf über der Liste und lässt sich einzeln lösen, auch bei geschlossenem Filterfeld; ab zwei Filtern gibt es „Alle löschen“.
- **Volltextsuche** über Titel, Hersteller, Produkte und `suchworte`, auch der zugeordneten Meldungen; Umlaute gelten auch als ae, oe, ue.
- **Neu seit dem letzten Besuch:** Über der Liste steht, wie viele Rückrufe seit dem letzten Besuch dazugekommen sind, die Zeilen tragen die Marke „Neu“, und „Nur neue zeigen“ filtert darauf. Maßstab ist das früheste Datum der Zeile und ihrer zugeordneten Meldungen, nur Daten mit genauem Tag (`neuDatum`). Hat der Hersteller selbst nachgemeldet, zählt seine jüngste Meldung, denn sie ist eine neue Nachricht; Zeilen ohne solches Datum gelten nie als neu. Der Besuchstag zählt mit, weil die Daten nur den Tag kennen. Beim ersten Besuch gilt nichts als neu. Erneutes Laden innerhalb von 30 Minuten gilt als derselbe Besuch, die Markierung bleibt also beim Neuladen stehen (`schreibeBesuchFort`). Bezug für „neu“ ist der Stand der Daten (`meta.generatedAt`), die beim letzten Besuch zu sehen waren, nicht die Uhrzeit des Besuchs: Wer ohne Netz einen älteren Stand sah, bekommt beim nächsten Besuch mit Netz alles seit diesem Stand markiert. Der Text nennt deshalb den Stand („11 neu seit deinem letzten Besuch (Stand 1. Mai 2026)“); gibt es nichts Neues, heißt es „Seit deinem letzten Besuch (Stand …) gibt es keine Meldung mit neuerem Datum.“ Dafür steht im Gerät genau ein Eintrag: `localStorage`, Schlüssel `rueckrufRadar.besuch`, Inhalt drei Zeitstempel (`letzter`: letztes Laden, `seit`: Bezug für „neu“, `stand`: zuletzt gesehener Datenstand). Der Besuch wird erst gespeichert, wenn die Rückrufe geladen sind (`merkeBesuch` läuft in `initNachLaden`); ein fehlgeschlagener Abruf schreibt nichts. Zeiten aus dem Gerät, die in der Zukunft liegen, gelten höchstens als „jetzt“. Sonst speichert die App nichts im Gerät, und der Eintrag verlässt das Gerät nicht. Ist der Speicher gesperrt, gilt jeder Besuch als erster. Zum Ansehen überschreibt `?seit=JJJJ-MM-TT` den Bezug und speichert nichts; ein Tag, den es nicht gibt (`gueltigerTag`, etwa `2026-02-31`), wird übergangen.
- **Quell-Link** (`sourceUrl`) plus **Hersteller-Link** (`manufacturerUrl`, Fallback `manufacturerHome`).
- **Zustände:** lädt, Fehler (mit „Erneut laden“), keine Treffer (mit dem Hinweis, dass ein fehlender Eintrag keine Entwarnung ist). Solange keine Rückrufe geladen sind, ändern Suche und Filter die Anzeige nicht; die Fehlermeldung bleibt also stehen. Der Haftungshinweis steht als fester Text in `index.html` und wird nach dem Laden durch den Text aus den Daten ersetzt.

**Schriften:** Hanken Grotesk (Text) und Sofia Sans Condensed (Datum, Zahlen, Überschriften), beide als variable woff2 mit SIL Open Font License im Repo unter `fonts/` samt `LICENSE`, eingebunden per `@font-face` mit `font-display: swap`. Die App lädt keine Schrift und kein Skript von fremden Servern; von fremden Servern kommen nur die Produktbilder, und die erst beim Aufklappen einer Zeile.

**Sicherheit:** Titel und Texte stammen von fremden Seiten und werden nur als Text gesetzt (`textContent` über `erstelle`), nie über `innerHTML`. Links laufen über `sicherUrl` (nur http und https) und `externLink`.

Die Logik ohne DOM (Karten bilden, filtern, zählen, suchen, Datum, Markenregister, „neu“, Besuch) liegt in `karten.js` und ist mit `node --test` geprüft.

## PWA / Offline

Web-App-Manifest und Icons (`icons/`: 192/512, maskable, Apple-Touch, Favicon; erzeugt mit `python3 scripts/make-icons.py`, braucht Pillow) machen die App installierbar. Ein Service Worker (`sw.js`, Cache `rueckrufe-v9`) hält die statischen Dateien samt beiden Schriften und allen Icons (auch dem maskable-Icon) und die zuletzt geladene `data/recalls.json` vor, sodass die App offline mit dem letzten Stand läuft. Beim Installieren lädt er die statischen Dateien am HTTP-Cache vorbei (`cache: 'reload'`), damit alte und neue Dateien nicht gemischt im neuen Cache landen. Beim Wechsel der Cache-Version nimmt er die Rückrufdaten in den neuen Cache mit und räumt nur eigene Caches auf (Vorsilbe `rueckrufe-`); Caches anderer Anwendungen unter derselben Domain bleiben stehen. Ändern sich statische Dateien, muss die Cache-Version in `sw.js` hochgezählt werden. `.nojekyll` verhindert die Jekyll-Verarbeitung auf GitHub Pages.

## CI / Deploy

- **Cron:** GitHub-Actions-Workflow (`.github/workflows/`), Intervall **alle 6 h**. Schritte: Node ≥ 20 einrichten → `node scripts/build.js` → bei Änderung `data/recalls.json` committen.
- **Deploy:** Push auf `main` veröffentlicht über GitHub Pages; da die App rein statisch ist, gibt es keinen Build-Schritt fürs Frontend. Der Cron-Commit der aktualisierten Daten triggert das Nachladen der Live-Seite automatisch.

## Grenzen & Best-Effort

- **„Echtzeit" = Cron-Intervall** (6 h), nicht der Moment der Veröffentlichung.
- **CPSC** stabil; **Hersteller-Scraper** können bei Seitenumbau brechen (dann leeres Ergebnis, kein Build-Abbruch).
- **Safety Gate** nur über Proxy erreichbar → best-effort, teils ohne Datum, teils lückenhaft.
- **Zeitgrenzen:** Sammelquellen je 3 Minuten, Hersteller-Hubs zusammen 7 Minuten (direkte Seiten zuerst, dann der Proxy; nach der Hälfte keine Wiederholungen mehr), CPSC 4 Minuten. Was nicht mehr drankommt, gilt als Ausfall, die bekannten Rückrufe bleiben stehen.
- Robustheitsmaßnahmen: pro Quelle isoliertes `try/catch`, Timeouts + Retry + Browser-UA in `http.js`, höfliche Pausen (`sleep`) zwischen Requests, strikte Relevanz-/Marken-Filter gegen Rauschen.
- **Keine Gewähr** für Vollständigkeit/Aktualität – im Zweifel die Originalmeldung prüfen.

## Erweiterbarkeit

- **Neue Marke:** Eintrag in `BRANDS` (`taxonomy.js`); mehrdeutige Namen mit `ambiguous: true`, Fehltreffer per `denies`. Für CPSC ggf. `BRAND_QUERIES` (`fetch-cpsc.js`) ergänzen.
- **Neue Hersteller-Rückrufseite:** Eintrag in `HUBS` (`fetch-manufacturers.js`) mit `url`, `hostMust`, `linkRe`, optional `dateFromUrl`; bei eigenem Seitenaufbau ein Leser `lese` (siehe Hersteller-Hubs), bei einer Seite, die nur die neuesten Beiträge zeigt, `rollend: true`.
- **Neue Quelle:** neues `scripts/lib/fetch-*.js` (gibt normalisierte Recall-Objekte zurück) + Registrierung im `SOURCES`-Array (`scripts/build.js`).
- **Neue Domänenbegriffe:** STRONG/WEAK-Listen in `taxonomy.js` pflegen.

---

**Erstellt:**

- `README.md` – Projekt-Übersicht (Zweck, Architektur, lokale Entwicklung, Quellen/Grenzen, Erweiterung, Schema, Deploy, Disclaimer).
- `docs/spec.md` – dieses Designdokument (Ziel/Scope, Nicht-Ziele, Architektur, Datenquellen, Pipeline/Schema, Taxonomie, Dedup, Frontend, PWA/Offline, CI/Deploy, Grenzen, Erweiterbarkeit).
