# Changelog

Was sich in Portolan geändert hat — neueste zuerst. Einträge tragen das
Datum, keine Versionsnummer; welcher Build läuft, steht im Fuß des
„Versionshistorie“-Dialogs.

Format für Einträge: `## JJJJ-MM-TT` beginnt einen Abschnitt, `- ` einen
Punkt, eingerücktes `- ` einen Unterpunkt des vorangehenden Punkts (der
wird dann die Gruppen-Beschriftung). Innerhalb eines Punkts sind **fett**,
`Code` und [Text](Link) möglich — mehr nicht (siehe `src/changelog.ts`).

## 2027-01-02

- **Gemeinsame Gebiete:** Inseln lassen sich zwei oder drei Allianzen zusammen zuordnen
  - Anlegen im Gebiete-Werkzeug über „Gemeinsames Gebiet“
  - Karte, Legende und PNG zeigen die Farben der Partner als Schrägstreifen
- **Terrain-Legende:**
  - Gruppiert nach **Land** und **Kein Land**, je mit der Summe der Regionen
  - Zählt, woran du arbeitest: das gewählte Gebiet oder die gewählte Zone im offenen Werkzeug, die angeklickte Insel oder die Auswahl
  - Sonst zählt sie nur noch die aktive Ebene statt des ganzen Berichts
- **Gelände:**
  - Eisberg, Packeis, Wand, Dichter Nebel und Unbekannt gehören zu keiner Insel mehr
  - Durch Dichten Nebel führt keine Route mehr
  - Wand und Dichter Nebel gehören wie Feuerwände zu keinem Gebiet

## 2027-01-01

- **Neues Theme:** In der Seekarte erscheint auch die Oberfläche in Holz- und Messingtönen mit Alegreya; die anderen Kartenstile behalten das Schieferblau
- Inselnamen aus dem Bericht lassen sich entfernen: Namensfeld leeren und speichern, beim `.cr`-Export fehlen sie dann auch
- **Gebiete:**
  - Feuerwände gehören nie zu einem Gebiet
  - Bei vielen Gebieten wird die Liste höher, wenn das Fenster Platz hat
- Die Wegvorschau mit Shift stört nicht mehr, während ein anderes Werkzeug aktiv ist

## 2026-12-31

- **Neue Oberfläche:**
  - Werkzeuge stehen links neben der Karte, die geladene Karte und die Ebene rechts in der Kopfzeile
  - Zoombefehle als Knopfgruppe: vorige Ansicht, Ebene oder Markiertes einpassen, Zoomstufe
  - Zonen, Pins und Gebiete am Werkzeugknopf ausblenden (Rechtsklick, langes Drücken oder Shift+Taste)
  - Tastenkürzel für Werkzeuge und Zoom, genannt in den Tooltips
  - Das Ansichtsmenü ist neu geordnet, der PNG-Dialog verwendet dieselben Namen
  - Kontextmenüs lassen sich mit den Pfeiltasten bedienen
- **Routen-Werkzeug:**
  - Ziele nacheinander anklicken, Wegart wählen (auch „An der Küste“), einzeln zurücknehmen oder löschen
  - Schiffe legen nur von ihrer Küste aus ab (im Panel wählbar) und landen nur in Ebene, Wald oder an einem Hafen; Boote überall
  - Rechtsklick auf den Knopf blendet die Route aus
- **Insel-Werkzeug:** Inseln benennen, Grenzen durch Malen verschieben, ganze Landmassen zusammenfassen und geteilte in einer Liste finden
- **Inseln:**
  - Liegen mehrere Inselnamen auf einer Landmasse, hat jeder seinen eigenen Teil
  - Jedes Feld gehört zum nächstgelegenen Namen; Markieren, Umbenennen und Gebiete gelten je Teil
  - Bringt ein neuer Report einen anderen Namen, gilt dieser statt der eigenen Umbenennung
  - Der eigene Name lässt sich unter „Inselname“ wieder übernehmen
- **Gebiete:**
  - Markierte Felder lassen sich einem Gebiet zuordnen, etwa wenn sich eine Allianz eine Insel teilt
  - Doppelklick auf das Farbfeld springt zum Gebiet
  - Die Reihenfolge in Liste und Legende lässt sich durch Ziehen am Farbfeld ändern
  - Große Flächen mit Shift+Ziehen als Lasso umranden
  - Malen auf großen Karten ist flüssig und verliert keine Felder mehr
- **Monster auf der Karte:** Drachen, Seeschlangen und Untote haben ein eigenes Zeichen
  - Die Statuszeile und das Regions-Panel nennen Art und Anzahl
  - Abschaltbar unter „Ansicht“ → „Monster“
- **Bewegung auf der Karte:** Schiffe auf dem Ozean, Seeschlangen und Drachen schaukeln; in der Seekarte drehen sich Mahlströme und rauchen aktive Vulkane
- **Schiffszeichen:** zeigt den größten Schiffstyp der Region, nicht mehr den größten Konvoi
- **Schriften:** Roboto und, in der Seekarte, Alegreya sind eingebaut und sehen überall gleich aus, auch im PNG-Export
- **PNG-Export:** Der Koordinatenrand schneidet die äußeren Regionen nicht mehr an

## 2026-12-30

- **Gebiete:** neues Werkzeug (Fahne), um Inseln zu benannten, farbigen Gebieten zusammenzufassen
  - Das Meer ringsum wird mitgefärbt, Darstellung als Saum oder Fläche
  - Legende auf der Karte und im PNG (dort abwählbar)
- **Inselnamen:** bleiben beim Report der nächsten Runde erhalten
- **Teilen:** Inselnamen und Gebiete lassen sich über „Datei“ sichern und einlesen, auch bei Verbündeten
- **Farben:** zwölf statt sieben für Gebiete, Zonen und Pins, dazu eine frei wählbare
- **Seekarte:** ist jetzt die Voreinstellung
  - Die Kompassrose zeigt die sechs Hex-Richtungen; unter „Ansicht“ gibt es weiter N, O, S, W
  - Das Windnetz reicht auch bei großen Karten über alle Regionen
  - Feuerwände sind eine durchgehende Flammenwand
- **Bedienung:**
  - Rechts-Drag verschiebt die Karte, ohne das offene Werkzeug zu schließen
  - Shift + Mausrad zoomt feiner, Strg + Mausrad springt auf feste Stufen wie 100 %

## 2026-12-29

- **Oberfläche:** Neue Karten-, Menü- und Sidebar-Oberfläche mit Export, Suche/Routing, Zonen/Pins, Minimap, Insel-Editor und Kartenbibliothek; Menüs und Panels sind kompakter und besser bedienbar

## 2026-12-27

- **Kartenstil:** unter „Ansicht“ und im PNG-Export wählbar
  - **Seekarte:** Portolan-Optik mit Windnetz, Kompassrose und Tusche; gleiche Gelände verbinden sich
  - **Klassisch:** die bisherigen Regionsgrafiken
  - **Schlicht:** eine Farbe je Geländeart
- **Lesbarere Karte:** Regions- und Inselnamen sowie Koordinaten sind klarer; Anlandbarkeit liegt vor der Küste, in der Seekarte als Sandstrand
- **Ansicht und Export:** Koordinatenrand zuschaltbar; der PNG-Export bietet optional ein Titelschild mit Runde und Maßstab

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
