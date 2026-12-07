# 14. fázis – Gyorsítótárazás és teljesítmény

Kiindulás `0907de1fafdd41f6fcfef7f401aab6dcb6130933`. Node 24.22.3, PostgreSQL 15, Redis 7, Next.js 16.4.6 és Chromium 156 futott egy megosztott gépen, elkülönített szintetikus adatbázissal és helyi Redis-konténerekkel.

## AUD-077 – A termékrészlet célzott betöltése

A termékrészlet letöltötte a bolt teljes katalógusát, majd a nyilvános kliens egy külön, JWT-t igénylő termékvégpontot is hívott. A `GET /store/:id?productId=…` és a `GET /store/by-slug/:slug?productId=…` azonos publikus válaszformájában csak a kért bolt és a hozzá tartozó kiválasztott termék szerepel. Idegen vagy hiányzó terméknél üres a terméktömb. A teljes katalógus alapértelmezése, a UUID-s boltfeloldás, az `includeProducts=false` és az eredeti termékprojekció megmaradt. A böngésző átmenetileg régebbi API-példány által küldött tömbből is az URL-ben szereplő azonosítót választja. Az új olvasás PostgreSQL-ből szolgál ki, cache nélkül.

Négy váltakozó mérés módonként, két bolt, boltonként 1000 termék azonos hosszú leírással. A táblázat négy sorozat mediánja. Kliensenként három termékmegnyitás történt. A régi folyamatot a teljes boltválasz és az utána érkező vendég termékkérés együttes ideje adja.

| Kliens | p50 / p95 / p99, ms (régi → új) | Művelet/s | SQL/művelet | Választest/művelet, bájt |
| ---: | --- | ---: | ---: | ---: |
| 10 | 206,1 / 307,9 / 495,7 → 9,6 / 53,5 / 58,5 | 42,9 → 449,5 | 2 → 1 | 1 299 158 → 1 519 |
| 25 | 445,3 / 935,5 / 1006,1 → 11,9 / 63,5 / 69,4 | 47,9 → 902,0 | 2 → 1 | 1 299 158 → 1 519 |

A várt 401 a régi vendégfolyamat része, üzleti műveleti hiba egyik sorozatban sem volt. 25 kliensnél a backend-CPU 1986,5 → 175,2 ms, a sorozat utáni RSS 405,3 → 170,5 MiB, a kényszerített GC utáni heap 49,0 → 48,6 MiB volt. A közvetlen `EXPLAIN (ANALYZE, BUFFERS)` a teljes join 1000 sora helyett egy sort mutatott. A minta szerveroldali ideje 1,747 → 0,098 ms. A célzott terv a meglévő slug- és termék-PK-indexet használta. Az HTTP-különbségbe az ORM-hidratálás és az adatátadás is beleszámít. Az optimalizálás minden környezetben aktív. A Chromium vendégcélzott kérést, a PostgreSQL HTTP-próba a változatlan termékformát, az idegen bolti ID-t és az érvénytelen vagy ismételt szűrőt ellenőrzi.

## AUD-078 – Opcionális, korlátos lokális katalóguscache

A `GET /page/store/:storeId` és a `GET /component/page/:pageId` a PostgreSQL által ugyanazon lekérdezésben visszaadott globális és erőforrás-verzió alapján keres. A Redis-kulcs formája `catalog:v2:{epoch:-:scope:revision}`. A `scope` a kisbetűs, UUID-s bolt- vagy oldalútvonal. E két kezelő nem használ query-, nyelvi vagy személyes változatot. A szolgáltatás ismeretlen hatókört és hibás eredményt nem tárol. A Redis-érték TTL-je 60 s, a Redis-lease 5 s, a maximális érték 1 MiB. A PG-verzió szerinti kulcsot az opcionális folyamatonkénti LRU is használja. Az LRU lejárata 3 s, amit a találat nem hosszabbít meg. A korlát 128 elem, illetve 8 MiB UTF-8 payload. A teljes V8 memória tartalmazza a karakterláncok és a map járulékos költségét.

A lokális találat csak PostgreSQL-verzióellenőrzés után szolgálható ki. A Redis megosztott feltöltési koordinációja megmarad. Az LRU kizárólag érvényes Redis-értéket vagy sikeresen közzétett feltöltést vesz át. A PostgreSQL vagy Redis hibájánál élő olvasás következik. A tartalmi commit után a régi verziójú lokális és Redis-kulcsok elérhetetlenné válnak, amíg lejárnak. Az átállás során a már létező Redis oldal- és komponenskulcsok formátuma kompatibilis. A kétpéldányos próba mindkét konfigurációban ellenőrzi az egyetlen hideg feltöltést, a tenantelkülönítést, a rollbacket, a megszakított Redis mellett elfogadott Builder-írást, a megmaradó régi adatot, a párhuzamos feltöltést, a kézi invalidálást és a tokenvisszavonást.

### Mért olvasás és vegyes terhelés

Két tenant 50 és 500 blokkos oldallal. Négy váltakozó sorrendű sorozat módonként, kliensenként három olvasás. A hideg próba minden sorozatban külön PostgreSQL-revízióval indult. A késleltetés a helyi TCP-proxy hozzáadott késleltetése irányonként. A terhelési jegyzőkönyv a három percentilist, az áteresztést, a hibákat, a találatokat, a PG-utasítások, kapcsolatok és mintavételezett zárvárakozások számát, valamint a Redis-parancsokat, szervermemóriát és bájtforgalmat tartalmazza. A Redis INFO saját forgalma benne van a bájtértékben. A CPU, heap és RSS az API-folyamatra vonatkozik. A hosztolt PostgreSQL CPU-ja és a teljes PG hálózati forgalom külön mérendő.

| PG/Redis többlet, ms | Kliens | Mód | p50 / p95 / p99, ms | Kérés/s |
| --- | ---: | --- | --- | ---: |
| 0/0 | 25 | ki / Redis / lokális | 51,1 / 183,3 / 203,3 · 53,2 / 85,0 / 89,9 · 28,4 / 94,0 / 109,0 | 306,9 / 409,9 / 516,9 |
| 0/0 | 100 | ki / Redis / lokális | 50,9 / 680,0 / 784,4 · 53,0 / 458,3 / 512,2 · 27,0 / 363,7 / 406,6 | 353,9 / 517,7 / 660,3 |
| 4/0 | 25 | ki / Redis / lokális | 90,3 / 136,1 / 158,6 · 51,5 / 81,2 / 89,2 · 42,0 / 84,8 / 88,0 | 225,9 / 414,8 / 441,0 |
| 1/5 | 25 | ki / Redis / lokális | 86,6 / 147,8 / 158,1 · 57,0 / 76,1 / 87,9 · 38,9 / 64,4 / 73,1 | 231,3 / 407,0 / 547,9 |
| 0/0, vegyes | 25 | ki / Redis / lokális | 59,4 / 180,8 / 204,4 · 67,4 / 220,1 / 248,0 · 48,6 / 99,1 / 102,5 | 276,9 / 239,6 / 416,5 |

A meleg sorozatokban cache mellett 100% a találat és mindegyik módban 1 SQL jut egy olvasásra. A találatnál a nagy komponenslista helyét egy rövid PG-verziólekérdezés veszi át. Egy lokális `EXPLAIN ANALYZE` mintában a két revíziós sor lekérdezése 0,025 ms, az 500 blokk olvasása 0,694 ms volt, az ORM és a hálózat idején felül. A lokális réteg a 25 klienses meleg sorozatok 75 Redis-olvasását kiváltotta, ez hozzávetőleg 8,72 MB-tal kevesebb Redis-forgalom. Száz kliensnél 300 parancsot és mintegy 35,3 MB-ot váltott ki. Az átadott HTTP-válaszméret azonos maradt. A helyi Redis teljes folyamatmemóriája a meleg méréssorozatban a minták szerint körülbelül 6,3–9 MiB volt, benne korábbi, TTL-re váró revíziókkal. A száz klienses próba API CPU-ideje 1239,8 / 898,5 / 655,2 ms, RSS-e 271,8 / 230,0 / 201,7 MiB, GC utáni heapje 49,3 / 46,8 / 49,2 MiB. A PG-kapcsolatok megfigyelt csúcsa 11, zárvárakozást a minták nem jeleztek.

Hidegen 0/0 ms esetén az első olvasás mediánja 11,2 / 22,8 / 21,1 ms. A feltöltési költség az epoch-olvasással és Redis lease-szel együtt jelentkezik. A vegyes mérés sorozatonként három tranzakciót futtatott az egyik oldalon és egyet a másikon. A cache-találati medián Redisnél 60,5/75, a lokális réteggel 71/75, a hideg olvasás miatti SQL-szám mediánja 86, illetve 79 a cache nélküli 75 mellett. Az írási maximum sorozatonkénti mediánja 11,1 / 10,6 / 8,9 ms. Ennek szórása és az egyfolyamatos terhelés alapján az írás gyorsulása továbbra is nyitott. A vegyes tesztben a Redis önmagában lassabb volt a cache nélküli kiszolgálásnál. Meleg cache mellett kis hálózati késleltetésnél két profilban a lokális mód p95-e magasabb volt a csak Redis módénál. Minden próba hibaaránya 0%.

A platform production alapértéke továbbra is `CATALOG_CACHE_ENABLED=false`. A `CATALOG_LOCAL_CACHE_ENABLED=true` szintén külön opt-in, és a katalóguscache engedélyezése mellett hat. A stock és a platformbeállítás PostgreSQL-ből olvasható, a böngészős válaszok `no-store` fejlécet kapnak. A termékkulcsokhoz tartozó migrált írási triggerek megmaradtak, hogy az átmenetben egy korábbi API-példány is konzisztens maradjon. A triggerköltség eltávolítása csak az összes példány frissítése és írási profilozás után vizsgálandó.

## AUD-079 – Platformbeállítások és aktuális készlet

A gyorsítótárazott legacy terméklista aktuális készletet is tartalmazott. A lista most a meglévő guardok után PostgreSQL-t olvas. A platformbeállítások korábban határozatlan ideig a folyamatmemóriában maradtak. Két API-példányon a karbantartási üzenet módosítása után azonnal látszott az új beállítás. A módosítás csak a kért oszlopokat írja, így egy másik mező párhuzamos módosítását nem írja felül. A karbantartási guard, boltnyitás és kampánykorlát hiteles adatot kap, ennek ára a singletonos PostgreSQL-olvasás. Ehhez külön terhelési profil szükséges. A készlet- és beállításválaszok változatlan API-szerződésűek.

## AUD-080 – Cache-leltár és döntések

| Modul, végpont vagy réteg | Ismétlődés, változás és konzisztencia | Réteg, hatókör, invalidálás, döntés |
| --- | --- | --- |
| Oldal, komponens, storefront és Builder | Ismételt olvasás, gyakran mentett bolt és ritkán módosított oldal egyaránt. A publikált módosítás a következő olvasásban látható. | Az AUD-078 Redis- és lokális szabályai. Page kulcs boltonként, komponens kulcs oldalanként. Létrehozás, módosítás, költöztetés, tömeges Builder-mentés, törlés és csonkolás tranzakciós verzióval. Production opt-in, hosztolt kapacitásmérés szükséges. |
| Store, slug/UUID és téma, termékkategóriák | A bolt és kategória ritkábban változik, de a közös boltválasz élő készletet és árat is hozhat. A slug átnevezhető. | PostgreSQL és meglévő index, célzott termékrészlet AUD-077. Publikus kategória, külön téma és slug cache csak mezőnkénti konzisztencia, verziózási költség és hosztolt haszon mérése után. |
| Terméklista, részlet, kereső és kuponválasztó, piactéri feed, nyilvános értékelési összesítés | Gyakori ár-, készlet- és értékelésváltozás. Szűrés és lapozás nagy kulcsszámot hozna. A piactéri ár és elérhetőség szintén számít. | PostgreSQL és lapozás. Kezelői és legacy tömb megtartva. Termékrácsnál és kuponválasztónál célzott tömb vagy szerverkeresés mérendő. Értékelés publikussága és moderációja azonnali, külön cache előtt írási invalidálási leltár kell. |
| Analitika, bolti és admin dashboard | Költséges aggregációk és időablakok. A tenant, szerep és legújabb rendelési állapot meghatározó. | Az aggregáció közvetlen PostgreSQL-ben fut. Megengedett üzleti késleltetés kijelölése, admin és tulajdonosi minták, keresés és késői oldalak terve szükséges. |
| Rendelés, checkout, készletfoglalás, kupon, fizetés, számlázás, webhook, szállítás | Eseményenként változó, azonnali állapot és üzleti idempotencia. | Hiteles tranzakciós műveletek gyorsítótárazott válasz nélkül. |
| Auth, felhasználó, csapat, személyes profil és értesítések | Azonnali szerep- és tokenvisszavonás, egyedi számlálók, saját rögzített címzettek. | JWT-, felhasználó- és tagságellenőrzés, PostgreSQL postaláda. A külön Redis rate limit vezérlőállapot, timeoutnál fail-closed. Személyes megosztott cache nem indokolt. |
| Pluginkatalógus, telepített plugin és szolgáltatói hívás | A globális aktív lista ritkán változik, az admin és a bolti nézet eltér. A letiltás, a konfiguráció és a titkok védelmet igényelnek. | Külön lekérdezések és no-store. Mért igény esetén csak aktív, minimális katalógusprojekció vizsgálandó, tranzakciós verzióval. |
| Platformbeállítás, health, napló, audit és export | Kevés globális beállítás, azonnali admin változások. A health és a napló az aktuális állapotot tükrözi és érzékeny lehet. | Élő PostgreSQL/Redis-ellenőrzés, lapozott naplók. Rendszerbeállítás AUD-079. Az üzemeltetési visszaállítás és az export külön kapacitásprofillal mérendő. |
| Next.js shell, statikus fájlok, képek és kliensoldal | A Next build hash-elt fájljai változatlan erőforrások. A shop, termékrészlet és checkout üzleti adatai kliensoldalon érkeznek. A vevő kosara boltonkénti helyi tár, a storefront megnyitott oldalai navigáción belüli komponensállapotot használnak. | Meglévő Route Cache a statikus oldalszerkezethez. A production build helyi HTTP-próbájában a hash-elt JS `public, max-age=31536000, immutable`, a dinamikus shop route `private, no-cache, no-store, max-age=0, must-revalidate` választ adott. Új Next Data Cache, ISR vagy CDN üzleti adatcache nem indokolt verzióhoz kötött újraérvényesítés nélkül. Fiók és bolt kezelői adatai az API-jogosultság állapotát követik. Képek esetén a külső erőforrás cache-szabályát a képet kiszolgáló szerver határozza meg. Képcache előtt a szolgáltatói költség, LCP és egyedi URL-k ellenőrzése szükséges. |

Az auditmérések a két kiválasztott felhasználói művelethez tartoznak. A többi jelöltnél hálózati vagy memóriaelőny számot külön mérés nélkül nem adok meg. Magas prioritású a hosztolt katalóguspróba és a storefront termékrács célzott betöltése. Közepes prioritású az analitika frissességi követelménye és a rendezett, szűrt listák PostgreSQL-profilja. Alacsony prioritású a pluginkatalógus, a különálló referenciaadat és a CDN-en érvényesített saját képváltozat.

### Reprodukció és üzemeltetés

A backendből build és migráció után külön szintetikus, `codex_*perf` nevű PostgreSQL-adatbázisba és külön Redisbe futtatható. A programok adatot hoznak létre. A recovery megszakítja az adott teszt-Redis kiszolgálását, ezért kizárólag eldobható példányon futtatható.

```sh
PERF_SYNTHETIC=yes PERF_PRODUCT_DETAILS=yes node test/performance/catalog-load.cjs
PERF_SYNTHETIC=yes PERF_COMPARE_LOCAL=yes node test/performance/catalog-load.cjs
PERF_SYNTHETIC=yes PERF_MIXED=yes node test/performance/catalog-load.cjs
CATALOG_LOCAL_CACHE_ENABLED=true PERF_SYNTHETIC=yes node test/performance/catalog-recovery.cjs
CATALOG_LOCAL_CACHE_ENABLED=false PERF_SYNTHETIC=yes node test/performance/catalog-recovery.cjs
```

A `CATALOG_CACHE_METRICS=true` kapcsoló 60 másodpercenként kumulatív, példányonkénti összesítést ír. Külön számláló van az oldalra és komponensre, a lokális és Redis-találatra, a félrehagyott cache-olvasásra, hibára, sikeres feltöltésre és a feltöltések összidejére. A kézi invalidálás műveletszáma, a lokális elemszám és payloadméret is szerepel. Az automatikus verzióváltások költsége továbbra is PG-ben figyelendő. Az `X-Cache` a kiszolgálás HIT/MISS jelzője. A mérések és naplók nem tartalmaznak tenant-, felhasználó- vagy erőforrás-azonosítót.

Hosztolt engedélyezés előtt azonos fixture-rel, váltakozó sorrendben futtasd külön a kikapcsolt, Redis és Redis+lokális módot több backendpéldányon, a tényleges hálózati késleltetés, eltérő tenantméret és valós írási arány mellett. Választási feltétel az ismétlődő p95 és átviteli előny, vállalható p99, nulla konzisztenciahiba, kontrollált kulcsszám és memória, valamint a pool- és írási zárterhelés ellenőrzése. Visszaállításkor a `CATALOG_LOCAL_CACHE_ENABLED=false` lekapcsolja a helyi réteget, a `CATALOG_CACHE_ENABLED=false` minden példányon visszavisz a PostgreSQL-olvasáshoz. A biztonságkritikus limiter külön működik.

## Regresszió

Sikeres a backend 68 egységtesztcsomagja (1717 teszt), 39 PostgreSQL–Redis E2E teszt 128/133 megfigyelt HTTP-útvonallal, 11 frontend Node-teszt, mindkét Chromium-csomag, mindkét production build és TypeScript-ellenőrzés. A két production függőségi audit nulla ismert jelzést adott. Új sémaváltozás nem készült. Friss adatbázison hat migráció futott le, ismétléskor nem volt függő migráció, a sémaellenőrzés mindkét szintetikus adatbázison sikerült. A kétpéldányos helyreállítási program Redis és Redis+lokális módban is sikeres.

## 15. fázis

A három mód időbélyegzett vegyes profilja, a V8 LRU-telítési próba és a meglévő termék-UPDATE trigger költsége külön mérést kapott. Mindkét production cache-kapcsoló alapból kikapcsolt. [Tartós stabilitási audit](CODEX_LONG_TERM_STABILITY_AUDIT.md)

## 16. fázis

A Builder-vázlat tárolása IndexedDB-ben történik. A kézi publikálás PostgreSQL-revízióval védi a mentést, a storefront cache továbbra is a commitolt adatok szerint frissül. [Builder-audit](CODEX_BUILDER_ENHANCEMENT_AUDIT.md)

## 17. fázis

A storefront célzott, uncached kártyavégpontja megtartja a 14. fázis egytermékes részletlekérését. A kétpéldányos vizsgálat igazolta a friss árat, a tenantelkülönítést és a régi cache érvénytelenítését. [Frontend teljesítményaudit](CODEX_FRONTEND_PERFORMANCE_AUDIT.md)

## 18. fázis

A kétpéldányos invalidálási, tenant- és régi kulcsos kiesési regresszió külön futott Redis és Redis+LRU módban. A termékrács 101 kártyán is megőrizte a célzott kéréseket. [Tesztlefedettségi audit](CODEX_TEST_COVERAGE_AUDIT.md)

## 27. fázis

Az A/B/C helyi összevetés legalább két alkalmazáspéldánnyal, azonos szintetikus profillal fut. A Redis és a helyi LRU mért határai, a kísérleti eredmények és a hosztolt ellenőrzés feltételei a 27. fázis jelentésében találhatók. [Tartós terhelési és stabilitási audit](CODEX_FINAL_LOAD_AND_STABILITY_AUDIT.md)
