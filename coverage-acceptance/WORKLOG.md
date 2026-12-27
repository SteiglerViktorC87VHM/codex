# FINAL COVERAGE AND CRITICAL MODULE ACCEPTANCE AUDIT

Kiindulás: caf59f4ccd0c5783d658092738e02e5e2e44627b. Fejlesztői ág: codex/audit-phase-3.
A helyi és a távoli fejlesztői ág egyezik. A main távoli állapota 17448fed178cc643058b9709cd25116f9a380369.
Az eredeti 9575 bájtos melléklet visszaolvasva. Első egység: OAuth, Auth, Store Team és az integrált backendmérés.
Következő egységek: frontend mérés, párhuzamos üzleti műveletek, további modulok.

## Integrált backend-alapmérés

- Izolált PostgreSQL 15 és Redis 7, Node.js 24.22.3. A migráció és a sémaellenőrzés sikerült.
- A változatlan kiinduló HTTP-csomag Istanbul instrumentációval 70/70 teszttel sikerült (54,42 s Jest-idő).
- A meglévő egységteszt-mérés és az új HTTP-mérés forrásfájl-készlete és kódpozíciói egyeztek. A nyers HTTP JSON, a napló és az összesítés a `/workspace/shared/final-coverage-acceptance` könyvtárban található.
- A kombinálás próbái igazolják az eltérő számlálóazonosítók összerendelését, a változatlan nevezőt, valamint a hiányzó fájlok és eltérő kódpozíciók visszautasítását.
- Következő egység az OAuth szolgáltatói hiba, lejárt munkamenet és e-mail-igazolás célzott HTTP-próbája.

## OAuth HTTP-elfogadás

- Új lefedett esetek a lejárt Redis-flow, a két e-mail-igazolási változat, valamint a szolgáltatói timeout és hibás JSON utáni állapot.
- A célzott OAuth HTTP-csomag 14/14 esetben sikerült. Az első futás fixture-hibáit a Redis kliens számos lejárati visszatérési értéke és a tesztben használt nagybetűs e-mail-cím okozta. A termelési kód változatlan.
- Következő egység a jogosultsági és termékmódosítási versenyhelyzet, valamint az új teljes HTTP-lefedettségi mérés.

## Zárolással vezérelt HTTP-regresszió

- Öt célzott eset sikerült a párhuzamos termékár, kategória, készlet, checkout, törlés és tagságvisszavonás körében.
- A törlési próba megőrzött történeti neve és ára mellett a termékazonosító a séma szerint `NULL`. Az első tesztelvárás a megmaradó idegen kulcsról hibás volt, a production séma változatlan.
- Következő egység az új teljes PostgreSQL HTTP-mérés és a külön kliens- és szerveroldali frontend mérés.

## Frontend-hitelesítési viselkedés

- A külön production tesztbuilden Chromiumban sikerült a hibás űrlap, a folyamatjelzés, a megismételt művelet megakadályozása, a hálózati hiba után megmaradó adat és a szolgáltatói hiba után újra elérhető belépés ellenőrzése.
- A próba beépült a normál Chromium és a Firefox/WebKit workflow-ba. A célzott OAuth HTTP- és versenyhelyzet-próbák után az instrumentált backend HTTP-csomag 80/80 teszttel sikerült.
- Nyers Playwright V8-adat gyűlik a loopback című Next.js tesztbuildről. Következő egység a source map ellenőrzése, a backend és frontend táblák elkészítése.

## Marketplace, rendszerbeállítások és levelezés

- Négy célzott egységtesztcsomag 21/21 ellenőrzéssel sikerült. Új állítások a piactér hiányzó csatornájára és boltjára, a tenant termék- és kategóriahatárára, a beállítások tartományára és az összes cache érvénytelenítésére, valamint a levelezés címzettjére és hibaterjedésére.
- Az izolált mutációs futtató külön célt kapott a kosárfoglalási és marketing időértékek validálására. Következő egység a beállítások előtte–utána mutációs párja és a teljes Builder utómérés.

## Modulpróbák, jogosultsági leltár és utolsó regressziós bemenetek

- Az alkalmazás 156 regisztrált HTTP-végpontját az Express futásidejű útválasztójából olvastuk ki. A mátrix elkülöníti az egyszer már meghívott útvonalakat a szerep- és mellékhatás-bizonyítéktól.
- Új HTTP-ellenőrzés igazolja a nyilvános OAuth-szolgáltatólista adatminimalizálását és a két szintetikus tenant értékelési termékválasztóját. OAuth tárolási és visszaolvasási próba hiba esetén 503-at igazol egy dedikált, kapcsolatot záró TCP-fixture-rel.
- A Notification és Review célzott csomagja 12/12, a System Settings célzott csomagja 15/15 teszttel sikerült. A beállítási mutáció első utómérése két elfogadási határt és két érthető hibaüzenetet hagyott túlélni. A négy szemantikai hiányra célzott állítás került be.
- Következő egység a végleges nyers backendmérés, összesítés, auditjelentés, a GitHub Actions pontos SHA-ja és az integritás-ellenőrzött csomag.

## Záró helyi mérések és reprodukció

- Instrumentált teljes egységregresszió 1870/1870, PostgreSQL HTTP 82/82. A kétpéldányos cache-próba sikerült, 12 hideg olvasásnál 1 feltöltéssel.
- A Builder teljes 108-as utómérése 90 tesztállítással felismert esetet, 16 időtúllépést és 2 túlélőt adott. A beállítási utómérés egy üzletileg releváns túlélője az 1 perces pontos alsó határhoz vezetett.
- Ellenőriztük a forrástérképes kimenet hordozhatóságát és az eredeti számlálókból készített modulmátrixot. Következő lépés a mutációs határpróba ellenőrzése, a záró CI és az átadási csomag.

## Záró dokumentáció

- A pontos, inkluzív beállítási határokkal a 37 célzott mutációból 37 tesztállítással bukott. A teljes korábbi Builder-tartomány utómérésének időtúllépései és túlélői külön szerepelnek a jelentésben.
- A végpontleltár 156/156 elért útvonalát az alkalmazás HTTP-naplója és az elkülönített OAuth-próbák igazolják. Összehasonlítható korábbi szerepbizonyíték 17 útvonalhoz van.
- Elkészült a szakdolgozat beilleszthető kiegészítése. A forrásfájl hiánya miatt a dolgozat kézirata változatlan.
