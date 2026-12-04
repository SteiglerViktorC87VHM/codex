# 16. fázis – Builder-vázlatok és szerkesztési védelem

Kiindulás `a1ad9c463316c49ff6fad8d3564146e7df94c9ec`. A mérés elkülönített szintetikus PostgreSQL 15, Redis 7, Chromium 156 és Node 24.22.3 környezetben, production Next.js builddel történt.

## AUD-086 – Helyi automatikus vázlat

A Builder korábban memóriában tartotta a félkész komponensfát. A lap újratöltése, bezárása vagy hálózati hiba esetén a figyelmeztetés önmagában kevés volt. A Builder 500 ms-os szünet után IndexedDB-be írja a módosított oldalakat, a komponenssorrendet és a beágyazást, a megváltozott témabeállításokat, az aktív oldalt és az alapverziót. Folyamatos szerkesztésnél kétmásodperces ellenőrzés menti a legújabb még tárolatlan állapotot. Az írás és az esetleg kiváltott vázlat törlése egyetlen IndexedDB-tranzakció. A szerkesztőlapok külön vázlatazonosítót használnak. Az autosave helyi művelet. A storefront és a Redis nem kap hozzá kérést.

A tárolási határ vázlatonként 16 MiB, böngészőoriginenként összesen 80 MiB és 24 vázlat, fiók–bolt páronként legfeljebb 5 vázlat. A méretkorlát elérésekor az aktuális módosítás megmarad a szerkesztőben. A felület jelzi a tárolási hibát, újrapróbálkozást és helyi JSON-letöltést kínál. A lejárat 7 nap, a takarítás a következő Builder-megnyitásnál vagy tárolásnál történik. Az IndexedDB-kapcsolat tranzakciónként bezárul. A debounce és az ellenőrző időzítő, a navigációs figyelők és a függő képbeolvasások unmountkor felszabadulnak. A 15. fázis mentési visszajelzési időzítője továbbra is effect-cleanupot használ.

## AUD-087 – Helyreállítás, jogosultság és navigáció

A Builder csak hitelesített tulajdonosi vagy platformadminisztrátori szerverválasz után listázza az adott fiók és bolt vázlatait. A tartalomban nincs Bearer token vagy szolgáltatói konfiguráció. A vázlat csak a szerkesztőben már felhasznált tartalmat és a megjelenéshez szükséges beállításokat tartalmazza. A kijelentkezés megtartja az eredeti fiók elkülönített vázlatát, amely ismételt hitelesítés után érhető el. A visszavont tokennel kezdeményezett visszaállítás új jogosultságellenőrzésen bukik el. Az eredeti Builder-jogosultság szerint a delegált munkatárs nem nyithatja meg a szerkesztőt. A bolt törlése után a jogosultságkapu megtagadja a betöltést. A törölt oldal vázlata a megmaradt bolt alatt letölthető, amíg a tárolási határidő él.

A felület megmutatja a vázlat időpontját, valamint a folytatást, az elvetést és a szerverállapot választását. Utóbbi megtartja a vázlatot egy következő megnyitásra. A helyreállított változat szerkesztési állapot. A mentés előtti figyelmeztetés csak akkor aktív, amikor a módosítások helyi tárolása még függőben van vagy hibát jelzett, illetve amikor képbeolvasás fut. A Next.js-link, a Builderből indított kijelentkezés és a dokumentum bezárása figyelmeztethet. A kliensoldali böngésző-visszalépés és a háttérbe kerülés megkísérli az utolsó tárolást. A böngésző által megszakított folyamatnál csak a korábban visszaigazolt IndexedDB-tranzakció ad biztos támpontot. A megnyitott szerkesztő offline is készít vázlatot. A jogosultságellenőrzést igénylő újranyitáshoz és teljes offline navigáció után hálózat kell. Az IndexedDB egy origin helyi tárolója, így eszközök között nincs szinkron, böngészőadat-törlés esetén a vázlat elveszhet.

## AUD-088 – Szerververzió és konkurens mentés

A hitelesített Builder-verzió az oldal-, komponens- és témaváltozások PostgreSQL-azonosítója. A `1764100000006` migráció a közös, halasztott revíziós mechanizmusban a commit részeként frissíti a bolt szerkesztési verzióját. A Builder a `X-Builder-Revision` fejlécet küldi publikáláskor, illetve oldal létrehozásakor és törlésekor. A backend az eredeti hozzáférési ellenőrzés után ellenőrzi a verziót, majd tranzakciózár mellett újra ellenőrzi a commit előtt. A válasz ugyanennek a tranzakciónak az új revízióját tartalmazza. Redis nélkül is PostgreSQL dönti el az írási sorrendet.

A szerkesztés csak a módosított oldalakat és témabeállításokat küldi. A többoldalas publikálás atomi marad. A mentés közben a felület zárolja az írási műveleteket, a képbeolvasás befejezéséig vár a publikálással. A megjelenített mentési időpont a sikeres szerverválasz beérkezésének helyi ideje. A hálózati hiba megtartja a vázlatot, a megerősített szervermentés kitakarítja az érintett vázlatot. Az oldal létrehozása és törlése a korábbi azonnali szerverművelet. Egy újabb verziónál HTTP 409 érkezik, megmarad az aktuális szerkesztés, és elérhető a vázlat megőrzése és újratöltése. Korábbi vázlat alkalmazása külön megerősítést, majd külön publikálást igényel. A szerverkorrekció csak a vázlatban módosított oldalakra és a módosított témabeállításokra terjed ki. Automatikus összeolvasztás nem készült.

A régebbi, fejléc nélküli közvetlen API-fogyasztók a korábbi mentési szerződést használhatják. Ezek írása is előreviszi a revíziót. Vegyes kiadásnál előbb a migráció és a backend telepítendő. A régi kliensek kiszolgálásának megszüntetése után értékelhető a fejléc kötelezővé tétele. A meglévő proxy- és Redis-kapcsolók alapértéke változatlan.

## AUD-089 – Helyi undo és redo

Az aktív oldal komponensfáján az undo/redo gombok és a Ctrl/Cmd+Z, Ctrl/Cmd+Y, illetve Ctrl/Cmd+Shift+Z működik. A szövegmezők natív visszavonása megmarad. Hozzáadás, törlés, mozgatás, duplikálás, méretezés és beágyazott mezőszerkesztés ugyanazt a helyi blokkállapotot módosítja. A történet összesen 20 bejegyzést vagy 2 MiB szerializált payloadot tart fenn. Az egymást követő, azonos mezőt érintő módosítások 650 ms-on belül egy lépésbe kerülnek. A túl nagy állapot kimarad a történetből. A publikálás vagy a vázlatból indulás új történetet kezd. A bolt- és oldalbeállítások, az azonnali szerveres oldallétrehozás és oldaltörlés külön maradnak.

## Mérések és regresszió

Négy Chromium-futás mediánja méretenként, a kiindulási commit és a 16. fázis production buildje között. Az időmérés tartalmazza a Playwright vezérlését és a látható állapot megvárását. A heapet és a DOM-ot a Chrome DevTools Protocol méri a kézi mentés után, kikényszerített szemétgyűjtéssel.

| Blokk | Betöltés (ms) | Kijelölés és szerkesztés (ms) | Kézi mentés (ms) | Heap (MiB) | DOM-csomópont | Új vázlat (ms / bájt) |
|---:|---:|---:|---:|---:|---:|---:|
| 50 | 274 → 257 | 80,5 → 80 | 88,5 → 60 | 4,5 → 4,7 | 430 → 710 | 790,5 / 7 042 |
| 200 | 264,5 → 331 | 85 → 84,5 | 93 → 79,5 | 4,9 → 5,3 | 1 030 → 1 037 | 797 / 26 942 |
| 500 | 342 → 324 | 112,5 → 110,5 | 148 → 128,5 | 5,6 → 6,4 | 2 230 → 2 237 | 806,5 / 66 842 |

A vázlat ideje tartalmazza az 500 ms-os szándékos késleltetést és a Playwright állapotfigyelését. A négyfutásos minta 200 blokknál lassabb betöltést mutatott. A szerkesztés ideje közel maradt a kiindulási értékhez, az 500 blokkos heap 0,8 MiB-bal nőtt. Az 50 blokkos DOM-érték és a DevTools által jelentett eseménykezelő-szám érzékeny a mintavételkor elért felületi állapotra. A heap mérés egy teljes Builder-lap pillanatképe.

A külön interakciós mérésben mindkét frontend-build ugyanazzal a szintetikus backenddel futott, méretenként négy ismétléssel. A blokk elengedésétől a megjelenéséig mért idő szintetikus drag-and-drop eseménnyel készült. Az előre váltás a még be nem töltött második oldalt, a visszaváltás a memóriában lévő szerkesztett oldalt mérte. A React-szám a teljes gyökér commitjait foglalja össze, beleértve a vázlat mentési állapotait.

| Blokk | Kijelölés (ms) | Szerkesztés (ms) | Blokk elengedése (ms) | Oldalváltás oda (ms) | Oldalváltás vissza (ms) | React-commit |
|---:|---:|---:|---:|---:|---:|---:|
| 50 | 85 → 76,5 | 22 → 19 | 14,5 → 16,5 | 87,5 → 81 | 49 → 49,5 | 16 → 19 |
| 200 | 64,5 → 67 | 21 → 27,5 | 16,5 → 20 | 79,5 → 76,5 | 62,5 → 63,5 | 16 → 19 |
| 500 | 87,5 → 72 | 40,5 → 35,5 | 35 → 27 | 99,5 → 75,5 | 113,5 → 89,5 | 16 → 19 |

Az elkülönített Node-mérésben 24 külön szerkesztés és 5 visszavonás után 15 visszavonható és 5 újraalkalmazható állapot maradt. A szerializált történet összmérete 50 blokknál 104 353 bájt, 200 blokknál 412 353 bájt, 500 blokknál 1 030 353 bájt volt. A szám nem tartalmazza a futtatókörnyezet objektum- és string-reprezentációjának többletét. A kiindulási Builderben nem volt komponens-előzménytár.

Az alapméréshez a `test/builder-performance.cjs` futtatható. A két részletesebb méréshez `SMOKE_BUILDER_INTERACTIONS=yes`, `SMOKE_BUILDER_ROUNDS=4` és az új buildnél `SMOKE_EXPECT_DRAFT=yes` kapcsolók használhatók.

Az ellenőrzésben 68 backend egységteszt-csomag (1717 teszt), 40 PostgreSQL–Redis E2E teszt (129/134 regisztrált HTTP-útvonalat érintett), 13 frontend egységteszt, a két meglévő Chromium-csomag és a célzott Chromium-vázlatpróba sikeres volt. Mindkét production build és TypeScript-ellenőrzés sikerült. Az új migrációt üres sémán, meglévő bolt revíziójának feltöltésével, visszagörgetéssel és újbóli futtatással is ellenőriztem. A production függőségi audit a frontenden nulla, a backenden négy korábbról megmaradt közepes tételt jelzett a `glob` függőségi láncában. Magas vagy kritikus tételt egyik audit sem jelzett.

A helyi vázlat és a visszaállítás offline szerkesztéssel, lapbezárással, újratöltéssel, eltérő fiókkal és bolttal, két párhuzamos böngészőlappal, visszavont tokennel és időközben törölt bolttal ellenőrzött. Az egyik korábbi Chromium-csomag a kvótahibát és a valódi adatvesztési figyelmeztetést szimulálja. A 409-es PostgreSQL HTTP-próba ugyanazon alapverzióról indít két írást, és az egyik elutasításával együtt ellenőrzi a megmaradó tartalmat, a régebbi API írását és a törölt oldalt. A kétpéldányos helyreállítási program verziózott publikálást futtatott megmaradó Redis-kulcsok és átmeneti Redis-kiesés mellett.

Külön profil szükséges a hosszú folyamatos munkamenethez, az egyedi React-komponensek rendereléséhez, a húzás közbeni képkockaidőhöz, az operációs rendszer által megszakított íráshoz és a hosztolt környezetben alkalmazott valós kvótákhoz. A felhasználó által szabad szövegként bevitt üzleti tartalomra a böngésző helyi tárolási szabályai vonatkoznak.

## 17. fázis

Az egyedi blokkok renderprofilja, a húzási képkockaidő és a vázlat részidői az AUD-090–091 alatt követhetők. A Chromium-vázlatpróba megtartotta az offline helyreállítás, undo/redo és a konkurens mentés HTTP 409-es konfliktusának ellenőrzését. [Frontend teljesítményaudit](CODEX_FRONTEND_PERFORMANCE_AUDIT.md)

## 18. fázis

A valódi Chromium–IndexedDB-próba a lejárt vázlat mindkét rekordjának törlését igazolja. A beágyazott méretváltozás unit tesztje a változatlan ágak megtartását és az új mentési payloadot ellenőrzi. [Tesztlefedettségi audit](CODEX_TEST_COVERAGE_AUDIT.md)

## 22. fázis

Az offline vázlatot és konfliktuskezelést production builden ismét ellenőrizte a [22. fázis](CODEX_FULL_BROWSER_ACCEPTANCE_AUDIT.md).
