# 25. fázis – Böngészőkompatibilitás és funkcionális elfogadás

Kiindulás: `ef9d448b966f824c78f20f50681b174244decc81`. A megszakítás után a tiszta helyi munkafa és a távoli fejlesztési ág egyaránt a `076419cb9666ad2117006fc71db1b92905cbe9b5` commiton állt. Az eredeti 146 azonosító és a helyi lefedettség 136-os nevezője változatlan. [Tesztmátrix](CODEX_FUNCTIONAL_ACCEPTANCE_MATRIX.csv) · [24. fázis](CODEX_BROWSER_ACCEPTANCE_FINAL.md)

## AUD-141 – Böngészőmotorok, hozzáférhetőség és navigáció

A 24. fázis összehasonlítási alapja Firefoxban négy, WebKitben 26 hibás eset. A részletes GitHub-napló és a Docker-böngészőkép letöltését a felhőkörnyezet 403-as korlátozása érintette. A pontosabb, strukturált diagnózist a hosztolt Playwright-újrafutások szolgáltatták. [Kiinduló Firefox](https://github.com/SteiglerViktorC87VHM/codex/actions/runs/47572182668) · [Kiinduló WebKit](https://github.com/SteiglerViktorC87VHM/codex/actions/runs/47572183020)

- **Valódi kontraszthiba.** Firefox, `P22-A11Y-HOME`, axe `color-contrast`, a kezdőlap `.bg-blue-600` bejelentkezési linkje. A rámutatási szín sötétebb kéket kapott. Az axe most alapállapotban és rámutatás közben is fut.
- **Axe-injektálás.** Firefoxban a `P22-A11Y-CUSTOMER` korábban a mérés előtt, a szövegként értékelt axe betöltésénél állt meg. A teszt a Playwright dokumentumindítási szkriptjét használja, és az ellenőrzés előtt megvárja a betűtípusokat. Az alkalmazás CSP-je változatlan.
- **Dokumentum elhagyása.** A reprodukcióban a WebKit `Load request cancelled` jelzései az elhagyott oldal Next.js útvonalainak olvasására és JavaScript-csomagjaira vonatkoztak. Ugyanezekben az esetekben `Fetch API cannot load http` is jelent meg. Firefoxban a `NS_BASE_STREAM_CLOSED` a szomszédos bolti kezelőoldal GET-kérésénél is előfordult. Az önálló belépési útvonalak külön lapon futnak, azonos hitelesített böngészőkontextusban. Az interakciós próbák tényleges linkkattintást, visszatérést, munkamenetet és vázlatot használnak. A teszt futásidejű kivételre, aktív helyi transporthibára, 5xx-re és hiányzó JavaScript/CSS erőforrásra továbbra is megbukik. Az előtöltés beállítása változatlan.
- **Keskeny rendelési nézet.** A WebKit annotációjában a viewport-eset két JavaScript-letöltés megszakítását rögzítette. A Firefox első újrafutásában a viewport-eset nem adott túlcsordulási mérőszámot. A friss lapon futtatott próba továbbra is 320, 390, 768, 1024, 1440 és 1920 pixelen méri a dokumentum szélességét.

A kompatibilitási munkafolyamat a fő böngészős csomag mellett ellenőrzi a funkcionális műveleteket, az IndexedDB-vázlatot, a Builder natív húzását és méretezését, az undo/redo működést, a bolti témát és az elkülönített szolgáltatói mockot. A `84e553d` commit kibővített Firefox-futása sikeres volt. Az ugyanahhoz a commithoz tartozó WebKit-futásban a kezdőlapi előtöltési megszakítás, a funkcionális és a Builder-csomag maradt hibás. [Firefox](https://github.com/SteiglerViktorC87VHM/codex/actions/runs/47589567291) · [WebKit](https://github.com/SteiglerViktorC87VHM/codex/actions/runs/47589567240)

A következő WebKit-futásban a fő útvonal- és axe-csomag sikerült. A kibővített funkcionális csomag a tulajdonosi, vásárlói és adminisztrátori irányítópultokon jelzett futásidejű fetch-hibákat. A Chromiumban ellenőrzött tesztfolyamat most megvárja a dashboardok adatait, a vásárlói profilt a tényleges linken nyitja meg, és az önálló adminbeállításokhoz azonos munkamenetű külön lapot használ. A futásidejű hibák ellenőrzése aktív maradt. [WebKit](https://github.com/SteiglerViktorC87VHM/codex/actions/runs/47597123808)

A további WebKit-annotációk a profil dokumentumára szűkítették a szakaszos fetch-hibákat. A profil-visszatöltés, az érvénytelenített munkamenet és a kijelentkezés utáni közvetlen belépési kísérlet külön, azonos kontextusú dokumentumot kapott. A mentett profil, a régi token elutasítása és a kijelentkezés Chromiumban sikeres. A `9eec732` commit WebKit funkcionális csomagja sikerült, a Builder pointerindítási hibája ezen a commiton is megjelent. [WebKit](https://github.com/SteiglerViktorC87VHM/codex/actions/runs/47597986760)

Egy későbbi WebKit-futás a fizetés után megnyitott storefronton jelzett szakaszos fetch-hibát. A vendégpróba most külön ellenőrzi a rendelés utáni visszatérést és a termék megjelenését. A hiányzó bolt közvetlen checkoutját ugyanabban a böngészőkontextusban, külön dokumentumban nyitja. [WebKit](https://github.com/SteiglerViktorC87VHM/codex/actions/runs/47598814334)

A `5443c8b` WebKit-futása az adminnapló dokumentumán ismét szakaszos fetch-hibát jelzett. A beállításokból indított tényleges link, a második oldal közvetlen belépése és az értesítési oldal külön dokumentumban fut. A lapozás és a nézetváltáskor szándékosan megszakított kérés ellenőrzése megmaradt. Az ismétlődő CI-annotációk összevonása mellett minden futásidejű hiba szerepel a teszt assertionjében. [WebKit](https://github.com/SteiglerViktorC87VHM/codex/actions/runs/47599601420)

## AUD-142 – Delegált hozzáférés és rendelésállapot

A PostgreSQL–Redis E2E 150 valódi HTTP PATCH műveletet futtat. Az öt forrás- és célállapot mindhárom fizetési móddal, egyetlen rendeléskezelési joggal rendelkező csapattaggal és adminisztrátorral szerepel. A teszt minden válasz után külön ellenőrzi az állapotot, fizetési módot, összeget, számlaállapotot és a Stripe-hivatkozást. A jogosultság nélküli tag, az idegen bolt tulajdonosa és a visszavont szerepkör ugyanarra a saját fixture-re 403-at kapott. Az elutasított módosítás után az adatbázis állapota és az auditrekordok száma változatlan. [E2E](Backend/test/app.e2e-spec.ts)

| Közvetlen PATCH, admin | PENDING | PROCESSING | SHIPPED | DELIVERED | CANCELLED |
| --- | ---: | ---: | ---: | ---: | ---: |
| Készpénz/utánvét, PENDING | 200 | 200 | 200 | 409 | 200 |
| Készpénz/utánvét, PROCESSING | 400 | 200 | 200 | 409 | 200 |
| Készpénz/utánvét, SHIPPED | 400 | 400 | 200 | 409 | 400 |
| Készpénz/utánvét, DELIVERED | 400 | 400 | 400 | 200 | 400 |
| Készpénz/utánvét, CANCELLED | 400 | 400 | 400 | 409 | 200 |
| Kártya, PENDING | 200 | 400 | 400 | 400 | 400 |
| Kártya, PROCESSING | 400 | 200 | 200 | 200 | 400 |
| Kártya, SHIPPED | 400 | 400 | 200 | 200 | 400 |
| Kártya, DELIVERED | 400 | 400 | 400 | 200 | 400 |
| Kártya, CANCELLED | 400 | 400 | 400 | 400 | 200 |

A delegált PENDING és PROCESSING állapotból azonos eredményt kapott. A már kiszállított, kézbesített vagy törölt rendelés közvetlen módosítása delegálttal minden célállapot esetén 400. A kézi utánvétes kézbesítés külön végpont, a Stripe- és számlaegyeztetés külön üzleti művelet. A 23. fázis helyi szolgáltatói próbái az idempotenciát, foglalást, készletet és számlázást igazolják a dokumentált esetekben. Az új táblázat mellett a teljes pénzügyi, jogosultsági és foglalási kombináció továbbra is részleges. [Korábbi fizetési elfogadás](CODEX_BROWSER_ACCEPTANCE_COMPLETION.md#aud-124--fizetés-számlázás-és-kézbesítés)

| Delegált művelet | Engedélyezett szerepkör | Elutasítás és tartós állapot |
| --- | --- | --- |
| Rendelés közvetlen állapotmódosítása | Önálló rendeléskezelő és platformadmin, a fenti üzleti szabályok szerint | Jogosultság nélküli, visszavont szerepű és idegen tag 403, a rendelés és az auditrekordok változatlanok. |
| Kuponmentés | A 24. fázis önálló kuponpróbájának bolti jogosultsága | A megnyitott űrlap visszavonás után 403-at kap, a kupon változatlan. |
| Értékelés olvasása, válasz és jelzés | Egyetlen értékelési jogú tag | Az idegen és a visszavont szerepű írás elutasítva, mindkét tenant rekordjai igazoltan változatlanok. |
| Kombinált írás, eltávolított tag, fizetési és számlaegyeztetés | Külön résztesztek alapján | A teljes kombinált műveleti mátrix nyitott. |

## AUD-143 – Termékűrlap és bolti lapozás

A módosítás előtti API egy üres nevű terméket 201-gyel elfogadott. A névnek most létrehozáskor és szerkesztéskor tartalmaznia kell látható karaktert. A szerkesztés a kötelező név, ár és készlet `null` értékét 400-zal elutasítja. A bolti űrlapok a tárolható határokat, a két tizedesjegyű árakat, a három tizedesjegyű súlyt és a készlet egész lépésközét használják. A Chromium és a közvetlen API elutasítások után a PostgreSQL változatlan állapotot mutatott. A név, ár, akció előtti ár, készlet, leírások, kategória, SKU, márka, súly, képek és specifikáció mentését ellenőriztem.

A 30+1 bolti termék lapozott válasza, az üres állapot és az idegen bolt hasonló nevű termékének kizárása sikeres. A bolti terméklista külön kereső és kategóriaszűrő nélkül működik az eredeti és a jelenlegi kódban. A termékválasztók és az adminlista külön felületek. [Termékpróba](Frontend/modular-ecommerce/test/browser-product-input.cjs)

## AUD-144 – Minimális admin analitika

Az alkalmazás frissen migrált PostgreSQL-adatbázison indult, egyetlen bootstrap adminnal. A platformnövekedés egy naptári pontja és a négy statisztikai kártya közvetlenül egyezett az adatbázissal. Egy felhasználó, nulla bolt, nulla rendelés és bevétel, nulla webhook. A próba üzleti mintaadat nélkül fut, a szolgáltatói tesztek előtt. [Admin analitika próba](Frontend/modular-ecommerce/test/browser-minimal-admin.cjs)

## AUD-145 – Függőségek és részfunkció-állapot

A production audit a frontendhez nulla, a backendhez öt alacsony súlyosságú találatot adott. A jelzett láncok `@nestjs-modules/mailer → glob → minimatch` és `@nestjs/typeorm → typeorm → glob → minimatch`. A mailer a projektben rögzített sablonkönyvtár és rendelési sablon adatait használja, a Handlebars részleges sablonjainak könyvtárbejárása a tranzitív glob-hívás. A TypeORM entitásai és migrációi a kódban regisztrált osztályok. A vizsgált runtime- és migrációs beállításokból felhasználó által megadott glob-mintát nem találtam. Az npm audit ezekre a láncokra nem ajánlott kompatibilis javítást. [Mailer konfiguráció](Backend/src/modules/mail/mail.module.ts) · [Migrációs adatforrás](Backend/src/database/migration-data-source.ts)

| Szülőeset | Igazolt alteszt | Nyitott vagy hiányzó rész |
| --- | --- | --- |
| H-TEAM-COMBOS | Olvasás és kupon-visszavonás a 24. fázisban, önálló rendeléskezelési jog a 25. fázisban | Az összes íróművelet és pénzügyi kombináció |
| H-ORDER-STATES | Valamennyi közvetlen PATCH-átmenet, korábbi helyi kézbesítés és fizetési próbák | Teljes összevont készlet- és párhuzamossági kombináció |
| H-ORDERS-FILTER | 30+1 lapozás, üres lista, tenantelkülönítés a 24. fázisban | A bolti felületen nincs külön kereső és állapotszűrő |
| H-PRODUCT-FILTER | 30+1 lapozás, üres lista, tenantelkülönítés | A bolti felületen nincs külön kereső és kategóriaszűrő |
| H-PROFILE-DELETE | Saját fiók HTTP-törlése és két aktív munkamenet érvénytelenedése a 24. fázisban | A vásárlói profilban nincs böngészős törlésvezérlő |
| H-ADMIN-ANALYTICS | Többéves és minimális bootstrap adathalmaz | A hitelesített művelethez adminfiók szükséges |
| H-CROSS-BROWSER | Chromium, Firefox és WebKit sikeres a kritikus folyamatokkal | A fizikai készülékpróba külön eset |

A külső Stripe és Billingo, az ismeretlen legacy pluginmezők, a külső piactér és a fizikai eszközök külön elfogadási feltételek. A Playwright WebKit futása böngészőmotor-szintű bizonyíték. A fizikai Safari/iPhone próba külön eset.

## AUD-146 – Admin plugin mentési konfliktus

A platformadmin telepített pluginjának kategóriamódosítását az API korábban is 409-cel utasította el. A Chromium-reprodukcióban a dialógus ekkor visszajelzés nélkül bezárult. A szerkesztő most megjeleníti az API hibáját és megtartja az adatokat, amíg a felhasználó korrigál vagy megszakítja. A böngészős létrehozás, deklarált mező, verziómódosítás és újratöltés sikeres. A katalógustörlés meglévő API-művelet. A telepített plugin törlési kérelme 409-cel, a nem adminisztrátori kérés 403-mal tért vissza. A telepítetlen rekordot az admin API törölte. Az érintett telepített plugin és mindkét bolti telepítése megmaradt. [Chromium és PostgreSQL](Frontend/modular-ecommerce/test/browser-final-acceptance.cjs)

## AUD-147 – Termékváltozás a vásárlási folyamatban

Az ár, név és készlet böngészős szerkesztését követte a nyilvános rács, a termékrészlet, a Builder és a kupon termékválasztója. Egy külön tulajdonos hasonló nevű termékét mindkét választó kizárta. A már kosárban lévő korábbi ár után `CHECKOUT_TOTAL_CHANGED` 409 érkezett. Az új végösszeg megjelent a felületen és a PostgreSQL-ben egyetlen rendelés sem keletkezett. A vásárló ismételt jóváhagyása két darabos készlet mellett egy 3200 Ft-os utánvétes rendelést mentett és egyszer csökkentette a készletet. A másik bolt készlete változatlan. [Termék és checkout](Frontend/modular-ecommerce/test/browser-product-input.cjs)

## AUD-148 – Delegált bolti értékelések

Egyetlen értékeléskezelési jogú csapattag Chromiumban lapozott a 31 saját rekord között. A második oldalon válaszolt és moderációra jelölt egy bejegyzést, majd újratöltve látta a mentett ügyet. Az idegen bolt zárolt. A szerepkör visszavonása után a már megnyitott űrlap 403-at kapott, a PostgreSQL-ben megmaradt a korábbi válasz és jelzés, az idegen rekord változatlan. [Böngészős és adatbázisos próba](Frontend/modular-ecommerce/test/browser-final-acceptance.cjs)

## AUD-149 – Builder méretezés és natív húzás

WebKitben a beágyazott blokk natív húzása sikerült, a CSS-méretező fogantyúval végzett mozdulat szélessége változatlan maradt. A blokk most pointer capture-rel követi a megfogott fogantyút. Mozgáskor a méret csak az elemen frissül. Elengedéskor a meglévő mentési útvonal egyszer rögzíti a változást. Megszakításkor a méret visszaáll. A billentyűzetes méretmezők és a natív HTML drag-and-drop megmaradtak. A következő WebKit-próbában az első pointeres javítás után is változatlan szélességet mértünk. A méretezési mozdulat alatt az érintett blokk natív húzhatósága szünetel, elengedéskor és megszakításkor visszaáll. A WebKit következő futásában a fogantyú eltalálható volt, a pointerkövetés nem indult. A bal egérgombbal induló méretezés külön kezeli az egérpointert és az elsődleges érintő- vagy tollpointert. A Chromium Builder-próba a fogantyú tényleges találatát, a két méret változását, a húzhatóság visszaállását, a mentést, az újratöltést, a storefronton megjelenést és a natív elmozdítást ellenőrizte. Az 50, 200 és 500 blokkos célzott futás mindhárom mintán a várt 133 px szélességet adta. [WebKit-reprodukció](https://github.com/SteiglerViktorC87VHM/codex/actions/runs/47596501695) · [Builder-próba](Frontend/modular-ecommerce/test/browser-builder-acceptance.cjs)

A célzott WebKit-eseménynapló a natív húzás után a fogantyún bal gombos `mousedown` eseményt rögzített `pointerdown` nélkül. Az egérméretezés közvetlenül ezeket az eseményeket követi az ablakon, a toll- és érintéses útvonal pointer capture-t használ. Az egérfigyelők elengedéskor, fókuszvesztéskor és az összetevő leválasztásakor megszűnnek. [WebKit-eseménynapló](https://github.com/SteiglerViktorC87VHM/codex/actions/runs/47598515059)

Az ismételt Chromium-méretezésnél a második körben a szülő üres doboz fogantyúja fedte a beágyazott szöveg fogantyúját. A találatvizsgálat a doboz fogantyúját azonosította, ezért a szöveg szélessége 133 px maradt a várt 134 px helyett. A beágyazott fogantyú alaphelyzetben elsőbbséget kap. Kijelöléskor a kijelölt blokk fogantyúja kerül előre. A teljesítménypróba az egérmozdulat előtt a tényleges találatot, a mentésnél a méretet és eltolást is ellenőrzi. Az 50, 200 és 500 blokkos mintán hat-hat művelet sikerült, a soron következő szélességek mindhárom mintán 133–138 px között egyeztek. [Builder-mérés](Frontend/modular-ecommerce/test/builder-performance.cjs)

## AUD-150 – Bolti auditnapló

A több joggal rendelkező delegált Chromiumban összevonta az aktor- és entitásszűrőt, majd üres keresést futtatott. A listarekordok azonosítói, valamint a két szűrő találatszáma egyezett a tenant PostgreSQL-lekérdezéseivel. Egy másik tenant pluginrekordja hiányzott a válaszból, a közvetlen idegen lekérés 403-at kapott. Egy korábbi formátumú, szintetikus plugin-konfigurációt az API és a böngészős részlet maszkolva mutatott. A jelenlegi felület 250 rekordot tölt be, külön dátumszűrő és lapozó nélkül. Az eset részleges. [Próba](Frontend/modular-ecommerce/test/browser-final-acceptance.cjs)

## AUD-151 – Bolti kupon életciklusa és checkout

A tulajdonos Chromiumban lejárattal és egyszeri használattal hozott létre egy kategóriára korlátozott, 300 Ft-os kupont. A külön vendég munkamenet 2200 Ft fizetendő összeget látott. Deaktiválás után a checkout 400-at kapott. A tulajdonos újraaktiválta a kupont, termékre korlátozott 25%-os kedvezményre módosította, 2000 Ft-os minimum és 500 Ft-os plafon mellett. A PostgreSQL-ben megmaradt a lejárat, a korlátozás és az egyszeri használat. A vendég az újraellenőrzés után 2000 Ft-ot látott, a rendelés, a beváltásszám és a készlet egyezett. A lejárt és a felhasznált kupon elutasítása, valamint a korábbi delegált visszavonási regresszió is sikeres. [Próba](Frontend/modular-ecommerce/test/browser-catalog-acceptance.cjs)

## AUD-152 – Értesítések tényleges üzleti eseményeknél

A beállítások böngészős mentését két valós, szintetikus PostgreSQL–Redis rendelés egészítette ki. Kikapcsolt preferenciák mellett csak a vásárlói rendelésrögzítési visszaigazolás jött létre. Bekapcsolt állapotban a kiszállítás külön vásárlói állapotértesítést, a vásárlás pedig új rendelési és alacsony készletjelzést hozott létre a tulajdonosnak. A címzettek és a két készletcsökkentés egyeztek. A beállítás rendszerbeli állapotértesítést vezérel, a tranzakciós rendelés-visszaigazolás külön művelet.

A marketing E2E két párhuzamos üzleti kéréssel egyetlen kampányt és egy értesítést igazolt. A jogosult vásárló két rendelése egy címzettet eredményezett, a globális és bolti leiratkozók nem kaptak értesítést. A küldés utáni állapot aktív időkorlátot jelzett, az idegen és visszavont szerep próbakérése 403-at kapott. A delegált felületi kombinációk teljes próbája nyitott. [E2E](Backend/test/app.e2e-spec.ts)

## Regresszió és fennmaradó elfogadás

A helyi, elkülönített PostgreSQL–Redis futásban 72 backend tesztcsomag és 1734 unit teszt, 48 HTTP E2E teszt 138 regisztrált útvonallal, valamint 27 frontend teszt ment át. Mindkét production build és TypeScript-ellenőrzés sikerült. A Chromium funkcionális csomag, a Builder IndexedDB-vázlat és konfliktuskezelés, a natív Builder-próba és az axe-ellenőrzések is sikeresek voltak. A fázis új migráció nélkül zárul. A regresszió külön szintetikus szolgáltatásokon futott. A GitHub Verify minden motorhoz külön futást rögzít az adott commiton.

A folytatás kiinduló mátrixa 106 PASS, 13 FIXED, 17 NOT TESTED, 6 BLOCKED és 4 NOT IMPLEMENTED státuszt tartalmazott. A folytatás során lezárt öt helyi eset az admin plugin konfigurálása, a termékváltozás végigkövetése, a delegált bolti értékelés, a bolti kupon életciklusa és a rendelési preferenciák tényleges hatása. A történeti, 136 helyben értékelhető esetből 124 sikeres (91,2%). A külön GitHubon futtatható kompatibilitási eset lezárásával a bővített lefedettség 125/137 (91,2%), a teljes 146 soros mátrix pedig 110 PASS, 15 FIXED, 0 FAIL, 12 NOT TESTED, 5 BLOCKED és 4 NOT IMPLEMENTED esetet tartalmaz. A fizikai Safari/iPhone, a külső integrációk és a mátrixban részletezett szerepkör- és műveleti kombinációk külön bizonyítékot igényelnek. [Tesztmátrix](CODEX_FUNCTIONAL_ACCEPTANCE_MATRIX.csv)


### Böngészőmotoronkénti bizonyíték

| Motor | Eredmény az `e1d13a8` commiton | Bizonyíték |
| --- | --- | --- |
| Chromium | Teljes elfogadás | [GitHub Verify](https://github.com/SteiglerViktorC87VHM/codex/actions/runs/47600098101) |
| Firefox | Kibővített kompatibilitási csomag | [GitHub Verify](https://github.com/SteiglerViktorC87VHM/codex/actions/runs/47600100207) |
| WebKit | Kibővített kompatibilitási csomag, a natív húzást követő méretezéssel | [GitHub Verify](https://github.com/SteiglerViktorC87VHM/codex/actions/runs/47600102778) |

A próbák kiterjedtek a be- és kijelentkezésre, a mentett és visszavont munkamenetre, a vásárlói, bolti és adminfelületekre, a Builder szerkesztésére, natív húzására és méretezésére, az IndexedDB helyreállításra, az undo/redo műveletekre, a bolti témára, a kosárra, az utánvétes checkoutra és a helyi Stripe/Billingo mockra. A fizikai eszközök továbbra is külön elfogadási esetet alkotnak. [Fejlesztési ág futásai](https://github.com/SteiglerViktorC87VHM/codex/actions/workflows/verify.yml?query=branch%3Acodex%2Faudit-phase-3)

## 26. fázis

A kritikus elfogadás kiegészült az élő jogosultsági és rendelési próbákkal, a nyolc Builder-blokk megőrzési ellenőrzésével, a delegált marketinggel és a részfunkciók külön leltárával. A nyitott kombinációk és a projektgazdai átvételi feladatok a fázisjelentésben szerepelnek. [Kritikus elfogadás](CODEX_CRITICAL_ACCEPTANCE_CLOSURE.md) · [Tesztmátrix](CODEX_FUNCTIONAL_ACCEPTANCE_MATRIX.csv)
