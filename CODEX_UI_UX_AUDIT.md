# 7. fázis – Frontend használhatóság, reszponzivitás és akadálymentesség

Kiindulópont a `5476cb9e8fba9682a2b3dc8605c6725ebf363409` commit. A változtatások a meglévő Next.js felületekre épülnek. Backend API- és sémaváltozás nem tartozik a fázishoz.

| Azonosító | Állapot | Hiba, javítás és ellenőrzés |
| --- | --- | --- |
| AUD-033 | Javítva a mért fő útvonalakon | A fix admin oldalsáv elfoglalta a mobilos nézetet, több fejléc és űrlap kilógott. Az admin és a bolti kezelő ugyanazt a billentyűzettel elérhető navigációt használja. A táblázatok saját, fókuszolható görgetési területet kaptak, az űrlapok és a fejléc műveletei tördelődnek. |
| AUD-034 | Javítva az ellenőrzött Builder-műveletekre | A meglévő blokkok kiválasztása és a konténerbe helyezés egérre támaszkodott. Asztalon külön áll a katalógus, a vászon és a tulajdonságpanel. Keskeny nézetben egymás alá kerülnek. A vásznon nyílbillentyűvel lehet blokkot választani, Enterrel beállításokat nyitni. A kezelőgombokkal a blokk átrendezhető, duplikálható, törölhető és a konténerben léptethető. A drag-and-drop megmaradt. |
| AUD-035 | Javítva az ellenőrzött esetekre | A Builder betöltése a teljes tulajdonosi boltlistát használta, és oldalváltáskor késve beérkező kéréshez kötődött. A szerver hozzáférés-ellenőrzése után a kliens az aktív bolt adatait kéri. Az oldalkérést az oldalazonosítóhoz köti, megszakítja váltáskor, és újrapróbálást ad. Megszakadt mentés után megmaradnak a módosítások. A mentetlen állapot látható, normál frissítésnél és belső link követésekor figyelmeztet. |
| AUD-036 | Javítva | A kosár oldalsávja nem kezelte modálisan a fókuszt, a törlés egérrámutatásra jelent meg, a checkout címkéi a mezőbe íráskor eltűntek. Közös natív kosárdialógus, végig látható címkék, jelzett fizetési választás és kisebb mobilos térközök készültek. |
| AUD-037 | Javítva a mért felületeken, részleges akadálymentességi lefedettség | Magyar dokumentumnyelv, látható fókusz, csökkentett mozgás, címkézett profil-, termék-, beállítás- és adminmezők, billentyűzetes pluginváltó, valamint natív kategória- és pluginűrlap-dialógus. |
| AUD-038 | Javítva az ellenőrzött ágakon | A storefrontnál az üres oldal vagy hibás lekérés tartós betöltést okozhatott. A bolt és az oldal tartalmának betöltése hibát és újrapróbálást jelez, az üres bolt külön állapotot kapott. Az alapértelmezett szöveg alkalmazkodik a világos vagy sötét témához. A kézzel megadott szövegszín és a bolti akcentusszín használatban marad. |
| AUD-039 | Nyitott | A 390 px-es automatizált szkennelés maradék kontrasztjelzései, egyedi bolttémák kézi akadálymentességi vizsgálata, tartós böngészőmemória-profil és a nagy Builder-oldalak további renderprofilja. |

## Böngészős hatókör

A fő mátrix valódi Chromium 156-ban futott, 360, 390, 768, 1024 és 1440 px szélességen. A 21 útvonal lefedte a kezdőlapot, belépést, regisztrációt, vásárlói profilt és rendeléstörténetet, boltlistát, boltnyitást, bolti analitikát, terméklistát és terméklétrehozást, rendeléslistát, integrációkat, csapatkezelést, Buildert, admináttekintést, kategóriát, webhooknaplót, pluginkatalógust, storefrontot, termékrészletet és checkoutot.

A dokumentum vízszintes túlcsordulását `document.documentElement.scrollWidth - innerWidth` értékkel mértük. A táblázatok saját vízszintes görgetése szándékos. A mentett összehasonlító képek szintetikus tartalmat mutatnak; a screenshotok nincsenek a verziókövetésben.

## Adat- és jogosultságvédelem

- A Builder a meglévő tulajdonosi és platformadminisztrátori kapu mögött maradt. A delegált munkatárs böngészőből eléri a rá bízott bolt termékeit, másik bolt termékeit, a Buildert és a csapatkezelést a meglévő jogosultsági határok védik.
- Az utánvétes vendég- és bejelentkezett checkout a meglévő API-t használja. A regresszió lefedi az árváltozás újramegerősítését, az idempotens rendelést, a saját rendelés visszaolvasását és a helyi levélküldést.
- A nyolc katalógusból elérhető blokk a Főcím, Szöveg, Gomb, Kép, Logó, Menü, Termékrács és Doboz. A forrás típusaiban szereplő Videó és Értékelések a jelenlegi szerkesztőből nem hozhatók létre. A meglévő jogosultsági korlátozások a [funkcionális auditban](CODEX_FUNCTIONAL_AUDIT.md) is követhetők.

## Reszponzivitás és akadálymentesség

A fő mátrix 105 nézetét vizsgáltuk meg előtte és utána. A kiinduló build 22 nézetében volt dokumentumszintű túllógás. Az admin webhooklista 360 px-en 503 px-rel, a terméklista 131 px-rel nyúlt túl. A módosított buildben egyik mért fő nézetben sem volt dokumentumszintű túllógás. A kiegészítő mátrix 20 útvonalat ellenőrzött 390 és 1440 px-en, köztük a bolti beállításokat, szerkesztést, auditot, marketinget, piactereket, kuponokat és a további adminlistákat. Mind a 40 kiegészítő nézet elfért a dokumentumszélességen.

Az axe-core 4.14.1 futtatása 390 px-en 21 fő nézetet mért a WCAG 2.0–2.2 A és AA szabálycímkéivel. A fő mátrixban a megjelölt elemek száma 59 → 13 volt. Az utolsó Builder-ellenőrzés további három kontrasztjelzést zárt le. A 10 fennmaradó jelzés a boltnyitás, valamint az admin kategória-, webhook- és pluginoldal kontrasztjára vonatkozik. A böngészős próbák ellenőrizték a menü és a kosár fókuszát, az Escape bezárást és fókusz-visszaállítást, a kategóriadialógust, a Builder nyílbillentyűit, a látható fókuszt és a csökkentett mozgást. Az eredmény az ellenőrzött állapotokra vonatkozik. Teljes WCAG 2.2 AA igazoláshoz képernyőolvasós vizsgálat és több egyedi bolttéma szükséges.

## Teljesítmény

A 200 szövegblokkos Builder- és a storefront-mérés helyi production buildeken, azonos szintetikus PostgreSQL–Redis adatok mellett futott. A Builder CDP-mérése három friss Chromium-oldalt használt. A React DevTools hook a blokk kiválasztása és a mező módosítása alatt a teljes React-gyökér commitjait számolta. A belső komponensek újrarenderelésének egyedi okait ez a mérés nem különíti el. A heap pillanatfelvétel, tartóssági méréshez hosszabb munkamenet szükséges. A storefront öt üres böngészőkörnyezettel futott, a JavaScript-szám a kezdeti átvitel tömörített törzsmérete. Az LCP száma helyi minta, változó hálózati körülmények és valódi katalógusok külön vizsgálatot igényelnek.

| Mérés, medián | Előtte | Utána |
| --- | ---: | ---: |
| Builder, a 200 blokkos oldal kiválasztásától a tartalomig | 74 ms | 87 ms |
| Builder, kijelölés és szövegcsere alatti React-commitok | 3 | 2 |
| Builder, kijelölés és szövegcsere alatti szkriptidő | 15 ms | 11 ms |
| Builder, DOM-csomópontok a szerkesztés után | 1 199 | 1 301 |
| Builder, böngésző JavaScript-heap a szerkesztés után | 6 270 652 B | 6 496 684 B |
| Storefront, LCP | 264 ms | 272 ms |
| Storefront, kezdeti JavaScript | 136 206 B | 140 074 B |
| Storefront, kezdeti bolti API-kérések | 3 | 3 |

A 200 blokkos oldal megnyitása és a storefront LCP-je ebben a mintában lassult. A Builder szerkesztéskor kevesebb React-commitot és rövidebb szkriptidőt mért. A három panel, az új állapotjelzések és a kosárdialógus további DOM-ot, illetve JavaScriptet igényelnek.

A képkérés-próbán 12 helyi termékkép került egy 2 600 px magas blokk után. A kezdeti nézetben 12 → 0 képkérés indult. A rácshoz görgetés után három kép töltődött be az első mért szakaszban. A fő termékkép továbbra is a kezdeti nézettel töltődik be.

## Regresszió

- Backend Jest 66 csomag, 1 709 teszt. PostgreSQL–Redis HTTP E2E 20 teszt. A TypeScript teljes ellenőrzése közben javítottuk a korábban hibásan típusozott szintetikus webhook-tesztadatot.
- Mindkét production build, mindkét TypeScript-ellenőrzés és a 4 frontend Node-teszt sikeres.
- A meglévő Chromium-smoke ellenőrizte a megszakadt Builder-mentés utáni újrapróbálást, a vendég checkout ár-újramegerősítését, a helyi Mailpit-visszaigazolást és az admin webhooklapozást. Az új Chromium-próba lefedi a Builder blokkműveleteit, az érintéses hozzáadást, a boltváltást, a termék- és kategóriaműveleteket, a pluginbeállítást, a storefront újrapróbálását és a vásárlói rendelést. A tesztek elkülönített adatokkal futnak. [Böngészős regressziók](Frontend/modular-ecommerce/test)

A böngészős regresszió reprodukciójához indíts helyi, migrált API-t és Next.js production buildet. A vizsgálat a `SMOKE_API_URL`, `SMOKE_WEB_URL`, `CHROMIUM_PATH`, `PLAYWRIGHT_PACKAGE` környezeti változókat használja. A kategória- és pluginpróbához add meg a helyi szintetikus admin jelszavát `SMOKE_ADMIN_PASSWORD` néven.

```bash
cd Frontend/modular-ecommerce
SMOKE_SYNTHETIC_DB=yes node test/browser-ui.cjs
```

## Nyitott

A böngésző vissza gombján végzett kliensoldali útvonalváltás és az automatikus draftmentés külön feladat. A hosszú szerkesztői munkamenet memóriája, az egyedi témák képernyőolvasós próbája, a teljes checkout kártyás szolgáltatói sandbox és a piactéri import ellenőrzése nyitott. Az érintett szolgáltatói próbák helyi tesztadatot és blokkolt külső böngészőkéréseket használtak.

## 8. fázis – AUD-039

A boltnyitás, valamint az admin kategória-, webhook- és pluginlista korábbi 10 kontrasztjelzése 0-ra csökkent az ismételt, 390 px-es axe-core próbában. A képernyőolvasós és egyedi témás vizsgálat, valamint a tartós profilozás hátravan. [Kódminőségi audit](CODEX_CODE_QUALITY_AUDIT.md)

## 10. fázis – Kezelői listák és munkamenet

A Chromium-szkript tényleges API-válaszokkal két termékoldal között lép előre és vissza, külön ellenőrzi a kijelentkezéskor eltávolított tokent és a védett profil betöltését. A teljes képernyőolvasós és egyedi bolt-témás vizsgálat nyitott. [Funkcionális bizonyíték](CODEX_FINAL_FIXES.md)

## 16. fázis

A Builder helyi vázlatot, egyértelmű helyreállítási döntést, elkülönült tárolási és szerverállapotot és billentyűzetes undo/redo műveletet kapott. [Builder-audit](CODEX_BUILDER_ENHANCEMENT_AUDIT.md)

## 17. fázis

A Builder, storefront, kosár és checkout 390 px-es axe-core vizsgálata nem talált sértést az ellenőrzött mintán. A termékrészlet meglévő kontrasztjelzése és a kuponűrlap meglévő címkejelzései nyitottak. A beágyazott Builder-blokk pozíciója és méretei a mentési payloadban is igazoltak. [Frontend teljesítményaudit](CODEX_FRONTEND_PERFORMANCE_AUDIT.md)

## 18. fázis

A termékoldal és mindkét kuponűrlap a célzott 390 px-es axe-core futásban nulla jelzést adott. A képernyőolvasós és további témás lefedettség részleges. [Tesztlefedettségi audit](CODEX_TEST_COVERAGE_AUDIT.md)

## 22. fázis

A 320 px szélességen javított vásárlói nézeteket, az admin felhasználószerkesztő fókuszkezelését és az új axe-próbákat a [22. fázis](CODEX_FULL_BROWSER_ACCEPTANCE_AUDIT.md) rögzíti.

## 23. fázis

A 23. fázis 25 korábban nyitott elfogadási esetet igazolt. A böngészős és adatbázisos bizonyíték, valamint a nyitott esetek az [elfogadási jelentésben](CODEX_BROWSER_ACCEPTANCE_COMPLETION.md) és a [tesztmátrixban](CODEX_FUNCTIONAL_ACCEPTANCE_MATRIX.csv) követhetők.

## 25. fázis

A motoronkénti eredmények, a PostgreSQL-alapú rendelésállapot-mátrix és a nyitott elfogadási esetek a 25. fázis jelentésében követhetők. [Jelentés](CODEX_CROSS_BROWSER_AND_FINAL_ACCEPTANCE.md) · [Tesztmátrix](CODEX_FUNCTIONAL_ACCEPTANCE_MATRIX.csv)
