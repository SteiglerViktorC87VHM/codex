# 27. fázis – Tartós terhelés, cache és memóriastabilitás

Alkalmazásforrás: `874bb05677aa8890dcc6cb29c4e1a990bceb1152`. A checkpoint új mérőeszközöket és szintetikus méréseket tartalmaz. Az összehasonlított alkalmazáskód egyezik.

## AUD-162 – Helyi terhelési profil és előmérés

Node.js 24.22.3, PostgreSQL 15.20, Redis 7.4.12 és két NestJS-példány a lefordított backendből. A munkakörnyezet ellenőrzött cgroup-korlátja 4 CPU és 32 GiB. A Dockerben megadott egyedi memóriakorlátok a konténerekből olvasva nem érvényesültek külön, ezért a mérések a közös 32 GiB korlátra és a harness védelmére támaszkodnak. A példányonkénti PostgreSQL-pool felső határa 10. A kapcsolatok loopbacken futottak, hosztolt hálózati késleltetés nélkül. Módonként frissen migrált PostgreSQL-adatbázis, üres Redis DB0 és egyező szintetikus adateloszlás. A rekordazonosítók példányonként generálódnak.

| Bolt | Termék | Builder-blokk | Korábbi rendelés | Ütemezett tenantarány |
| --- | ---: | ---: | ---: | ---: |
| Kis | 50 | 50 | 100 | 50% |
| Közepes | 500 | 200 | 1 000 | 30% |
| Nagy | 15 000 | 500 | 10 000 | 20% |

A többoldalas boltokban beágyazott blokk, helyi adat-URL-es kép, készlet, kuponverseny, értékelési, audit- és értesítési rekord szerepel. A tervezett arány 20% storefront, 13% termékrészlet, 12% Builder-olvasás, 8% termékkeresés, 5–5% kategória, termékválasztó, célzott termékkártya, checkout, rendeléslista, analitika és értesítés, 4% Builder-publikálás, valamint 2–2% termékár, készlet, auditlista és marketing. A szakaszok zárt hurkú kliensekkel működnek, műveletenként 110–152 ms gondolkodási idővel. A checkout egy része a másik példányon ismétlődik. A kártyás esemény helyi fizetési szándékot imitál, szintetikus Stripe-aláírással két példányra érkezik. A számlázói és e-mail-hívásokat a harness mockolja. A termékkártya-művelet húszas csoportokból olvas.

| Cache-mód | Érvényes terhelés, s | HTTP-kérés/s | Üzleti művelet/s | HTTP p50 / p95 / p99, ms | Katalógus HIT/MISS | Hiba |
| --- | ---: | ---: | ---: | --- | --- | ---: |
| A · kikapcsolva | 18,21 | 177,47 | 168,84 | 8,92 / 61,93 / 98,83 | 0/0 | 0 |
| B · Redis | 18,14 | 179,66 | 171,23 | 7,18 / 53,22 / 106,76 | 283/89 | 0 |
| C · Redis és LRU | 18,14 | 174,72 | 166,40 | 9,51 / 68,94 / 122,62 | 276/90 | 0 |

Az előmérés egyenletes szakasza 25 klienssel futott. A 10, 25, 50 és 100 klienses előmérési szakaszok rövid ellenőrzések. Az eredményeket a külön futó helyi próbák és a rövid megfigyelési ablak befolyásolják. Mindhárom konfigurációban egyezett az új rendelések, idempotenciakulcsok és készletlevonások száma. Az új rendelések A/B/C szerint 242/252/237, az ismétlések 48/50/47. A 27/28/27 kétszer beküldött kártyás esemény rendelésenként egy számlázói mockhívást adott. Mindhárom futás után nulla negatív készlet, függő katalógusverzió és lezárt fizetéshez tartozó maradék foglalás volt. A visszakészletezés üzleti döntése a 26. fázisban dokumentáltak szerint nyitott. [Nyers adatok](Backend/test/performance/evidence/phase27)

## AUD-163 – Tartós mérés és cache-ajánlás

A hosszú A/B/C mérés külön konténerpárokon, módonként egy eltérő processzormagra kötve indult. A load generator, két backend, PostgreSQL és Redis a módnak kijelölt CPU 0/1/2 magot használta. Az ezt megelőző 25 klienses kalibrációban csak a load generator és a két backend volt magra kötve. A három 25 klienses HTTP p95 a kalibrációban 327/271/688 ms volt, ezért a tartós szakaszhoz 10 klienst választottam. A 25, 50 és 100 kliens eredményei külön rámpa- és csúcsszakaszhoz tartoznak. A három ellenőrzött rámpa adatain 10 kliensnél 198–214 ms, 25 kliensnél 395–440 ms, 50 kliensnél 752–1 235 ms közötti HTTP p95 adódott. A 30 perces szakasz futása folyamatban van. Az első minták a nyers idősorban szerepelnek. A produkciós alapértékek változatlanok. A hosztolt staging méréshez külön, szintetikus PostgreSQL- és Redis-környezet, azonos régió, legalább két példány, teszt szolgáltatói adapterek, és rögzített CPU-, kapcsolat- és késleltetési profil szükséges. A helyi méréstől külön kell naplózni a költséget, Redis-parancsok és adatforgalom számát, valamint a példányszám és az írási arány hatását.

## AUD-164 – Kiesés, helyreállás és kétpéldányos konzisztencia

A kiesési kísérlet külön PostgreSQL- és Redis-konténert használt. A két alkalmazáspéldány öt párhuzamos üzleti olvasást és egy külön liveness-kéréssorozatot kapott. Az üzleti minta a rendszerbeállítások PostgreSQL-olvasása. A kiesés a vegyes terheléstől külön futott. Az újraindítási idő a konténer indításának kezdetétől mindkét példány készenlétéig tart.

| Hiba | Mért üzleti hiba és helyreállás |
| --- | --- |
| PostgreSQL proxy-válasz felfüggesztése | 24 readiness kérés 503, legfeljebb 1 214 ms. Két üzleti 500. Felengedés után 12–14 ms a következő readiness sikeréig. |
| PostgreSQL TCP-kapcsolatok eldobása | Readiness 503 11–20 ms alatt. A minta három üzleti olvasása sikeres volt. A proxy megnyitását követő readiness 34–38 ms. |
| Redis szüneteltetése | Readiness 503 1 005 ms, login 503 1 023 ms alatt. A 218 üzleti olvasás sikeres. A következő readiness 3–7 ms. |
| Egy backend újraindítása | A másik példány liveness-sorozata hibamentes. 42 üzleti kapcsolatmeghiúsulás az újrainduló példánynál. A példány 1 068 ms alatt állt készenlétbe. |
| PostgreSQL-konténer leállítása | 35 üzleti 500 a leállítás alatt és további 5 az átmenetben. A visszaindítástól 385 ms a két readinessig. Az utána mért üzleti válasz 8–9 ms. |
| Redis-konténer leállítása | 34 sikeres üzleti olvasás. Az új belépés fail-closed, 503 8 ms alatt. A visszaindítástól 307 ms a két readinessig, az utána mért üzleti válasz 2–3 ms. |

Az utolsó szakasz 45 üzleti olvasása sikerült, a 125 liveness-próba mind sikerült. A rövid TCP- és konténermérésekből a valós forgalomú write-heavy helyreállítás nem általánosítható. A kétpéldányos katalóguspróba ellenőrizte az egyetlen hideg feltöltést, a tenantelkülönítést, a rollbacket, a megőrzött régi Redis-kulcsokat, az írással átfedő feltöltést, a friss árat és készletet, a védett ürítést és a tokenvisszavonást. A 160 különböző kulcsos LRU mikromérés 102 elemet, 8 364 918 payloadbájtot és 8 490 768 bájt GC utáni heap-növekményt adott. A cache leállítása után 96 288 bájt maradt az induló heap fölött. A 128 elem / 8 MiB limitet a minta betartotta. [Kiesési és LRU-minták](Backend/test/performance/evidence/phase27)

## AUD-165 – Builder életciklusa a production builden

Chromium 156.0.8078.79, 1× CPU, 1440 × 1000 képpont. Boltméretenként hat szerkesztési, helyi vázlatmentési és publikálási ciklus. A ciklusok között a Builder és a termékkezelő közötti navigáció azonos dokumentumban maradt. A publikus megjelenést külön lapon ellenőrizte a próba. Minden körben szerkesztés, undo/redo, beágyazott mozgatás és méretezés, oldalak közötti váltás, továbbá egy blokk hozzáadása történt. A próba ellenőrizte a mentett geometriát és az áruházban megjelenő szöveget.

| Blokk induláskor | Szakasz, s | Szerkesztett blokk renderje | Húzási React-commit | Képkocka p95, ms | GC utáni heap a termékkezelőn, első → utolsó, MiB | DOM-elemek az elhagyás után | Eseményfigyelők az elhagyás után |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 50 | 18,99 | 1 | 0 | 16,7 | 5,5 → 6,4 | 132 → 140 | 358 → 358 |
| 200 | 20,09 | 1 | 0 | 16,8 | 5,6 → 6,6 | 132 → 138 | 357 → 357 |
| 500 | 22,36 | 1 | 0 | 16,7 | 5,8 → 6,7 | 132 → 142 | 357 → 357 |

Mind a 18 ciklusban nulla megmaradt mentési visszajelző időzítő. A navigáció utáni azonnali mintában 1–2 folyamatban lévő kérés volt. A kijelölés, szerkesztés és húzás megfigyelt ablakában nulla hosszú főszál-feladat volt. Az IndexedDB böngésző által becsült foglalása a Builderben 72, 80 és 92 KiB volt, méretenként változatlanul. A CDP leválasztott DOM-gyökereket is látott. A mintában egyszerre nőtt a mentett blokkállomány és a kliensnavigációs előzmény, ezért a rövid sorozatból tartós memóriaszivárgás nem állapítható meg. A külön Builder-vázlatpróba ellenőrizte az offline módot, a két fül konfliktusát és az IndexedDB lejáratát. A többórás böngészős munkamenet nyitott. [Chromium nyers minták](Frontend/modular-ecommerce/test/evidence/frontend-performance-phase-27.jsonl)

A második sorozat 50, 200 és 500 fix blokkal 30–30 ciklust futott, rendre 120, 127 és 141 másodpercig. Üresjáratban nulla mentési időzítő és nulla függő kérés maradt. Az elhagyott Builder GC utáni heapje 5,5–5,8 MiB-ról 7,2–7,5 MiB-ra nőtt. Az 50 blokkos heap-pillanatképpárban a fő növekmény 1,53 MB V8-kód és 0,47 MB natív objektum volt, köztük böngészőoldali erőforrás-időzítések. A leválasztott elemekhez vezető út a Chromium `InspectorDOMAgent` példányán át vezetett. A DOM-minta saját, minden kérés után lezárt CDP-munkamenetet kapott. Az egyező 24 ciklusos heap-próbában a mérőeszköz által megtartott csomópontok száma 10-ről nullára csökkent.

A képfeltöltési változatban a Playwright DevTools-fájlbevitele után 12 elkülönített űrlapmaradványt találtunk, összesen 84 csomóponttal. A megtartó út a DevTools konzol `HTMLInputElement`-hivatkozása volt. A mérés most a böngésző `File`, `input` és `change` eseményein keresztül futtatja a Builder meglévő képfeldolgozását. Az egyező 12 ciklusos diagnosztikai ismétlésben nulla leválasztott csomópont maradt. A külön 18 feltöltés mindegyike ellenőrizte a publikált kép bájtpontos data URL-jét és sikeres dekódolását. A minták 24 644 bájtos PNG-k voltak. A medián feltöltési idők 85,3 / 56,3 / 55,5 ms. Minden nyugalmi mintában nulla függő kérés és 360 eseményfigyelő szerepelt. A módosítások a böngészős mérőprogramot érintik. [Fix méretű nyers minták](Frontend/modular-ecommerce/test/evidence/frontend-builder-fixed-phase-27.jsonl) · [Képfeltöltés](Frontend/modular-ecommerce/test/evidence/frontend-builder-upload-phase-27.jsonl) · [Heap-összesítés](Frontend/modular-ecommerce/test/evidence/frontend-builder-heap-phase-27.json)

A három szerep külön szintetikus fiókkontextusban, azonos dokumentumban 30–30 oda-vissza navigációt végzett. A ciklusok között két másodperc várakozás volt. A tulajdonos termékek és rendelések, az adminisztrátor termékek és kategóriák, a vásárló az irányítópult és profil között váltott. A mintákban egy dokumentum és nulla folyamatban lévő kérés szerepelt.

| Fiók | Idő, s | GC utáni heap, első → utolsó, MiB | DOM-elemek | Eseményfigyelők | Hosszú főszál-feladat |
| --- | ---: | ---: | ---: | ---: | ---: |
| Tulajdonos | 74,6 | 4,03 → 5,03 | 149 → 149 | 345 → 345 | 5 |
| Adminisztrátor | 69,6 | 4,10 → 4,89 | 209 → 209 | 347 → 347 | 4 |
| Vásárló | 65,5 | 3,73 → 4,44 | 99 → 99 | 324 → 324 | 1 |

A próba `SMOKE_SESSION_ROUNDS=30 SMOKE_SESSION_DWELL_MS=2000 node test/session-performance.cjs` paranccsal futtatható. A szintetikus backend, production frontend, helyi Playwright Chromium és a tesztadmin belépési adatai szükségesek. [Szerepkörös nyers minták](Frontend/modular-ecommerce/test/evidence/frontend-session-phase-27.jsonl)

## AUD-166 – A PostgreSQL-mintavétel költsége

Az első tartós előpróba alatt az ideiglenes fájlok írásait a monitorozó `pg_stat_statements` nézet generálta. A mintavevő a számlálók mellé feldolgozta az összes statement szövegét, beleértve a sok paraméteres Builder INSERT-eket. Az azonos adatbázison futó két `EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)` minta 47,482 → 3,145 ms futásidőt és 418 → 0 ideiglenesen kiírt blokkot mutatott a `pg_stat_statements(false)` lekérdezéssel. A javítás a mérőeszközben készült. A végleges összevetés tiszta adatbázisokról indult újra, az ISO-naptáras analitikával és külön TTL-mintákkal. [SQL mérés](Backend/test/performance/evidence/phase27/pg-observer.json)

## AUD-167 – Katalógusírások aránya

Két ellentétes futási sorrendben, egy backenddel és 25 klienssel futott a szűkített komponensprofil. Egy próba 300 műveletet tartalmazott, két 50 és 500 blokkos oldalon. Az írások a szintetikus komponensrevízió közvetlen SQL-frissítései voltak, amelyek az alkalmazás által használt adatbázistriggert is futtatták. Az alábbi p95 értékek a két próba HTTP-olvasási p95-ének átlaga. Mind a 24 mérésben nulla HTTP-hiba volt.

| Írási arány | A p95, ms | B p95, ms | C p95, ms | B találat | C találat |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 0% | 372,7 | 219,9 | 168,1 | 100,0% | 100,0% |
| 10% | 281,4 | 279,1 | 243,6 | 39,3% | 52,2% |
| 30% | 263,2 | 263,2 | 250,4 | 31,0% | 30,5% |
| 60% | 98,1 | 162,4 | 143,3 | 25,8% | 30,0% |

A Redis találati aránya már 10% komponensírásnál visszaesett. 30%-nál a B mód p95 előnye ebben a mintában eltűnt, 60%-nál mindkét cache-es mód p95-e magasabb volt. A rövid és változó eredmények alapján pontos átbillenési pont nem adható meg. A csak olvasó próba C módban közel 5,6 kB, B módban 35,3 MB Redis-forgalmat adott próbánként. A komponensprofil és a teljes kereskedelmi profil külön mérés. A 60%-os sor kevesebb HTTP-olvasást is jelent, ezért más írási arányhoz tartozó abszolút válaszidőkkel nem hasonlítható közvetlenül. [Írási arány nyers mintái](Backend/test/performance/evidence/phase27/write-sweep.jsonl)

Az ugyanezen a forráson futó külön TCP-próba a PostgreSQL és Redis irányonkénti késleltetését is változtatta. Konfigurációnként négy ismétlés mediánja, az alábbi 25 klienses katalógusolvasáson. A 48 minta hibamentes. A késleltetést a helyi TCP-proxy adja hozzá, így a beállított szám a szállítási modell paramétere.

| Beállított késleltetés, PG/Redis | A p95, ms | B p95, ms | C p95, ms |
| --- | ---: | ---: | ---: |
| 0/0 ms | 567,4 | 267,4 | 276,5 |
| 4/0 ms | 348,4 | 250,0 | 181,3 |
| 1/5 ms | 377,6 | 244,0 | 261,9 |

A három cache-módot soron belül lehet összevetni. A próba meleg, nagyon szűk katalógusprofilt használ, a külön sorok futtatási zaját az abszolút számok is mutatják. A vegyes mérés alatti loopback ellenőrzésben a PostgreSQL `SELECT 1` p50 0,28–0,68 ms, a Redis `PING` p50 0,18–0,21 ms volt. [Katalógus TCP-késleltetés](Backend/test/performance/evidence/phase27/delayed-catalog.jsonl) · [Loopback minták](Backend/test/performance/evidence/phase27/round-trip.jsonl)

## Helyi regresszió

72 backend csomag 1 734 tesztje, 51 PostgreSQL–Redis E2E-teszt és 27 frontend teszt sikerült. A HTTP-próba 138 regisztrált végpontot érintett. Mindkét build és TypeScript-ellenőrzés, két egymás utáni migráció, a sémaegyezés, a Builder-vázlatpróba és a Chromium akadálymentességi próba sikerült. A production függőségi audit a backendnél öt alacsony találatot jelzett, a frontendnél nullát. Új alkalmazásmigráció nincs.

## Reprodukció

A fix méretű Builder-méréshez használd a `SMOKE_BUILDER_CONTINUOUS=yes SMOKE_BUILDER_FIXED_SIZE=yes SMOKE_BUILDER_INTERACTIONS=yes SMOKE_BUILDER_RENDER_PROFILE=yes SMOKE_BUILDER_ROUNDS=30 SMOKE_EXPECT_DRAFT=yes SMOKE_EXPECT_TIMER_CLEANUP=yes node test/builder-performance.cjs` parancsot a frontend könyvtárában. A képpróba `SMOKE_BUILDER_IMAGE_UPLOAD=yes` változóval kapcsolható be. A diagnosztikai heap-pillanatképek külön futásban, egy meglévő `SMOKE_BUILDER_HEAP_SNAPSHOT_DIR` könyvtárba menthetők. A célméretet a `SMOKE_BUILDER_SIZE` paraméter rögzítheti.

Futtasd a PostgreSQL 15 konténert `shared_preload_libraries=pg_stat_statements` beállítással és a Redis 7 konténert külön, csak loopback portokra kötve. Használj minden módhoz saját üres, frissen migrált `codex_phase27<mod>perf` adatbázist, benne `CREATE EXTENSION pg_stat_statements` kiterjesztéssel. Redisből módonként új, üres tesztpéldányt vagy saját üres DB0-t használj. Az alapértelmezett két API-port 4055 és 4056. Párhuzamos ismétléshez adj módonként eltérő `PERF_BASE_PORT` értéket (4055, 4065, 4075), külön konténerpárokat és azonos méretű CPU-készleteket. Ellenőrizd a tényleges affinitást a folyamatok `/proc/<pid>/status` fájljában. A `taskset --cpu-list <mag> node ...` paranccsal indított terhelő két backend-gyermekfolyamata örökli az affinitást. A szokásos helyi `DATABASE_*`, `REDIS_*` és `SMTP_HOST=127.0.0.1` változók mellé szintetikus JWT-konfiguráció kell. A harness `NODE_ENV=test` mellett használható helyi TLS nélküli függőségekkel.

```sh
cd Backend
npm run build
npm run db:migrate
PERF_SYNTHETIC=yes STRIPE_SECRET_KEY=sk_test_local_placeholder \
  PERF_REQUIRE_COLD=yes PERF_PG_STATEMENTS=yes PERF_MODE=off \
  PERF_STEADY_CLIENTS=10 PERF_STEADY_SECONDS=1800 \
  node test/performance/mixed-soak.cjs > phase27-off.jsonl
```

A helyi PostgreSQL-en a futás után a `test/performance/soak-payment-audit.sql` olvasási próba ellenőrzi a fizetési szándékokat és az ismételt webhookokat. A helyi számlázói mockban a fizetett rendelések számlázásra kész állapotig jutnak. Ismételd meg a parancsot `redis` és `local` móddal. Az előméréshez `PERF_QUICK=yes PERF_STEADY_SECONDS=18` tartozik. A JSONL HTTP-statisztikái a választest elolvasásáig tartó időt mutatják. A bájtszám a HTTP-kérés és -válasz törzsének együttes UTF-8 mérete, a fejlécek és a kapcsolatkeretezés nélkül. Az üzleti művelet minden részlépést magában foglal. Külön sor rögzíti minden szakasz műveletenkénti eloszlását. A mintavétel normál GC mellett fut. A helyreállás végén egy külön, jelölt kényszerített GC-minta készül. A legtöbb erőforrásmutató öt másodpercenkénti pillanatfelvétel.
