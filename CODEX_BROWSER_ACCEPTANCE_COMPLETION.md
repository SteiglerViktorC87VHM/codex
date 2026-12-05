# 23. fázis – Böngészős elfogadás folytatása

A kiindulási commit `f01f0139ef0c87a38f78cfecd7bff47631925e54`. A meglévő 146 sor eredeti tesztazonosítói megmaradtak. A NOT TESTED esetek száma 56-ról 31-re csökkent. A fázis 25 korábban nyitott esetet igazolt, köztük négy esetet javítás utáni újrateszteléssel. A teljes elfogadás nyitott. [Aktuális tesztmátrix](CODEX_FUNCTIONAL_ACCEPTANCE_MATRIX.csv)

| Állapot | 22. fázis | 23. fázis |
| --- | ---: | ---: |
| PASS | 73 | 94 |
| FIXED | 7 | 11 |
| FAIL | 0 | 0 |
| NOT TESTED | 56 | 31 |
| BLOCKED | 6 | 6 |
| NOT IMPLEMENTED | 4 | 4 |

Az implementált vagy külső környezetet igénylő esetekhez viszonyítva a bizonyított lefedettség 105/142, azaz 73,9%. A hat blokkolt eset nélkül 105/136, azaz 77,2%. A mátrix sikeres böngészős ügyleteket és külön jelölt szolgáltatói visszaolvasást tartalmaz. A részlegesen lefedett összetett esetek megőrizték a korábbi státuszukat.

## AUD-124 – Fizetés, számlázás és kézbesítés

A lefordított backend külön PostgreSQL-adatbázissal és Redis-példánnyal futott. A Stripe SDK HTTP-transportja és a Billingo kérései egy `NODE_ENV=test` mellett külön betöltött, loopbackre kötött fixture-hez kerültek. A Chromium a helyi Stripe JS-fixture-rel működtette a kártyamezőt és a fizetés megerősítését. A production kód szolgáltatói URL-jei, CSP-je és ellenőrzései megmaradtak. Éles tranzakció vagy számla nem keletkezett. [Mock és Chromium-próbák](Frontend/modular-ecommerce/test/browser-payment-acceptance.cjs)

- Késői és ismételt Stripe-esemény után egy fizetési szándék, egy idempotenciarekord, egyszeri készletcsökkenés és egy számla. Az ellenkező sorrendben érkező korábbi hibás és megszakított események nem módosították a végleges állapotot.
- Megszakított kártyaút és lapfrissítés, valamint az elveszett HTTP rendelésválasz és ismételt beküldés során ugyanaz a rendelés folytatódott. Az elutasított fizetésnél megmaradt az aktív foglalás. A lejárt kísérlet egyeztetése megszüntette a foglalást és megőrizte a készletet.
- Billingo partnerhiba után a számlázás újrapróbálható. Számlakiállítás utáni elveszett vagy hibás szolgáltatói válasz és külön, célzott helyi PostgreSQL-íráshiba után az egyeztetés visszaállította a számlahivatkozást. A dokumentumszámláló minden esetben egy kiállítást adott. A kézi kézbesítés és a checkout felületi művelet, a fizetési és számlázási egyeztetés jelenleg API-művelet.
- A helyi logisztikai fixture eseménye után a tulajdonosi felület Kiszállítva, majd Kézbesítve állapotra váltott. Ugyanazon kézbesítési esemény ismétlése nem állított ki második számlát. A szolgáltatók éles elfogadása továbbra is külön feladat.

## AUD-125 – Fiók és munkamenetek

A böngészős esetek ellenőrizték a hibás és duplikált regisztrációt, hibás jelszót, vendégátirányítást, lejárt és már felhasznált Mailpit-linket, valamint a másik vásárló rendelésének és profiljának megtagadását. A 31 rendeléses számlán az első és a második oldal külön tételeket adott. Az értesítési számláló, megnyitáskori tömeges olvasás, törlés és az idegen értesítések függetlensége igazolt. A jelszóváltás mindkét korábbi munkamenetet érvénytelenítette. Kijelentkezést követően a másik lap frissítése és a böngésző visszalépése a bejelentkezéshez vezetett. [Fiókpróbák](Frontend/modular-ecommerce/test/browser-account-acceptance.cjs)

## AUD-126 – Szóközökből álló checkout-adatok

A böngésző a kizárólag szóközökből álló címmel korábban HTTP 201 választ kapott. A név, telefon, város és cím most legalább egy nem üres karaktert igényel. A böngésző fókuszálja az érintett mezőt, a szerver közvetlen beküldésnél mind a négy mezőre HTTP 400 választ ad. Érvényes vendég- és kártyás rendelések mentése továbbra is igazolt. [Javítás](https://github.com/SteiglerViktorC87VHM/codex/commit/18331f8)

## AUD-127 – Boltnyitás, törlés, galéria és kupon

A boltnyitó a backend üzenettömbjén szövegműveletet próbált végrehajtani, ezért például a túl rövid név után eltűnt a hibavisszajelzés. A rövid, üres vagy csak szóközökből álló név és az üresre normalizálódó URL elutasítása most látható. A foglalt név és URL külön próbát kapott. A boltkártya törlésgombja hozzáférhető nevet kapott. A törlés visszavonása és elfogadása után az adatbázis és a publikus felület is a megfelelő állapotot mutatta.

Két tényleges helyi PNG és galériaváltás, mennyiség növelése a kosárban, törlés és üres kosár újratöltése sikerült. A lejárt, hibás és már beváltott kuponokat a checkout elutasította. A 2500 Ft-os tételen az egyszeri 20%-os kupon 2000 Ft-os mentett rendelést és egy beváltást adott. Készlethiányban nem jött létre második rendelés. [Katalógus- és pénztárpróbák](Frontend/modular-ecommerce/test/browser-catalog-acceptance.cjs)

## AUD-128 – Builder szerkesztés és teljesítmény

Tényleges Chromium húzás a palettáról a dobozba, beágyazott mozgatás szélső helyzetbe és natív egérméretezés után a publikált geometria megmaradt. Az előzménytár 23 módosításból a legfrissebb 20-at őrizte meg. A nagy kép 2 MiB-os összesített korlát mellett két állapotot engedett visszavonni. Oldal létrehozása, átnevezése, egyedi háttérszíne, menübekötése, tényleges publikus megjelenése és törlése böngészőben sikerült. [Builder-próbák](Frontend/modular-ecommerce/test/browser-builder-acceptance.cjs)

50, 200 és 500 blokkon ugyanazzal a helyi konfigurációval ment a szerkesztés, lapváltás, vázlat, mentés és publikus visszaolvasás. Egy-egy Chromium/CDP minta alapján a mentés 210, 127 és 275 ms, a Builder heap 5,3, 5,8 és 6,3 MiB volt. A 105 termékes storefront továbbra is 100 és 5 azonosítót kér. Ezek célzott regressziós próbák és helyi pillanatképek. [Mérőszkript](Frontend/modular-ecommerce/test/builder-performance.cjs)

## AUD-129 – Admin értesítések és rendszerbeállítások

A célzott felhasználói, célzott bolti és tömeges vásárlói értesítések PostgreSQL-címzettjei egyeztek a felületen kiválasztott csoportokkal. A két időkorlát mező korábban hozzáférhető név nélkül jelent meg, most a látható címkéjükhöz kapcsolódnak. Az admin felület változtatása után a PostgreSQL-ben az új beállítások szerepeltek, a boltnyitás 403, a checkout 503 választ kapott a mentett üzenettel. A cache-ürítés és az eredeti beállítások visszaállítása ellenőrzött.

## AUD-130 – Eredeti változat, fennmaradó esetek és regresszió

A `17448fed178cc643058b9709cd25116f9a380369` tartalma külön mappában, külön PostgreSQL-adatbázissal és Redis-példánnyal futott. A backend buildje sikerült. A Next.js 16.2.1 production buildjét a `/admin/categories` oldalon a Suspense határ nélküli `useSearchParams` állította le. Az eredeti fejlesztői példányban a kezdőlap, bejelentkezés és tulajdonosi boltlista működött. Az eredeti kezdőlapi regisztrációgomb nem navigált, a termékrészlet a vizsgált fejlesztői példányon 404-et adott. A jelenlegi build az összehasonlított termékrészletet, kosarat és hat checkout-mezőt megjelenítette. A teljes mély paritás nyitott.

A négy korábbi NOT IMPLEMENTED sorhoz az eredeti forrásban sem találtam működő vásárlói kedvencműveletet, analitikai időszakválasztót, VIDEO/REVIEWS Builder-renderert vagy UUID-alapú publikus bolti nyitóoldalt. A termék és checkout UUID-tartalékága külön meglévő funkció. A teljes jogosultsági keresztszorzat, pluginok konfigurációbiztonságának teljes felületi életciklusa, több admin CRUD, teljes hálózati és infrastruktúra-próbasor, valamint további marketing- és értékelési kombinációk a megjelölt tesztazonosítóktól folytathatók. Firefox és WebKit letöltését továbbra is HTTP 403 állította meg. A fizikai eszközök, a képernyőolvasó és a szolgáltatói hozzáférést igénylő esetek blokkoltak. [Fennmaradó esetek](CODEX_FUNCTIONAL_ACCEPTANCE_MATRIX.csv)

Az automatizált védelem 1734 backend-egységtesztet, 46 PostgreSQL–Redis E2E-tesztet, 138/138 megfigyelt HTTP-útvonalat és 27 frontend-tesztet tartalmaz. Mindkét production build, TypeScript, a nyolc migráció alkalmazása és sémaellenőrzése, valamint mindkét production függőségi audit sikerült. Az összes régi böngészős csomag és a kiegészítő Chromium-próbák az elkülönített Verify-futásban reprodukálhatók. Új migrációra nem volt szükség. [Futtatás](MANUAL_ACCEPTANCE_TEST.md#23-fázis--a-fennmaradó-esetek-futtatása)

## 24. fázis

A célzott Chromium- és PostgreSQL-elfogadás eredményei, a delegált kuponkezelés és az adminoldalak boltszűrésének javítása, valamint a nyitott esetek a 24. fázis jelentésében követhetők. [Elfogadási jelentés](CODEX_BROWSER_ACCEPTANCE_FINAL.md) · [Tesztmátrix](CODEX_FUNCTIONAL_ACCEPTANCE_MATRIX.csv)
