# 26. fázis – Kritikus funkcionális elfogadás

Kiindulás: `3d405c2acfacd86bcf396e3c2e26a0ec75995c51`. A négy kiinduló Verify-futás sikeres, a történeti mátrix 146 esetből áll. Az elkülönített futás PostgreSQL 15 és Redis 7 tárolókat, helyi szintetikus fiókokat használ. [25. fázis](CODEX_CROSS_BROWSER_AND_FINAL_ACCEPTANCE.md)

## AUD-153 – Katalógus- és kuponírás

Kilenc műveletet nyolc szerepállapotban ellenőrzött a PostgreSQL–Redis E2E. Önálló és kombinált termékkezelési joggal a termék- és kuponírás működött. Az önálló kategóriakezelés tulajdonossal és platformadminnal működött. A jogosultság nélküli, visszavont, eltávolított és idegen szerepnél a vizsgált írások 403-at adtak. A tiltott termék- és kuponírás után a rekordok, a készlet, a kuponhasználat és az auditrekordok száma változatlan volt. A teljes delegált pénzügyi és böngészős elfogadás nyitott. [Gépi mátrix](CODEX_CRITICAL_PERMISSION_MATRIX.csv) · [HTTP-próba](Backend/test/app.e2e-spec.ts)

## AUD-154 – Párhuzamos utánvétes visszavonás

A checkout `cash` fizetési móddal rögzítette az utánvétes rendelést. A próba ugyanazt a rendelési sort előre zárolta, és a PostgreSQL blokkolási láncával igazolta, hogy mindkét HTTP-kérés megérkezett a zároldás előtt. A válaszok 200 és 409, a lezárt rendelés újabb módosítására 400 érkezett. Egy auditbejegyzés, egy checkout-kísérlet és egy kuponfelszabadítás maradt, kártyás fizetési szándék, foglalás és számlázás nem keletkezett. Készlet 5 → 4 a checkoutban, majd 4 maradt. Az eredeti kód is külön kezeli a fizikai visszavételt és a rendelés státuszát. Az automatikus visszakészletezés üzleti feltétele további pontosítást igényel. [HTTP-próba](Backend/test/app.e2e-spec.ts)

## AUD-155 – Nyolc Builder-blokk

| Blokk | Szerkesztett tartalom | További stílus vagy művelet |
| --- | --- | --- |
| Főcím | Főcím és alcím | Publikus cím és alcím |
| Szöveg | Szövegtartalom | Betűtípus, szín, félkövér, dőlt |
| Gomb | Felirat | Publikus gomb |
| Kép | Fájlfeltöltés és képaláírás | Publikus képelem |
| Logó | Szöveg és fájlfeltöltés | Publikus logókép |
| Menü | Első hivatkozás felirata | Publikus menügomb, külön aloldali navigációs regresszió |
| Termékrács | Cím és kiválasztott termék | A valódi termék megjelenik |
| Doboz | Beágyazott szöveg | A gyermek tartalma publikálva visszatöltődik |

A célzott Chromium-próba palettás hozzáadást, billentyűzetes kijelölést, közös igazítás- és háttérszín-beállítást, fogantyús magasságmódosítást, sorrendet, új azonosítójú másolatot és annak törlését ellenőrzi. Az API-ból visszaolvasott konfiguráció, az újratöltött szerkesztő, valamint a publikus tartalom, háttérszín és magasság egyezett. A felső szintű szélesség, az egyedi betűméret és a szabad koordináták felső szinten N/A. A szabad mozgatást és vízszintes méretezést a meglévő beágyazott próba ellenőrzi. Mind a nyolc típus létrejött a dobozban, elmozdítható volt, és a mentett abszolút koordináták egyeztek. A beágyazott szöveg a publikus oldalon is megjelent. [Böngészős próba](Frontend/modular-ecommerce/test/browser-builder-acceptance.cjs)

## AUD-156 – Delegált marketing

Chromiumban a jogosultság nélküli tag és az idegen bolt zárolt. Üres célközönségnél 400 érkezett, az üzenet megmaradt és újra küldhető volt. Szerepkörtörlés után a nyitva maradt űrlap 403-at kapott, kampány és értesítés nélkül. Új jogosultsággal egy kampány jött létre a megfelelő delegált aktorral, egy jogosult címzettel. A leiratkozó kimaradt, a küldési időkorlát újratöltés után is látszott. Az egyedi címzettválasztó N/A. A bolti művelet a tényleges vásárlók és preferenciák alapján képezi a címzetteket. [Chromium és PostgreSQL](Frontend/modular-ecommerce/test/browser-final-acceptance.cjs)

## AUD-157 – Delegált pénzügyi műveletek

A lokális Stripe-mockon az önálló rendeléskezelő lezárta a lejárt szándékot. Az idegen aktor elutasítása után a szolgáltatói számlálók és a rendelés, foglalás, készlet és checkout-kísérlet változatlan volt. A tulajdonosi ismétlés után egy visszavonáshívás és nulla új számla maradt. A helyi Billingo-próbában a delegált Chromiumban igazolta a kézbesítést, majd a számlázási hiba újrapróbálható állapotot adott. Visszavont és eltávolított szereppel az újrapróbálás 403 és változatlan számláló. Újbóli jogosultsággal egy számla készült. A tulajdonosi számlaegyeztetés korábbi szintetikus esetei is átmentek. A többi delegált pénzügyi szerepkombináció nyitott. [Szolgáltatói próba](Frontend/modular-ecommerce/test/browser-payment-acceptance.cjs) · [Gépi mátrix](CODEX_CRITICAL_PERMISSION_MATRIX.csv)

## AUD-158 – Valódi helyi szolgáltatáskiesés

A Dockerrel külön leállított Redis mellett az új belépés 503-at adott. A már kiadott érvényes munkamenet PostgreSQL-ellenőrzéssel tovább működött, ezért a Builder mentése 200-at adott és a publikált tartalom a tárolóból visszaolvasható volt. A külön leállított PostgreSQL mellett a Builder mentése 500-at jelzett és megőrizte a helyi vázlatot. A termékszerkesztő megtartotta a kitöltött mezőt és újra engedélyezte a mentést. Az adatbázis visszatérésekor az előző publikáció és a korábbi terméknév volt olvasható. A vázlat visszaállítása és az újrapróbált termékmentés 200-at adott, a termék készlete 5 maradt. Az utánvétes checkout a PostgreSQL leállása alatt 500-at adott. Helyreállás után az adatbázis nulla rendelést, nulla checkout-kísérletet és 5 darab készletet mutatott. Ugyanazzal a vásárlási azonosítóval az újrapróbálkozás 201-et, egy rendelést, egy checkout-kísérletet és 4 darab készletet eredményezett. [Helyi kieséspróba](Frontend/modular-ecommerce/test/browser-infrastructure-acceptance.cjs)

## AUD-159 – Checkout válaszhibák

A hibás JSON és az üres sikeres válasz korábban nyers böngészős parse-hibát jelenített meg. A checkout most olvasható üzenetet ad a bizonytalan rendelésmentésről. A mockolt 429, üres 503, hibás és üres 201 után a cím megmaradt, a fizetési gomb újra elérhetővé vált, a kísérlet azonosítója változatlan volt, és a fixture-ben nulla rendelés keletkezett. Az elveszett valódi válasz idempotenciáját a korábbi funkcionális csomag külön igazolja. [Célzott Chromium-próba](Frontend/modular-ecommerce/test/browser-catalog-acceptance.cjs) · [HTTP-hibamátrix](CODEX_CRITICAL_HTTP_MATRIX.csv)

## AUD-160 – Vásárlói értékelési szerződés

A kézbesített rendeléshez kötött értékelés igazolt vásárlásként, a vásárlás nélküli értékelés ilyen jelölés nélkül tárolódott. A hibás érték 400, a duplikáció 409, másik szerző módosítása és törlése 403. A saját módosítás és törlés után a PostgreSQL-ben a várt darabszám és átlag szerepelt. A publikus HTTP-lista igazolt szűrője működött és az idegen bolt terméke változatlan maradt. Az eredeti és jelenlegi vásárlói termékoldalon nincs értékelési felület. [HTTP-próba](Backend/test/app.e2e-spec.ts)

## AUD-161 – Eredeti útvonalak és részfunkciók

Az eredeti és jelenlegi forrás mind a 38 oldalfájl útvonalán egyezik. A gépi leltár oldalanként felsorolja az inline TSX vezérlők darabszámát és a felismerhető literális API-hívásokat. Az importált komponensekben lévő műveletek és a dinamikusan összerakott kérések külön vizsgálatot igényelnek. A böngészős összevetés az eredeti Next.js fejlesztői és a jelenlegi production kiszolgálón igazolta a kezdőlapról a belépést, a belépőmezőket, az elfelejtett jelszó útvonalát és a regisztráció szerepválasztását. Az eredeti production build ismert Suspense-akadályát a fejlesztői példány kerülte meg. Fiókmódosítás vagy e-mailküldés nem történt ebben az összevetésben. [38 útvonal](CODEX_CRITICAL_ROUTE_PARITY.csv) · [Chromium-próba](Frontend/modular-ecommerce/test/browser-public-parity.cjs)

A négy részleges szülőeset eredeti besorolása megmaradt. A részletes leltár 22 altesztet tartalmaz. A 15 implementált részfunkcióból 14 igazolt (93,3%), egy dinamikus határpróba nyitott. A hét hiányzó felületi funkció külön szerepel. [Részletes altesztállapotok](CODEX_CRITICAL_PARTIAL_ACCEPTANCE.csv)

## Záró állapot

| Történeti mátrix | 25. fázis | 26. fázis |
| --- | ---: | ---: |
| PASS | 110 | 112 |
| FIXED | 15 | 15 |
| FAIL | 0 | 0 |
| NOT TESTED | 12 | 10 |
| BLOCKED | 5 | 5 |
| NOT IMPLEMENTED | 4 | 4 |
| Összesen | 146 | 146 |

A bővített igazolt lefedettség 127/137 (92,7%). A történeti helyi nevezőn 126/136 (92,6%). A 146 azonosító és sorrend változatlan. A részfunkció-leltár eredménye 14/15 implementált eset. A backend HTTP-csomag 51 tesztet és 138 megfigyelt regisztrált útvonalat adott. A 72 backend egységtesztcsomagban 1734 teszt, a frontendben 27 teszt sikerült. Mindkét build és TypeScript-ellenőrzés, valamint a helyi Builder-vázlat és akadálymentességi próba sikeres. Az új migrációk száma nulla. A production függőségi audit a frontendhez nulla, a backendhez öt alacsony súlyosságú tranzitív találatot adott, felajánlott kompatibilis javítás nélkül. [Mátrix](CODEX_FUNCTIONAL_ACCEPTANCE_MATRIX.csv)

A teljes szerepkörös írási és pénzügyi keresztmátrix, a rendelés-visszakészletezés üzleti feltétele, a ritkább HTTP-hibák és a további valódi kiesési műveletek nyitottak. A 38 útvonal statikus ellenőrzése mellé a teljes dinamikus működési paritás további bizonyítékot igényel. A négy eredetileg hiányzó felület és API-funkció státusza változatlan.

### Projektgazdai elfogadás

- **H-STRIPE-LIVE.** Stripe tesztfiókkal ellenőrizd a fizetési szándék, a szolgáltatói esemény és a rendelés egyezését.
- **H-BILLING-LIVE.** Billingo tesztkörnyezetben ellenőrizd a partner- és dokumentumhivatkozást, valamint az egyeztetést.
- **H-PLUGIN-LEGACY.** A régi konfigurációs mezők szintetikus másolatán ellenőrizd a maszkolást, megőrzést és újramentést.
- **H-MARKETPLACE-EXTERNAL.** Tesztfiókkal vagy szolgáltatói ellenőrzővel igazold a feedet és az elfogadott termékmintát.
- **H-REAL-DEVICE.** Fizikai Safari/iPhone eszközön ellenőrizd a kattintást, érintéses méretezést és checkoutot.

A commitonkénti normál és teljes Chromium-, Firefox- és WebKit-futások a fejlesztési ág Verify oldalán követhetők. [GitHub Actions](https://github.com/SteiglerViktorC87VHM/codex/actions/workflows/verify.yml?query=branch%3Acodex%2Faudit-phase-3)

## 29. fázis

Az AUD-174–180 a záró típusbiztonsági javításokat, az aktuális lint- és lefedettségi mérést, a célzott regressziót és a projektgazdai kiadási előfeltételeket rögzíti. [Kiadási jelentés](CODEX_FINAL_RELEASE_PREPARATION.md)
