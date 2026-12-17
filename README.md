# Rückruf-Radar

Ein Radar für Produktrückrufe rund um PSAgA, Bergsport und Arbeitssicherheit – zusammengestellt aus mehreren öffentlichen Quellen, als Web-App ohne Build-Schritt.

**Live:** https://alpinwelten.github.io/rueckrufe/

## Was es tut

Rückruf-Radar bündelt Produktrückrufe und Sicherheitshinweise zu **PSAgA** (PSA gegen Absturz), **Bergsport** und **Arbeitssicherheit** an einem Ort.

**EU-relevante Auswahl:** Es werden Rückrufe von in Europa verkauften Marken angezeigt – die Treffer der Hersteller-Rückrufseiten ohne weiteren Filter, aus dem EU Safety Gate nur passende unter den neuesten Meldungen (siehe Grenzen unten), US-CPSC-Meldungen nur, sofern sie eine bekannte EU-/Weltmarke betreffen (gleiches Produkt gilt in der EU). Rein US-/markenlose Produkte (z. B. Jagd-Baumsitz-Gurte, No-Name-Ware) werden verworfen (`scope: eu-relevant` in `data/recalls.json`).

Die Daten stammen aus vier Quellengruppen:

- **US CPSC** – die REST-API der Consumer Product Safety Commission (`saferproducts.gov`), gefiltert nach Domänenbegriffen und bekannten Marken.
- **Hersteller-Rückrufseiten** – die Warnhinweis-/Safety-Alert-Hubs von 14 Herstellern. Direkt: **EDELRID**, **Climbing Technology**, **Grivel**, **MSA Safety** (nur Absturzsicherung), **Blue Ice** und **PIEPS**. Über den `r.jina.ai`-Proxy (JS-gerendert/bot-geschützt): **Petzl**, **Mammut**, **SKYLOTEC**, **Black Diamond**, **Beal**, **DMM**, **Sterling Rope** und **CAMP**. Was je Seite gelesen und gefiltert wird, steht in `docs/spec.md`, Abschnitt Hersteller-Hubs. Jeder Hub ist domain-gebunden (keine Fremdmarken-Fehlzuordnung; Skylotec/BD-Seiten verlinken auch Fremdmarken) und hängt seine Marke per Schlüssel an (`attachKnownBrand`), unabhängig von der `ambiguous`-Heuristik.
- **Sammelquellen** – Listen, die Rückrufe vieler Bergsportmarken führen: **DAV** (alpenverein.de, „Rückrufe & Warnhinweise“) und **produktwarnung.eu** (Rubrik Bergsport). Übernommen werden nur Titel, Datum und Link, keine Texte und keine Bilder.
- **EU Safety Gate** (RAPEX) – best-effort über den `r.jina.ai`-Proxy (siehe Grenzen unten).

Melden mehrere Quellen denselben Rückruf, zeigt die App **eine Zeile** und darin „Auch gemeldet bei“ mit Quelle, Datum und Link. Meldet ein Hersteller mehrmals zum selben Produkt (derzeit bei Grivel erkannt), führt seine jüngste Meldung die Zeile, die älteren stehen darin unter „Frühere Meldungen des Herstellers“. Suche und Filter treffen auch diese Meldungen, und die Zeile zeigt die höchste Stufe aller Meldungen.

Akute Rückrufe und einzelne neuere Meldungen der anderen Stufen tragen einen **deutschen Kurztitel** („Produkt: Mangel“), der von Hand gegen die Originalmeldung geprüft ist. Der Originaltitel steht in der aufgeklappten Zeile, die Suche findet beide. Ohne geprüften Kurztitel zeigt die App den Originaltitel.

Die Oberfläche in Kürze (Einzelheiten in `docs/spec.md`, Abschnitt Frontend):

- **Liste nach Jahren**, je Rückruf eine aufklappbare Zeile. Eine **Randspalte** neben dem Datum zeigt die Gefahrenstufe (Sicherheitsprüfung nur Linien, Rückruf grau, akute Gefahr rot), dazu das Wort und eine Treppe aus drei Stufen.
- **Markenregister** im Filterfeld: die 8 häufigsten Marken, alle Marken von A bis Z hinter einem Knopf, mehrere gleichzeitig wählbar. Gewählte Filter stehen als Leiste „Gewählt:“ über der Liste und lassen sich einzeln lösen.
- **Neu seit dem letzten Besuch:** Die App merkt sich im Gerät, welchen Stand der Daten sie beim letzten Besuch gezeigt hat (ein Eintrag in `localStorage`, Schlüssel `rueckrufRadar.besuch`, drei Zeitstempel: letztes Laden, Bezug für „neu“, zuletzt gesehener Datenstand; sonst nichts), und markiert, was seit diesem Stand dazugekommen ist. Deshalb heißt es über der Liste „… neu seit deinem letzten Besuch (Stand 1. Mai 2026)“: Der Tag ist der des Datenstands, nicht der des Besuchs. Gespeichert wird erst, wenn die Rückrufe geladen sind; ein fehlgeschlagener Abruf zählt nicht als Besuch. Der Eintrag verlässt das Gerät nicht.
- **Schriften liegen im Repo** (`fonts/`, SIL Open Font License). Die App lädt nichts von fremden Servern außer den Produktbildern beim Aufklappen einer Zeile.

Die App zeigt einen ausklappbaren **Quellen-Status** (welche Quelle zuletzt lief, Trefferzahl, Fehler, Aufschlüsselung je Hersteller-Hub, „Stand …") für volle Transparenz. Dort steht auch, welche Marken direkt abgefragt werden, welche nur über Sammelquellen und Behörden kommen und zu welchen es bisher keine Meldung gibt.

Jeder Eintrag verlinkt auf die **Originalquelle** (`sourceUrl`) und – sofern die Marke erkannt wurde – zusätzlich auf die **Rückruf-/Sicherheitsseite des Herstellers** (`manufacturerUrl`).

## Architektur

Es gibt **kein** Live-Scraping im Browser. Ein **GitHub-Actions-Cron** (alle 6 h) holt die Quellen serverseitig, normalisiert und dedupliziert sie und committet das Ergebnis als statische `data/recalls.json`. Die PWA ist rein statisch und rendert nur diese Datei.

```
                 GitHub Actions (Cron, alle 6 h)
                            │
                            ▼
   ┌──────────┐ ┌─────────────────────────┐ ┌───────────────────┐ ┌────────────────┐
   │ US CPSC  │ │ Hersteller-Hubs (14)    │ │ Sammelquellen     │ │ EU Safety Gate │
   │ REST-API │ │ 6 direkt, 8 über Proxy  │ │ DAV (HTML)        │ │ via r.jina.ai  │
   │          │ │ (Liste siehe oben)      │ │ produktwarnung.eu │ │                │
   │          │ │                         │ │ (RSS)             │ │                │
   └────┬─────┘ └───────────┬─────────────┘ └─────────┬─────────┘ └───────┬────────┘
        └───────────────────┴──────┬──────────────────┴───────────────────┘
                           ▼
                 scripts/build.js
        (normalisieren · klassifizieren · dedupe · zuordnen · sortieren)
                           │
                           ▼
                 data/recalls.json   ← committed ins Repo
                           │
                           ▼
              statische PWA (GitHub Pages)
       Suche · Markenregister · Filter · Hersteller-Link
```

Fällt eine Quelle aus, läuft der Build mit den übrigen weiter. Ausfälle bleiben nicht still:

- **Bekannte Rückrufe bleiben stehen.** Liefert eine Quelle einen schon gezeigten Rückruf nicht mehr, wird er übernommen. Den Vermerk `fehltSeit` („nicht mehr in der Übersicht der Quelle“) bekommt er nur, wenn die Abrufstelle in diesem Lauf in Ordnung war, bei den Hersteller-Seiten zählt der einzelne Hersteller. Fällt die Quelle aus, bleibt der Rückruf ohne Vermerk stehen. Ausnahme CAMP: Gelesen wird dort ein News-Streifen, der nur die neuesten Beiträge zeigt (`rollend`). Was aus ihm herausfällt, bleibt stehen und bekommt nie einen Vermerk. Soll einer wirklich weg, muss man ihn von Hand aus `data/recalls.json` löschen.
- **Jede Abrufstelle wird bewertet** (`meta.checks`): Ausfall heißt Abruffehler, 0 gelesene Einträge, ein deutlicher Einbruch gegenüber dem letzten guten Lauf oder eine Sammelquelle, bei der die meisten Meldungen kein lesbares Datum mehr haben. Das steht auch im Quellen-Status der App.
- **Menge bestätigen.** Maßstab ist der höchste gute Wert. Führt eine Quelle gewollt weniger Einträge (Hersteller räumt auf), `node scripts/quittiere-quelle.js <Schlüssel>` ausführen und `data/recalls.json` committen.
- **Roter Lauf nach 48 Stunden.** Fällt eine Stelle länger aus, endet der Lauf mit Fehler (`scripts/pruefe-quellen.js`), nachdem die Daten gespeichert sind. GitHub schickt dann eine Mail.

Tests: `node --test`.

## Lokal entwickeln

Voraussetzung: **Node ≥ 20**, **keine Dependencies** (alles läuft mit der Node-Standardbibliothek).

```bash
# 1. Daten erzeugen (holt alle Quellen, schreibt data/recalls.json)
node scripts/build.js

# 2. Statischen Server starten
python3 -m http.server 8099

# 3. Im Browser öffnen
open http://localhost:8099
```

Für die Markierung „neu“ beim Ansehen `?seit=JJJJ-MM-TT` an die Adresse hängen (speichert nichts; ein Tag, den es nicht gibt, etwa der 31. Februar, wird übergangen). Der Service Worker ist an: Nach Änderungen an statischen Dateien die Cache-Version in `sw.js` hochzählen und lokal mit frischem Browserprofil prüfen. Icons neu erzeugen: `python3 scripts/make-icons.py` (braucht Pillow).

Der Build ist isoliert pro Quelle: schlägt z. B. der Hersteller-Scraper fehl, entstehen trotzdem Daten aus CPSC und Safety Gate.

## Datenquellen & Grenzen

Ehrlich bleibt ehrlich:

- **„Echtzeit" heißt Cron-Intervall.** Neue Rückrufe erscheinen erst nach dem nächsten Lauf (geplant alle 6 h; GitHub lässt Läufe aus, gemessen im Dezember 2026 lagen 11 bis 29 h dazwischen), nicht in dem Moment, in dem sie veröffentlicht werden.
- **CPSC ist stabil.** Offizielle, dokumentierte REST-API ohne Key; die zuverlässigste Quelle.
- **Hersteller-Scraper sind best-effort.** Sie extrahieren Detail-Links aus den Rückruf-Hubs und **können bei einem Seitenumbau brechen**. Tun sie das, meldet der Lauf einen Ausfall; die bekannten Rückrufe bleiben stehen.
- **Sammelquellen hängen hinterher.** DAV und produktwarnung.eu berichten oft erst Tage bis Wochen nach dem Hersteller, und ihre Titel nennen nicht immer das Modell. Beim DAV hilft die Adresse, sie fließt in die Suche ein und steht bei gekürzten Titeln auf der Karte. Steht das Modell nur im Artikeltext, findet die Suche es nicht.
- **Die Zuordnung ist vorsichtig.** Im Zweifel stehen lieber zwei Karten zum selben Rückruf in der Liste als eine zu wenig. Verglichen wird nur direkt mit der Karte, nie über eine dritte Meldung.
- **EU Safety Gate ist ein Workaround.** Die aktuelle Safety-Gate-API ist **POST-only hinter einer WAF**, die CI-Clients blockt. Wir lesen daher den gerenderten Such-Screen über den `r.jina.ai`-Proxy und filtern strikt auf unsere Marken/Kategorien – ausdrücklich best-effort und lückenhaft: Der Proxy liefert derzeit (Stand 12.12.2026) für jede Seitennummer dieselben 9 neuesten Meldungen. Was zwischen zwei Läufen aus dieser Liste rutscht, sieht der Radar nicht.
- **Keine Gewähr für Vollständigkeit oder Aktualität.** Im Zweifel immer die offizielle Hersteller- bzw. Behördenmeldung prüfen.

## Neue Marke / Quelle hinzufügen

**Neue Marke:** im `BRANDS`-Array in `scripts/lib/taxonomy.js` ergänzen (mit `name`, `home`, ggf. `recall` und `aliases`). Mehrdeutige Namen (z. B. „Camp", „Kong") mit `ambiguous: true` markieren – sie greifen dann nur in Kombination mit einem eindeutigen Domänenbegriff. Bei CPSC bei Bedarf zusätzlich in `BRAND_QUERIES` in `scripts/lib/fetch-cpsc.js` aufnehmen.

**Neue Hersteller-Rückrufseite:** Eintrag im `HUBS`-Array in `scripts/lib/fetch-manufacturers.js` (mit `url`, `hostMust`, `linkRe` und optional `dateFromUrl`). Stehen Titel, Datum und Link nicht im Linktext beisammen, bekommt die Seite einen eigenen Leser (`lese`, Vorbilder `leseGrivel` und `leseMsa`): Er nimmt Einträge nur über `sammler(hub)` an (Host, Adressmuster, jede Adresse einmal, Obergrenze) und gibt `{ records, found }` zurück; `found` zählt alle gelesenen Einträge der Seite, auch die weggefilterten, damit eine Seite ohne passenden Rückruf kein Ausfall ist. Zeigt die Seite nur die neuesten Beiträge, `rollend: true` setzen. In `BRANDS` zeigt `recall` auf die gelesene Seite.

**Komplett neue Quelle:** ein neues `scripts/lib/fetch-*.js` schreiben, das `{ records, checks }` zurückgibt (normalisierte Recall-Objekte und je Abrufstelle eine Bewertung, Vorbild `fetch-sammlungen.js`), und es im `SOURCES`-Array in `scripts/build.js` registrieren.

## Mitteilung bei neuen Rückrufen

Findet der Datenlauf neue Rückrufe, legt er nach dem Speichern **einen** Eintrag unter „Issues“ an und erwähnt den Inhaber. GitHub schickt ihm dann eine Mail an die Adresse seines GitHub-Kontos; im Repo steht keine Adresse. Der Eintrag ist öffentlich und enthält nur, was auch in der App steht.

- **Neu** heißt: Keine Meldung der Karte war im letzten Stand. Meldet nur eine weitere Quelle einen bekannten Rückruf, kommt nichts; meldet sich derselbe Hersteller erneut, schon.
- **WhatsApp:** Zu jedem Rückruf steht ein Text zum Kopieren dabei. Ohne geprüften Nutzungsstopp enthält er „[ERGÄNZEN: …]“: vor dem Posten die Meldung lesen und Modelle und Maßnahme eintragen. Ein Produktbild erscheint nur, wenn die Quelle eines liefert, bisher nur die CPSC.
- **Probe:** Unter „Actions“ den Lauf „Rückrufdaten aktualisieren“ von Hand starten und „Probe-Mitteilung“ ankreuzen. Lokal zeigt `node scripts/melde-neue.js <alter Stand.json> --trocken` den Text an.
- **Abschalten:** den Schritt „Neue Rückrufe mitteilen“ im Workflow entfernen.

## Kurztitel pflegen

Die Liste `data/kurztitel.json` wird von Hand gepflegt, der Datenlauf überschreibt sie nicht. Je Meldung ein Eintrag:

```json
{ "id": "CPSC:10677", "original": "Originaltitel, Zeichen für Zeichen wie in data/recalls.json", "kurz": "Produkt: Mangel" }
```

1. **Finden:** Das Log des Datenlaufs nennt unter „Akut ohne Kurztitel“ die akuten Karten ohne Eintrag und unter „Kurztitel neu prüfen“ die Einträge, deren Originaltitel oder Datei sich geändert hat. In beiden Fällen zeigt die App den Originaltitel. Kurztitel gelten für jede Stufe; fehlende meldet das Log nur bei akuten Karten.
2. **Prüfen:** Produkt und Mangel an der Originalmeldung prüfen, nicht am Titel. Ist der Mangel dort unklar, keinen Eintrag anlegen.
3. **Eintragen:** höchstens 110 Zeichen, genau ein Doppelpunkt, je Meldung ein Eintrag. Vor dem Push `node scripts/pruefe-kurztitel.js` ausführen. Fehlerhafte Einträge lässt der Datenlauf aus und wird am Ende rot, die Rückrufe aktualisiert er trotzdem.
4. **Pushen:** Ein Push auf `main`, der die Liste ändert, startet den Datenlauf. Danach stehen die Kurztitel in der App.

## Gefahrenstufen pflegen

Hersteller, DAV und produktwarnung.eu liefern dem Datenlauf nur den Titel. Verlangt der Text einen Nutzungsstopp, steht das in `data/gefahrenstufen.json`, von Hand gepflegt und mit Zitat belegt:

```json
{ "id": "…", "original": "Originaltitel wie in data/recalls.json", "stopp": "ja", "beleg": "wörtliches Zitat", "lebensgefahr": true, "belegGefahr": "wörtliches Zitat" }
```

- **Regel:** Rot („Akute Gefahr“) wird eine Meldung bei sofortigem Nutzungsstopp (`ja` oder `bis-pruefung`) **und** genannter Lebensgefahr oder schwerer Verletzung. Ein Stopp ohne genannte Lebensgefahr ändert die Stufe nicht, aufgeklappt steht dann der Satz „Nutzungsstopp“.
- **`stopp`:** `ja` (sofort nicht mehr benutzen), `bis-pruefung` (sofort nicht mehr, bis eine Prüfung bestanden ist), `erst-pruefen` (vor der nächsten Benutzung prüfen), `nein`, `unklar`.
- **Zwei Quellen, ein Rückruf:** Nennt nur eine die Lebensgefahr, gilt sie auch für die andere; `gefahrAus` nennt die Meldung. Widersprechen sich die Quellen beim Stopp, gilt der europäische Text des Herstellers vor Sammelquellen und CPSC (`notiz`).
- **Neue Meldungen** stehen im Log des Datenlaufs unter „Gefahrenstufe nur aus dem Titel“, geänderte unter „Gefahrenstufe neu prüfen“. Vor dem Push `node scripts/pruefe-stufen.js` ausführen.

## Datenschema

Ein Recall-Objekt in `data/recalls.json`:

| Feld | Typ | Bedeutung |
|------|-----|-----------|
| `id` | string | Eindeutige ID, z. B. `CPSC:10774` |
| `source` / `sourceLabel` | string | Quell-Key bzw. Anzeigename |
| `date` | string\|null | `YYYY-MM-DD` |
| `manufacturer` | string | Rohname aus der Quelle |
| `title` | string | Titel des Rückrufs |
| `kurztitel` | string | Geprüfter deutscher Titel „Produkt: Mangel“ aus `data/kurztitel.json`, fehlt sonst; die App zeigt ihn statt `title` |
| `nutzungsstopp` | string | `ja` oder `bis-pruefung` laut `data/gefahrenstufen.json`, bei CPSC aus der Meldung; fehlt sonst |
| `stufeQuelle` | string | Stufe laut Titel, wenn die Liste sie auf `high` angehoben hat, fehlt sonst |
| `summary` | string | Gekürzte Beschreibung |
| `hazard` | string\|null | Art der Gefahr |
| `severity` | string | `high` · `medium` · `info` (Ampel) |
| `category` | string | `PSAgA` · `Bergsport` · `Arbeitssicherheit` · `Sonstiges` |
| `products` | string[] | Betroffene Produkte |
| `countries` | string[] | Ländercodes/-namen |
| `sourceUrl` | string\|null | Link zur Originalmeldung |
| `manufacturerName` | string\|null | Erkannte Marke |
| `manufacturerUrl` | string\|null | Rückruf-/Sicherheitsseite des Herstellers |
| `manufacturerHome` | string\|null | Hersteller-Startseite (Fallback) |
| `brandKey` | string\|null | interner Marken-Key |
| `images` | string[] | Bild-URLs |
| `sources` | object[] | Alle Quellen nach Dedup (`{ source, sourceLabel, url }`) |
| `reference` | string | (nur Safety Gate) Meldungsreferenz |
| `nurJahr` / `nurMonat` | boolean | Nur Jahr bzw. Monat bekannt, `date` ist dann ein Platzhalter (1. Januar / Monatserster) |
| `zuId` | string | Gehört zum selben Rückruf wie die Meldung mit dieser `id`; die App zeigt sie dort unter „Auch gemeldet bei“ oder „Frühere Meldungen des Herstellers“ |
| `weitereMarken` | object[] | Außer `brandKey` genannte Marken (`{ key, name }`), für Herstellerfilter und Abdeckung |
| `suchworte` | string | (nur DAV) Wörter der Adresse, für Suche, Zuordnung und gekürzte Titel |
| `fehltSeit` | string | Die Quelle führt die Meldung seit diesem Lauf nicht mehr (nur gesetzt, wenn die Quelle in dem Lauf in Ordnung war) |

Daneben liegt ein `meta`-Block mit `generatedAt`, `total` (Karten), `meldungen` (alle Datensätze, auch zugeordnete), `rawTotal`, `abdeckung` (Marken: `direkt`, `sammel`, `ohne`), `checks`, Quellen-Statistik (`sources`) sowie den Tallies `bySource`, `byCategory`, `bySeverity` und dem `disclaimer`. `byCategory` zählt die Karten je Filter, die Summe kann über `total` liegen.

## Deploy

Push auf `main` → GitHub Pages veröffentlicht die statischen Dateien. Der Cron-Workflow aktualisiert `data/recalls.json` automatisch (alle 6 h) und committet sie – die Live-Seite zieht damit ohne weiteres Zutun nach.

## Disclaimer

Rückruf-Radar ist eine **Zusammenstellung öffentlicher Quellen** (US CPSC, Hersteller-Rückrufseiten, DAV, produktwarnung.eu, EU Safety Gate). Es besteht **keine Gewähr für Vollständigkeit, Richtigkeit oder Aktualität**. Die Anzeige ersetzt keine offizielle Rückrufmeldung. Maßgeblich ist immer die Original-Meldung des jeweiligen Herstellers bzw. der zuständigen Behörde – im Zweifel dort prüfen.
