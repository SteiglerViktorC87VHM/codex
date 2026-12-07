# 17. fázis – Frontend teljesítményaudit

Kiindulás `f8f2ba08f60da3a93cc4b69d75b3728543f8a2e2`. A 40 Next.js oldal production belépőcsomagját és a hozzájuk tartozó közös komponenseket ellenőriztem. A futásidős próbák helyi Chromium 156, Node 24.22.3, Next.js 16.4.6, PostgreSQL 15 és Redis 7 mellett, szintetikus fiókokkal, boltokkal és rendelésekkel futottak. A CSP érvényesítése aktív volt.

## AUD-090 – Builder render és húzás

A vászon korábban minden blokk React-elemeit újraépítette kiválasztáskor, tulajdonságcserénél és a dobási cél változásakor. Az egyedi blokkok most memoizált komponensek. Egy blokk áthelyezése, méretezése vagy mezőjének módosítása megőrzi az érintetlen blokkobjektumokat. A kijelölés továbbra is követhető az ősökön és a billentyűzetes fókuszon keresztül. A dobás visszajelzése a vászon vagy a legbelső célkonténer adatattribútumára kerül, és elhagyáskor, elengedéskor vagy a húzás végén törlődik. A menükapcsolatok listájának előállítása a Navigáció panelhez kötött. A hitelesített belépés után a bolt és az oldallista független kérései párhuzamosak.

A React DevTools hook a `data-block-type` elemek kattintáskezelőinek két egymást követő commit közötti referenciaváltozását számolja. Ez a konkrét Builder-blokk megjelenítését jelző mérés. A húzás a beágyazott blokk dragstart eseményével kezdődik, majd 36 animációs képkockán belül váltogatja a doboz és a vászon célt. A Chrome trace számlálja a Paint eseményeket, a CDP méri a layoutot és a szkriptidőt. A szintetikus húzás a teljes eseménysor alkalmazásoldali válaszát vizsgálja. A böngésző és az operációs rendszer natív kurzorának késleltetésére külön fizikai eszközpróba adhat adatot.

Két futás mediánja méretenként és CPU-módonként. A render/kijelölés és render/szerkesztés az egyes műveletek összes blokkfrissítése. A húzás 36 képkockájának p95 értéke, a layout- és Paint-eseményszám, valamint az elengedés és méretezés utáni UI-válasz külön mérés.

| CPU-lassítás | Blokk | Kijelölés / szerkesztés érintett blokkja | Húzási képkockaidő p95 (ms) | Húzás layout / Paint | Beágyazott dobás / méretezés (ms) |
|---|---:|---|---:|---|---|
| 1× | 50 | 51 → 1 / 51 → 1 | 16,8 → 18,04 | 9 → 0 / 40,5 → 36 | 11,3 → 5,9 / 12 → 8,2 |
| 1× | 200 | 201 → 1 / 201 → 1 | 16,8 → 16,75 | 9 → 0 / 40,5 → 36 | 9 → 7,3 / 15,5 → 12,4 |
| 1× | 500 | 501 → 2 / 501 → 1 | 16,8 → 16,75 | 9 → 0 / 40,5 → 36 | 11,4 → 10,4 / 15 → 12,3 |
| 4× | 50 | 51 → 1 / 51 → 1 | 16,72 → 28,77 | 9 → 0 / 40,5 → 36 | 14,9 → 19,3 / 11,4 → 15,1 |
| 4× | 200 | 201 → 1 / 201 → 1 | 24,2 → 16,75 | 9 → 0 / 40,5 → 36 | 26,8 → 27,4 / 18 → 15,4 |
| 4× | 500 | 501 → 1 / 501 → 1 | 18,04 → 16,8 | 9 → 0 / 40,5 → 36 | 135,7 → 34,3 / 47,8 → 20,9 |

| CPU-lassítás | Blokk | Betöltés (ms) | Heap (MiB) | Szerkesztési szkriptidő (ms) |
|---|---:|---:|---:|---:|
| 1× | 50 | 479,5 → 512 | 5,05 → 5,05 | 4,65 → 4,67 |
| 1× | 200 | 340,5 → 270,5 | 5,85 → 5,55 | 5,54 → 5,91 |
| 1× | 500 | 342 → 331,5 | 7,35 → 6,1 | 7,5 → 5,63 |
| 4× | 50 | 1373 → 1389 | 5,05 → 5 | 16,07 → 24,49 |
| 4× | 200 | 1338 → 1070 | 5,5 → 5,5 | 28,31 → 18,53 |
| 4× | 500 | 1229,5 → 1271 | 7,25 → 7,05 | 32,92 → 26,11 |

A húzás mért ablaka mindhárom mintán 13 → 0 React-commitot mutatott. A 4× CPU-lassítás mellett a 200 és 500 blokkos húzás javult, az 50 blokkos mintában a p95 nőtt. Az 50 blokkos vizsgálat és az 500 blokkos lassított indulás eltérései korlátozzák az általánosíthatóságot. A beágyazott blokk tesztje a mentési payloadban az új pozíciót és méretet is ellenőrzi. A méretezéspróba az inline méret átállítását szimulálja, majd a böngésző pointerup eseményével véglegesíti.

## AUD-091 – Helyi vázlat és történet

A vázlat szerializálása és az IndexedDB-tranzakció külön időzítést kapott. A komponensmódosítások strukturális megosztása csökkenti a React-hez szükséges új objektumok számát, és az előzmény továbbra is véges, szerializált pillanatképeket tart. A debouncing, a kétmásodperces ellenőrzés, a 7 napos megőrzés, a helyreállítás és a szerver HTTP 409-es konfliktuskezelése továbbra is aktív. Az előzmény és az IndexedDB létrehozásának fáziskülönbsége a 16. fázis együttes mérése volt. A jelenlegi mérés szétválasztja a szándékos várakozást, a JSON-szerializációt és a tranzakció időablakát.

Az 500 blokkos minta mediánja 1× CPU-n 0,35 → 0,45 ms szerializáció, 5,8 → 4,5 ms tranzakció és 898,5 → 807 ms felületi visszaigazolás, illetve 4× CPU-n 1,95 → 1,05 ms szerializáció, 7,3 → 13,35 ms tranzakció és 893 → 902,5 ms felületi visszaigazolás. A tranzakció a megnyitott IndexedDB-kapcsolaton indul, így a kapcsolódási idő nem része ennek a részidőnek. A felületi mérésben az 500 ms-os szándékos várakozás és az automatizált állapotfigyelés is szerepel. A mérés alapján az IndexedDB életciklusa és az előzménykorlát megtartható.

## AUD-092 – Storefront katalógus és hálózat

A kezdő lekérdezés a bolt metaadatait olvassa. Az aktív oldal komponensfáján a gyökér- és beágyazott termékrácsok kiválasztott termékazonosítói közös halmazba kerülnek. A képernyő 100 azonosítós részletekben kéri a PostgreSQL-ben a bolthoz kötött kártyaprojekciót. A termékrács nélküli oldalhoz nincs ilyen kérés. A rácsok megőrzik a kiválasztott termékeket, az ismétlődő kijelölés több rácsban megjelenhet, az elérhető termékek sorrendje a katalógus létrehozási sorrendje, azonos időpontnál azonosító szerint. A kártyához a név, aktuális ár, összehasonlító ár, első kép és kategóriaazonosító érkezik. A régi és az egytermékes publikus lekérdezés is elérhető. A kosár és a checkout szerveroldali ár-, kupon- és készletellenőrzése megmaradt.

A kártya végpont boltazonosító és ID-lista alapján szűr, valamint `Cache-Control: no-store` fejlécet küld. Aktuális árváltozás a következő HTTP-válaszban megjelenik. Másik bolt, törölt vagy ismeretlen termék nem jelenik meg. A storefront oldalon a már megnyitott oldal adatai a megnyitott bolt komponenséhez kötődnek, és boltváltáskor felszabadulnak. A függő komponens- és kártyakérés az oldal elhagyásakor megszakad. A Redis–LRU kapcsolók és a katalógus invalidálás alapértékei változatlanok. Kiadáskor az új backend végpontjai előzzék meg a frontendet. A fázisban nem változott az adatbázisséma.

Az 500 termékes mintában két, közös terméket mutató rács és egy rács nélküli oldal szerepelt. A sorrend kiindulás, új build, új build, kiindulás volt. A mobilprofil 390×844, 4× CPU-lassítás, 60 ms késleltetés és 200 000 B/s letöltés. Az asztali profil 1440×1000 és helyi hálózat. A meleg mintában ugyanabban a böngészőkörnyezetben töltődött újra az oldal.

| Profil | Betöltés | Kártyák megjelenése (ms) | LCP (ms) | Heap (MiB) | Interakció (ms) |
|---|---|---:|---:|---:|---:|
| Asztali | Hideg | 485 → 389 | 460 → 384 | 4,6 → 3,4 | 68,5 → 87 |
| Asztali | Meleg | 180,5 → 134,5 | 186 → 130 | 4,6 → 3,4 | 56 → 61 |
| Lassított mobil | Hideg | 8490 → 2488,5 | 8308 → 2144 | 4,6 → 3,4 | 190 → 193 |
| Lassított mobil | Meleg | 7130,5 → 1074 | 6874 → 626 | 4,6 → 3,5 | 153,5 → 136,5 |

A kezdeti API-válaszok összesen **1 268 250 → 2 147 bájt**. A kérésszám rácsos oldalon 3 → 4, a két azonos terméket mutató rács egy kártyakérést oszt meg. A hideg, lassított mobilprofilban a szkriptidő mediánja 314 → 267 ms és a megfigyelt főszálas blokkolási többlet 154 → 183 ms. A mobil CLS mediánja 0 → 0. Az asztali hideg JavaScript-átvitel 147 010 → 147 367 bájt. A rövid kosárinterakcióban nem jelentkezett következetes gyorsulás. A választestméreteket Playwright mérte, az erőforrások átviteladatai a böngésző által az adott originre közzétett értékek.

## AUD-093 – Kuponkezelés és analytics JavaScript

A tulajdonosi és admin kuponűrlap csak a kiválasztott hatókörhöz kér választási adatokat. A termékkereső 30-as oldalt tölt, a keresés 250 ms-ot vár, a másik oldalra vagy boltra váltás megszakítja az elavult kérést. A kijelölt azonosítók a keresés és lapozás közben megmaradnak. A hitelesített termékválasztó a meglévő kupon-kezeléshez használt `canManageProducts` jogot ellenőrzi és csak azonosítót és nevet ad. A PostgreSQL-tesztek a tulajdonos, adminisztrátor, delegált munkatárs, idegen bolt, visszavont tagság, keresés és limit viselkedését ellenőrzik.

A tulajdonosi és admin analitika külön JavaScript-csomagból tölti be a meglévő grafikonokat. A Recharts akkor indul, amikor az analitikai felület az adatlekérés után megjeleníti a grafikonokat. A fix magasságú grafikonkeret megmaradt. Az elhagyott analitika lekérése és a beállítások profilbetöltése megszakad. A beállítások visszajelzési időzítője unmountkor törlődik. A közös hitelesített HTTP-kliens ellenőrzi, hogy a válasz jogosultsága a közben aktív munkamenethez tartozik-e.

A kuponűrlap termékadatai az alapnézetben **1 361 833 → 0 bájt**, a termékválasztás első oldalán **1 361 833 → 2 378 bájt**.

A két fiókbeállítási GET kezdete közötti rés 16 → 0 ms volt a célzott böngészőpróbában. Mindkét GET és a mentés sikeres volt.

A production belépőcsomagban deduplikált JavaScript-fájlok mérete. Az analitikai grafikonok mindkét jogosultsággal betöltődtek. A grafikonok használatakor a külön Recharts csomag később letöltődik.

| Útvonal | Nyers bájt | Gzip bájt |
|---|---:|---:|
| `/admin` | 839 833 → 483 058 | 248 583 → 145 155 |
| `/stores/[storeId]` | 865 138 → 486 804 | 257 044 → 146 219 |
| `/stores/[storeId]/builder` | 544 777 → 546 401 | 162 312 → 163 161 |
| `/shop/[storeId]` | 484 183 → 484 987 | 144 910 → 145 275 |
| `/shop/[storeId]/checkout` | 490 895 → 490 895 | 147 121 → 147 129 |

## Útvonal- és erőforrás-leltár

| Felület | Adatbetöltés és erőforrások |
|---|---|
| Kezdőlap, belépés, regisztráció, jelszóhelyreállítás | A kezdőoldal nem igényel katalógust. Belépés és a regisztráció ugyanazon felület műveletei. A jelszókérés külön beküldés. |
| Vásárlói dashboard, profil, rendelésrészletek, beállítások | Saját fiók-, rendelés- és értesítési adatok. Beállításoknál a válasz és a visszajelzési időzítő élettartama a képernyőhöz kötött. Az ismételt, nagy rendeléstörténetek külön terhelési mintát igényelnek. |
| Boltnyitás és szerkesztés, boltlista, dashboard, Builder | Bolt- és engedélykérések, analitika, oldallista, aktív komponensek. A Builder teljes katalógusa továbbra is elérhető a szerkesztő termékválasztójához. |
| Bolt termékei és szerkesztőlapjai, rendelések és részletek, csapat, marketing, értékelés, auditnapló | A lapozott kezelői termék- és rendeléslisták megmaradtak. A konkrét részletek külön útvonalakon töltődnek. Az audit- és értékeléslisták nagy boltos adatmennyiségéhez külön lapozási próba marad. |
| Bolt pluginjai, piactér, admin pluginok | Szükséges a telepített elemek és a katalógus megkülönböztetése. A szolgáltatói hívásokat a szintetikus felület nem terhelte. |
| Admin boltlista, felhasználók, termékek, kategóriák, oldalak, kuponok, értékelés, értesítések, webhookok | A felhasználók és termékek kezelői listáján, valamint a webhooklistán megmaradt a lapozás. Az értékelés 15 másodperces látható automatizmusa és a névjegyzéket igénylő címzettválasztás külön mérendő. A delegált és platformadminisztrátori adatokat a kliens nem osztja meg. |
| Storefront, termékrészlet, kosár, checkout | A storefront három alapkérése mellett csak rács esetén kell kártya. A termékrészlet a 14. fázis egytermékes válaszát használja. A kosár helyi, a kupon és a rendelés külön szerverkérést használ. A Stripe betöltése és valódi szolgáltatói késleltetés külön mérendő. |

A rács képkártyái meglévő 4:5 képarányt tartanak fenn. A termékkártya képe aszinkron dekódol, és a Builder-előnézetben is késleltetetten töltődik. A storefront logó és a termékrészlet látható kiemelt képe továbbra is az eredeti URL-t használja. A Builder engedélyezett URL-jei és képadat-szűrése megmaradt. A helyi minta kép nélküli katalóguson futott. Méretbontásos kép- és adat-URL-profilhoz külön fixture kell. A Next képoptimalizáló külső forrásoknál engedélyezett hostmintákat, megfelelő képméretet és hosztolt transzformációs költségmérést igényel. A jelenlegi bolti egyedi forrásokhoz nem került be általános kép-proxy.

## Regresszió és fennmaradó mérések

- Backend 68 egységteszt-csomag és 1717 teszt, PostgreSQL–Redis E2E 40 teszt és 131/136 HTTP-útvonal. A kétpéldányos helyreállítási próba igazolta a kártya friss árát, a boltok elkülönítését, a régi cache érvénytelenítését és a Redis-kieséskori Builder-mentést.
- Frontend 13 egységteszt, mindkét meglévő Chromium-csomag, a Builder-vázlatpróba, a bolti és admin kuponválasztás, valamint a 101 termékes rács 100+1 azonosítós kéréssel sikeres. A Builder ismételt navigációs próbája 0 visszamaradt mentési időzítőt és 0–1 leválasztott DOM-gyökeret mért. A céloldal aktív API-kérései megjelentek a pillanatképben.
- Mindkét production build, mindkét TypeScript-ellenőrzés és a PostgreSQL migrációs történet/séma ellenőrzése sikeres. A frontend production függőségi audit 0 tételt, a backend a korábbi négy közepes `glob`-függőségi tételt mutatta.
- Axe-core, 390 px és WCAG A/AA szabályok mellett a Builder, storefront, kosár és checkout egyik buildben sem jelzett sértést. A termékrészlet korábbi egy kontrasztjelzése és a kuponűrlap három korábbi címkejelzése megmaradt.

A produkciós CDN, a felhasználói forgalomból számolt INP, a valós mobileszközök érintéses késleltetése, illetve a hosszú folyamatos üzemi memória alakulása helyi szintetikus futással nem igazolható. A storefront eseményidők és LCP, CLS értékek helyi Chrome-adatok. A TBT itt a megfigyelt 50 ms feletti főszálas feladatok többletideje a betöltést és a kipróbált kosárinterakciót lefedő időablakban. A mérés emiatt nem Lighthouse TBT és nem RUM. A kis ismétlésszám szórást enged.

## Reprodukció

A frontend könyvtárban a production build és szintetikus localhost API indítása után a `test/builder-performance.cjs` a Buildert, a `test/storefront-performance.cjs` a katalógust, a kuponkeresést és az axe-próbákat, a `test/frontend-bundle-profile.cjs` mind a 40 oldal kezdeti csomagját méri. A Builder kapcsolói `SMOKE_BUILDER_RENDER_PROFILE=yes`, `SMOKE_BUILDER_TRACE=yes`, `SMOKE_BUILDER_CPU_RATE=1` vagy `4`, `SMOKE_BUILDER_ROUNDS=2` és `SMOKE_EXPECT_DRAFT=yes`. A storefront próba közvetlenül egy kizárólag helyi, `codex_phase*_browser` nevű PostgreSQL-adatbázisba ír. A kupon- és axe-méréshez `SMOKE_MANAGEMENT_PROFILE=yes`, `SMOKE_AXE=yes`, az új klienshez `SMOKE_EXPECT_PRODUCT_OPTIONS=yes` szükséges. A többcsomagos rácspróbát a `SMOKE_CHECK_WIDE_GRID=yes` kapcsoló indítja. A `SMOKE_EXPECT_CARD_PROJECTION=yes` a storefront kérésszámát ellenőrzi. A JSON mérési eredményekből a szintetikus erőforrás-azonosítókat eltávolítottam. [Mérési adatok](Frontend/modular-ecommerce/test/evidence/frontend-performance-phase-17.json)

## 18. fázis

A 101 kártyás és a megszakított kuponkeresési regresszió sikeres. A termékrészlet és a kuponűrlap fennmaradó axe-core jelzéseit javítottuk és újramértük. [Tesztlefedettségi audit](CODEX_TEST_COVERAGE_AUDIT.md)

## 20. fázis

Az AUD-107 a Builder célzott termékkártyáit és az AUD-109 az ismételt húzási, valamint a valós képbájtokkal végzett mérést tartalmazza. [Aktuális audit](CODEX_REMAINING_IMPROVEMENTS_AUDIT.md)

## 22. fázis

A [22. fázis](CODEX_FULL_BROWSER_ACCEPTANCE_AUDIT.md) a célzott storefront-termékkéréseket és a böngészős funkcionális határokat ellenőrizte.

## 27. fázis

A Builder azonos dokumentumban végzett ciklusain 50, 200 és 500 blokk mellett egy szerkesztett blokk renderelődött, húzás közben nulla React-commit volt. A navigáció utáni memória, a megmaradt elemek és a Firefox/WebKit regresszió külön követhető. [Tartós terhelési és stabilitási audit](CODEX_FINAL_LOAD_AND_STABILITY_AUDIT.md)
