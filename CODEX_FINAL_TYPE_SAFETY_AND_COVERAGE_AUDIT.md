# 28. fázis – Típusbiztonság, lefedettség és kódminőség

Kiindulás `0bc5b695c334302dba28c48f37a10acf80345e74`. A 27. fázis stabilitási profilja és a korábbi elfogadási mátrix adta az összehasonlítás alapját. A kiadási bizonyíték elkülönített szintetikus fiókokra, PostgreSQL-re, Redisre és helyi szolgáltatói mockokra épül. [27. fázis](CODEX_FINAL_LOAD_AND_STABILITY_AUDIT.md)

## AUD-168 – ESLint és explicit típusok

A táblázat hibákat és figyelmeztetéseket együtt számol. A backend reprodukálható forrásösszevetése a meglévő `{src,apps,libs,test}/**/*.ts` hatókört használta. A teljes `eslint .` mindkét csomagban lefutott. A backend teljes futása ezen felül lefordított állományokra és a TypeScript-projektből kimaradó segédscriptekre is parserjelzéseket adott. A generált és konfigurációs találatok nem részei az alkalmazás- és tesztkód-tábláknak. A frontend a projekt változatlan `eslint .` hatókörét használta. Egyik konfiguráció vagy szabály sem változott.

| Terület | Backend nem formázási | Backend formázási | Frontend nem formázási | Frontend formázási |
| --- | ---: | ---: | ---: | ---: |
| Alkalmazáskód | 638 → 266 | 2637 → 2670 | 182 → 180 | 0 → 0 |
| Tesztkód | 3953 → 3952 | 4478 → 4552 | 83 → 88 | 0 → 0 |

| Jelzés | Backend alkalmazás | Backend teszt | Frontend alkalmazás | Frontend teszt |
| --- | ---: | ---: | ---: | ---: |
| Unsafe member access | 379 → 149 | 1565 → 1565 | 0 → 0 | 0 → 0 |
| Unsafe assignment | 152 → 58 | 476 → 470 | 0 → 0 | 0 → 0 |
| Unsafe argument | 37 → 11 | 846 → 850 | 0 → 0 | 0 → 0 |
| Unsafe call | 29 → 9 | 334 → 334 | 0 → 0 | 0 → 0 |
| Unsafe return | 4 → 2 | 373 → 373 | 0 → 0 | 0 → 0 |
| Függő Promise | 0 → 0 | 0 → 0 | 0 → 0 | 0 → 0 |
| Hibás Promise-használat | 0 → 0 | 0 → 0 | 0 → 0 | 0 → 0 |
| Aszinkron függvény await nélkül | 6 → 6 | 287 → 288 | 0 → 0 | 0 → 0 |
| Await nem Promise-on | 0 → 0 | 3 → 3 | 0 → 0 | 0 → 0 |
| Használaton kívüli változó vagy import | 13 → 13 | 27 → 27 | 21 → 21 | 0 → 0 |
| Fölösleges típusállítás | 5 → 5 | 5 → 5 | 0 → 0 | 0 → 0 |
| Effect-függőség | 0 → 0 | 0 → 0 | 5 → 5 | 0 → 0 |
| Effecten belüli szinkron állapotmódosítás | 0 → 0 | 0 → 0 | 30 → 30 | 0 → 0 |
| Kézi memoizáció megőrzése | 0 → 0 | 0 → 0 | 3 → 3 | 0 → 0 |
| React ref használata | 0 → 0 | 0 → 0 | 1 → 1 | 0 → 0 |
| React immutabilitás | 0 → 0 | 0 → 0 | 1 → 1 | 0 → 0 |
| Explicit TypeScript `any` | 143 → 82 | 976 → 976 | 92 → 90 | 0 → 0 |

Az explicit `any` számot a TypeScript szintaxisfájában található `AnyKeyword` csomópontokból vettem. Ez a backendben külön mérés, mert a meglévő ESLint-konfiguráció az explicit `any` szabályt kikapcsolja. A frontend beállítása nem tartalmazza a backend típusinformációt igénylő unsafe-szabályait. A nullás táblacellák a konfigurált futás találatait adják. A fennmaradó találatok miatt a futások lint hibakóddal térnek vissza.

## AUD-169 – Backend bemeneti és szolgáltatói szerződések

A bejelentkezésnél, a csapatkezelésnél, a rendelésben, termékkezelésben, Builderben, értesítéseknél, pluginoknál és auditnaplóban szűkebb típusok írják le az elfogadott adatokat. A Builder tömeges bemenetén a komponenssorrend és a beágyazott fa ellenőrzése még a tranzakció előtt fut. A terméklekérdezések megőrzik a meglévő szerepkör- és szűrőszerződéseket. A telepített plugin egyedi kulcsának hibája típusellenőrzött PostgreSQL hibamezőből marad 409.

A Billingo JSON-válaszában a partnerazonosító, dokumentumazonosító, számlaszám és egyeztetési mezők futásidőben ellenőrzöttek. Hibás opcionális letöltési mező mellett a már igazolt dokumentumhivatkozás megmarad. A számlázói próbák az első külső hívás előtt elutasított és a dokumentumküldés után bizonytalan hibákat külön kezelik. A Stripe eseménymetaadatban a rendelés- és foglalásazonosító szövegként kerül csak a feldolgozásba. Az aláírás- és összegellenőrzési útvonal megmaradt. A helyadat-szolgáltató hibás város- vagy régiómezője nem kerül az auditnapló szövegmezőjébe.

## AUD-170 – Visszavont és eltávolított munkatárs

A PostgreSQL–Redis E2E előbb érvényes tagsággal kapott 200-at ugyanazzal a tokennel. A szerepkör törlése után a PostgreSQL lenullázta a szerepkapcsolatot. Ezután a teszt a tagságot is eltávolította. Mindkét állapotban a négy csapatírás, a három pluginírás, a kézbesítés és a Stripe-egyeztetés 403-at adott. A célzott tag, szerep és pluginkonfiguráció, a kártyás és utánvétes rendelés, az audit- és értesítésszám változatlan maradt. A fizetési adapter kiválasztása és a számlázó meghívása egyaránt nulla volt. A teljes delegálási keresztszorzat és a visszakészletezés üzleti döntése nyitott. [Jogosultsági mátrix](CODEX_CRITICAL_PERMISSION_MATRIX.csv) · [Funkcionális mátrix](CODEX_FUNCTIONAL_ACCEPTANCE_MATRIX.csv)

## AUD-171 – Checkout és lefedettség

A checkout típusellenőrzi a boltazonosítót, rendelésazonosítót, végösszeget, vendégtokent, fizetési azonosítót és a kosárba visszaírt árváltozásokat. A számszövegként tárolt érvényes végösszeg továbbra is használható. A hiányos vagy hibás válasz a meglévő helyreállítási ágra kerül és megőrzi a vásárlási azonosítót. Az opcionális kupontétel hibás alakja nem kerül a megjelenítésbe.

A backend Jest és Istanbul a beállított `src/**/*.ts` hatókörben mért. A frontend 11 unit tesztekből betöltött TypeScript-fájlt mért két azonos hatókörű futásban. A coverage helper a Node által típusmentesített forrást instrumentálja az Istanbul meglévő eszközével. A böngészős és E2E eredmények külön bizonyítékok. A teljes React-alkalmazásra ezek a frontend unit százalékok nem érvényesek.

| Backend modul | Statements | Branches | Functions | Lines |
| --- | ---: | ---: | ---: | ---: |
| Backend összesen | 65,36% → 66,41% | 65,60% → 66,66% | 54,78% → 56,49% | 66,74% → 67,77% |
| analytics | 34,88% → 62,79% | 51,85% → 62,96% | 25,00% → 68,75% | 35,13% → 62,16% |
| app.controller.ts | 100,00% → 100,00% | 75,00% → 75,00% | 100,00% → 100,00% | 100,00% → 100,00% |
| app.module.ts | 0,00% → 0,00% | 0,00% → 0,00% | 0,00% → 0,00% | 0,00% → 0,00% |
| app.service.ts | 100,00% → 100,00% | 100,00% → 100,00% | 100,00% → 100,00% | 100,00% → 100,00% |
| audit-log | 71,52% → 71,71% | 67,66% → 68,26% | 65,38% → 65,38% | 73,28% → 73,48% |
| auth | 60,04% → 63,36% | 43,43% → 48,83% | 56,60% → 60,37% | 59,12% → 63,04% |
| billing | 88,38% → 88,53% | 83,83% → 84,11% | 98,38% → 98,41% | 93,89% → 93,99% |
| catalog-cache | 68,85% → 74,31% | 54,44% → 61,11% | 69,23% → 73,07% | 74,82% → 78,91% |
| category | 67,58% → 67,58% | 54,54% → 54,54% | 45,45% → 45,45% | 69,23% → 69,23% |
| component | 68,14% → 69,73% | 60,60% → 67,54% | 47,50% → 47,50% | 70,38% → 72,11% |
| config | 26,43% → 27,58% | 13,33% → 13,33% | 58,33% → 66,66% | 27,77% → 29,16% |
| coupon | 93,16% → 93,16% | 91,05% → 91,05% | 97,91% → 97,91% | 94,21% → 94,21% |
| database | 0,00% → 0,00% | 0,00% → 0,00% | 0,00% → 0,00% | 0,00% → 0,00% |
| health | 0,00% → 0,00% | 0,00% → 0,00% | 0,00% → 0,00% | 0,00% → 0,00% |
| installed-plugin | 89,35% → 89,40% | 85,16% → 84,21% | 92,64% → 92,64% | 93,80% → 93,84% |
| mail | 23,80% → 23,80% | 30,00% → 30,00% | 0,00% → 0,00% | 17,64% → 17,64% |
| main.ts | 0,00% → 0,00% | 0,00% → 0,00% | 0,00% → 0,00% | 0,00% → 0,00% |
| marketplace | 0,00% → 0,00% | 0,00% → 0,00% | 0,00% → 0,00% | 0,00% → 0,00% |
| notification | 20,10% → 24,74% | 11,62% → 19,37% | 7,50% → 12,50% | 19,77% → 24,29% |
| order | 86,59% → 86,59% | 86,54% → 86,54% | 75,00% → 75,00% | 88,87% → 88,87% |
| page | 72,48% → 72,48% | 71,95% → 71,95% | 37,50% → 37,50% | 76,74% → 76,74% |
| payment | 94,57% → 94,69% | 91,62% → 91,98% | 100,00% → 100,00% | 97,90% → 97,94% |
| plugin | 92,38% → 92,38% | 93,26% → 93,26% | 91,83% → 91,83% | 95,84% → 95,84% |
| product | 72,22% → 72,78% | 59,36% → 60,51% | 47,61% → 50,00% | 74,18% → 74,75% |
| review | 0,00% → 0,00% | 0,00% → 0,00% | 0,00% → 0,00% | 0,00% → 0,00% |
| shipping | 0,00% → 0,00% | 0,00% → 0,00% | 0,00% → 0,00% | 0,00% → 0,00% |
| store | 55,55% → 55,55% | 45,94% → 45,94% | 22,22% → 22,22% | 57,81% → 57,81% |
| store-team | 59,92% → 59,92% | 59,25% → 59,25% | 40,62% → 40,62% | 60,26% → 60,26% |
| StoreAccess szolgáltatás | 64,44% → 64,44% | 46,66% → 46,66% | 75,00% → 75,00% | 63,15% → 63,15% |
| system-settings | 24,67% → 24,67% | 15,78% → 15,78% | 0,00% → 0,00% | 21,73% → 21,73% |
| user | 76,63% → 76,63% | 68,62% → 68,62% | 53,48% → 53,48% | 82,28% → 82,28% |
| webhook-event | 75,87% → 76,02% | 79,93% → 79,93% | 59,45% → 59,45% | 77,00% → 77,17% |

| Frontend fájl | Statements | Branches | Functions | Lines |
| --- | ---: | ---: | ---: | ---: |
| 11 mért fájl összesen | 90,54% → 91,32% | 86,58% → 88,54% | 94,82% → 95,16% | 96,06% → 96,44% |
| `src/app/admin/webhooks/webhook-page.ts` | 100,00% → 100,00% | 100,00% → 100,00% | 100,00% → 100,00% | 100,00% → 100,00% |
| `src/app/shop/[storeId]/checkout/checkout-attempt.ts` | 92,30% → 95,55% | 84,61% → 94,91% | 100,00% → 100,00% | 100,00% → 100,00% |
| `src/app/shop/[storeId]/checkout/coupon-preview.ts` | 100,00% → 100,00% | 95,23% → 93,33% | 100,00% → 100,00% | 100,00% → 100,00% |
| `src/components/StorefrontTitle.ts` | 100,00% → 100,00% | 50,00% → 50,00% | 100,00% → 100,00% | 100,00% → 100,00% |
| `src/lib/api-base.ts` | 100,00% → 100,00% | 100,00% → 100,00% | 100,00% → 100,00% | 100,00% → 100,00% |
| `src/lib/api-response.ts` | 100,00% → 100,00% | 100,00% → 100,00% | 100,00% → 100,00% | 100,00% → 100,00% |
| `src/lib/api.ts` | 89,65% → 89,65% | 53,33% → 53,33% | 100,00% → 100,00% | 95,83% → 95,83% |
| `src/lib/builder-blocks.ts` | 82,75% → 82,75% | 85,00% → 85,00% | 91,66% → 91,66% | 89,58% → 89,58% |
| `src/lib/builder-history.ts` | 91,30% → 91,30% | 82,60% → 82,60% | 85,71% → 85,71% | 97,36% → 97,36% |
| `src/lib/cart-storage.ts` | 90,47% → 90,47% | 87,50% → 87,50% | 100,00% → 100,00% | 100,00% → 100,00% |
| `src/lib/local-return-path.ts` | 100,00% → 100,00% | 100,00% → 100,00% | 100,00% → 100,00% | 100,00% → 100,00% |

A Jest normál backend unit száma 1 734 → 1 748, a PostgreSQL–Redis E2E 51 → 52, a frontend unit 27 → 30. Az E2E megfigyelt HTTP-hatókör 138/138. A Jest coverage faliórája 31,58 → 44,75 s, a frontend natív Node coverage futás 1,08 → 2,03 s. A frontend statements-méréshez használt instrumentált futás 5,52 → 6,01 s. Ezek megfigyelt tesztidők, a velük párhuzamos helyi ellenőrzések futása eltért.

## AUD-172 – Aszinkron erőforrások és szűkített regresszió

A cache-tesztek a hiányzó adatbázisrevíziót, a hibás Redis JSON-t, a Redis-határidőt, az adatbázisos visszaesést és az újrapróbálást ellenőrzik. A helyi Redis és a Builder abort-, időzítő-, vázlat- és navigációs életciklusát a meglévő próbák futtatják. A cache-architektúra, TTL és az LRU határa változatlan. Az új analytics-próba több év kumulatív adatait és a jogosultságellenőrzés közben megszűnő bolt kezelését, az értesítések próbája a keresés érvényességét és a címzett válaszának mezőit ellenőrzi.

A 500 termékes böngészőmintán az oldalon a célzott kártyabetöltés egyetlen kérés, a bolt metaadatai 3 kB alatt. A kuponkereső 2 378 bájtos első lapot kapott, kezdeti teljes terméklista nélkül. Az 50/200/500 blokkos produkciós Builderben egy szerkesztett blokk frissült, a húzási ablakban nulla React-commit volt. Az azonos dokumentumban végzett oldalváltás, mentés, vázlat, undo/redo és nyugalmi hálózati állapot átment.


A kétpéldányos vegyes próbában a 27. fázis 50/500/15 000 termékes fixture-je, 10 kliens és 15 folytonos másodperc került módonként a mérésbe. Frissen migrált adatbázisok, üres Redis és azonos műveleteloszlás mellett futott a kiinduló és a módosított build. A négy teljes rövid futásnak sikerültek a checkout-, készlet-, webhook-, számlázói és publikációs invariánsai.

| Cache-mód | HTTP/s, előtte → utána | p50, ms | p95, ms | p99, ms | HTTP-hiba |
| --- | ---: | ---: | ---: | ---: | ---: |
| Kikapcsolva | 76,84 → 77,13 | 5,09 → 5,07 | 32,51 → 28,98 | 57,57 → 50,10 | 0 → 0 |
| Redis és helyi LRU | 76,25 → 77,19 | 5,48 → 5,24 | 30,65 → 29,11 | 64,95 → 49,05 | 0 → 0 |

A rövid ismétlések a checkout és terméklista működését, valamint a válaszidők nagyságrendjét ellenőrzik. A 27. fázis magra kötött 30 perces eredményei más futtatási profilt képviselnek. A cache kétpéldányos célpróbája hideg egyetlen feltöltést, tenantelkülönítést, rollbacket, Redis-kieséskori friss olvasást és tokenvisszavonást igazolt. A storefront 475 bájtos metaadatot és 228 bájtos szűkített termékkártya-választ adott asztali és mobil Chromiumban.

A katalógus lekérdezési mátrixát három előtte–utána párban futtattam, friss fixture-rel. Az első pár szabad CPU-ütemezéssel futott. A második és harmadik párban a terhelő és a backend ugyanarra a CPU-magra volt kötve, váltott futási sorrenddel. A hat teljes mátrixban nem volt HTTP-hiba. A táblázat a 100 klienses, mesterséges késleltetés nélküli, módonként 300 kéréses részfutásokat mutatja.

| Pár | Cache nélkül p95, ms | Közös Redis p95, ms | Katalógus SQL-utasítások, cache nélkül / Redis |
| --- | ---: | ---: | --- |
| 1 | 785,0 → 985,4 | 578,1 → 655,8 | 300 → 300 / 300 → 300 |
| 2 | 1 784,3 → 1 610,0 | 1 135,6 → 1 270,3 | 300 → 300 / 300 → 300 |
| 3 | 1 804,9 → 1 831,5 | 1 598,3 → 1 231,6 | 300 → 300 / 351 → 300 |

A p95 iránya futásonként változott. A három pár alapján a 100 klienses válaszidő hatása nem állapítható meg megbízhatóan. A mért katalógus SQL-szám egyik módban sem nőtt.

## AUD-173 – Záró ellenőrzés és függőségek

Mindkét production build, TypeScript-ellenőrzés, friss és ismételt migráció, valamint a sémaegyezés sikeres. A backend production függőségi audit öt alacsony találatot jelez a tranzitív `glob`/`minimatch` láncon, kompatibilis automatikus javítás nélkül. A frontend production audit nulla találatot adott. Új migráció nincs. A normál, teljes Chromium-, Firefox- és WebKit-futások a pontos záró commit mellett követhetők. [Verify](https://github.com/SteiglerViktorC87VHM/codex/actions/workflows/verify.yml?query=branch%3Acodex%2Faudit-phase-3)

A fennmaradó adósság elsősorban a legacy listák típusain, a nagyobb frontend felületek hook- és effect-jelzésein, valamint a Store, StoreAccess, Notification és Category egységszintű lefedettségén látszik. A 85%-os ág-cél több üzleti modulnál nyitott. A teljes delegálási keresztszorzat, a hosztolt staging és a szolgáltatói tesztfiókok külön elfogadást igényelnek.

### Reprodukció

- Backend lint `./node_modules/.bin/eslint . --format json`, a forrástáblához `./node_modules/.bin/eslint "{src,apps,libs,test}/**/*.ts" --format json`.
- Frontend lint `./node_modules/.bin/eslint . --format json`. Az explicit `any` számlálás TypeScript AST-ben `SyntaxKind.AnyKeyword`.
- Backend coverage `npm test -- --maxWorkers=2 --coverage --coverageReporters=json --coverageReporters=json-summary --coverageDirectory=/tmp/backend-coverage`.
- Frontend coverage a már telepített backend fejlesztői függőségekkel, meglévő kimeneti könyvtárba `FRONTEND_COVERAGE_DIRECTORY=/tmp/frontend-coverage node --require ./test/coverage.cjs --test test/*.test.mjs`. Az egyes processzek JSON-fájljai az `istanbul-lib-coverage` coverage map `merge`, majd `getCoverageSummary` műveletével összegezhetők.
- Helyi HTTP és séma `npm run db:migrate`, `npm run db:check-schema`, `E2E_ROUTE_REPORT=1 npm run test:e2e -- --runInBand`.
- A kétpéldányos vegyes terhelés és az önálló cache-próba környezete, seedje és előfeltételei a 27. fázis mérési leírásában szerepelnek. [Reprodukció](CODEX_FINAL_LOAD_AND_STABILITY_AUDIT.md#reprodukció)
- A késleltetési és kliensmátrix friss elkülönített fixture-rel futtatható. A backend könyvtárban a parancs `PERF_SYNTHETIC=yes node test/performance/catalog-load.cjs`. [Tesztkörnyezet](CODEX_ADVANCED_STABILITY_AUDIT.md)

## 29. fázis

Az AUD-174–180 a záró típusbiztonsági javításokat, az aktuális lint- és lefedettségi mérést, a célzott regressziót és a projektgazdai kiadási előfeltételeket rögzíti. [Kiadási jelentés](CODEX_FINAL_RELEASE_PREPARATION.md)
