# Frontend kódlefedettség

Az 54 változatlan Node-egységteszt az előző fázis mért számlálóival szerepel. A Chromium és a Next.js külön rögzített V8-adatai a production tesztbuild forrástérképeire vetülnek. A Chromium–Next.js oszlop ugyanazon fájl és forrássor helyeit egyesíti. A két V8-mérés és az Istanbul-egységmérés nevezője eltér.

A V8-os oszlopok a futtatott és a forrástérképre leképezhető sorok számát mutatják. A teljes fa 92 TS/TSX fájljából 89 került a kombinált V8-nevezőbe. A többi fájl látható a nyers fájllistában és a táblázat nyilvántartott fájlszámában. Az egységszintű áglefedettség 6,86%. A V8-forrástérkép alapján külön, azonos jelentésű áglefedettség nem állapítható meg.

| Modul | TS/TSX fájl | Egység sor | Egység utasítás | Egység függvény | Egység ág | Chromium sor | Next.js sor | Együttes V8 sor |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| admin | 15 | 17/1124 | 19/1265 | 7/351 | 39/1088 | 1117/3021 | 0/3021 | 1117/3021 |
| app | 2 | 0/5 | 0/5 | 0/2 | — | 0/15 | 0/15 | 0/15 |
| builder | 13 | 179/1699 | 220/2116 | 51/514 | 230/2208 | 1690/2970 | 57/590 | 1690/2970 |
| checkout | 4 | 54/322 | 64/409 | 19/82 | 93/395 | 485/625 | 27/625 | 485/625 |
| components | 16 | 1/520 | 1/651 | 1/185 | 1/606 | 429/1092 | 112/1058 | 450/1092 |
| customer | 4 | 0/115 | 0/134 | 0/35 | 0/121 | 168/322 | 1/225 | 169/330 |
| forgot-password | 1 | 0/32 | 0/34 | 0/7 | 0/34 | 3/67 | 0/67 | 3/67 |
| lib | 8 | 53/83 | 65/103 | 15/23 | 59/108 | 116/134 | 12/134 | 116/134 |
| login | 1 | 0/46 | 0/48 | 0/9 | 0/34 | 104/116 | 0/116 | 104/116 |
| oauth | 3 | 0/142 | 0/166 | 0/32 | 0/155 | 88/213 | 8/127 | 88/213 |
| Összes | 92 | 304/5437 | 369/6494 | 93/1650 | 422/6147 | 5587/12464 | 301/6617 | 5613/12476 |
| settings | 1 | 0/113 | 0/131 | 0/46 | 0/92 | 298/427 | 0/427 | 298/427 |
| shop | 4 | 0/253 | 0/304 | 0/85 | 0/323 | 409/584 | 0/25 | 409/584 |
| stores | 5 | 0/154 | 0/168 | 0/34 | 0/224 | 161/529 | 80/183 | 161/529 |
| stores/coupons | 1 | 0/115 | 0/129 | 0/41 | 0/144 | 360/388 | — | 360/388 |
| stores/edit | 1 | 0/22 | 0/23 | 0/8 | 0/2 | 0/51 | — | 0/51 |
| stores/marketing | 1 | 0/69 | 0/77 | 0/8 | 0/70 | 0/154 | — | 0/154 |
| stores/marketplaces | 1 | 0/49 | 0/66 | 0/11 | 0/32 | 0/109 | — | 0/109 |
| stores/orders | 2 | 0/108 | 0/120 | 0/17 | 0/84 | 0/260 | — | 0/260 |
| stores/plugins | 1 | 0/113 | 0/125 | 0/32 | 0/125 | 0/334 | — | 0/334 |
| stores/products | 4 | 0/157 | 0/205 | 0/81 | 0/142 | 0/560 | 4/4 | 4/564 |
| stores/reviews | 1 | 0/88 | 0/99 | 0/19 | 0/84 | 0/194 | — | 0/194 |
| stores/team | 3 | 0/108 | 0/116 | 0/28 | 0/76 | 159/299 | — | 159/299 |
