# 9. fázis – Telepítési és üzemeltetési audit

Kiindulás `9c731dd17cda3c49042dacb921f99cd6f5bdc3c5`, ág `codex/audit-phase-3`. A próbák elkülönített, szintetikus PostgreSQL, Redis és Mailpit szolgáltatásokat használtak. Éles telepítés nem történt.

| Audit | Megállapítás és módosítás | Állapot |
| --- | --- | --- |
| AUD-047 | A backend futtatását nem írta le production image. Az adatbázis- és Redis-kapcsolat helyi host/portra épült. Node 24, lockfile-alapú többfázisú nem root Docker image, ellenőrzött TLS, szolgáltatói URI, szigorú port/origin beállítás, Vercel buildváltozók és biztonságos mintafájlok készültek. | Helyi ellenőrzés kész. Hosztolt teszttelepítés és tényleges proxy útvonal nyitott. [Backend](Backend/README.md), [frontend](Frontend/modular-ecommerce/README.md) |
| AUD-048 | A külön futtatott migráció tranzakciós PostgreSQL advisory lockot, sémavizsgálatot és az üres telepítéshez záron belüli UUID-bővítmény létrehozását kapta. A legacy átvétel ugyanazt a lockot használja. | Helyben igazolt, új sémamigráció nem kellett. Kiadási szervergazdai mentési próba nyitott. |
| AUD-049 | Új `/health/live` és `/health/ready` végpont, határidős PostgreSQL/Redis próbák, Nest SIGINT/SIGTERM leállítás. `X-Request-ID`, időtartam és HTTP-státusz kerül a strukturált kérésnaplóba. | Helyi HTTP-regresszió kész. Hosztolt riasztás és forgalomból kivétel nyitott. |
| AUD-050 / AUD-031 | A három nyilvános Redis katalóguscache-útvonal productionben adatbázist olvas. A limiter megmarad, egy másodperces Redis-parancshatárral és a következő kéréskor újracsatlakozással. | Két példányon igazolt érintett műveletek. Az opt-in cache többpéldányos összevonása, invalidálása és újraengedélyezése nyitott. |
| AUD-051 / AUD-015, 017, 019, 020 | A célzott naplók mellőzik a teljes szolgáltatói/DB hibákat. Kikerültek a katalógus olvasásonkénti debug sorai. Production HSTS, választható CSP Report-Only, tranzitív production javítások. | A backend production npm jelentés 3 magas és 6 közepes jelzésről nullára csökkent a futtatáskor. A teljes backend fa 16 magas, a frontend teljes fa 17 közepes jelzést adott. CSP enforce, történeti retenció és kulcsrotáció nyitott. |
| AUD-052 | GitHub Actions a két lockfile, TypeScript, unit, HTTP E2E, build, migráció-egyezés, Chromium és production audit ellenőrzésére. | Nincs automatikus deploy vagy merge. A futás állapota a GitHub Actions nézetben követhető. [Workflow](.github/workflows/verify.yml) |
| AUD-053 / AUD-032 | A személyes értesítési fejléc lapozott. A termékkatalógusra épül a storefront termékrácsa és a kupon űrlap választója. A rendeléslista teljes tömböt használ a szűréshez és az összesítéshez. Az admin felhasználólista kliensoldali feldolgozásra támaszkodik. A régi és bolti értesítési szerződés is külön fogyasztót igényel. | A kompatibilis kliensszerződések és mérések előtt nem változott a tömb értelmezése. A lista- és kampánykapacitás nyitott. |
| AUD-054 | Stripe szerverkulcs és külön webhooktitok, Billingo bolti kulcs és dokumentumtömb, SMTP TLS és saját logisztikai callback. Az EasyPost tracker jelenleg szintetikus. | A helyi teszt és Mailpit igazolt. Szolgáltatói tesztfiók nem állt rendelkezésre. [Kiadási ellenőrzőlista](CODEX_RELEASE_CHECKLIST.md) |

## Migráció és üzemeltetési próbák

PostgreSQL 15, Redis 7 és Node 24.22.3. Üres adatbázisra négy migráció került. Az ismétlés nulla új migrációt jelzett, a TypeORM sémaellenőrzés üres változtatási listát adott. A legacy próbában csak az alapmigráció SQL-je futott, az előzménytábla elhagyásával és egy szintetikus fiókkal. Az átvétel ellenőrizte és rögzítette a baseline-t. Szándékosan ütköző index mellett a migráció hibát adott és az előző két migráció is visszagördült. Egy másik tranzakció által tartott advisory locknál a következő futtató megállt. A három függőben lévő migráció korrekció után alkalmazható volt. A `pg_dump -Fc` és `pg_restore --exit-on-error` próbában külön céladatbázisra állt vissza a próbarekord, a migrációelőzmény és az entitásséma.

Reprodukcióhoz előkészített, külön szintetikus PostgreSQL adatbázisokon futtasd a [migrációs útmutatót](Backend/README.md#postgresql-migráció-és-helyreállítás). A konkurenciapróbában egy PostgreSQL munkamenet tranzakcióján belül foglald a `1764100000` advisory lockot, és közben futtasd a másik terminálból a `npm run db:migrate` parancsot. A szintetikus legacy próba másolatában ütköző indexnévvel ellenőrizhető a visszagörgetés. A mentés és a visszaállítás adatbázisa külön legyen, a célon ellenőrizd a fiók és a migrációs rekordok számát, majd futtasd a `npm run db:check-schema` parancsot.

A szintetikus export és új céladatbázisra állítás parancsai a Backend könyvtárból. A két URI itt külön helyi próbaadatbázisra mutasson.

```sh
umask 077
pg_dump --dbname="$SOURCE_DATABASE_URL" --format=custom --file=/tmp/synthetic-ecommerce.dump
pg_restore --dbname="$RESTORE_DATABASE_URL" --exit-on-error /tmp/synthetic-ecommerce.dump
DATABASE_MIGRATION_URL="$RESTORE_DATABASE_URL" npm run db:check-schema
```

Az API két külön folyamatban ugyanazt a szintetikus adatbázist és az elkülönített Redist használta. A production alapértéket a `CATALOG_CACHE_ENABLED=false` kapcsoló reprodukálta. A Redis `CLIENT PAUSE 5000 ALL` próba alatt mindkét liveness 200, mindkét readiness 503 lett, a belépés 503-at adott. A readiness kb. 1006 ms, a belépés 1008 ms alatt válaszolt. Egy már hitelesített bolttulajdonos átírta a Builder oldalt. A két API-n összesen 12 egyidejű komponensolvasás mind a friss értéket adta, maximum 35 ms alatt. `CLIENT UNPAUSE` után a readiness és a login ismét sikerült, 12 friss olvasás maximum 17 ms. Egészséges állapotban az előző 12-es sorozat maximuma 51 ms volt. Ez rövid loopback próba, a hosztolt cache és adatbázis méretezéséhez külön terhelés kell.

A production image nem root `node` felhasználóval indult. Szintetikus CA-val ellátott TLS PostgreSQL és jelszavas TLS Redis mögött a migráció, a sémaellenőrzés és a readiness sikeres. A CA nélkül a PostgreSQL kliens elutasította a tanúsítványt. A konténer válaszában igazolt a HSTS, a megengedett CORS origin, az idegen origin elutasítása, az `X-Request-ID`, a `no-store` és a Swagger 404. A külön TLS PostgreSQL konténer leállításakor a readiness 503-as PostgreSQL hibát jelzett. SIGTERM után az API portja bezárt. A hosszú, már folyamatban lévő kérések hosztolt forgalomelvezetése külön próba.

A health válasz csak az állapotot és a PostgreSQL/Redis elérhetőségét közli. A request logban a kiszolgáló által adott UUID, metódus, státusz és időtartam szerepel. Fizetésnél és számlázásnál az üzemeltető a tárolt állapot, rendelés és admin webhooknézet szerint egyeztet. A nyers történeti rekordok és mentések továbbra is külön adatkezelési feladatok. Az 5xx riasztást, a korrelációt és a naplóretenciót a hosztnál kell igazolni.

## Külső integrációk

- A Stripe fizetési szolgáltató 15 másodperces klienshatárt és nulla automatikus hálózati újrapróbálkozást használ. A tesztek a meglévő idempotenciakulcsot, a helyi aláírásellenőrzést, az ismételt és késői eseményeket, valamint a helyreállítási állapotot ellenőrzik. A kártyás checkout, Connect és a Stripe oldali újraküldés tesztfiókot igényel.
- A Billingo fix szolgáltatói URL-t, 15 másodperces határt és letiltott átirányítást használ. A tesztek mockolják a hibás konfigurációt, a bizonytalan kiállítást és a meglévő számla egyeztetését. Ezt tesztfiókban kell igazolni.
- A helyi SMTP-próba a szintetikus rendelés visszaigazolását Mailpitben ellenőrizte. Productionben SMTP TLS vagy STARTTLS szükséges. Külső relay kézbesítés és hibás hitelesítés próbája külön feladat.
- Az EasyPost néven bekötött kiszolgáló szimulált trackert ad. Az alkalmazás saját logisztikai callbackjének jogosultságát és állapotátmenetét a tesztek lefedik. Natív szállítási szolgáltatói hitelesítést és külső API-t a jelenlegi implementáció nem használ.

## Regresszió és kapacitás

| Ellenőrzés | Eredmény |
| --- | --- |
| Backend Jest | 67 csomag, 1711 teszt |
| PostgreSQL–Redis HTTP E2E | 22 teszt, többek között readiness, tenant, webhook, rollback és értesítés |
| Frontend Node | 9 teszt |
| Chromium | Két sikeres suite. Builder, delegált tenant, értesítési lapozás, storefront, vendég és vásárlói utánvét, Mailpit. A CSP fejléc megjelent Report-Only módban. |
| Fordítás | Mindkét production build és TypeScript-ellenőrzés sikeres. A Docker build a registry-proxy CA-ját ideiglenes BuildKit secreten kapta. |
| Függőségek | Fagyasztott `npm ci` mindkét csomagnál és külön production audit. |
| ESLint | A korábbi szabályok megmaradtak. A 8. fázis repo-szintű mérése az alap. A következő hibajavítások érintett fájljain mérendő a változás. A CI globális lint kapu nélkül fut. [Adósságleltár](CODEX_CODE_QUALITY_AUDIT.md) |

A [read-paths fixture](Backend/test/performance/read-paths.cjs) 300 075 értesítést, 150 000 webhookot, 1 200 terméket és 200 komponenst töltött külön, helyi adatbázisba. A script `PERF_SYNTHETIC=yes`, loopback API és `codex_…perf` nevű adatbázis mellett fut, először `seed` paraméterrel. A 12 párhuzamos kéréses próba p95-e a régi értesítési listán 65,3 ms, a lapozott webhooklistán 39,28 ms, a termék nélküli boltfeloldásnál 13,99 ms, a komponenseknél 33,54 ms. Mindegyik útvonalon 120 mintából nulla HTTP-hiba. A processz RSS-e a blokk végére kb. 178 MiB-ről 275 MiB-re nőtt. Ez rövid mintavétel, tartós memóriaállapotra nem használható. Külön E2E-ben 5 000 rendelés és 15 000 tétel mellett a korábbi teljes bolti analitika-ORM-hidratálás 496,8 ms, a jelenlegi SQL aggregáció 29,1 ms volt. A termék- és felhasználókezelő lista, a mély oldalak és a tömeges marketing külön mérendő az átálláskor. [Korábbi teljesítményaudit és reprodukció](CODEX_PERFORMANCE_AUDIT.md)

## 10. fázis – Kiadási folytatás

A történeti auditadatok előnézetes maszkolásának helyi restore-próbája elkészült az AUD-056 alatt. A lockfile magas súlyosságú jelzéseinek javítása és a GitHub Actions API 403-as korlátozása az AUD-060-ban szerepel. A tesztfiókok, a hosted infrastruktúra és a kötelező Stripe rotáció elfogadási lépéseit a [kiadási dokumentáció](CODEX_FINAL_FIXES.md#kézi-és-szolgáltatói-elfogadás) tartalmazza.

## 13. fázis

A helyi Chromium enforcement-próba elkészült. A hosztolt CSP, Stripe-kártyás teszt, egress-szabályok és az ügyféltémák ellenőrzése nyitott. A tokenenkénti kijelentkezés verziózott migrációt és minden API-példány frissítését igényli. [Emelt szintű alkalmazásbiztonsági audit](CODEX_ADVANCED_SECURITY_AUDIT.md)

## 14. fázis

A katalóguscache és a lokális réteg külön kapcsolóval engedélyezhető. Az opcionális diagnosztikai összesítés, a mérési feltételek és a visszaállítási eljárás dokumentált. [Gyorsítótárazási audit](CODEX_CACHE_OPTIMIZATION_AUDIT.md)

## 15. fázis

A readiness függő PostgreSQL-lekérdezésnél egy közös határidőt használ. A helyi TCP-proxy, Redis-pause és API-újraindítás mérési eredményei az AUD-084 pontban szerepelnek. [Tartós stabilitási audit](CODEX_LONG_TERM_STABILITY_AUDIT.md)

## 29. fázis

Az AUD-174–180 a záró típusbiztonsági javításokat, az aktuális lint- és lefedettségi mérést, a célzott regressziót és a projektgazdai kiadási előfeltételeket rögzíti. [Kiadási jelentés](CODEX_FINAL_RELEASE_PREPARATION.md)
