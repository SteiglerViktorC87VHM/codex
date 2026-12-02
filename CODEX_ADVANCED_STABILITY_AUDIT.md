# 12. fázis – Emelt szintű stabilitási audit

Kiindulás: `ab633eab066ce638dba1372347644822d2427815`. Az ellenőrzések helyi, elkülönített szintetikus adatbázisokon futottak.

## AUD-063 – Kategóriaadatok és jogosultságok

A kategória nyilvános válasza a bolthoz tartozó Stripe-fiókazonosítót is tartalmazta. A lista és a részlet explicit boltmezőket ad vissza. A kétboltos PostgreSQL HTTP-próba ellenőrzi a válaszmezőket, az idegen kategória módosításának és törlésének elutasítását és a saját kategória kezelését.

A teljes PostgreSQL HTTP-csomag 132 regisztrált útvonalból 109-et érintett, a 11. fázis 91 útvonala után. A szám útvonalat jelent. A szerepkör, tenant, delegálás és jogvisszavonás kombinációinak lefedettsége részleges. A korábbi csomag továbbra is ellenőrzi a rendelés-, számla-, fizetés-, Stripe Connect-, plugin-, webhook-audit- és csapathozzáférés kijelölt eseteit. A pluginregiszter tesztje igazolja az adminisztrátori létrehozást, szerkesztést, letiltást, archiválást és törlést, valamint az elérhetetlen plugin kizárását a kereskedői nézetből. A kétboltos csapatteszt HTTP-n ellenőrzi az idegen tagság elutasítását és a saját tagság eltávolításának azonnali hatását a már kiadott tokenre. Az új értesítési próba normál felhasználónál 403-at vár és adminisztrátornál adatbázisban ellenőrzi a címzetteket.

A nyitott érzékeny HTTP-útvonalak között szerepel a bolti plugintelepítés létrehozása, a kupon admin- és régi boltlistája, a terméktörlés, az admin értékeléslista, valamint a Stripe callback és a logisztikai webhook. A meglévő egységteszt, szolgáltatói szimuláció és böngészős ellenőrzés külön bizonyíték. Éles szolgáltatói ellenőrzés továbbra is nyitott.

## AUD-064 – Katalóguscache két backendpéldányon

A PostgreSQL-migráció a termék-, oldal- és komponensmódosítások hatókörét tranzakciónként gyűjti össze. A halasztott trigger commitnál, rendezett sorrendben írja a verziókat. A kategóriamódosítás a termékek közös verzióját változtatja a beágyazott kategóriamezők miatt. A globális verzió kezeli a kézi, jogosultságvédett ürítést és a katalógustáblák csonkolását. A Redis-kulcs az adatbázis által visszaadott verziókat és az üzlethez vagy oldalhoz kötött hatókört tartalmazza. A közös Redis-lease koordinálja a példányok feltöltését. Az érték TTL-je 60 másodperc, a tárolási limit 1 MiB. Korlátozott várakozás, hiba, hiányzó hatókör és túlmért válasz esetén az adatbázis szolgál ki. Az oldal és komponens végpontja nyilvános. A közös termékkatalógus régi útvonala érvényes JWT-t kér, és a gyorsítótár olvasása az eredeti guardok után történik. A bolti kezelői terület külön jogot ellenőrző végpontja a cache hatókörén kívül esik.

A kétpéldányos próba 12 párhuzamos hideg kérésből egyetlen feltöltést igazolt. A Builder-módosítás sikerült Redis-szünet alatt. A helyreállás után a régi kulcs Redisben maradt, mindkét példány a friss verziót olvasta. Az írással átfedő feltöltés régi verziója a régi kulcson maradt. Ellenőrizve a két tenant elkülönítése, a kategóriafrissítés és két független, azonos bolti termék párhuzamos módosítása is. A jogosultságvédett kézi ürítés után a másik példány is újratöltötte a katalógust. A meleg termékkulcs ellenére token nélküli és visszavont tokenes kérés is 401-et kapott. A cache Redis-határidője 180 ms, a hiba utáni próbálkozási szünet 750 ms. A hitelesítési rate limit 1 másodperces határideje a hideg kapcsolódást is lefedi. A kiesési próba az elvárt 503-at igazolta. A readiness is a kapcsolódással együtt méri a határidőt.

A production alapérték `CATALOG_CACHE_ENABLED=false`. A bekapcsolás feltétele a hosztolt topológián mért vegyes, tartós terhelés és az íráskori zárvárakozás ellenőrzése. A verziós táblasorok commitnál közösek, gyakori azonos hatókörű írónál várakozás alakulhat ki. A kategóriaírások minden termékkatalógust új verzióra váltanak. A tranzakciók gyűjtőtábláján a takarítás és a régi hatókörök számának növekedése követendő.

A `1764100000004` migráció PostgreSQL 15-ön friss sémában és korábban migrált adatbázisokon lefutott. A külön példányon a visszagörgetés, az újbóli alkalmazás, a sémaellenőrzés és a második futás is sikerült. A futtató adatbázisszerep jogosultságait külön migrációs szerep esetén a [backend útmutató](Backend/README.md#katalóguscache-és-adatbázisszerepek) szerint kell kiosztani.

## AUD-065 – Katalógusterhelés és memória

Node 24.22.3, PostgreSQL 15, Redis 7, Chromium 156, egy megosztott felhős futtató. A terhelési fixture két tenantjának oldalain 500-500 blokk szerepelt. Párhuzamos kliensenként három egymás utáni kérés futott. A TCP-proxy irányonként adta hozzá a táblázatban megadott késleltetést. A meleg cache-t és a kikapcsolt állapotot azonos fixture-rel ellenőriztem. A két futás eltérései a megosztott futtató ütemezését is tükrözik. Alább a végleges implementáció utolsó futása szerepel.

| PG/Redis többlet, ms | Kliens | p50, p95, p99, ms (ki → be) | Kérés/s (ki → be) |
| --- | ---: | --- | ---: |
| 0/0 | 10 | 77,1 / 198,2 / 231,8 → 32,2 / 61,1 / 64,6 | 92,7 → 213,6 |
| 0/0 | 25 | 113,8 / 286,7 / 311,4 → 78,2 / 155,1 / 163,2 | 170 → 264,7 |
| 0/0 | 50 | 131,4 / 520,3 / 711 → 142,3 / 639 / 684,1 | 197,2 → 195,8 |
| 0/0 | 100 | 194,7 / 924,5 / 1051,1 → 151,7 / 514 / 619,4 | 267,3 → 387,9 |
| 4/0 | 25 | 112,6 / 208,2 / 255 → 117 / 176,5 / 186,1 | 175,5 → 201,1 |
| 1/5 | 25 | 120,1 / 168,9 / 222,5 → 90,4 / 127,5 / 146,5 | 170,8 → 236,5 |

Minden mérési sorban 0 hiba és 0 mintavételezett PostgreSQL-zárvárakozás. A mért sorozatokban a meleg találati arány 100%. Száz kliensnél az API CPU-ideje 1449,8 → 1025,2 ms, sorozat utáni RSS-e 335,9 → 263,1 MiB, GC utáni heapje 47,2 → 43,7 MiB. A mintavételezett PG-kapcsolatok csúcsa 11, a megfigyelő kapcsolattal együtt. A Redis parancsszám különbsége 29 → 301, a mérés és a megosztott helyi Redis többi forgalmával együtt. Ötven kliensnél a p95 romlott és az áteresztés közel azonos maradt. Egy korábbi futásban ugyanitt 892,2 → 175,9 ms volt a p95. A hosztolt kapacitás és a p95 stabilitása további ismétlést igényel.

A végső migrációval külön ismétlésben 25 kliens, állapotonként 16 sorozat és 1200 kérés futott, összesen 2400 kérés, hiba nélkül. Kényszerített GC után 43,5–48,7 MiB heap cache nélkül és 43,5–48,6 MiB cache-sel. A sorozatok utáni RSS 257,0–277,1, illetve 206,1–280,1 MiB. A cache-találatok száma 1131/1200. A mért heap-tartomány ezen az olvasási útvonalon áll rendelkezésre. A 30 perces állandó terhelés, a több modul egyidejű memória-, pool-, időzítő- és eseménykezelő-profilja nyitott.

A PostgreSQL regresszió külön igazolja az utolsó készletegységért és egyszer használható kuponért versenyző rendeléseket, az idempotens rendelést, az ismételt aláírt Stripe-webhook egyszeri számlázási hívását helyi mockkal, valamint a párhuzamos és atomi Builder-mentést. A 10–100 klienses profil a katalógusolvasásra vonatkozik. A rendelés, webhook, analitika, értesítés és Builder egyidejű terhelési mátrixa nyitott.

## AUD-066 – Tömeges küldés és vásárlási boltok

A többboltos adminisztrátori küldés PostgreSQL-ben választja ki és deduplikálja a címzetteket boltonként. A szerepkörös és az explicit listás admin küldés is egyetlen `INSERT … SELECT` művelet. Az API csak a beszúrt darabszámot kapja vissza. Az ismeretlen vagy hibás típusú célcsoport 400-at kap. A bolti riasztások megőrzik a tulajdonos beállításait, a korábbi atomi marketingküldés megőrzi a globális és bolti leiratkozást. A többboltos teszt társtagsággal, ismételt bolt- és felhasználóazonosítóval, idegen tenanttal és leiratkozott tulajdonossal futott. A párhuzamos admin tömegküldés memória- és átviteli profilja nyitott.

A vásárlási boltok útvonala a csatlakoztatott rendelések és üzletek teljes entitásai helyett csak az egyedi üzletazonosítót, nevet és slugot kéri le. A PostgreSQL-próbában 20 000 rendelési eredménysor helyett két bolt jött vissza. Az egyszeri szerveroldali terv végrehajtása 7,47 → 7,95 ms. Az igazolt előny a visszaküldött sorok száma és a hidratálás elhagyása. A teljes katalógusra épülő oldalak, kupon-termékválasztók, nagy névjegyzékek, legacy listák, késői lapok, részszavas keresés, exportok, történeti analitika és audit szűrőértékei nyitottak.

## AUD-067 – Builder és storefront böngészős profil

A szintetikus oldalak egy beágyazott konténert is használtak. A minta méretenként hat betöltés, tulajdonságszerkesztés, adatbázisba mentés és közvetlen storefront megnyitás egy böngészőben.

| Blokk | Builder betöltés / kijelölés+szerkesztés / mentés, medián ms | Mentési kérés, bájt | Builder heap, MiB | Storefront heap, MiB | Storefront LCP, medián ms |
| ---: | --- | ---: | ---: | ---: | ---: |
| 50 | 815 / 256 / 177 | 10 470 | 4,5 | 3,2 | 558 |
| 200 | 654 / 199 / 173 | 40 970 | 4,8–4,9 | 3,4 | 412 |
| 500 | 463 / 119 / 198 | 102 170 | 5,5–5,6 | 3,7 | 264 |

500 blokknál a Builder 2230 DOM-csomópontot és 861 figyelőt, a storefront 2065 csomópontot és 323 figyelőt mért a GC utáni pillanatképen. A megfigyelt Builder JavaScript-átvitel 176 636 bájt navigációnként. A sorrend növekvő blokkszám szerint történt, az első méret a hideg bemelegedést is tartalmazta. Az eredmény alapmérés. Független, véletlen sorrendű hideg és meleg összevetés, React-renderprofil, időzített drag-and-drop, tartós boltváltás és checkout memória-, kép- és bundle-profil továbbra is nyitott. A két korábbi böngészős regresszió külön gyakorolja a drag-and-dropot, a megszakadt mentést és a checkoutot.

## Ismétlés

A backendből a build és a migráció után `PERF_SYNTHETIC=yes node test/performance/catalog-recovery.cjs` futtatja a kétpéldányos vizsgálatot egy eldobható helyi Redis ellen. `PERF_SYNTHETIC=yes node test/performance/catalog-load.cjs` indítja a késleltetési és kliensmátrixot, `PERF_STEADY=yes` a hosszabb ismétlést. A DB neve illeszkedjen a `codex_*perf` mintára. A környezeti hostok loopback címek. A fixture a dedikált adatbázisban megmarad. A frontend könyvtárból `SMOKE_SYNTHETIC_DB=yes node test/builder-performance.cjs` futtatja a böngészős profilt a két loopback alkalmazásfolyamat ellen.

## Regresszió

Mindkét build és TypeScript-ellenőrzés, a 67 backend egységtesztcsomag (1712 teszt), a 31 PostgreSQL HTTP-teszt és a 9 frontend Node teszt sikeres. Mindkét Chromium-csomag átment. A funkcionális csomag a Mailpitbe küldött rendelési levelet is ellenőrizte. A migrációs ellenőrzés részletei az AUD-064 pontban vannak.

## 13. fázis

A 13. fázis az AUD-063 kategóriaprojekciót kiterjeszti a nyilvános bolti és az általános kezelői listára. A plugintelepítés, kupon, terméktörlés, értékelés és callback helyi bizonyítékát a következő fázis jelentése tartalmazza. [Emelt szintű alkalmazásbiztonsági audit](CODEX_ADVANCED_SECURITY_AUDIT.md)

## 14. fázis

A kétpéldányos kiesési próba a lokális réteggel, rollbackkel és tokenenkénti kijelentkezéssel bővült. Az aktuális készletet és a platformbeállítást a PostgreSQL szolgálja ki. [Gyorsítótárazási audit](CODEX_CACHE_OPTIMIZATION_AUDIT.md)

## 15. fázis

A három cache-módot többtenantos vegyes terhelés, a Builder 50–500 blokkos tesztjét oldalváltás utáni memória- és időzítőmérés egészíti ki. [Tartós stabilitási audit](CODEX_LONG_TERM_STABILITY_AUDIT.md)

## 16. fázis

A kétpéldányos recovery próba most verziózott Builder-publikálást is ellenőriz megmaradt Redis-kulcsok mellett. [Builder-audit](CODEX_BUILDER_ENHANCEMENT_AUDIT.md)
