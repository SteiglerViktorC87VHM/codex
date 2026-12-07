# 27. fázis – Tartós terhelés, cache és memóriastabilitás

Alkalmazásforrás: `874bb05677aa8890dcc6cb29c4e1a990bceb1152`. A checkpoint új mérőeszközöket és szintetikus méréseket tartalmaz. Az összehasonlított alkalmazáskód egyezik.

## AUD-162 – Helyi terhelési profil és előmérés

Node.js 24.22.3 és két NestJS-példány a lefordított backendből. PostgreSQL 15.20 és megosztott Redis 7.4.12 a helyi konténerekben. A munkakörnyezet cgroup-korlátja 4 CPU és 32 GiB. A PostgreSQL külön korlátja 1,5 CPU és 1 GiB, a Redisé 0,5 CPU és 256 MiB. A példányonkénti PostgreSQL-pool felső határa 10. A kapcsolatok loopbacken futottak, hosztolt hálózati késleltetés nélkül. Módonként frissen migrált PostgreSQL-adatbázis, üres Redis DB0 és egyező szintetikus adateloszlás. A rekordazonosítók példányonként generálódnak.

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

Az előmérés alapján az összevetés egyenletes szakasza 25 klienssel fut. A 10, 25, 50 és 100 klienses előmérési szakaszok rövid ellenőrzések. Az eredményeket a külön futó helyi próbák és a rövid megfigyelési ablak befolyásolják. Mindhárom konfigurációban egyezett az új rendelések, idempotenciakulcsok és készletlevonások száma. Az új rendelések A/B/C szerint 242/252/237, az ismétlések 48/50/47. A 27/28/27 kétszer beküldött kártyás esemény rendelésenként egy számlázói mockhívást adott. Mindhárom futás után nulla negatív készlet, függő katalógusverzió és lezárt fizetéshez tartozó maradék foglalás volt. A visszakészletezés üzleti döntése a 26. fázisban dokumentáltak szerint nyitott. [Nyers adatok](Backend/test/performance/evidence/phase27)

## AUD-163 – Tartós mérés és cache-ajánlás

Előkészítve. A produkciós alapértékek változatlanok. A hosztolt staging méréshez külön, szintetikus PostgreSQL- és Redis-környezet, azonos régió, legalább két példány, teszt szolgáltatói adapterek, és rögzített CPU-, kapcsolat- és késleltetési profil szükséges. A helyi méréstől külön kell naplózni a költséget, Redis-parancsok és adatforgalom számát, valamint a példányszám és az írási arány hatását.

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

## Reprodukció

Futtasd a PostgreSQL 15 konténert `shared_preload_libraries=pg_stat_statements` beállítással és a Redis 7 konténert külön, csak loopback portokra kötve. Használj minden módhoz saját üres, frissen migrált `codex_phase27<mod>perf` adatbázist, benne `CREATE EXTENSION pg_stat_statements` kiterjesztéssel. Redisből módonként új, üres tesztpéldányt vagy saját üres DB0-t használj. A mérés 4055 és 4056 portot foglal. A szokásos helyi `DATABASE_*`, `REDIS_*` és `SMTP_HOST=127.0.0.1` változók mellé szintetikus JWT-konfiguráció kell. A harness `NODE_ENV=test` mellett használható helyi TLS nélküli függőségekkel.

```sh
cd Backend
npm run build
npm run db:migrate
PERF_SYNTHETIC=yes STRIPE_SECRET_KEY=sk_test_local_placeholder \
  PERF_REQUIRE_COLD=yes PERF_PG_STATEMENTS=yes PERF_MODE=off \
  PERF_STEADY_CLIENTS=25 PERF_STEADY_SECONDS=1800 \
  node test/performance/mixed-soak.cjs > phase27-off.jsonl
```

Ismételd meg a parancsot `redis` és `local` móddal. Az előméréshez `PERF_QUICK=yes PERF_STEADY_SECONDS=18` tartozik. A JSONL HTTP-statisztikái a választest elolvasásáig tartó időt mutatják. A bájtszám a HTTP-kérés és -válasz törzsének együttes UTF-8 mérete, a fejlécek és a kapcsolatkeretezés nélkül. Az üzleti művelet minden részlépést magában foglal. Külön sor rögzíti minden szakasz műveletenkénti eloszlását. A mintavétel normál GC mellett fut. A helyreállás végén egy külön, jelölt kényszerített GC-minta készül. A legtöbb erőforrásmutató öt másodpercenkénti pillanatfelvétel.
