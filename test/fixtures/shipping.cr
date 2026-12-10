VERSION 69
"UTF-8";charset
"Schiffsspiel";Spiel
1474;Runde
"Hex";Koordinaten

; Synthetische Küstenkarte für die Schifffahrts-Overlays (e2e):
; Landstreifen bei y=0..2, Ozean ost- und südwärts. 0:0/1:0/2:0 sind
; küstennahe Ebene/Wald/Hafen (Anlandungs-Ring), 1:1 liegt innen,
; 2:1 hat einen Hafen im Bau und einen wirksamen Leuchtturm,
; 0:1 einen unwirksamen (Größe 4). Die Ozeane tragen Schiffe.

REGION 0 0
"Küstenflur";Name
"Ebene";Terrain

REGION 1 0
"Küstenwald";Name
"Wald";Terrain

REGION 2 0
"Fjordhafen";Name
"Berge";Terrain
BURG 651228
"Fjordhafen";Name
"Hafen";Typ
25;Groesse

REGION 0 1
"Wachturm";Name
"Ebene";Terrain
BURG 362457
"Wachturm";Name
"Leuchtturm";Typ
4;Groesse

REGION 1 1
"Binnenflur";Name
"Ebene";Terrain

REGION 2 1
"Bauhafen";Name
"Berge";Terrain
BURG 1013772
"Bauhafen";Name
"Hafen";Typ
12;Groesse
BURG 1013773
"Baupturm";Name
"Leuchtturm";Typ
100;Groesse

REGION 0 2
"Hochfläche";Name
"Ebene";Terrain

REGION 1 2
"Hochfläche Nord";Name
"Ebene";Terrain

REGION 3 0
"Karavellestrom";Name
"Ozean";Terrain
SCHIFF 1458
"Eld'Aear";Name
"Karavelle";Typ
77;Anzahl
250;Groesse

REGION 4 0
"Ruderbuchten";Name
"Ozean";Terrain
SCHIFF 1459
"Ruder";Name
"Boot";Typ
1;Anzahl
5;Groesse

REGION 3 1
"Triemenbank";Name
"Ozean";Terrain
SCHIFF 1460
"Späher";Name
"Trireme";Typ
12;Anzahl
200;Groesse
SCHIFF 1461
"Handelsmann";Name
"Galeone";Typ
3;Anzahl
1000;Groesse

REGION 3 2
"Wirbelrand";Name
"Ozean";Terrain
DURCHSCHIFFUNG
"Seelenfrieden (o8g2)"

REGION 0 -1
"Südwestung";Name
"Ozean";Terrain

REGION 1 -1
"Südmitte";Name
"Ozean";Terrain

REGION 2 -1
"Südostung";Name
"Ozean";Terrain