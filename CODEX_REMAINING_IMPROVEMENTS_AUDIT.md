# 20. fázis – Biztonság, típusbiztonság és skálázhatóság

Kiindulás `81429a2603bb168bafaf626fba25d2dcab6b16e5`. Az adatbázisos és böngészős próbák Linuxon, Node 24.22.3, PostgreSQL 15, Redis 7 és Chromium 156 mellett, elkülönített szintetikus adatokkal futottak.

## AUD-105 – Szolgáltatói konfiguráció titkosítása

Az `installed_plugins.config` JSONB tárolja többek között a Billingo-kulcsokat, a pluginok jelszómezőit, beágyazott szolgáltatói titkait és a Stripe telepítési konfigurációját. A teljes mező AES-256-GCM borítékot kaphat, így az elnevezés alapján nem felismerhető régi mezők is titkosíthatók. A 96 bites nonce minden írásnál új. A formátum verziója, a kulcsazonosító, a telepítés, a bolt és a katalógusplugin azonosítója része a hitelesítésnek. A kulcsokat a futtató környezet adja át, automatikus tartós kulcsgenerálás nincs.

A forgalom leállításával átállítható a korábbi JSONB. A száraz futás és a valódi átállás csak darabszámot ír ki. Az élesítő parancs sorzárat, legfeljebb 100 soros tranzakciókat és külön advisory lockot használ. Érvényes jelenlegi kulcsnál a már feldolgozott sor változatlan. Az új kulcshoz a régit olvasókulcsként kell megtartani az átírás és a régi mentések kezelésének idejére. A hibás kulcs HTTP 503-at, a sérült vagy átmozgatott boríték visszafejtési hibát ad. [Átállás, rotáció és visszaállítás](Backend/README.md#a-plugintelepítési-konfiguráció-titkosítása)

Külön 101 soros próbában a hibás második köteg után az első 100 sor megmaradt, az újrafuttatás egyetlen sort írt át. A PostgreSQL-próba lefedte a száraz futás írásmentességét, a régi konfiguráció megőrzését, az ismételt író futást, a rotációt két kulccsal és az új kulccsal történő `pg_dump`–`pg_restore` utáni olvasást. A HTTP-próba ellenőrizte a nyers adatbázis-értéket, a megbízható belső olvasást, a mezők és titkok célzott módosítását, az API- és auditnapló-maszkolást, valamint a hibás kulccsal adott választ. A kulcsok és az átállás tényleges üzemeltetési elfogadása nyitott. A már exportált vagy elmentett plaintext nem változik. A manifestben nem jelölt, szokatlan nevű legacy mezők API-osztályozása és a kiszivárgott platform Stripe-kulcs visszavonása továbbra is külön projektgazdai feladat. [Korábbi adatvédelmi állapot](CODEX_ADVANCED_SECURITY_AUDIT.md)

## AUD-106 – Tenantmátrix és típusbiztonság

A HTTP-mátrix kibővült az érintett plugin írásokkal hibás kulcs, idegen bolti azonosító és visszavont jogosultság esetén. Visszavonás után ugyanazzal a munkamenettel a saját bolti rendelésjavítás, fizetési egyeztetés, számlaújraindítás, számlaegyeztetés, számlázási adatjavítás, kézbesítés, pluginmódosítás, plugintörlés és marketingküldés is 403-at ad. A védett kiküldés és a célrekordok állapota ellenőrzött. Az új Builder termékválasztó a saját tenantot használja, a manipulált query paraméter nem írja felül az útvonal tenantját. A kategórianév projekciója kizárja a másik bolthoz kötött régi kategóriakapcsolatot. A régi API-végpontok megmaradtak. A fennmaradó teljes keresztszorzatból a gyártói és külső szolgáltatói kombinációk, valamint az összes adminisztrátori törlés és szűrő kombinációja nyitott. [HTTP-mátrix](Backend/test/app.e2e-spec.ts)

Az Analytics, audit, számlázás, kupon, plugin, rendelés, értékelés és csapatkezelés határai a hitelesített felhasználó adatait típusosan adják tovább. A kupon- és értékeléskezelés régi szerepalakjai külön ellenőrzöttek. A Stripe callback a szolgáltatói objektumot, az összerendelt azonosítókat és a képességmezőket futásidőben ellenőrzi. Az aktív számlázási konfigurációhoz érvényes API-kulcs szükséges. A Builder és a kuponkezelés közös termékválasztója ellenőrzi a lapozott válasz alakját.

## AUD-107 – Builder és PostgreSQL terméklistázás

A Builder a boltösszefoglalót termékek nélkül tölti be. A szerkesztési panel lapoz, 250 ms-ot vár a keresésre, majd lecseréli az elavult kérést. A kiválasztott termékazonosítókat a blokk tárolja. A megjelenítés csak a látható Builder-oldal kiválasztásaihoz kér kártyákat, legfeljebb 100-as kötegekben. A kategórianév külön, opcionális kapcsolóval kérhető, a storefront alap kártyaválasza változatlan. Chromiumban a kiválasztás keresésváltás, mentés és storefront betöltése után is megmaradt.

Két tenant 15 000–15 000 termékén, öt helyi HTTP-mintán a régi teljes boltlekérés 16 185 828 bájt, mediánja 483 ms. Az új, termékmentes első válasz 177 bájt, mediánja 6,60 ms. Egy 30 elemű keresési oldal 2053 bájt és 31,20 ms volt, három kiválasztott termékkártya 745 bájt és 4,41 ms. Ezek külön HTTP-minták. A helyi futások alatt más szintetikus próbák is futottak.

Az új `IDX_products_store_name_id` indexre öt-öt meleg `EXPLAIN (ANALYZE, BUFFERS)` próba készült. A minta 30 000 termék, 30-as laphatár, 12 000-es késői offset és 652 részszavas találat. A meglévő tenantindex és a kompatibilitási cache-triggerek megmaradtak.

| Lekérdezés | Medián előtte → utána | Megosztott pufferblokkok előtte → utána |
| --- | ---: | ---: |
| Első lap | 7,033 → 0,045 ms | 1519 → 34 |
| Késői lap | 17,195 → 2,032 ms | 1513 → 1298 |
| Részszavas keresés első lapja | 6,095 → 0,049 ms | 1513 → 34 |
| Részszavas találatszám | 6,711 → 7,771 ms | 1513 → 1534 |
| 500 beszúrás, visszagörgetve | 15,702 → 15,808 ms | 3007 → 4517 |

A kiegészítő index 2 334 720 bájtot foglalt a 24 576 000 bájtos terméktáblán. A beszúrás 3 helyett 8 blokkot módosított. Az új index a lap találatainak rendezését javítja, a részszavas találatszám költsége továbbra is nyitott. A 8. migráció üres és meglévő szintetikus adatbázison lefutott, az ismétlés és a sémaellenőrzés sikerült. [Indexmigráció](Backend/src/database/migrations/1764100000007-product-options-index.ts)

## AUD-108 – Lejárt hitelesítési adatok

A `db:prune-expired-auth` parancs alapból darabszámot mutat. `--apply` mellett táblánként legfeljebb 500, legalább egy órája lejárt rekordot kezel. A JWT-tiltólista sorait törli, a felhasználóknál két lejárt resetmezőt nulláz. A `SKIP LOCKED` lehetővé teszi a párhuzamos futást. A PostgreSQL-teszt igazolja az ismételhetőséget, a még érvényes adatok, a felhasználó és a jelszóverzió megőrzését. Az audit- és webhookelőzmények, rendelések, idempotenciarekordok és cache-verziók eltérő üzleti életciklusuk miatt maradnak a dokumentált retenciós eljárás alatt. [Üzemeltetési parancsok](Backend/README.md)

## AUD-109 – Böngészős és tartós teljesítmény

A historikus 17. fázis előtti frontend és a 20. fázis buildje CPU 4× lassítás, 36 képkocka és három-három ismétlés mellett váltakozó sorrendben futott. Mindhárom méreten a korábbi 13 React-commit és 12 layout után az új buildben nulla commit és nulla layout volt. A kijelölt blokk szerkesztése 51/201/501 helyett mindhárom esetben egy blokkot renderelt. Az 50/200/500 blokkos képkocka-p95 medián 16,8/33,2/33,4 → 16,8/16,8/66,7 ms. Ebben a sorozatban a számítási környezet más szintetikus munkát is futtatott. Ezután a terhelés leállítása után két-két váltakozó futás következett. Az 50/200/500 blokkos p95 medián 16,75/33,35/16,80 → 16,75/16,80/16,75 ms volt. Minden javított mintában 36, a történeti mintákban 41 Paint-esemény történt. Az 50 és 500 blokkos lassulás elkülönítve nem reprodukálódott, így a húzáskód változatlan. [17. fázis előzményei](CODEX_FRONTEND_PERFORMANCE_AUDIT.md)

A képméréshez 250×100 és 2600×1700 közötti helyi JPEG-ek, 24×24-es adat-URL és szintetikus termékgaléria készült. A mobil Chromium három hideg kontextusban mérte a képi válaszok bájtjait, a JS-heapet, az LCP/CLS értéket és a böngésző trace dekódolási eseményeit. A storefront megtartja a vezető kép azonnali betöltését és magas prioritását, a távolabbi képekhez natív lazy betöltést használ. Görgetés után a nagy kép és az adat-URL dekódolása sikerült. A Hero blokk a jelenlegi szerződés szerint szöveges volt, a vezető képi blokkot külön teszteltük.

| Útvonal | Induló képbájt | LCP-medián (ms) | CLS | JS-heap (MiB) | Dekódolási idő összege (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Storefront | 3 386 109 → 542 590 | 600 → 632 | 0 → 0 | 3,64 → 3,64 | 56,3 → 24,8 |
| Termékrészlet | 4 199 973 → 4 199 973 | 676 → 552 | 0 → 0 | 3,53 → 3,53 | 485,9 → 289,5 |
| Builder | 3 386 109 → 3 386 109 | 580 → 516 | 0 → 0 | 4,19 → 4,23 | 24,4 → 31,8 |

A storefront induló képbájtjai 84%-kal csökkentek. A rövid LCP különbség és a versengő futások miatt az időeredményekből nem következik tartós LCP-javulás. A termékrészlet és a Builder képkódja érintetlen maradt. A JavaScript heap a natív dekódolt képpuffereket külön nem méri. A galéria az eredeti képforrást használja, ezért a változatlan nagy képek méretezése további mérési tétel.

A `mixed-soak.cjs` cache nélküli, 25 párhuzamos klienses szakasza 1804,0 másodpercig futott megszakítás nélkül a 19. fázis záró forrásán. Az összes szakasz 1859,7 másodperc alatt 344 717 HTTP-hívást dolgozott fel nulla hibával. A tartós szakasz 332 712 hívása 184,43 HTTP-kérés/s áteresztőképességet adott, az üzleti műveletek áteresztőképessége 179,06/s. A p50/p95/p99 5,01/39,29/95,88 ms. A 100 klienses csúcs szakasz p95/p99 értéke 60,42/118,95 ms. A minta legfeljebb 21 PostgreSQL-kapcsolatot és 3 záron várakozó kapcsolatot látott. Deadlock nem volt.

Az első mért GC után a két Node-példány heapje 51,3/51,5 MiB, a végén 47,2/47,2 MiB. A záró RSS 328/319 MiB volt. A rezidens memória nőtt, a GC utáni heap alacsonyabb lett. A user és rendszer CPU-idő összege példányonként 384,6 és 361,6 másodperc. A Redis csúcsa 1,08 MB volt, katalóguskulcs nélkül.

A 20. fázis kódján két, egyenként 40 másodperces, 25 klienses steady szakasz futott új szintetikus adatbázisokon, azonos terhelési profillal. A táblázat a steady részre adja az időket, a memória és a kulcsszám az egész rövid futás csúcsa.

| Cache-mód | HTTP / üzleti művelet másodpercenként | p50/p95/p99 (ms) | Hibák | Cache | PostgreSQL kapcsolat / zárvárás csúcs | Redis bájt / kulcs csúcs |
| --- | ---: | ---: | ---: | --- | ---: | ---: |
| Kikapcsolva | 183,98 / 178,61 | 5,30 / 36,01 / 81,99 | 0 | 0 találat | 21 / 1 | 1 069 232 / 0 |
| Redis és helyi LRU | 185,55 / 180,12 | 4,87 / 35,59 / 77,59 | 0 | 694 találat, 171 hiány, 80,2% | 21 / 1 | 19 604 288 / 397 |

A rövid futások végén GC után a heap 46/46, illetve 53/53 MiB, az RSS 298/296, illetve 324/298 MiB a két backendpéldányon. Mindhárom futás után egyezett az egyedi rendelés, checkout kulcs és készletlevonás. A hosszú futásban ezekből 16 736 készült, a webhook és számlázási hívások száma egyaránt 1860 volt. Nem maradt negatív készlet, függő cache-verzió vagy lezárt fizetéshez tartozó foglalás. A rövid futások a külső szolgáltatói hívásokat szimuláló meglévő fixture-t használták. Az eredmény helyi, a hosztolt próba és a teljes hosszúságú cache-es mérés nyitott. Mindkét production cache alapértéke változatlan. [Mérési program](Backend/test/performance/mixed-soak.cjs)

## AUD-110 – Regresszió, lefedettség és CI

A PostgreSQL HTTP-próbák rövid időn belüli ismétlése reprodukálta a loopbackhez kötődő Redis auth limit felhalmozódását. A teszt minden futásban saját szintetikus IP-azonosítót használ, ugyanazt a production Redis-limitert futtatva. Két egymást követő teljes helyi E2E-futás sikeres volt ugyanazon Redis-példányon. A 19. fázis historikus hosztolt hibanaplójának letöltése továbbra is 403-at ad, így az egykori hiba azonossága nyitott. A Verify lépés sikertelen Jest assertionnél mostantól a teszt nevét és a hibás HTTP státuszkódpárt a GitHub Checks felületére is kiírja. A megőrzött tesztjelentésben nincs kényszerített újrapróbálkozás. A 20. fázis egyik köztes hosztolt futása a PostgreSQL HTTP-lépésnél megállt, a letöltési korlát erre a naplóra is érvényes. A későbbi, végleges alkalmazáskódot ellenőrző futás PostgreSQL-lépése sikerült. [Köztes futás](https://github.com/SteiglerViktorC87VHM/codex/actions/runs/46946267934) · [Forráskód záró futása](https://github.com/SteiglerViktorC87VHM/codex/actions/runs/46948111889)

A teljes helyi Jest-futtatás 72 csomagban 1734 tesztet, a valódi PostgreSQL–Redis E2E 44 tesztet, a frontend 27 Node-tesztet teljesített. A futó alkalmazás 137 regisztrált HTTP-útvonalából 137 jelent meg az E2E mérésében. Mindkét production build, TypeScript-ellenőrzés és függőségi audit sikeres, az auditok nulla találattal. Mindkét Chromium-csomag, a Builder-vázlat, az akadálymentességi próba és a storefront 101 kártyás (100+1) regressziója sikerült.

| Backend egységlefedettség | Statement | Branch | Function | Line |
| --- | ---: | ---: | ---: | ---: |
| Teljes fázis 19 | 65,47% | 65,89% | 54,33% | 66,74% |
| Teljes fázis 20 | 65,69% | 66,21% | 55,15% | 67,03% |
| Analytics service | 53,57% | 59,09% | 30,76% | 54,16% |
| Notification service | 27,27% | 15,00% | 15,78% | 27,47% |
| Store service | 40,51% | 35,84% | 38,88% | 40,54% |
| Component service | 59,67% | 58,00% | 63,63% | 62,16% |
| Product service | 70,90% | 57,47% | 62,50% | 72,44% |
| Category service | 70,12% | 51,47% | 81,81% | 70,42% |
| StoreAccess service | 64,44% | 46,66% | 75,00% | 63,15% |
| Katalóguscache | 65,00% | 48,71% | 66,66% | 72,09% |

Az Analytics új egységpróbái a tiltás előtti adathozzáférést, az üres adathalmazt és a bolti SQL-szűréseket vizsgálják. Az értesítési tesztek az olvasatlan számláló és a lapozás közös tenantját, illetve az egyéni törlés szűrőjét ellenőrzik. Az aggregátumok, külső bolttagok, kampányok, rollback, vázlat és cache-helyreállítás többtesztrétegű ellenőrzést kapott. Az egységi százalékok a Jest saját futását mérik.

| Lint terület | Formázási jelzések előtte → utána | Egyéb jelzések előtte → utána |
| --- | ---: | ---: |
| Backend alkalmazáskód | 2515 → 2599 | 842 → 650 |
| Backend tesztek | 4180 → 4272 | 3843 → 3859 |
| Frontend alkalmazáskód | 0 → 0 | 195 → 194 |
| Frontend tesztek | 0 → 0 | 25 → 25 |
| Frontend konfiguráció | 0 → 0 | 0 → 0 |

A backend alapkészlet a TypeScript-forrást és teszteket vizsgálja. Az ESLint a backend root MJS konfigurációt kihagyja. A frontend külön vizsgált konfigurációi nulla találatot adtak. A backend production `no-unsafe-member-access` 493 → 386, `no-unsafe-assignment` 198 → 155, `no-unsafe-argument` 65 → 39, `no-unsafe-call` 43 → 29, `no-unsafe-return` 5 → 4 és `require-await` 6 → 6. A megfelelő tesztjelzések 1525 → 1526, 438 → 437, 819 → 833, 331 → 332, 372 → 373 és 287 → 287. A frontend `no-explicit-any` 101 → 100. A fő hookjelzések száma változatlan. A teljes lintfutások a fennmaradó jelzések miatt hibakóddal térnek vissza.

## Nyitott tételek

- A megmaradt teljes admin címzett- és névjegyzéklisták, értékelési listák, audit szűrőértékek és legacy rendeléstörténetek külön kompatibilis lapozást vagy exportot igényelnek.
- A nagy történeti analitika és a többéves napok jelenlegi `MM.DD` csoportosítása, a részszavas találatszám költsége, a kampányok és a Builder publikálás terhelése további célzott munkát igényel.
- Éles engedélyezés előtt a projektgazdai kulcskezelés, a megtartott mentések, az egyedi legacy titokmezők és a szolgáltatói tesztfiókok ellenőrzése szükséges. [Kiadási kapuk](CODEX_RELEASE_CHECKLIST.md)

## 21. fázis

A további CI-hiba gyökérokát és a 20. fázis óta ellenőrzött változtatásokat az AUD-111–116 követi. [Aktuális audit](CODEX_FINAL_TARGETED_FIXES.md)

## 27. fázis

A korábbi AUD-109 vegyes terhelését a 27. fázis a jelenlegi alkalmazásforráson, három boltmérettel és külön erőforrás-idősorral folytatja. A hosztolt kapacitásmérés továbbra is nyitott. [Tartós terhelési és stabilitási audit](CODEX_FINAL_LOAD_AND_STABILITY_AUDIT.md)
