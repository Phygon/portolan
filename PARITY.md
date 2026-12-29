# React-Paritätsmatrix

Stand 2026-12-29. Referenz für die Feature-Parität ist `master` beziehungsweise
`refactor` (`10d69ea`). Die Seekarten-Routenpfeile aus `new-gui` (`785fd79`) sind
eine zusätzliche Erweiterung; der Render-Slice ist umgesetzt.

Bereits entfernt (2026-12-29): `src/main.ts` sowie die nur vom Legacy-Einstieg
genutzten Module `src/ui/changelog-dialog.ts`, `src/ui/island-editor.ts`,
`src/ui/overlay.ts` und `src/ui/png-export.ts`. Gemeinsame Module wie
`src/ui/calculator.ts`, `src/ui/dom.ts` und `src/styles.css` bleiben erhalten.
`e2e/app.spec.ts` wurde nach der Referenz-Abnahme entfernt. Die Prompt-/Taschenrechner-Szenarien sind
zusätzlich in `e2e/calculator.spec.ts` portiert; die PNG-Bereiche _Ansicht_,
_gewählte Insel_ und _markierte Regionen_ zusätzlich in `e2e/export.spec.ts`.
Die Schifffahrts-Hover-Szenarien sind zusätzlich in `e2e/shipping.spec.ts` portiert.
Der Browse-Pan ist zusätzlich in `e2e/pan.spec.ts` portiert.
Die Versionshistorie ist zusätzlich in `e2e/changelog.spec.ts` portiert.
Die Drop-Hinweis-Details sind in `e2e/react-shell.spec.ts` ergänzt. Der
Kartenstil ist in `e2e/map-style.spec.ts`, die Binär-/Viewport-Session in
`e2e/session.spec.ts` portiert. Auswahlvariablen, der Full-Plane-Export mit
fester Zoomstufe und die Layout-Stabilität des Auswahl-Panels sind zusätzlich
in `e2e/calculator.spec.ts`, `e2e/export.spec.ts` und `e2e/selection.spec.ts`
abgesichert. Die Zonen-/Pin-Details (Cursor, sofortiges Aus-/Einblenden,
ENTF auf einer frischen Zone und Reload nach Auswahl→Zone) sowie die
Smoke-, Dialog-, Export- und Bibliotheks-Assertions sind zusätzlich in
`e2e/zones-pins.spec.ts`, `e2e/react-shell.spec.ts`, `e2e/export.spec.ts` und
`e2e/map-library.spec.ts` abgesichert.
Die Referenz-Parität (`10d69ea`) ist am 2026-12-29 abgenommen; offene Punkte
für weitere `new-gui`-Funktionen bleiben separat.

| Workflow                                          | React-Stand | Nächster Schritt                                             |
| ------------------------------------------------- | ----------- | ------------------------------------------------------------ |
| CR öffnen, Drop, Karte schließen                  | umgesetzt   | Drop-Hinweis portiert; Regressionstests beibehalten          |
| CR- und PNG-Export im Datei-Menü                  | umgesetzt   | Full-Plane-Export portiert; übrige Export-Optionen prüfen    |
| Letzter Bericht und Viewport-Session              | umgesetzt   | Session-Restore portiert; weitere Workflows ausbauen         |
| Insel-Umbenennung                                 | umgesetzt   | Weitere Panels portieren                                     |
| Canvas, Pan/Zoom, Ebene                           | umgesetzt   | Browse-Pan portiert; weitere Panels portieren                |
| Auswahl-Werkzeuge                                 | umgesetzt   | Layout-Assertions portiert; Regressionstests beibehalten     |
| Bibliothek: Liste, Umschalten, Schließen, Löschen | umgesetzt   | Regressionstests und weitere Panels gegen Legacy prüfen      |
| Regionsdetails und Terrain-Legende                | umgesetzt   | Fold-Zustände und Legacy-Zählregeln per E2E prüfen           |
| Minimap und Sichtfenster                          | umgesetzt   | Popout und Rückgabe per E2E prüfen                           |
| Versionshistorie / Changelog                      | umgesetzt   | React-Dialog portiert; Regressionstest beibehalten           |
| Kartenstil / Seekarte                             | umgesetzt   | Persistenz portiert; Regressionstest beibehalten             |
| Zonen, Pins                                       | umgesetzt   | Interaktionen portiert; PNG-Overlays und übrige Tests prüfen |
| Schifffahrts-Overlays (Hover-Text)                | umgesetzt   | Regressionstest beibehalten                                  |
| Ansicht-Popover                                   | umgesetzt   | Regressionstests beibehalten                                 |
| Rechtsklick-Kopiermenü                            | umgesetzt   | Regressionstests beibehalten                                 |
| Taschenrechner, Routing, Suche                    | umgesetzt   | Auswahlvariablen portiert; übrige Legacy-Tests portieren     |
| Seekarten-Routenpfeile                            | umgesetzt   | Routing und UI für `mixed`-/`coast`-Modi portieren           |

Abgenommen (2026-12-29): Alle 33 Szenarien der Referenz-`e2e/app.spec.ts`
(`10d69ea`) haben äquivalente React-E2E-Tests; die React-Suite umfasst 62 Tests.
Bewusste UI-Unterschiede wie Base-UI-Menüs, kompakte Bibliothekszeilen und der
React-Statustext werden über die React-Oberfläche geprüft. `src/cr/`, `src/route/`
und `src/render/hex.ts` bleiben pure. Die Legacy-Datei wurde nach dieser Abnahme
entfernt; weitere `new-gui`-Erweiterungen sind nicht Teil dieser Referenzabnahme.
