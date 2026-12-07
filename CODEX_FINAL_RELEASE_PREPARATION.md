# 29. fázis – Végleges kódminőség és kiadásra előkészítés

Kiindulás `4eae5403a7e63da9d2a5d68cd1ed52b5fc52a19c`. A kiadásjelölt a közös fejlesztési ágon követhető. A korábbi CI és a mérési bázis a 28. fázis jelentésében szerepel. [Ág](https://github.com/SteiglerViktorC87VHM/codex/tree/codex/audit-phase-3) · [Előző mérés](CODEX_FINAL_TYPE_SAFETY_AND_COVERAGE_AUDIT.md)

## AUD-174 – Backend szerződések

- A bolt és kategória régi listái és írásai típusos aktort és TypeORM feltételeket kaptak. A bolti kártyák SQL-projekciója külön típust kapott, a meglévő PostgreSQL-tizedes értékek JSON-ábrázolásával. A `slug: null` opcionális frissítésnél az API megtartja a nyilvános URL-t. A PostgreSQL–Redis próba ellenőrizte az átnevezést, a korábbi URL-t és a jogosultsági szűréseket.
- Kategóriamódosítás és törlés során tulajdonosi egyezéshez azonosított aktor szükséges. A plugin szolgáltatás ellenőrzi az aktor mezőit és az adatbázishibák alakját. Az aktív pluginlista, a jogosult adminművelet, a tenantelkülönítés és a PostgreSQL-konfliktus továbbra is a saját útvonalakon fut.
- Megmaradt a Bolt konfigurációjának régi JSON-mezőkezelése, a nyilvános API és a migrációk száma. Új migráció nincs. A bizonyítottan használaton kívüli importokat eltávolítottam. A titkok kiszűrésére használt mezők elhagyása és a régi rendelés- és pluginformátumok kódja megmaradt.

## AUD-175 – Kritikus backend bizonyíték

- Két egyidejű, külön mezőt módosító rendszerbeállítás mind megmaradt. Az érvénytelen értékkel együtt küldött másik módosítás sem íródott be. A numerikus beállítások tartományellenőrzése elutasítja a nem véges számot. A boltnyitás, karbantartás és a cache-ürítés meglévő adminpróbái tovább futnak.
- A readiness egységpróbái igazolják az 1,2 s PostgreSQL és 1 s Redis határidőt, a közös függő próbát, a Redis-kapcsolat bontását és az újrakapcsolódást. A tényleges konténerkiesés és helyreállás igazolása a korábbi helyi próbából áll rendelkezésre. A riasztások és kapcsolatkezelés hosztolt viselkedése külön mérendő. [Kieséspróba](CODEX_CRITICAL_ACCEPTANCE_CLOSURE.md)
- Az elutasított, eltávolított és visszavont szerepekhez tartozó PostgreSQL-integráció megmaradt. A StoreAccess egységpróbája az eltűnt boltot és az azonos munkatárs eltérő tenantjogát fedi. Az értesítési teszt külön vizsgálja a rendelésállapot letiltását, a fizetési hiba kézbesítését és az íráshiba terjedését.
- A Review igazolt vásárlását, duplikációját, moderációját, átlagát és tenantjogát a PostgreSQL E2E fedi. A Marketplace HTTP-próba tenant szerint szűrt feedet és működő terméklinket ellenőriz, az új adapterteszt az XML-escape-et és üres feedet is. A Shipping PostgreSQL-próba szintetikus callbackkel vizsgálja a kézbesítést és deduplikációt. Az EasyPost adapter helyi mock, a valódi API-hozzáférés elfogadása nyitott. [HTTP-mátrix](CODEX_CRITICAL_HTTP_MATRIX.csv) · [Jogosultsági mátrix](CODEX_CRITICAL_PERMISSION_MATRIX.csv)

## AUD-176 – Frontend életciklus

Az admin boltlista csak érvényes sorokat jelenít meg. A szűrő a URL-ből származik, a lista nem töltődik újra szűrőváltáskor. A komponens megszakítja a betöltést leválasztáskor. A közös hitelesített kliens a már lecserélt munkamenet késői hálózati hibáját is megszakításként kezeli. Egységpróba ellenőrzi a vegyes érvényességű válaszokat és a késői hibát. A Chromium-próba hibás sort ad a szintetikus listához, majd ellenőrzi a működő szűrőt és az egyetlen listakérést.

A Builder és checkout hook- és ref-jelzéseit az életciklus és a meglévő próbák alapján vizsgáltam. A Builder vázlatkezelés, natív húzás és méretezés, a modális listák memoizációja és a checkout aszinkron állapotkezelésének fennmaradó jelzései technikai adósságként szerepelnek. A formázás a meglévő frontend-konfiguráció szerint nulla külön Prettier-jelzést ad.

## AUD-177 – Lint, formázás és CI

A táblázat a 28. fázis záró nyers ESLint-riportját hasonlítja össze azonos Node-verzión és forráshatókörön. Backend `eslint "{src,apps,libs,test}/**/*.ts"`, frontend `eslint .`. A táblázat együtt számolja a hibát és a figyelmeztetést, külön alkalmazásra és tesztkódra. Az explicit `any` száma TypeScript AST-ben mért `AnyKeyword`.

| Csomag | App nem formázási | Teszt nem formázási | App formázási | Teszt formázási | App explicit `any` | Teszt explicit `any` |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Backend | 266 → 166 | 3952 → 3954 | 2670 → 0 | 4552 → 0 | 82 → 41 | 976 → 976 |
| Frontend | 180 → 173 | 88 → 88 | 0 → 0 | 0 → 0 | 90 → 88 | 0 → 0 |

| Szabály | Backend app | Backend teszt | Frontend app | Frontend teszt |
| --- | ---: | ---: | ---: | ---: |
| Unsafe member access | 149 → 84 | 1565 → 1565 | 0 → 0 | 0 → 0 |
| Unsafe assignment | 58 → 44 | 470 → 470 | 0 → 0 | 0 → 0 |
| Unsafe argument | 11 → 8 | 850 → 852 | 0 → 0 | 0 → 0 |
| Unsafe call | 9 → 3 | 334 → 334 | 0 → 0 | 0 → 0 |
| Unsafe return | 2 → 1 | 373 → 373 | 0 → 0 | 0 → 0 |
| Unsafe enum comparison | 1 → 1 | 0 → 0 | 0 → 0 | 0 → 0 |
| Függő Promise | 0 → 0 | 0 → 0 | 0 → 0 | 0 → 0 |
| Hibás Promise-használat | 0 → 0 | 0 → 0 | 0 → 0 | 0 → 0 |
| Használaton kívüli változó vagy import | 13 → 9 | 27 → 27 | 21 → 18 | 0 → 0 |
| Effect-függőség | 0 → 0 | 0 → 0 | 5 → 5 | 0 → 0 |
| Effecten belüli szinkron állapotmódosítás | 0 → 0 | 0 → 0 | 30 → 29 | 0 → 0 |
| Memoizáció megőrzése | 0 → 0 | 0 → 0 | 3 → 3 | 0 → 0 |
| React ref | 0 → 0 | 0 → 0 | 1 → 1 | 0 → 0 |
| React immutabilitás | 0 → 0 | 0 → 0 | 1 → 0 | 0 → 0 |

A két formázási commitban a repository meglévő `npm run format` parancsa futott. Az első futás 247 TypeScript-fájlt módosított, a második öt olyan tesztfájlt, amelyeknél a sortörés csak az ismételt futásban állt be. A TypeScript szintaxisfák egyeztek a formázó által módosított, azonos jelentésű zárójelek, objektumkulcs-idézőjelek és rövidzáras logikai csoportosítás normalizálása után. A futtatott migrációk és a két build megerősítették a változatlan futási szerződést.

A teljes backend lintben a kézzel karbantartott fájlok továbbra is szerepelnek. A generált `dist` és `coverage` könyvtárak kikerültek, 11 különálló CJS segédprogram még parserjelzést ad, mert a TypeScript projektszolgáltatás nem rendeli őket projekthez. Mindkét teljes lint továbbra is tartalmaz hibákat. A Verify a backend alkalmazáskód nyolc típusbiztonsági és Promise-szabályának külön felső határát vizsgálja. A nyers forráslint a meglévő CI coverage mellé kerül. A pozitív ellenőrzés és a szintetikus új függő Promise-t elutasító negatív ellenőrzés is átment. [Határértékek](.github/scripts/check-backend-lint.cjs)

## AUD-178 – Lefedettség

A backend Jest és Istanbul a változatlan alkalmazásforrás-hatókörön futott. A Prettier miatt a fizikai sorok száma megváltozott. A sorlefedettség különböző sorszámú programokra vonatkozik. A statements, branches és functions szemlélteti a viselkedési ágak változását.


| Backend modul | Statements | Branches | Functions | Lines |
| --- | ---: | ---: | ---: | ---: |
| Backend összesen | 66,41% → 67,26% | 66,66% → 67,30% | 56,49% → 57,99% | 67,77% → 68,17% |
| analytics | 62,79% → 62,79% | 62,96% → 62,96% | 68,75% → 68,75% | 62,16% → 64,55% |
| audit-log | 71,71% → 71,71% | 68,26% → 68,26% | 65,38% → 65,38% | 73,48% → 74,07% |
| auth | 63,36% → 63,36% | 48,83% → 48,83% | 60,37% → 60,37% | 63,04% → 62,82% |
| billing | 88,53% → 88,53% | 84,11% → 84,11% | 98,41% → 98,41% | 93,99% → 90,90% |
| catalog-cache | 74,31% → 74,31% | 61,11% → 61,11% | 73,07% → 73,07% | 78,91% → 77,27% |
| category | 67,58% → 67,62% | 54,54% → 58,06% | 45,45% → 42,85% | 69,23% → 68,75% |
| component | 69,73% → 69,73% | 67,54% → 67,54% | 47,50% → 47,50% | 72,11% → 71,22% |
| config | 27,58% → 27,58% | 13,33% → 13,33% | 66,66% → 66,66% | 29,16% → 27,16% |
| coupon | 93,16% → 93,16% | 91,05% → 91,05% | 97,91% → 97,91% | 94,21% → 93,35% |
| database | 0,00% → 0,00% | 0,00% → 0,00% | 0,00% → 0,00% | 0,00% → 0,00% |
| health | 0,00% → 84,44% | 0,00% → 75,00% | 0,00% → 68,75% | 0,00% → 81,08% |
| installed-plugin | 89,40% → 89,40% | 84,21% → 84,21% | 92,64% → 92,64% | 93,84% → 91,83% |
| mail | 23,80% → 23,80% | 30,00% → 30,00% | 0,00% → 0,00% | 17,64% → 17,64% |
| marketplace | 0,00% → 19,11% | 0,00% → 21,53% | 0,00% → 21,42% | 0,00% → 18,96% |
| notification | 24,74% → 28,35% | 19,37% → 24,03% | 12,50% → 15,00% | 24,29% → 27,86% |
| order | 86,59% → 86,59% | 86,54% → 86,54% | 75,00% → 72,97% | 88,87% → 87,75% |
| page | 72,48% → 72,48% | 71,95% → 71,95% | 37,50% → 37,50% | 76,74% → 75,75% |
| payment | 94,69% → 94,69% | 91,98% → 91,98% | 100,00% → 100,00% | 97,94% → 96,29% |
| plugin | 92,38% → 91,43% | 93,26% → 91,12% | 91,83% → 92,00% | 95,84% → 93,40% |
| product | 72,78% → 72,78% | 60,51% → 60,51% | 50,00% → 50,00% | 74,75% → 74,28% |
| review | 0,00% → 0,00% | 0,00% → 0,00% | 0,00% → 0,00% | 0,00% → 0,00% |
| shipping | 0,00% → 0,00% | 0,00% → 0,00% | 0,00% → 0,00% | 0,00% → 0,00% |
| store | 55,55% → 55,55% | 45,94% → 45,94% | 22,22% → 22,22% | 57,81% → 57,27% |
| store-team | 59,92% → 59,92% | 59,25% → 59,25% | 40,62% → 40,62% | 60,26% → 60,17% |
| system-settings | 24,67% → 24,35% | 15,78% → 15,00% | 0,00% → 0,00% | 21,73% → 21,42% |
| user | 76,63% → 76,63% | 68,62% → 68,62% | 53,48% → 53,48% | 82,28% → 80,30% |
| webhook-event | 76,02% → 76,02% | 79,93% → 79,93% | 59,45% → 59,45% | 77,17% → 77,44% |
| StoreAccess szolgáltatás | 64,44% → 64,44% | 46,66% → 46,66% | 75,00% → 75,00% | 63,15% → 61,53% |

A frontend változatlan 11 fájlos mintája és az új fájl külön szerepel. A teljes React-alkalmazás lefedettségét ebből a mintából nem lehet megállapítani.

| Frontend forrásfájl | Statements | Branches | Functions | Lines |
| --- | ---: | ---: | ---: | ---: |
| Azonos 11 fájl | 91,32% → 90,98% | 88,54% → 88,54% | 95,16% → 95,23% | 96,44% → 95,97% |
| `src/app/admin/webhooks/webhook-page.ts` | 100,00% → 100,00% | 100,00% → 100,00% | 100,00% → 100,00% | 100,00% → 100,00% |
| `src/app/shop/[storeId]/checkout/checkout-attempt.ts` | 95,55% → 95,55% | 94,91% → 94,91% | 100,00% → 100,00% | 100,00% → 100,00% |
| `src/app/shop/[storeId]/checkout/coupon-preview.ts` | 100,00% → 100,00% | 93,33% → 93,33% | 100,00% → 100,00% | 100,00% → 100,00% |
| `src/components/StorefrontTitle.ts` | 100,00% → 100,00% | 50,00% → 50,00% | 100,00% → 100,00% | 100,00% → 100,00% |
| `src/lib/api-base.ts` | 100,00% → 100,00% | 100,00% → 100,00% | 100,00% → 100,00% | 100,00% → 100,00% |
| `src/lib/api-response.ts` | 100,00% → 100,00% | 100,00% → 100,00% | 100,00% → 100,00% | 100,00% → 100,00% |
| `src/lib/api.ts` | 89,65% → 87,09% | 53,33% → 53,33% | 100,00% → 100,00% | 95,83% → 92,30% |
| `src/lib/builder-blocks.ts` | 82,75% → 82,75% | 85,00% → 85,00% | 91,66% → 91,66% | 89,58% → 89,58% |
| `src/lib/builder-history.ts` | 91,30% → 91,30% | 82,60% → 82,60% | 85,71% → 85,71% | 97,36% → 97,36% |
| `src/lib/cart-storage.ts` | 90,47% → 90,47% | 87,50% → 87,50% | 100,00% → 100,00% | 100,00% → 100,00% |
| `src/lib/local-return-path.ts` | 100,00% → 100,00% | 100,00% → 100,00% | 100,00% → 100,00% | 100,00% → 100,00% |
| Új `src/app/admin/store-options.ts` | — → 100,00% | — → 100,00% | — → 100,00% | — → 100,00% |
| 12 fájlos utómérés | — → 91,23% | — → 89,10% | — → 95,38% | — → 96,09% |

| Regresszió | 28. fázis | 29. fázis |
| --- | ---: | ---: |
| Backend egységteszt | 1 748 | 1 756 |
| PostgreSQL–Redis E2E | 52 | 54 |
| Megfigyelt HTTP-végpont | 138/138 | 138/138 |
| Frontend egységteszt | 30 | 32 |
| Funkcionális mátrix | 112 PASS, 15 FIXED, 0 FAIL, 10 NOT TESTED, 5 BLOCKED, 4 NOT IMPLEMENTED | 112 PASS, 15 FIXED, 0 FAIL, 10 NOT TESTED, 5 BLOCKED, 4 NOT IMPLEMENTED |

A két mátrixban új bizonyíték szerepel a beállítások párhuzamos frissítésére, az elutasított vegyes módosításra és az opcionális slug megtartására. A részleges funkciók és a nyitott delegációs keresztszorzat státusza megmaradt. Az alacsonyabb Notification, SystemSettings, Store, StoreAccess, Auth, Category és StoreTeam modulszintű branch érték továbbra is szerepel a táblázatban. A jogosultsági és rendelési E2E nem növeli a közvetlenül mért unit százalékokat. [Funkcionális mátrix](CODEX_FUNCTIONAL_ACCEPTANCE_MATRIX.csv) · [Részletes elfogadás](CODEX_CRITICAL_PARTIAL_ACCEPTANCE.csv)

## AUD-179 – Teljesítmény és helyi erőforrások

Az összevetés a 28. fázis azonos rövid helyi próbáit használja viszonyítási pontként. A hosszabb CPU-, heap- és kapacitásmérések eredményei továbbra is a 27. fázisból származnak. A rövid futások időzítési szórásából nem állapítható meg gyorsulás. [Tartós mérés](CODEX_FINAL_LOAD_AND_STABILITY_AUDIT.md)

| Célzott próba | 28. → 29. fázis |
| --- | --- |
| Builder 50, 200 és 500 blokk, két minta méretenként | Egy blokk frissült szerkesztéskor, húzás közben nulla React-commit. A húzás mediánja 16,7 → 16,7 ms. Nyugalomban nulla függő kérés. |
| Storefront, 500 termékes fixture, asztali és mobil Chromium | A szűkített boltmetaadat 475 → 475 bájt, a célzott kártyaválasz 228 → 228 bájt. Nyolc hideg vagy meleg megfigyelésben egy célzott kérés oldalbetöltésenként. |
| Lapozott kuponválasztó | A kezdeti teljes terméklista 0 → 0 bájt, az első keresőlap 2 378 → 2 378 bájt. |
| Hitelesített életciklus | Tulajdonos, admin és vásárló szerepenként négy váltás a helyi production builden. Mind a 12 nyugalmi mintában nulla függő kérés. A mintavétel 500 ms-os szünettel futott. |
| Kétpéldányos Redis | Egyszeri hideg feltöltés, tenanthitelesség, rollback, kiesés alatti írásból való helyreállás, cache-en kívüli kártya és védett invalidálás igazolt. |
| Checkout és rendelési invariánsok | PostgreSQL–Redis regresszióban és helyi provider mockokkal ellenőrzött újrapróbálás, készlet, fizetési és számlázói állapot. A szolgáltatói staging próba külön követelmény. |

A vegyes terhelés két backendpéldányon, 50/500/15 000 termékes háromboltos fixture-rel, 10 klienssel és 15 másodperces steady szakasszal futott. Mindkét módban nulla HTTP-hiba és timeout volt. A záró invariánsok egy rendelést és készletlevonást jeleztek vásárlási kulcsonként, negatív készlet és függő fizetési foglalás nélkül. A lenti értékek rövid futásokból származnak. A cache-módok közötti eltérések és a növekvő cache nélküli p99 alapján tartós késleltetési hatás nem állapítható meg.

| Cache-mód | HTTP/s | HTTP p95, ms | HTTP p99, ms | Checkout művelet p95, ms |
| --- | ---: | ---: | ---: | ---: |
| Kikapcsolva | 77,13 → 77,38 | 28,98 → 28,23 | 50,10 → 57,70 | 59,64 → 44,24 |
| Redis és helyi LRU | 77,19 → 76,77 | 29,11 → 30,65 | 49,05 → 50,33 | 43,06 → 45,68 |

## AUD-180 – Függőségek, friss telepítés és átvétel

| Ellenőrzés | 28. → 29. fázis |
| --- | --- |
| Backend production audit | 5 → 5 alacsony súlyosságú tranzitív glob/minimatch találat. Az npm audit nem jelzett kompatibilis automatikus javítást. |
| Frontend production audit | 0 → 0 találat |
| Build és TypeScript | Mindkét csomag production buildje és TypeScript-ellenőrzése sikeres Linuxon |
| Böngészőmotorok | A kiadási ág Verify munkafolyamatában a normál push, teljes Chromium és a két kompatibilitási futás a záró SHA szerint külön ellenőrizhető |
| Kiadásra előkészített telepítés | A nyolc migráció alkalmazása üres PostgreSQL-en, ismétléskor nulla új migráció, sémaegyezés, backend és frontend webválasz, bootstrap admin és Mailpit végeredmény ellenőrizve |

A tiszta GitHub-klón próbája az `a25e699` formázási checkpointból futott, Node 24.22.3, npm 11.19.1, Docker Compose 2.40.3, PostgreSQL 15, Redis 7 és Mailpit 1.27 alatt. A Cloud gépen a lefoglalt helyi portokhoz külön Compose port-hozzárendelést használtam. A telepítéshez a sandboxban írható npm-cache kellett. Natív Windows futás nincs ebben a mérésben. [Linux és PowerShell útmutató](LOCAL_SETUP.md)

A jelenleg követett fájlokon a privátkulcs-fejlécek, ismert Stripe-, GitHub- és AWS-kulcsminták, valamint jelszót tartalmazó adatbázis- és Redis-URL-ek keresése nulla találatot adott. A mintaalapú keresés hatóköre a jelenlegi fájlállapot. A korábbi Stripe-kulcs visszavonását szolgáltatói bizonyítékkal kell igazolni. [Korábbi rotációs feladat](Backend/README.md#rotate-the-previously-exposed-stripe-api-key)

**Projektgazdai elfogadás.** A hosztolt staging próba, fizikai eszközök és Safari, Stripe és Billingo tesztfiókok, SMTP és piactéri feed, kulcsrotáció és mentési visszaállítás külön kiadási feltétel. A visszakészletezés üzleti döntés. A kedvenclista, további Builder-blokkok és teljes lokalizáció opcionális tételek. Az éles telepítés előfeltétele a jóváhagyott döntések és a külső bizonyítékok rögzítése. [Kiadási ellenőrzőlista](CODEX_RELEASE_CHECKLIST.md#29-fázis--hosztolt-kiadási-sorrend) · [Kézi átvételi sorrend](MANUAL_ACCEPTANCE_TEST.md#a-kiadásjelölt-átvételi-sorrendje) · [GitHub Verify](https://github.com/SteiglerViktorC87VHM/codex/actions/workflows/verify.yml?query=branch%3Acodex%2Faudit-phase-3)
