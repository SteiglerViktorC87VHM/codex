# Modulonkénti alkalmazáskód-lefedettség

Az alapmérés az ad6abe9 commit egységtesztjeit, a záró mérés az audit bővített egységtesztjeit futtatta. A cellák százalékban az előtte és utána értéket jelölik. A gondolatjel jelentése, hogy a mért csoportban a nevező nulla.

A backend az Istanbul által összesített forrásfájlokat méri. A frontend a Node alatt futó tesztek számlálóit használja, és a tesztek által el nem ért nyilvántartott TS és TSX kódot nulla találattal szerepelteti. A Chromium-, Firefox- és WebKit-elfogadás eredményei külön funkcionális bizonyítékok.

## Backend

| Modul | Sorok | Utasítások | Függvények | Ágak |
| --- | ---: | ---: | ---: | ---: |
| Összes | 66,15 → 66,17 | 65,35 → 65,36 | 54,34 → 54,34 | 64,58 → 64,70 |
| analytics | 64,55 → 64,55 | 62,79 → 62,79 | 68,75 → 68,75 | 62,96 → 62,96 |
| app.controller.ts | 100,00 → 100,00 | 100,00 → 100,00 | 100,00 → 100,00 | 75,00 → 75,00 |
| app.module.ts | 0,00 → 0,00 | 0,00 → 0,00 | 0,00 → 0,00 | 0,00 → 0,00 |
| app.service.ts | 100,00 → 100,00 | 100,00 → 100,00 | 100,00 → 100,00 | — → — |
| audit-log | 76,08 → 76,08 | 73,63 → 73,63 | 67,74 → 67,74 | 67,98 → 67,98 |
| auth | 65,91 → 65,91 | 66,51 → 66,51 | 61,81 → 61,81 | 57,22 → 57,22 |
| auth/external | 19,66 → 19,66 | 21,08 → 21,08 | 14,28 → 14,28 | 19,12 → 19,12 |
| billing | 91,22 → 91,42 | 88,80 → 88,99 | 98,41 → 98,41 | 84,11 → 85,14 |
| catalog-cache | 79,24 → 79,24 | 76,71 → 76,71 | 73,07 → 73,07 | 65,21 → 65,21 |
| category | 69,23 → 69,23 | 67,13 → 67,13 | 40,90 → 40,90 | 57,73 → 57,73 |
| component | 62,24 → 62,24 | 60,91 → 60,91 | 45,28 → 45,28 | 50,37 → 50,37 |
| config | 39,50 → 39,50 | 40,22 → 40,22 | 75,00 → 75,00 | 23,33 → 23,33 |
| coupon | 93,35 → 93,35 | 93,16 → 93,16 | 97,91 → 97,91 | 91,05 → 91,28 |
| database | 0,00 → 0,00 | 0,00 → 0,00 | 0,00 → 0,00 | 0,00 → 0,00 |
| dependency-error.filter.ts | 80,00 → 80,00 | 78,57 → 78,57 | 50,00 → 50,00 | 86,66 → 86,66 |
| health | 81,08 → 81,08 | 84,44 → 84,44 | 68,75 → 68,75 | 75,00 → 75,00 |
| installed-plugin | 78,92 → 78,92 | 76,93 → 76,93 | 81,57 → 81,57 | 72,02 → 72,02 |
| mail | 15,78 → 15,78 | 21,73 → 21,73 | 0,00 → 0,00 | 30,00 → 30,00 |
| main.ts | 0,00 → 0,00 | 0,00 → 0,00 | 0,00 → 0,00 | 0,00 → 0,00 |
| marketplace | 18,96 → 18,96 | 19,11 → 19,11 | 21,42 → 21,42 | 21,53 → 21,53 |
| notification | 28,26 → 28,26 | 28,71 → 28,71 | 15,00 → 15,00 | 24,03 → 24,03 |
| order | 87,87 → 87,87 | 86,72 → 86,72 | 73,33 → 73,33 | 86,74 → 86,74 |
| page | 75,75 → 75,75 | 72,48 → 72,48 | 37,50 → 37,50 | 71,95 → 71,95 |
| payment | 96,00 → 96,00 | 94,46 → 94,46 | 97,14 → 97,14 | 92,24 → 92,24 |
| plugin | 93,40 → 93,40 | 91,43 → 91,43 | 92,00 → 92,00 | 91,12 → 91,12 |
| product | 74,45 → 74,45 | 73,04 → 73,04 | 48,83 → 48,83 | 62,61 → 62,61 |
| review | 30,42 → 30,42 | 30,85 → 30,85 | 9,09 → 9,09 | 27,09 → 27,09 |
| shipping | 91,11 → 91,11 | 91,48 → 91,48 | 100,00 → 100,00 | 92,15 → 92,15 |
| store | 56,72 → 56,72 | 55,21 → 55,21 | 20,40 → 20,40 | 46,25 → 46,25 |
| store-team | 60,83 → 60,83 | 60,51 → 60,51 | 44,44 → 44,44 | 59,25 → 59,25 |
| system-settings | 33,80 → 33,80 | 35,44 → 35,44 | 25,00 → 25,00 | 23,80 → 23,80 |
| user | 80,65 → 80,65 | 76,82 → 76,82 | 53,48 → 53,48 | 67,88 → 67,88 |
| webhook-event | 77,88 → 77,88 | 76,50 → 76,50 | 59,45 → 59,45 | 80,37 → 80,37 |

## Frontend

| Modul | Sorok | Utasítások | Függvények | Ágak |
| --- | ---: | ---: | ---: | ---: |
| Összes | 5,57 → 5,59 | 5,62 → 5,68 | 5,51 → 5,63 | 6,80 → 6,86 |
| admin | 1,51 → 1,51 | 1,50 → 1,50 | 1,99 → 1,99 | 3,58 → 3,58 |
| app | 0,00 → 0,00 | 0,00 → 0,00 | 0,00 → 0,00 | — → — |
| builder | 10,47 → 10,53 | 10,20 → 10,39 | 9,53 → 9,92 | 10,23 → 10,41 |
| checkout | 16,77 → 16,77 | 15,64 → 15,64 | 23,17 → 23,17 | 23,54 → 23,54 |
| components | 0,19 → 0,19 | 0,15 → 0,15 | 0,54 → 0,54 | 0,16 → 0,16 |
| customer | 0,00 → 0,00 | 0,00 → 0,00 | 0,00 → 0,00 | 0,00 → 0,00 |
| forgot-password | 0,00 → 0,00 | 0,00 → 0,00 | 0,00 → 0,00 | 0,00 → 0,00 |
| lib | 63,85 → 63,85 | 63,10 → 63,10 | 65,21 → 65,21 | 54,62 → 54,62 |
| login | 0,00 → 0,00 | 0,00 → 0,00 | 0,00 → 0,00 | 0,00 → 0,00 |
| oauth | 0,00 → 0,00 | 0,00 → 0,00 | 0,00 → 0,00 | 0,00 → 0,00 |
| settings | 0,00 → 0,00 | 0,00 → 0,00 | 0,00 → 0,00 | 0,00 → 0,00 |
| shop | 0,00 → 0,00 | 0,00 → 0,00 | 0,00 → 0,00 | 0,00 → 0,00 |
| stores | 0,00 → 0,00 | 0,00 → 0,00 | 0,00 → 0,00 | 0,00 → 0,00 |
| stores/coupons | 0,00 → 0,00 | 0,00 → 0,00 | 0,00 → 0,00 | 0,00 → 0,00 |
| stores/edit | 0,00 → 0,00 | 0,00 → 0,00 | 0,00 → 0,00 | 0,00 → 0,00 |
| stores/marketing | 0,00 → 0,00 | 0,00 → 0,00 | 0,00 → 0,00 | 0,00 → 0,00 |
| stores/marketplaces | 0,00 → 0,00 | 0,00 → 0,00 | 0,00 → 0,00 | 0,00 → 0,00 |
| stores/orders | 0,00 → 0,00 | 0,00 → 0,00 | 0,00 → 0,00 | 0,00 → 0,00 |
| stores/plugins | 0,00 → 0,00 | 0,00 → 0,00 | 0,00 → 0,00 | 0,00 → 0,00 |
| stores/products | 0,00 → 0,00 | 0,00 → 0,00 | 0,00 → 0,00 | 0,00 → 0,00 |
| stores/reviews | 0,00 → 0,00 | 0,00 → 0,00 | 0,00 → 0,00 | 0,00 → 0,00 |
| stores/team | 0,00 → 0,00 | 0,00 → 0,00 | 0,00 → 0,00 | 0,00 → 0,00 |

A célzott backend ágak közül a kupon, rendelés, fizetés és szállítás 85% felett van. A teljes auth, OAuth, Store Team, auditnapló, webhook és cache modul ennél alacsonyabb eredménye további ágszintű vizsgálatot indokol. A Builder szerkesztési életciklusa és a checkout UI böngészős próbái a kódszintű egységmérésen kívül futnak.

A számlálók és nevezők külön is elérhetők. [Nyers modulösszesítések](COVERAGE.csv) · [Megismétlés](README.md)
