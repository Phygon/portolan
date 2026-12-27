# Changelog

Was sich in Portolan geändert hat — neueste zuerst. Einträge tragen das
Datum, keine Versionsnummer; welcher Build läuft, steht im Fuß des
„Versionshistorie“-Dialogs.

Format für Einträge: `## JJJJ-MM-TT` beginnt einen Abschnitt, `- ` einen
Punkt, eingerücktes `- ` einen Unterpunkt des vorangehenden Punkts (der
wird dann die Gruppen-Beschriftung). Innerhalb eines Punkts sind **fett**,
`Code` und [Text](Link) möglich — mehr nicht (siehe `src/changelog.ts`).

## 2026-12-27

- **Inselnamen:** herangezoomt stehen sie als kleines Banner neben der Insel statt quer über den Regionen
- **Koordinatenrand:** unter „Ansicht“ zuschaltbar und für den PNG-Export wählbar
- **Kartusche:** der PNG-Export setzt auf Wunsch ein Titelschild mit Runde und Maßstab in eine freie Ecke
- **Anlandbarkeit:** die gestrichelte Linie liegt jetzt im Wasser vor der Küste statt auf dem Landfeld; in der „Seekarte“ ist es ein Sandstrand
- **Kartenstil:** unter „Ansicht“ wählbar, auch für den PNG-Export
  - **Schlicht** zeigt eine Farbe je Geländeart
  - **Klassisch** zeigt die bisherigen Regionsgrafiken
  - **Seekarte** ist neu: gezeichnet wie eine alte Portolankarte, mit Windnetz und Kompassrose
  - in der **Seekarte** laufen Gebirge, Wälder und andere gleiche Nachbarfelder ineinander; Häfen, Leuchttürme und Schiffe sind mit Tusche gezeichnet
- **Beschriftung:**
  - Regionsnamen haben einen hellen Rand, brechen auf zwei Zeilen um und laufen nicht mehr in die Nachbarfelder; zu lange werden mit „…“ gekürzt
  - Koordinaten sind kleiner und blasser; auf dem Ozean erscheinen sie nur unter dem Mauszeiger und am gewählten Feld
  - der PNG-Export zeigt dieselbe Schrift, dort mit allen Ozean-Koordinaten

## 2026-12-23

- **Taschenrechner:**
  - Leerzeichen trennen Zahlen und Wörter: „1 2“ ist keine 12, sondern eine Fehlermeldung
  - Eingaben nur aus Richtungen wie „o o“ weisen auf `ROUTE` oder `NACH` hin; „e“ allein bleibt die Eulersche Zahl
- **Auswahl:** „Alle“ braucht auf großen Karten 1,5 s statt 182 s; das aktive Werkzeug ist wieder farbig
- **Kartenangaben:** die Seitenleiste nennt Datei, Regionen, Runde und Störungen

## 2026-12-21

- **Kartenangaben:** stehen jetzt dauerhaft in der Seitenleiste, nicht nur kurz in der Statuszeile
- **Kartenmenü:** Löschen ist deutlich vom Schließen getrennt

## 2026-12-20

- **Auswahl-Werkzeug:** Regionen per Klick und Ziehen markieren; Alle, Alle Inseln, Keine, Invertieren, Erweitern und Inseln im Panel
- **Auswahl:** lässt sich als PNG exportieren oder in eine freie Zone umwandeln (höchstens 777 Hexfelder)

## 2026-12-19

- **Datei ziehen:** der Hinweis erscheint auch über einer offenen Karte und sagt, dass sie ersetzt wird
- **Ansicht-Panel:** ist scrollbar, wenn das Fenster zu niedrig für die volle Höhe ist

## 2026-12-15

- **Benutzer-Zonen:**
  - Größe per Griff am rechten Rand ändern
  - neue Zonen auch über bestehenden zeichnen; verschoben wird am Mittel-Hex
  - ENTF im leeren Beschriftungsfeld löscht die frische Zone bzw. den Pin

## 2026-12-14

- **Versionshistorie:** dieses Changelog, über die Scroll-Schaltfläche in der Symbolleiste erreichbar
- **Benutzer-Zonen:** lassen sich jetzt beschriften — Feld im Zonen-Panel, Klick in der Zonenliste springt zur Zone
- **Benutzer-Zonen und Pins:** global aus- und einblendbar im Ansicht-Menü — ausgeblendet heißt: nicht gezeichnet und nicht anklickbar
- **Taschenrechner:**
  - Neue Variablen: `REGION.*` und `REGION[<x>,<y>].*` mit Werten aus dem CR
  - Attributnamen unempfindlich gegen Groß-/Kleinschreibung, Umlaute
  - Vervollständigung: `REGION.` zeigt die Attribute der Auswahl mit ihren Werten

## 2026-12-11

- **Benutzer-Zonen:** runde Zonen als Overlays malen, verschieben und löschen; Farbstreifen und Zonenliste im Werkzeug-Panel
- **Benutzer-Pins:** beschriftbare Punkte setzen, verschieben und löschen; pro Karte gemerkt
- **Antwort-Stapel:** mehrere Formeln über der Leiste (max. 3), Klick setzt eine zurück — die älteste fällt ab
- Rechtsklick auf Karte oder Panel beendet das Zonen- und Pin-Werkzeug wie Esc
- Cursor: Zonen und Pins zeigen über sich eine Greif-Hand, beim Ziehen eine geschlossene; der Zeiger über dem Antwort-Faden ist ein Pointer

## 2026-12-10

- **Schifffahrts-Overlays:** Häfen, Leuchttürme, Schiffe, Anlandbarkeit und Leuchtturm-Schutzzone; der Hover-Text nennt Details
- **Schiffe:** historische Rumpf-Silhouetten (game-icons, CC BY 3.0)
- Leuchtturm-Schutzzone nur noch um Landregionen und bei jeder Zoomstufe gezeichnet

## 2026-12-09

- **Karten-Bibliothek:**
  - mehrere Karten merken, umschalten und schließen
  - gespeichert als Binärformat — Neuladen ohne Text-Parse
- **Minimap:** Übersichtskarte in der Seitenleiste, als eigenes Fenster ausklappbar (Picture-in-Picture)
- **Rechtsklick-Menü:** Koordinaten, Name, Terrain und Insel in die Zwischenablage kopieren
- Wegberechnung rechnet im Web Worker — die Oberfläche bleibt dabei reagierbar
- Suchtreffer und Statuszeile: kein Type-Präfix, Insel grün, Wegdistanz rot

## 2026-12-06

- **Auto-Navigation:** Land-/Seeweg-Routing mit Live-Vorschau nach Eressea-Regeln; Shift+Klick hängt den Weg an, Shift+Hover zeigt die Distanz
- **Eingabeleiste erweitert:**
  - `$`-Cheatheet: alle Funktionen und Variablen als durchsuchbare Liste — Enter fügt sie ein
  - Enter-Taste löscht Eingabe und legt Formel und Ergebnis ab
  - Zeilen-Historie: ↑/↓ holt abgelegte Eingaben zurück, wie in einer Shell
  - Antwort-Faden über der Leiste: Klick setzt die letzte Formel wieder ein
- **/-Suche:** ein führender `/` in der Prompt-Zeile sucht Namen mit Live-Vorschau
- **Oberfläche:** einklappbare Seitenleiste, Ansicht-Menü, eigenes Ebenen-Dropdown
- Terrain-Panel: Auswahl-Toggle und Insel-Statistik
- Küstengewässer und Tiefsee neu gezeichnet; Export-Schalter „Tiefsee abdunkeln“

## 2026-12-05

- **Export:**
  - CR: Regionsnamen als `Insel`-Tags zurück in den Bericht schreiben
  - PNG: Dialog für Bereich, Zoomstufe und Bildoptionen — und gestreamter Streifen-Export für große Karten
- **Offline:** die App läuft als PWA offline (App-Shell wird im Service Worker vorgehalten)
- **Animierte Overlays:** Mahlstrom-Wirbel und aktiver Vulkan als Flipbook
- **Neue Eingabeleiste** am unteren Kartenrand:
  - Taschenrechner: Formeln rechnen (Klammern, `sqrt`, `^`), Ergebnis im Chip
  - Route: `NACH O NO …` eingeben — der Weg erscheint als Pfeile auf der Karte; Fehleingaben werden gemeldet
- **Namenssuche:** Strg+F springt zur Region, auch bei Tippfehlern
- x:y-Koordinaten unter dem Regionsnamen

## 2026-12-04

- **Erste Version:** Browser-only Eressea-Kartenviewer — Computerreport rein, Hexkarte raus, deutschsprachige Oberfläche
- Die geöffnete Karte wird gemerkt und kann bei Bedarf vergessen werden
