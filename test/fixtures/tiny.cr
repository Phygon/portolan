VERSION 69
"UTF-8";charset
"Testspiel";Spiel
42;Runde
"Hex";Koordinaten

; A comment line must be ignored.

REGION 0 0
1;id
"Testheim";Name
"Ebene";Terrain
"Insel Test";Insel
6000;Bauern
250;Silber

REGION -1 0
"Festland";Name
"Ebene";Terrain

REGION 1 0
"Ozean";Terrain

REGION 1 -1
"Wüste";Terrain

REGION -1 2
"Untergrund";Name
"Dungeon";Terrain

REGION 2 2 7
"Tiefenweg";Name
"Gang";Terrain
5;Bauern

REGION 0 -2 1
"Eisberg";Terrain

UNIT 100
1;id
"Soldat";Name
2;Anzahl

REGION 3 7 ; trailing comment on a header line
"Ozean";Terrain
