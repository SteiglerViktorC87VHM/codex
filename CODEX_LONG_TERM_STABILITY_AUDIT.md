# 15. fázis – Tartós terhelés és üzembiztonság

Kiindulás `2c210268cce071d5f4e89f1fddd30d10bcb958f3`. Node 24.22.3, PostgreSQL 15.20, Redis 7, Next.js 16.4.6 és Chromium 156 futott elkülönített szintetikus környezetben. A futtató CPU-kvótája négy mag, memóriakorlátja 32 GiB. Két API-folyamat használta ugyanazt a helyi PostgreSQL- és Redis-példányt. A különböző cache-módok adatbázisai azonos méretű fixture-ből indultak. A build és néhány rövidebb ellenőrzés ugyanezen a futtatón futott, ezért a helyi sorrend és szórás a mérések része.

## AUD-081 – A PostgreSQL-readiness Promise-felhalmozódása

Egy elakadt kapcsolat lekérdezését a provider megosztotta, de minden próba új határidőt kapcsolt a még függő Promise-hoz. A határidő letelte után a reakciók a PostgreSQL-válaszig megmaradtak. A javítás közössé teszi magát az 1200 ms-os határidőt is. A lejárat után az új readiness kérések gyorsan kapnak 503-at, amíg az eredeti próba le nem zárul. A Redis saját időkorlátja megmaradt.

| Strukturált próba | Eredeti build | Javított build |
| --- | ---: | ---: |
| Próbák egy elakadt PG-lekérdezésre | 6000 | 6000 |
| A függő Promise-ra regisztrált további reakció | 6000 | 0 |
| Kényszerített GC utáni heap különbsége | 2 070 304 bájt | 91 176 bájt |
| A 6000 próba futási ideje az első timeout után | 7237 ms | 10 ms |

A helyreállítás után mindkét változat új lekérdezéssel jelentett készenlétet. Az idő és a heap a célzott in-process minta adata. Az elakadt adatbázis-lekérdezés kapcsolata a válasz vagy a kapcsolat lezárásáig foglalt lehet.

## AUD-082 – A Builder visszajelzési időzítőjének felszabadítása

A mentés, oldallétrehozás és oldaltörlés korábban külön, unmount után is futó időzítőt indított. A visszajelzés megjelenítéséhez kötött effect az időzítőt új visszajelzéskor és oldalváltáskor törli. A visszajelzési időtartamok megmaradtak.

A Chromium production próbában 50, 200 és 500 blokkos oldalon négyszer történt szerkesztés, mentés, újratöltés nélküli navigáció a termékek oldalára és storefront megnyitás. A mentési időzítő az eredeti buildben 12/12, a javítottban 0/12 alkalommal maradt aktív az átmenet után. 500 blokknál a kényszerített GC utáni heap az átmenet után 4,9 MiB-ról 4,6–4,7 MiB-ra változott, 132 DOM-csomóponttal és 344 eseményfigyelővel. A javított futás egyes átmeneteiben egy leválasztott DOM-gyökér látszott. A következő storefront-mintában nulla leválasztott gyökér szerepelt. A hálózati számláló közvetlenül az átmenet után tipikusan két függő Next-kérést mutatott. A memória többi nézete és a két Chromium-csomag külön ellenőrzi a boltváltást, drag-and-dropot, blokkkezelést, kosarat, checkoutot és kijelentkezést. Ezekhez külön ismételt, folytonos, hosszabb időprofil nyitott.

## AUD-083 – Két tenant vegyes terhelése és a három cache-mód

A két tenant 50 és 500 termékkel és Builder-blokkal, valamint 100 és 1000 előzetes rendeléssel indult. A storefront művelet a bolt metaadatait olvassa. A teljes termékrács terhelése külön profilban mérendő. A tervezett arány 25% storefront, 18% termékrészlet, 8% kategória, 12% szűrt és lapozott kezelői terméklista, 12% komponensolvasás, 5% checkout, 5% rendeléskezelés, 5% analitika, 5% értesítési postaláda, 2% marketingállapot és 3% Builder-mentés. Mindkét bolthoz egyszeri kampány és egy idegen tenantnak szóló negatív próba tartozik. A rendelések egy része újraküldés, státuszváltás vagy kétszer beküldött szintetikus Stripe-callback. A kártyás fixture helyben készíti elő a fizetéshez rendelt készletfoglalást. A számlázói és levélküldő providert a terhelőprogram memóriabeli mockkal helyettesíti.

A 10, 25 és 50 klienses rámpa után a program rövid 100 klienses csúcsot futtatott. Módonként körülbelül 180 s egyenletes terhelés következett 25 klienssel, majd kérésmentes helyreállási szakasz és kényszerített GC. A program hibaszám, memória- és tárhelyhasználat alapján megszakítható. A hosszabb, 30 perces folyamatos méréshez állítható az időtartam. A három itteni ismétlés az összes elvégzett művelettel és a tényleges időtartammal együtt értelmezendő.

A mért szakaszok összesen 11,8 percig futottak, 130 792 üzleti művelettel és 134 714 HTTP-kéréssel. A rámpa és a tétlen szakasz is beleszámít. Az egyenletes szakasz üzleti művelet/s értéke az egy- és többkéréses műveleteket egyaránt egy egységnek számolja.

| Mód | Egyenletes szakasz, s | HTTP-kérés | Művelet/s | p50 / p95 / p99, ms | Katalógus-találat | Hiba |
| --- | ---: | ---: | ---: | --- | ---: | ---: |
| off | 180,6 | 33261 | 178,9 | 4,9 / 39,8 / 101,0 | – | 0 |
| redis | 180,3 | 34504 | 185,8 | 3,3 / 19,8 / 41,2 | 81,3% | 0 |
| local | 180,3 | 34443 | 185,5 | 3,3 / 21,3 / 42,6 | 81,3% | 0 |

| Mód | 100 kliens p95, ms | Egyenletes API CPU, mag | RSS-csúcs példányonként, MiB | Heap GC után, két példány, MiB | PG kapcsolatcsúcs | Zárvárakozó kapcsolatcsúcs | Idle in transaction csúcs | Deadlock | Redis csúcs, MiB | Redis kulcscsúcs | Lejárt Redis-kulcs |
| --- | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| off | 251,1 | 0,48 | 382,8 | 46,3 / 46,3 | 21 | 8 | 3 | 0 | 1,1 | 0 | 0 |
| redis | 72,5 | 0,42 | 283,6 | 46,6 / 46,6 | 21 | 1 | 2 | 0 | 19,1 | 401 | 854 |
| local | 82,9 | 0,42 | 296,4 | 52,6 / 52,5 | 21 | 1 | 2 | 0 | 19,1 | 394 | 1007 |

A heap a terhelés megszűnése utáni kényszerített GC utáni állapot. Az RSS plafon mérési csúcs, tartalmazza a futtató által megtartott memóriát is. Az egyenletes szakasz API-CPU magértéke a két folyamat összesített user és system CPU-idejéből számolt átlag. A PostgreSQL kapcsolat- és zárértékek öt másodpercenkénti minták, a megfigyelő kapcsolat is számít. A mintákban a hosszú tranzakciók legnagyobb száma 0. A helyreállás után egyik módnál sem volt záron várakozó vagy nyitott tranzakcióval tétlen kapcsolat. A cache-verziótábla soraiban nem mértem növekedést ebben a rögzített hatókörű fixture-ben. A Redis lejárati számláló delta, így a korábbi módból megmaradt kulcsok lejáratát is tartalmazhatja. Az összevetés egy futás módonként. A hosztolt eltérő hálózati késleltetésre a 14. fázis rövid próbája ad külön mérést.

Összesen 6 543 új rendelés és ugyanennyi idempotenciakulcs szerepelt az adatbázis-ellenőrzésben. A tesztadatbázisok teljes rendelésállománya az előzetesen betöltött sorok levonása után ugyanezt adta. 1 308 ismétlés a már létrehozott rendelést adta vissza. A 726 kétszer beküldött kártyás esemény rendelésenként egyetlen számlázói mockhívást indított. A módonkénti kiszállított rendelések 369 / 397 / 396, az egyszer használható kupon beváltása 1 / 1 / 1. Negatív készlet, hátramaradt kártyás foglalás és függő cache-revízió nem maradt. [Géppel feldolgozható minták](CODEX_LONG_TERM_STABILITY_METRICS.jsonl)

Az üzleti ellenőrzés közvetlenül PostgreSQL-ben vizsgálta a készletet, a checkout-kulcsokat, a kártyás tranzakciók állapotát és foglalásait, az egyszer használható kupon felhasználását, a módosított rendelésállapotot, a két kampányt és a befejezett cache-verziók gyűjtőtábláját. A kétszer érkező jóváhagyási webhookok egy-egy számlázói mockhívást eredményeztek. A párhuzamos, két külön oldalt érintő Builder-mentés a PostgreSQL tartalmát és mindkét publikus olvasást ellenőrzi. A teljes tartalmi összevetést, rollbacket, idegen tenant elutasítását és tokenvisszavonást a kétpéldányos helyreállítási program és a HTTP-regresszió külön ellenőrizte.

A lokális LRU telítési mikromérésében 160 különböző 80 KiB-os payloadból legfeljebb 102 elem és 8 364 918 payloadbájt maradt a cache-ben. Kényszerített GC után a heap növekménye 8 490 768 bájt, a cache lezárása után 96 288 bájt volt. Az egységteszt külön ellenőrzi a 128 elemes korlátot és a TTL érvényesülését. A 3 s TTL a hozzáférést szabályozza. A lejárt LRU-bejegyzést a következő megfelelő keresés vagy a méretkorlát üríti. A mérések alapján a TTL-ek és limitek termelési átállítása nem indokolt. Mindkét katalóguscache-kapcsoló production alapértéke kikapcsolt, a hosztolt, hálózati késleltetést is tartalmazó ismétlés kiadási feltétel.

## AUD-084 – Függőségi kiesés és helyreállás

Két API futott a PostgreSQL helyi TCP-proxyja mögött. A PostgreSQL-válaszok felfüggesztésekor 24 párhuzamos readiness kérés 503-at kapott, legfeljebb 1218 ms alatt. A már lejárt próba újabb lekérése 3 ms volt. A válaszok felengedése után mindkét példány 3 ms alatt állt készenlétbe. A kapcsolatok eldobásakor 3–5 ms alatt érkezett 503, a hálózat visszaengedése után 19–21 ms alatt a következő sikeres minták. A külön teszt-Redis szüneteltetésekor a readiness 1004 ms, a biztonságosan elutasított login 1015 ms alatt adott 503-at. A szünet feloldása után 7–11 ms alatt ismét sikeres volt a readiness. Az egyik API újraindítása 1144 ms alatt ért a readinessig. A másik példányon mind a 115 mintavételezett liveness sikeres volt.

A korábbi helyreállítási forgatókönyv a elkülönített Redisben megmaradt régi cache-kulcs mellett ellenőrizte a friss tartalmat és az írással átfedő feltöltést. A szintetikus átfedésben félbeszakított Builder-tranzakció és ismételt checkout a megfelelő regresszióban szerepel. A proxypróba folyamatos liveness mellett futott. A teljes vegyes csúcs alatti szolgáltatói hiba, helyi és hosztolt hálózati késleltetés teljes keresztszorzata nyitott.

## AUD-085 – PG-triggerek és adatbázis-takarítás

Négy kliens ugyanazon tenant külön termékeit írta, nyolc váltakozó sorozatban sorozatonként 800 autocommit frissítéssel. A már migrált termék-UPDATE trigger mellett és az elkülönített tesztadatbázisban ideiglenesen kikapcsolva 870,75 és 1545,65 frissítés/s volt a négy futás mediánja. A p95 10,85 és 7,04 ms. A kompatibilitási trigger a rollout idejére megmarad, míg verziózott termékkulcsot olvasó korábbi példány létezhet. A teszt saját adatbázisának triggerét visszakapcsolja. A migráció és az üzleti kód termékírási viselkedése változatlan.

A JWT-kijelentkezés HTTP-regressziója külön ellenőrzi, hogy a takarítás eltávolítja a lejárt lenyomatot, az aktív visszavonást megőrzi. Az alkalmazás kijelentkezéskor legfeljebb 500 sort töröl. Hosszabb kijelentkezésmentes időszak, audit/webhook retenció, autonóm PostgreSQL memória és VACUUM méretezése, késői listalapok, részszavas keresés, célzott storefront termékrács, kupontermékválasztó és nagy tömegküldés külön profilt igényel.

## Reprodukció és regresszió

A backend szintetikus terhelése csak loopback adatbázis-, SMTP- és Redis-eléréssel, `codex_phase15*perf` adatbázisban és helyi dummy Stripe-konfigurációval fut. Külön eldobható PostgreSQL-adatbázist használj módonként. A kiesési teszt kizárólag saját Redis-példányon futtatható. A programok JSON sorokba írják a mintákat.

```sh
npm run build
npm run db:migrate
PERF_SYNTHETIC=yes PERF_MODE=off PERF_STEADY_SECONDS=180 node test/performance/mixed-soak.cjs
PERF_SYNTHETIC=yes PERF_MODE=redis PERF_STEADY_SECONDS=180 node test/performance/mixed-soak.cjs
PERF_SYNTHETIC=yes PERF_MODE=local PERF_STEADY_SECONDS=180 node test/performance/mixed-soak.cjs
PERF_SYNTHETIC=yes node test/performance/dependency-recovery.cjs
PERF_SYNTHETIC=yes node test/performance/product-trigger-cost.cjs
node --expose-gc test/performance/readiness-stall.cjs 0
node --expose-gc test/performance/cache-lru-memory.cjs
```

A triggerpróba konkrétan a `codex_phase15triggerperf` adatbázist igényli. A frontend könyvtárban a production build és a Chromium előkészítése után `SMOKE_SYNTHETIC_DB=yes SMOKE_BUILDER_NAVIGATION=yes SMOKE_BUILDER_ROUNDS=4 SMOKE_EXPECT_TIMER_CLEANUP=yes node test/builder-performance.cjs` futtatandó.

Átment 1717 backend egységteszt, 39 PostgreSQL–Redis E2E teszt 128/133 megfigyelt HTTP-útvonallal, 11 frontend Node teszt, mindkét production build és TypeScript-ellenőrzés, mindkét Chromium-csomag, valamint a friss és ismételt migráció és sémaellenőrzés. Új séma nem készült. Az aktuális frontend production dependency audit 0, a backend audit 4 közepes bejegyzést jelzett ugyanazon tranzitív `glob@14.0.2` advisory láncában. Az npm automatikus javítást nem jelzett. [Advisory](https://github.com/advisories/GHSA-qxr8-q827-836c)

## 17. fázis

A Builder ismételt szerkesztési, mentési és kliensoldali navigációs próbája nem talált visszamaradt mentési időzítőt. Az új kártyavégpont mellett a kétpéldányos Redis-kiesési teszt sikerült. A hosszú, több útvonalat váltó böngészős terhelés külön mérésre vár. [Frontend teljesítményaudit](CODEX_FRONTEND_PERFORMANCE_AUDIT.md)

## 18. fázis

A kétpéldányos Redis- és Redis+LRU-próba, valamint a PostgreSQL-proxy lassítása, megszakítása és helyreállása újra sikeresen lefutott szintetikus környezetben. [Tesztlefedettségi audit](CODEX_TEST_COVERAGE_AUDIT.md)

## 20. fázis

A 1804 másodperces stabil szakasz, a külön Redis és LRU összehasonlítás, a GC utáni memória és az adatbázis-invariánsok az AUD-109-ben követhetők. A production alapbeállítás változatlan. [Aktuális mérés](CODEX_REMAINING_IMPROVEMENTS_AUDIT.md#aud-109--böngészős-és-tartós-teljesítmény)

## 27. fázis

A kétpéldányos vegyes terhelés és az öt párhuzamos üzleti olvasással kísért helyi PostgreSQL- és Redis-leállítás aktuális eredményeit a 27. fázis tartalmazza. [Tartós terhelési és stabilitási audit](CODEX_FINAL_LOAD_AND_STABILITY_AUDIT.md)
