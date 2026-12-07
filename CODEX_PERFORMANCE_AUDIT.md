# 6. fázis – Teljesítmény és skálázhatóság

A mérés kiindulópontja a `c17952c64fd96458c607b6865c3e343103f5102c` commit. A módosítások a `codex/audit-phase-3` ágon készültek.

| Azonosító | Állapot | Megállapítás és eredmény |
| --- | --- | --- |
| AUD-028 | Javítva | A saját értesítések és a webhooknapló első lapja nagy táblarészt olvasott és rendezett. A `1764100000003` migráció két összetett B-tree indexet ad hozzá. A jogosultsági feltételek, a lapozás és a visszaadott adatok változatlanok. |
| AUD-029 | Javítva | A checkout a bolt azonosításához letöltötte a teljes katalógust. A két publikus boltkeresőn az explicit `includeProducts=false` csak a bolt és a nyilvános konfiguráció betöltését kéri, üres `products` tömbbel. Az alapértelmezett válasz továbbra is tartalmazza a katalógust. A checkout oldalt váltva vagy leválasztáskor megszakítja a folyamatban lévő lekérést. |
| AUD-030 | Javítva | A termék-, oldal- és komponenslisták meglévő cache-e a teljes URL-t kulcsként használta. Íráskor csak a tiszta útvonal kulcsa törlődött. Az érintett, kizárólag útvonalazonosítót használó olvasások közös útvonalkulcsra kerültek. A terméklista guardjai továbbra is minden olvasásnál futnak. A TTL 60 másodperc maradt. |
| AUD-031 | Nyitott | Redis-kiesésben a cache-elt HTTP-olvasás átlépte az 5 másodperces klienshatárt. Hideg builder cache-nél 12 egyidejű olvasás 12 Redis-misshez vezetett. Több példány esetén az írással párhuzamos cache-feltöltés is külön vizsgálatot igényel. |
| AUD-032 | Nyitott | A régi termék-, rendelés-, felhasználó- és értesítéslisták egy része korlátlan. A nagy listák szerződésének módosítása kliensoldali átállást és külön összehasonlító mérést igényel. |

## Azonos feltételekkel végzett HTTP-mérés

Node.js 24.22.3, PostgreSQL 15.20, Redis 7.4.12, helyi NestJS production build, 4 vCPU cgroup-kvóta. Külön szintetikus PostgreSQL-adatbázis és dedikált helyi Redis. Egy boltban 1 200 termék, egy oldalon 200 blokk, összesen 300 075 értesítés és 150 000 webhooknapló-sor. Ugyanazt az adatbázist és kéréssorozatot használtuk a migráció előtt és után.

Útvonalanként 8 bemelegítő kérés, majd 48 soros és 120 kérés 12 párhuzamos klienssel. Az értesítési és webhookkérés helyi szintetikus admintokennel futott. A késleltetés az egész válasz beolvasását tartalmazza. A két futásban 0/672 mért HTTP-hiba volt.

| Útvonal | Párhuzam | p50 ms, előtte → utána | p95 ms, előtte → utána | p99 ms, előtte → utána | Kérés/mp, előtte → utána |
| --- | ---: | ---: | ---: | ---: | ---: |
| Saját értesítések | 1 | 15,14 → 3,37 | 17,82 → 6,54 | 18,69 → 9,01 | 64,7 → 255,2 |
| Saját értesítések | 12 | 94,62 → 24,36 | 148,63 → 59,12 | 174,87 → 71,36 | 116,9 → 434,0 |
| Webhooknapló, első lap | 1 | 26,85 → 5,01 | 37,08 → 16,02 | 39,88 → 83,43 | 35,3 → 121,0 |
| Webhooknapló, első lap | 12 | 145,83 → 25,06 | 200,43 → 37,70 | 245,00 → 42,34 | 77,3 → 439,3 |
| Checkout boltkeresés | 1 | 31,08 → 1,77 | 61,10 → 2,67 | 73,29 → 4,52 | 27,9 → 528,0 |
| Checkout boltkeresés | 12 | 290,27 → 9,71 | 405,30 → 13,59 | 460,20 → 17,04 | 39,7 → 1 156,1 |
| Builder, meleg cache | 1 | 1,55 → 2,26 | 3,83 → 3,99 | 6,51 → 8,53 | 549,2 → 378,0 |
| Builder, meleg cache | 12 | 13,48 → 15,81 | 18,89 → 23,73 | 20,19 → 24,04 | 846,0 → 678,8 |

A checkout HTTP-válasza 1 994 678 bájtról 186 bájtra csökkent. A Nest-folyamat legnagyobb mintavételezett RSS-e 439 MiB-ról 256 MiB-ra csökkent. A checkout mért szakaszában az RSS 208 → 439 MiB, majd a módosított futásban 241 → 242 MiB volt. Ugyanebben a szakaszban összesen 515 → 16 CPU-tick telt el a Nest-folyamatban. Az RSS-t és a CPU-t a `/proc` fájlokban, az egyes szakaszok elején és végén mértük. Ez rövid folyamatmérés. A tényleges memória-csúcs, a tartós heap-növekedés, a PostgreSQL és a Redis CPU-terhelése további mérést igényel.

Ez útvonalanként és terhelési szintenként egy futás. A soros webhookmérés p99-e és a meleg builder-mérés lassult. A builderjavítás igazolt eredménye a kulcsszám és az érvénytelenítés, a meleg végpont sebességelőnye ebben a mérésben nem igazolódott. A p99 kevés mintából számolt érték. Böngészőben funkcionális ellenőrzés készült, LCP-, React- és böngészőmemória-profil nem készült.

## PostgreSQL és Redis

- Az `EXPLAIN (ANALYZE, BUFFERS)` az értesítések reprezentatív felhasználói szűrésénél és rendezésénél 20,120 → 0,407 ms futásidőt, illetve 3 166 → 8 megérintett megosztott puffert mért. A minta felhasználónak 75 sora volt. A terv bitmap indexkeresést választott.
- A webhooknapló rendezett, 51 soros alaptábla-lekérdezése 17,366 → 0,047 ms volt, 1 294 → 4 megérintett megosztott pufferrel. A PostgreSQL visszafelé járta be az összetett indexet. A HTTP-mérés magában foglalja az ORM-et, az összekapcsolásokat és a jogosultsági ellenőrzést.
- Az SQL-utasításszámhoz mindkét build ugyanazt a már migrált adatbázist használta, `PGOPTIONS='-c log_statement=all'` beállítással és végpontonként egy kéréssel. Az értesítés 2 → 2, a webhooklista 3 → 3, a checkout boltkeresése 2 → 2, a builder hideg és meleg olvasása 1 → 1, illetve 0 → 0 SELECT-et futtatott. A könnyített boltkeresés két lekérdezéssel tölti be a boltot és a konfigurációt, terméksorok nélkül.
- Már meleg kanonikus komponenslistára 12 különböző query stringgel a Redis kulcsszáma 1 → 13 volt. A javítás után 1 → 1, és mind a 12 kérés találatot adott. A válasz listánként 60 093 bájt. Egy elkülönített megismételt mintában a Redis `used_memory_dataset` mezője a régi builddel 812 080 bájttal nőtt a 12 kérés során, a módosított builddel 0 bájttal.
- Elérhetetlen helyi Redis-porttal a gyorsítótárazott komponenslista 5 másodpercen belül nem válaszolt, a cache nélküli boltkeresés 200, a bejelentkezés 503 választ adott. A bejelentkezési védelem így Redis nélkül is zárva marad. A cache teljes kieséstűrése nyitott, mert a biztonságos visszaállásnak az írási érvénytelenítést is kezelnie kell.
- A régi query stringes kulcsok a meglévő TTL-lel járnak le. A terméklistában a bolt UUID-ja, az oldallistában a bolt UUID-ja, a komponenslistában az oldal UUID-ja az adatkulcs. A cache-elt kezelők query paramétert jelenleg nem használnak. Új, választ befolyásoló szűrő bevezetésekor a kulcsképzést is hozzá kell igazítani.

## Fennmaradó szűk keresztmetszetek

| Terület | Ellenőrzés és nyitott kérdés |
| --- | --- |
| Termék, rendelés, felhasználó | Korlátlan lekérdezések és közös ORM-betöltések. A rendeléslista tételeket és boltot is hidratál, az admin felhasználólista több relációt kapcsol. A bolti és ügyféladatok szűrése a szerveren történik. A nagy offset, a csatlakozások adatsokszorozása és az eltérő tenantméretek külön terhelést igényelnek. |
| Értesítések és kampányok | A boltonkénti címzett-lekérdezés ismétlődő SQL-t futtat. A marketingcímzettek deduplikációja és preferenciák szerinti szűrése memóriában történik. A tömeges címzettlista, a személyes értesítéstörténet és az írási munka további méretezése nyitott. |
| Audit és analitika | Az auditnapló listája korlátos, de a szűrőválaszték a lap méretétől függetlenül nagyra nőhet. Az analitika meglévő SQL-aggregációkat és bolti jogosultság-ellenőrzést használ. A teljes platform történeti lekérdezése, a részszavas naplókeresés és a késői lapok költsége nyitott. |
| Tranzakciók | A tesztek igazolták a párhuzamos készlet-, kupon- és webhookműveletek konzisztenciáját, valamint a builder visszagörgetését. A hosszú tranzakciók zárvárakozásának és a tömeges buildermentésnek a profilozása külön terhelési forgatókönyvet igényel. |
| Builder és storefront | A komponensek betöltése aktív oldal szerint történik. A builder kezdeti kérésében több bolt adata is érkezhet; a nagy szerkesztőfával történő újrarenderelés, a képek és a mentési kérés mérete nincs profilozva. A storefront a kirajzolt katalógust használja, a termékrészlet oldal pedig a katalógust használja tartalék kereséshez. A renderprofil, a képek késleltetett betöltése és a kliensbundle mérete nyitott. |

## Reprodukció és migráció

Helyi PostgreSQL-adatbázist használj `codex_*perf` névvel, külön localhost Redis-példányt, helyi szintetikus JWT-kulcsot és elkülönített SMTP-t. A backend szokásos `DATABASE_*`, `REDIS_*` és `JWT_SECRET` változóit a helyi értékekre állítsd. A seedet egyszer futtasd az üres, migrált adatbázison a kiinduló builddel. A mérőscripttel ezután mérd a kiinduló és a módosított buildet is. A `PERF_API_URL` alapértelmezése `http://127.0.0.1:3600`.

```bash
cd Backend
npm run build
npm run db:migrate
PERF_SYNTHETIC=yes node test/performance/read-paths.cjs seed
npm run db:status
PORT=3600 node dist/main
```

Az API indulása után egy második shellben, azonos környezeti beállításokkal futtasd a mérést. Az RSS- és CPU-méréshez a Nest indítási naplójából származó PID-et add meg a `PERF_API_PID` változóban.

```bash
cd Backend
PERF_SYNTHETIC=yes node test/performance/read-paths.cjs
```

A szkriptet az új ágról futtasd mindkét verzió ellen. A seed után ugyanazt az adatbázist használd, és az új build előtt futtasd az új migrációt. Mindkét indítás előtt ürítsd az elkülönített mérési Redist. Az SQL-ellenőrzéshez futtasd az alábbiakat a két verzióban azonos feltételekkel.

```sql
EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM notifications
WHERE user_id = '10000000-0000-4000-8000-000000000001'
ORDER BY created_at DESC LIMIT 100;
EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM webhook_events ORDER BY created_at DESC, id DESC LIMIT 51;
```

A `NotificationAndWebhookIndexes1764100000003` migráció üres, adatokkal feltöltött és korábbi sémaátvétellel indított fejlesztői adatbázison futott. A TypeORM a sémaátvétel után nulla további sémaeltérést jelzett. A két új index mérete a szintetikus adatbázisban 12 MiB és 5 952 KiB. Az indexépítés a jelenlegi tranzakciós migrációban blokkolhatja az érintett táblák írását, ezért az átfutási idő éles táblamérethez igazodik.

## Regressziós ellenőrzés

- 57 célzott és 1 709 teljes backend Jest-teszt sikeres.
- 20 PostgreSQL és Redis HTTP E2E sikeres. A bővített esetek lefedik a bolt keresését mindkét azonosítóval, a teljes katalógus alapértelmezését, a builder visszagörgetését és a query stringes cache frissülését. A meglévő esetek ellenőrzik a tenanthatárokat, az értesítések felhasználói szűrését és a webhooknapló lapozását.
- A NestJS és a Next.js build, a frontend `tsc --noEmit` és mind a 4 frontend Node-teszt sikeres.
- A helyi Chromium-próba ellenőrizte a mobil builder mentését és storefront-megjelenését, a vendég checkout ár-újramegerősítését, az utánvétes rendelést, a Mailpitbe érkező visszaigazolást, a vásárlói belépést és az admin webhooklapozást. A böngésző külső kérései blokkolva voltak.

## 7. fázis – Böngészős folytatás

A 200 blokkos Builder, a storefront LCP, a kezdeti JavaScript és a képkérések böngészős mérései elkészültek. A rövid helyi minta és a tartós memória- illetve renderprofil eltérő kérdésekre ad bizonyítékot. [UI/UX audit](CODEX_UI_UX_AUDIT.md)

## 8. fázis – AUD-031 és AUD-032

A katalógus olvasása elérhetetlen Redis mellett a 200 ms-os adapterhatár után az adatbázison folytatódik. A helyi próba 231 ms-os első választ, gyorsabb következő olvasásokat és a Redis visszaállása után találatot mutatott. Az egész postaládát betöltő frontend az első 30 értesítést kéri és továbblépést kínál. A többpéldányos cache- és az egyéb listázási esetek állapota nyitott. [Mérések és korlátok](CODEX_CODE_QUALITY_AUDIT.md)

## 10. fázis – AUD-031, AUD-032

Az AUD-057 a kezelői rendelés-, termék- és felhasználófelületet korlátozott PostgreSQL-lapokra vitte, és lapozott bolti értesítési végpontot ad. A négyrészes szintetikus minta válaszmérete, ideje és RSS-értékei reprodukálhatók. Az AUD-058 a marketing célzást az adatbázisba helyezte. Az AUD-059 szerint a produkciós cache alapértéke kikapcsolt, az opt-in többpéldányos invalidálása nyitott. [Mérések és korlátok](CODEX_FINAL_FIXES.md)

## 12. fázis

Az opt-in katalóguscache két helyi példányon Redis-kiesés és átfedő írás mellett is konzisztens. A vásárlási boltok lekérdezése és a tömeges értesítés SQL-projekciót használ. A katalógusterhelés és az 50–500 blokkos Builder alapmérése az AUD-064–067 pontokban szerepel. [12. fázis](CODEX_ADVANCED_STABILITY_AUDIT.md)

## 14. fázis

Az AUD-077 az egyetlen célzott SQL-re csökkentett termékrészlet, az AUD-078 a Redis és a lokális verziózott cache ismételt méréseit rögzíti. Az olvasási előny és az eltérő vegyes terhelési eredmények alapján a két production cache-kapcsoló alapból kikapcsolt. [Gyorsítótárazási audit](CODEX_CACHE_OPTIMIZATION_AUDIT.md)

## 15. fázis

A kétpéldányos vegyes terheléshez tartozó időbélyegzett mérés, a PostgreSQL-readiness javítása és a triggerköltség összevetése az AUD-081–085 pontokban szerepel. [Tartós stabilitási audit](CODEX_LONG_TERM_STABILITY_AUDIT.md)

## 17. fázis

A 17. fázis a Builder- és storefront-jelölteket 50, 200 és 500 blokkon és 500 termékes bolttal mérte. A storefront az aktív oldalon kiválasztott termékek kártyamezőit kéri. A nagy Builder-mentések PostgreSQL-zárvárakozása külön vizsgálandó. [Frontend teljesítményaudit](CODEX_FRONTEND_PERFORMANCE_AUDIT.md)

## 21. fázis

Az AUD-112–114 a többéves PostgreSQL-aggregátumot, a listaoptimalizálásokat és a trigram próba olvasási, írási és tárolási adatait dokumentálja. [Aktuális audit](CODEX_FINAL_TARGETED_FIXES.md)

## 27. fázis

Az aktuális kétpéldányos profil 50, 500 és 15 000 termékes bolttal fut. A nyers HTTP-eloszlás, a zárminták, a PostgreSQL- és Redis-idősor, valamint a mintavevő SQL mért költsége külön fázisjelentésben szerepel. [Tartós terhelési és stabilitási audit](CODEX_FINAL_LOAD_AND_STABILITY_AUDIT.md)
