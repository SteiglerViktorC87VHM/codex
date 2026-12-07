# Manuális elfogadási teszt

Indíts szintetikus helyi környezetet a [helyi útmutató](LOCAL_SETUP.md) szerint. Készíts két külön boltot, mindkettőben legalább egy raktáron lévő termékkel. Külön böngészőprofil vagy privát ablak segítségével használd a vendég, vásárló, két tulajdonos, delegált munkatárs és admin szerepköröket. A tesztben létrehozott rekordok az elkülönített helyi adatbázisba kerülnek.

## Helyi elfogadás

| Kész | Szerepkör és előfeltétel | Művelet | Elvárt eredmény |
| --- | --- | --- | --- |
| ☐ | Vendég, üres böngészőprofil | Kezdőlapról regisztrálj vásárlói, majd másik címmel eladói fiókot. Próbálj ismét a meglévő címmel regisztrálni. | A két fiók a megfelelő felületre lép be. A foglalt címhez érthető hiba jelenik meg. |
| ☐ | Vásárló, sikeres belépés | Szerkeszd a telefonszámot a Profilban, ments és tölts újra. Jelentkezz ki, és nyisd meg újra a profilt. | A módosítás perzisztál. Kijelentkezés után a belépőoldal nyílik meg. |
| ☐ | Vásárló, azonos fiók két ablakban, Mailpit fut | Az első ablakban módosíts jelszót. A másik ablakban nyisd meg újra a profilt. Kérj jelszó-visszaállító levelet, használd kétszer a linket. | Az előző munkamenetet visszautasítja, az új jelszó működik. A Mailpit megkap egy linket, amely csak egyszer használható. |
| ☐ | Bolttulajdonos, belépés | Hozz létre két boltot. Szerkeszd az első nevét és slugját, nyisd meg a nyilvános linket. | Az új adatok megjelennek. Az első bolt módosítása a másodikat nem érinti. |
| ☐ | Tulajdonos, saját bolt | Hozz létre kategóriát és terméket. Módosíts képet, árat és készletet. Sok terméknél lépj a következő oldalra, majd vissza. | A változások megmaradnak, a lapozás stabil. A másik bolt termékei nem jelennek meg a kezelőlistán. |
| ☐ | Tulajdonos, két mintatermék | Hozz létre százalékos kupont az egyik termékre, majd próbáld a másikon. Kapcsold ki vagy töröld. | Csak a megfelelő tételek kapnak kedvezményt. Kikapcsolás vagy törlés után a kód elutasított. |
| ☐ | Tulajdonos, Builder | Készíts és ments egy további oldalt. Adj hozzá főcímet, szöveget, navigációt, képet, logót, gombot, termékrácsot és dobozt, benne beágyazott blokkal. Nyisd meg az előnézetet és a storefrontot. | A mentett tartalom és a belső navigáció visszatöltés után is megmarad. A másik bolt tartalma nem változik. |
| ☐ | Tulajdonos, meglévő mentett Builder-oldal | Szakítsd meg a mentési kérést a böngésző hálózati paneljén. Állítsd vissza a hálózatot, ments újra. | Az első hiba jelzett, a szerkesztett tartalom megmarad, a második mentés megjelenik a storefronton. |
| ☐ | Vendég, két nyilvános bolt | Tegyél mindkét boltban eltérő terméket a kosárba. Válts a két bolt között, tölts újra, és rendelj az elsőből utánvéttel. | A kosarak elkülönülnek. Egy rendelés jön létre, a második bolt kosara megmarad. |
| ☐ | Vásárló, saját fiók és raktáron lévő termék | Adj le rendelést utánvéttel. A boltban változtasd meg az árat a kosár megnyitása után. Próbáld kétszer gyorsan elküldeni és nézd meg a rendeléstörténetet. | Az új árhoz külön megerősítés kell, egy rendelés készül, a saját előzményekben megjelenik. |
| ☐ | Két vendég/vásárló, egyetlen készletegység | Két ablakból erősítsd meg közel egyszerre ugyanazt a terméket. | Egy rendelés kap készletet. A másik kap egyértelmű hibát, a készlet nem válik negatívvá. |
| ☐ | Tulajdonos, saját rendelés | Nyisd meg a lapozott rendeléslistát, módosíts rendelésállapotot, töltsd újra a részleteket és nézd meg az analitikát. | Az állapot mentődik, a megfelelő bolt mutatói frissülnek. |
| ☐ | Tulajdonos és delegált, szintetikus munkatárs | Hozz létre termékkezelő szerepet, add ki az egyik boltban. A munkatárs nyissa meg a saját és másik bolt kezelését. Vond vissza a tagságot és próbáld újra ugyanabban a munkamenetben. | A kijelölt boltban működik a termékkezelés. Az idegen bolt és a visszavont jogú kérés elutasított. |
| ☐ | Admin és tulajdonos, szolgáltató nélküli tesztplugin | Hozz létre egy tesztplugint, telepítsd a saját boltba, állíts be próbaértéket, tölts újra. | A konfiguráció megmarad, a másik bolt és a jogosulatlan fiók nem látja. |
| ☐ | Admin, tulajdonos, vásárló és Mailpit | Küldj egy admin értesítést egy kiválasztott fióknak. Jelöld olvasottnak és töröld. Egy vásárló iratkozzon fel a bolt hírlevelére a checkoutban, egy másik maradjon leiratkozva. Tulajdonosként küldj kampányt, majd próbálj azonnal újra küldeni. | A kiválasztott postaláda frissül. A második kampányt a várakozási idő blokkolja, a leiratkozott vásárló kimarad. |
| ☐ | Vásárló, tulajdonos és admin, termék | Írj értékelést, adj rá bolti választ, jelentsd, majd adminisztrátorként dönts róla. | A szerepek szerint jelennek meg a műveletek. A másik bolt nem moderálhatja az értékelést. |
| ☐ | Admin, helyi fixture fiókok | Ellenőrizd a platformanalitikát, szűrd a fiók- és terméklistát, lapozz, változtasd meg egy tesztfiók szerepét. | A keresés és a teljes találatszám egyezik. A módosított fiók korábbi munkamenete érvénytelenné válik. |
| ☐ | Admin, helyi webhookfixture | Nyisd meg az admin naplóoldalt. Lapozz, indíts frissítést és válts a belépési naplóra. Válts vissza, és nyisd meg a webhook részleteit. | Mindig az aktív lap adatai jelennek meg. A webhook típusa, maszkolt adatai és a lapozás olvashatóak. |
| ☐ | Tulajdonos, szintetikus meghívott fiók | Adj hozzá munkatársat a saját bolthoz. Nézd meg a bolt auditnaplóját és a meghívott fiók értesítéseit. | A tagság megjelenik a csapatlistán, a meghívás látszik az auditban és a meghívott postaládájában. |
| ☐ | Üzemeltető, kizárólag helyi tesztkonténerek | Állítsd le a Redis konténert, majd indítsd vissza. Ismételd meg az adatbázissal. Ezután indítsd újra az API-t. | A liveness 200, a readiness kiesésben 503. Redis nélkül a belépés zárva marad. Visszaállás és API-újraindítás után a korábban mentett adatok olvashatók. |

## Builder-vázlat kézi elfogadása

1. Nyisd meg tulajdonosként a Buildert. Módosíts két külön oldalt. Várd meg a „Helyi vázlat elmentve” állapotot, majd frissítsd az oldalt. Válaszd a vázlat folytatását, és ellenőrizd a korábbi sorrendet, a beágyazott elemet és a megjelenést.
2. Nyiss külön lapot a storefrontnak. Ellenőrizd, hogy a kézi adatbázismentés előtt a publikus tartalom a korábbi változatot adja. Publikálj, majd nyisd újra a Buildert, és ellenőrizd a sikeresen mentett vázlat takarítását.
3. Válaszd le a hálózatot nyitott Builder mellett. Módosíts egy blokkot, várd meg a helyi mentést, zárd be a lapot, majd hálózattal nyisd újra. Válaszd a szerverállapot használatát, utána frissíts, és ellenőrizd, hogy ugyanaz a vázlat ismét megnyitható.
4. Nyisd meg ugyanazt a boltot két lapon. Az egyiken publikálj, a másikon kíséreld meg a korábbi verzió mentését. Ellenőrizd a konfliktusüzenetet, a megmaradó vázlatot és azt, hogy az újabb módosítás csak a kézi megerősítések után írható felül.
5. Ellenőrizd, hogy másik fiók vagy bolt vázlatai nem jelennek meg. Vond vissza a munkamenetet, és ellenőrizd, hogy a vázlat folytatása újbóli hitelesítést kér.
6. Próbáld a visszavonást és az újraalkalmazást gombbal és billentyűzettel. Szövegmezőben ellenőrizd a natív szerkesztési visszavonást. Újratöltés előtt próbáld ki az elvetést és a tárolási hiba esetére megjelenő letöltést.

## Checkout-helyreállítás és hozzáférhetőség

| Állapot | Előfeltétel | Művelet | Várt eredmény |
|---|---|---|---|
| ☐ | Szintetikus bolt, egy kosártétel | Utánvétes checkoutban ismételd meg a beküldést, miután a szerver mentette a rendelést, de az első válasz elveszett. | Az eredeti rendelés tér vissza azonos vásárlási kulccsal és egyszeri készletcsökkentéssel. |
| ☐ | Bolti vagy admin kuponűrlap | Billentyűzettel válaszd ki a kedvezmény típusát, célzását, kategóriáját és a minden N-edik tétel mezőjét. | A mezők magyar neve és fókusza követhető, és a lapozott termékkeresés alatt megmarad a kijelölés. |
| ☐ | Alapértelmezett és egyedi kiemelőszínű bolt | A termékrészleten keresd meg billentyűzettel a kosárba helyezést, a galériát, ha több kép van, és a visszalépést. | A műveletek elérhetők, a felirat olvasható, a választott kép állapota lekérdezhető. |

## Termékválasztó és szolgáltatói konfiguráció

- A Builderben válassz terméket az első lapon, keress egy másik névre, majd térj vissza. A kijelölés és a kártya maradjon meg, a mentett rács jelenjen meg a storefronton.
- Állíts be egy szintetikus pluginkulcsot, majd szerkessz egy másik konfigurációs mezőt. Az API-ban a titok csak beállítottként látszódjon. Az elkülönített PostgreSQL-példányon futtasd a rotációs és visszaállítási próbát. [Helyi parancsok](LOCAL_SETUP.md#20-fázis-helyi-próbái)
- Nyiss meg képes storefrontot mobilon és asztali nézetben. Görgess a lejjebb lévő egyedi képhez, próbáld a termékgaléria képeit és a logót. Ellenőrizd a címkéket és a betöltés utáni elrendezést.

## Külső szolgáltatók és kiadási feltételek

A következő eseteket elkülönített szolgáltatói tesztfiókokkal és szintetikus adatokkal végezd. [Kiadási ellenőrzőlista](CODEX_RELEASE_CHECKLIST.md)

| Kész | Szerepkör és előfeltétel | Művelet | Elvárt eredmény |
| --- | --- | --- | --- |
| ☐ | Stripe fióktulajdonos, rotációs hozzáférés | **Kötelező kiadás előtt.** Cseréld és vond vissza a korábban kiszivárgott Stripe szerverkulcsot. Ellenőrizd a naplókat és a webhooktitok szükséges cseréjét. | A régi kulcs visszavont, az új kulcs a jóváhagyott környezetből működik, az esemény rögzített. [Rotációs útmutató](Backend/README.md#rotate-the-previously-exposed-stripe-api-key) |
| ☐ | Stripe tesztfiók, bolttulajdonos és tesztvásárló | Connect után végezz sikeres és sikertelen kártyás próbát. Küldd újra az eseményt a szolgáltatói kezelőfelületről. | Pontosan egy állapotátmenet történik és az egyeztetés működik. A CSP-vizsgálatnak ki kell térnie a tényleges kártyás folyamatra. |
| ☐ | Billingo tesztfiók, helyes dokumentumtömb, tesztrendelés | Teszteld a hibás konfigurációt, a sikeres számlázást és a függő állapot egyeztetését. | Az adott rendelés egyetlen tesztszámlához kötődik, az egyeztetés után nincs duplikátum. |
| ☐ | SMTP teszt relay, tesztcímzett és TLS | Küldj visszaállító és rendelés-visszaigazoló levelet, majd próbálj hibás hitelesítést. | Mindkét levél megérkezik a tesztcímzetthez. Hibás hitelesítésnél a hiba követhető és a titkok védettek. |
| ☐ | Üzemeltető, elkülönített telepítési projektek | Ellenőrizd a Railway/Vercel proxyt, a Neon és Upstash TLS-t, az állapotellenőrzést és a mentés visszaállítását. | Igazolt forgalomkezelés és visszaállíthatóság, a kiadási commit CI futása rögzítve. |
| ☐ | Használt szállítási/piactéri szolgáltató tesztkörnyezete | A szolgáltató tesztútján importáld a feedet és próbáld végig a tényleges szállítási integrációt, amennyiben része a kiadásnak. | Helyes ár, készlet és bolti URL. Szállításnál a szolgáltató által igazolt állapotváltozás. |

## 22. fázis – Böngészős elfogadási futás

Az [elfogadási jelentés](CODEX_FULL_BROWSER_ACCEPTANCE_AUDIT.md) és a [CSV-mátrix](CODEX_FUNCTIONAL_ACCEPTANCE_MATRIX.csv) együtt tartalmazza a futtatott és a fennmaradó próbákat. A [helyi beállítás](LOCAL_SETUP.md#5-tesztelés) production buildje, a helyi PostgreSQL, Redis, Mailpit és a szintetikus admin beállítása után a frontend könyvtárból futtasd:

```sh
export SMOKE_ACCEPTANCE_ARTIFACTS="$(mktemp -d)"
node test/browser-acceptance.cjs
```

A JSONL-sorok tesztazonosítót és megfigyelt böngészős eseményeket adnak. Az `AXE_SCRIPT` bővíti a célzott szabálykészlet futását. A `SMOKE_BROWSER=firefox` vagy `SMOKE_BROWSER=webkit` használatához az adott Playwright-motor telepítése szükséges. A `SMOKE_ACCEPTANCE_TRACE=yes` kapcsoló hibás futáson helyi trace-t ír. A trace-ben helyi munkamenetadat lehet, ezért a CI csak a képernyőképeket és az eredménysorokat tölti fel. A GitHub **Verify** munkafolyamatban a **Run the extended browser acceptance suite** kapcsoló indítja a hosszabb csomagot.

A készpénzes rendelési próbához az artifactkönyvtár `database-fixture.json` fájljában szereplő három azonosítót add át az elkülönített adatbázishoz csatlakozó `psql`-nak. A három változó neve `store_id`, `order_id` és `product_id`. A [csak olvasó lekérdezés](Backend/test/browser-acceptance-checkout.sql) alapján egy rendelés, egy tétel, egy egység, négy megmaradt készletegység, egy idempotenciarekord és kártyás foglalás nélküli utánvét várható.

## 23. fázis – A fennmaradó esetek futtatása

A GitHub **Verify** munkafolyamat böngészős kapcsolója a 22. és 23. fázis teljes automatizált elfogadási csomagját futtatja. Az alapértelmezett Verify gyors tesztjei a checkout mezők és az admin időkorlátok regresszióját is lefedik. A hosszú futás JSONL-fájlokat és képernyőképeket ad artifactként.

Helyben az alkalmazást a [helyi beállítás](LOCAL_SETUP.md#5-tesztelés) alapján indítsd production buildből, új, kizárólag szintetikus PostgreSQL- és Redis-példánnyal. A DB neve `_test` végződésű legyen. A korábbi böngészős változók mellett a fiók- és katalóguspróba a `DATABASE_HOST`, `DATABASE_PORT`, `DATABASE_USER`, `DATABASE_PASS`, `DATABASE_NAME` és `SMOKE_MAILPIT_URL` beállításokat használja. Az adminisztrátori próbákhoz add át a helyi szintetikus `SMOKE_ADMIN_PASSWORD` értéket. Futtasd a frontend könyvtárából:

```sh
node test/browser-account-acceptance.cjs
node test/browser-builder-acceptance.cjs
node test/browser-catalog-acceptance.cjs
SMOKE_BUILDER_ROUNDS=1 SMOKE_BUILDER_INTERACTIONS=yes SMOKE_BUILDER_RENDER_PROFILE=yes SMOKE_EXPECT_DRAFT=yes node test/builder-performance.cjs
```

A fizetési próbához külön szintetikus `_test` adatbázis és Redis kell. Használd az alkalmazás és a Next build egyező loopback API-címét. A frontend buildhez a `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_browser_fixture` érték szükséges. A backend könyvtárában indítsd el külön terminálban:

```sh
export SMOKE_SYNTHETIC_DB=yes
export SMOKE_PROVIDER_URL=http://127.0.0.1:3602
export STRIPE_SECRET_KEY=sk_test_browser_fixture
export STRIPE_WEBHOOK_SECRET="$(openssl rand -hex 32)"
NODE_ENV=test SWAGGER_ENABLED=false node --require ./test/browser/providers.cjs dist/main.js
```

A másik terminálban ugyanazzal a `SMOKE_PROVIDER_URL` értékkel és az elkülönített adatbázis változóival futtasd a frontend könyvtárából a `node test/browser-payment-acceptance.cjs` parancsot. A mock logisztikai, Stripe- és Billingo-válaszokat ad loopbacken, továbbá a próbafiókokat, rendeléseket és saját webhookrekordokat a futás lezárásakor takarítja. A használt eseteket a [23. fázis eredményei](CODEX_BROWSER_ACCEPTANCE_COMPLETION.md) részletezik.

## 24. fázis – Célzott elfogadás

A Verify kézi futtatásán válaszd a `codex/audit-phase-3` ágat, és engedélyezd a `browser_acceptance` bemenetet. Az új eredmények a Chromium-elfogadás `browser-final-acceptance.jsonl` állományában jelennek meg. A teszt közvetlenül ellenőrzi a PostgreSQL-t, és szintetikus pluginhoz a futás során generált titkosítási kulcsot használ.

Helyben építsd meg a backendet, futtasd külön lokális PostgreSQL–Redis környezetben, majd az elkülönített tesztelés változói mellé állíts be egy szintetikus pluginkulcsot. Ugyanazokat a változókat add meg a backend és a böngészős teszt folyamatának.

```bash
export PLUGIN_CONFIG_ACTIVE_KEY=browser-fixture
export PLUGIN_CONFIG_KEYS="$(node -e 'process.stdout.write(JSON.stringify({"browser-fixture": require("node:crypto").randomBytes(32).toString("base64url")}))')"
node test/browser-final-acceptance.cjs
```

A Firefox- és WebKit-kompatibilitás kézzel indítható a **Browser compatibility** munkafolyamatból, amint a GitHub regisztrálta az alapértelmezett ágon. Addig a fejlesztési ágon a **Verify** `compatibility_browser` bemenetével külön indítható a két motor. A kompatibilitási futás a közös böngészőcsomagot hajtja végre helyi fixture-ökkel. [Eredmények és korlátok](CODEX_BROWSER_ACCEPTANCE_FINAL.md)

### Elkülönített bejelentkezési kieséspróba

1. Hozz létre egy szintetikus vásárlót a loopback API-n. Chromiumban ellenőrizd a friss bejelentkezést, majd töröld az adott helyi böngészőlap munkamenetét.
2. Nyisd meg a bejelentkezést, töltsd ki a mezőket, és állítsd le az elkülönített Redis-konténert. Küldd el az űrlapot. Várt eredmény a HTTP 503, látható hibaüzenet, kitöltve maradt mezők és hiányzó `token` a helyi tárolóban.
3. Indítsd újra a Redis-konténert, várd meg a `redis-cli ping` válaszát, majd küldd el ismét a megmaradt űrlapot. Várt eredmény a HTTP 201 és a vásárlói felület.
4. Ismételd meg a próbát a külön PostgreSQL-konténer leállításával. A rögzített kiesési válasz HTTP 500, az oldal hibaüzenetet ad és nem keletkezik token. Újraindítás és sikeres `pg_isready` után ugyanaz az űrlap ismét HTTP 201-et kap.

## 25. fázis – Három böngészőmotor

A fejlesztési ágon a **Verify** munkafolyamat `compatibility_browser` bemenetével külön fut a Firefox és a WebKit. A teljes Chromium futáshoz a `browser_acceptance=true` kapcsoló tartozik. A kompatibilitási munkafolyamat az útvonalleltár mellett a munkamenet, a natív Builder-húzás, méretezés, IndexedDB-vázlat, undo/redo, egyedi bolttéma és a helyi szolgáltatói mock próbáit futtatja. A futások külön artefaktumot és esetszintű hibajelzést adnak.

A helyi `browser-product-input.cjs` az elkülönített böngészős adatbázist használja. A `browser-minimal-admin.cjs` egy frissen migrált, egyetlen bootstrap admint tartalmazó adatbázist igényel. [Részletes elfogadási jelentés](CODEX_CROSS_BROWSER_AND_FINAL_ACCEPTANCE.md)

## 26. fázis – Célzott helyi elfogadás

A teljes Chromium Verify futtatja a checkout hibaválaszait, a delegált marketinget és a nyolc Builder-blokkot. A Firefox és WebKit csomag a Builder és a lokális szolgáltatói folyamatokat is ellenőrzi.

A valódi szolgáltatáskiesési próbához külön `codex-p26-pg` és `codex-p26-redis` konténer, loopback 55426 és 37426 port, valamint migrált `p26_browser_test` adatbázis tartozik. A backend és a frontend helyi tesztpéldányára állított `SMOKE_API_URL`, `SMOKE_WEB_URL` és `SMOKE_SYNTHETIC_DB=yes` mellett futtasd a `node Frontend/modular-ecommerce/test/browser-infrastructure-acceptance.cjs` parancsot. A próba ideiglenesen leállítja és visszaindítja a két kijelölt konténert.

A nyilvános belépési útvonalak két példányos összevetése a `browser-public-parity.cjs` próbával futtatható. A `SMOKE_ORIGINAL_WEB_URL` az eredeti fejlesztői példány, a `SMOKE_WEB_URL` a jelenlegi production kiszolgáló loopback címe. [Eredmények és projektgazdai feladatok](CODEX_CRITICAL_ACCEPTANCE_CLOSURE.md)

## A kiadásjelölt átvételi sorrendje

| Sorrend és környezet | Ellenőrzés | Várt eredmény és bizonyíték |
| --- | --- | --- |
| 1. Kötelező helyi indítás | Tiszta klón, üres adatbázis, friss és ismételt migráció, sémaellenőrzés, bootstrap admin, két production build. Ellenőrizd a health végpontokat és a Mailpit postafiókot. | Readiness 200, második migráció nulla lépés, admin belép, a jelszó-visszaállítás szintetikus levele megérkezik. Jegyezd fel a commitot és a verziókat. |
| 2. Helyi üzleti elfogadás | Futtasd a fenti kétboltos rendelési, készlet-, kupon-, értékelési és delegálási táblázatot. Vond vissza a delegációt egy meglévő munkamenetben. | Egy rendelés és levonás történik, a másik tenant adatai és a tiltott írások állapota változatlan. Rögzítsd a válaszkódokat és a rekordazonosítókat. |
| 3. Builder | Próbáld a fenti vázlatot, beágyazott húzást és méretezést, konfliktust, undo/redo és publikálást. | Az IndexedDB-vázlat a megfelelő fiókban áll vissza, a másik lap publikált állapota nem íródik felül csendben. Jegyezd fel a böngészőverziót és a két előnézetet. |
| 4. Szolgáltatói staging | Stripe teszt-Connect, sikeres és sikertelen fizetés, eseményismétlés. Billingo tesztfiókban sikeres számla, hibás beállítás és függő dokumentum egyeztetése. | A szolgáltatói kezelőfelület és az alkalmazás szerint egy rendezés és egy helyes számla keletkezik. Hasonlítsd össze az eseményazonosítókat és a végösszegeket. A helyi provider mock külön bizonyíték. |
| 5. SMTP és piactér | Teszt SMTP-rel próbáld az üzeneteket és az egyszer használható visszaállítási linket. Add be a szintetikus feedet a piactér validátorába. | A levél kézbesül az elvárt feladóval, a link lejár vagy egy használat után elutasított. A feedet befogadja a szolgáltató, a linkek, ár és készlet egyeznek. |
| 6. Fizikai eszközök | Safari macOS-en és iOS-en, valamint Androidon ellenőrizd a fókuszt, érintéses navigációt, Builder-műveleteket és a checkoutot. | A műveletek billentyűzettel és érintéssel elérhetők. Rögzítsd az eszköz és OS verzióját, valamint a képernyőolvasós eredményt. A Playwright WebKit külön ellenőrzés. |
| 7. Hosztolt staging | Helyihez hasonló szintetikus terhelés, 30 perces alapfutás, kapacitás, egy példány kiesése és TLS-es Redis-visszaállás. | Mérd a p95/p99-et, hibaarányt, CPU-t, heapet, Redis-kapcsolatokat és PostgreSQL-pool telítettséget. Ellenőrizd, hogy helyreállás után sincs duplikált rendelés, számla vagy készletváltozás. |
| 8. Kiadás előtti döntések | Igazold a korábbi Stripe-kulcs visszavonását és a kapcsolódó rotációt. Dönts a rendelés-visszakészletezés szabályáról és a nyitott delegációs kombinációkról. | A rotáció és a döntések jóváhagyott bizonyítéka hozzáférhető a projektgazdának. Titkos értékek helyett időpontot és szolgáltatói eseményazonosítót rögzíts. |
| 9. Későbbi, opcionális tételek | Tartsd külön a kedvenclistát, további Builder-blokkokat és a teljes lokalizációt. | A hiányzó funkciók státusza a funkcionális mátrixban látható, az elfogadási hatókör írásban rögzített. |
