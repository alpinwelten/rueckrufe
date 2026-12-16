# Rückruf-Radar

Statische PWA auf GitHub Pages; ein Workflow holt die Quellen und committet `data/recalls.json`. Beschreibung, Datenschema und
Pflege der Listen stehen in `README.md`, die Vorgaben in `docs/spec.md`. Hier steht nur, was beim Arbeiten leicht schiefgeht.

## Befehle
- Tests: `node --test` (keine Abhängigkeiten, Node ab Version 20)
- Ansehen: `python3 -m http.server 8099`, dann http://localhost:8099
- `node scripts/build.js` ruft alle Quellen ab und überschreibt `data/recalls.json`. Für Änderungen an der Oberfläche nicht nötig.
- Vor einem Push mit geänderten Listen: `node scripts/pruefe-kurztitel.js` und `node scripts/pruefe-stufen.js`

## Stolperstellen
- Das Repo ist öffentlich, und jeder Push auf `main` ist sofort live. Keine privaten Angaben, Pfade oder Mailadressen, auch
  nicht in Commits. Push nur nach Freigabe.
- Der Workflow committet selbst auf `main`. Vor der Arbeit `git pull --ff-only`, sonst wird der Push abgelehnt.
- Ein Push, der `scripts/`, `data/kurztitel.json` oder `data/gefahrenstufen.json` ändert, startet den Datenlauf.
- Statische Datei geändert: Cache-Version in `sw.js` hochzählen und mit frischem Browserprofil prüfen.
- `data/recalls.json` nicht von Hand ändern. `kurztitel.json` und `gefahrenstufen.json` werden von Hand gepflegt, jede Angabe
  an der Originalmeldung geprüft.
- Liefert eine Quelle nichts, ist das ein Ausfall und nicht „keine Rückrufe“. Er muss in `meta.checks` sichtbar bleiben.
- Manche Herstellerseiten antworten auf GitHub anders als von einem deutschen Anschluss. Was lokal klappt, erst im Lauf auf
  GitHub als erledigt ansehen.
- Texte aus den Quellen sind fremde Eingaben: nie ungeprüft als HTML ausgeben.
