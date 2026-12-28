# Munkanapló

A helyi és távoli `codex/audit-phase-3` kiindulása `0546d66f6bc0838066e979e55e39d0f2972688bc`, tiszta munkafával. A távoli main `17448fed178cc643058b9709cd25116f9a380369`.

Az AUTH-01 az Express által ténylegesen regisztrált végpontokat párosítja a Nest deklaratív szabályaival. A szerep- és erőforrásvizsgálatok futási bizonyítéka külön mezőben szerepel. A korábbi 156 végpontos és 17 több szerepkörös eredmény megmarad.

Sorrend: AUTH-01, AUTH-02, frontend, Builder, biztonsági regresszió, mutáció és lefedettség, stabilitás, lezárás. Tesztkörnyezetként új szintetikus PostgreSQL-adatbázist és külön Redis-adatbázist használunk.

## AUTH-01. Végpontleltár és kötelező hitelesítés

- 156/156 futásidejű útvonal párosítva a Nest szabályaival. A 121 kötelező JWT útvonalon 363 elutasítás, további 45 útvonalon vásárlói 403, összesen 408 ellenőrzött HTTP-válasz.
- Az izolált PostgreSQL–Redis próba és a backend TypeScript-ellenőrzés sikerült. Nyers adatok a `/workspace/shared/final-authorization/admission.json` és `admission.log` fájlokban.
- A 17 útvonal korábbi több szerepkörös bizonyítéka átkerült az új mátrixba. Az új futás a teljes útvonal × szerep × erőforrás állapotvizsgálatot még nem igazolja.
- Következő: a delegált termékírás jogosultsági döntésének tranzakcióhoz kötése és determinisztikus regressziója.

## AUTH-02. Delegált termékmódosítás és törlés

- A termékírási tranzakcióban a terméksor után az aktív szerep és a hozzá tartozó tagság újra ellenőrzött, osztott zárral védett. A szerep és tagság feloldása commitkor történik.
- A 13 termék-tenant próba és mind az 5 célzott PostgreSQL-próba sikerült. A két új eset a tagság vagy a szerep megszűnését termékzárra váró írás mellett ellenőrzi.
- Nyers napló: `/workspace/shared/final-authorization/product-authorization.log`. Következő: a jelszó-visszaállítási felület elavult válaszainak és a vezérelt hibáknak a böngészős próbája.

## FE-01. Jelszó-visszaállító React felület

- Az eredeti production builden a vezérelt böngészős próba elbukott, mert az első válasz törölte a második visszaállítási hivatkozást. A javított production builden sikerült a késő válasz, a dupla beküldés, a 429-es állapot és az újrapróbálás ellenőrzése.
- Nyers naplók: `password-reset-before.log`, `password-reset-after.log`, `frontend-build.log`. A próba bekerült a Chromium, Firefox és WebKit összeállításába.
- Következő: a még hiányzó 320 px Builder–Storefront egyezés.

## FE-02. Builder és Storefront 320 px-en

- Az üres, feltöltött és beágyazott termékrács 320 px-en azonos geometriájú, az akcentusszín pixelei egyeztek és vízszintes túlcsordulás nem volt. A mérésben mindkét nézet elrendezéseltolódása nulla.
- A 360–1920 px történeti geometriai eredmény változatlan. Az új Builder-mátrix mind a 20 komponenshez külön jelöli a 320 px-es bizonyíték hatókörét.
- Nyers napló: `/workspace/shared/final-authorization/builder-320.log`. A teljes művelet × komponens × viewport mátrix még nyitott.

## SEC-01. Párhuzamos jelszó-visszaállítás és OAuth-szolgáltató

- Két célzott HTTP-próba sikerült. A jelszó-visszaállítás 200/400 eredménye előtt mindkét kérés adatbáziszárra várt, a végállapotban egyszeri verziónövelés és tokenfogyás látszik.
- Az első futás elvárásai a rejtett tesztmezők betöltésén buktak. A fixture explicit kiválasztása után sikerült a próba. Az első és a javított futás naplója megmaradt.
- A helyes OAuth-szolgáltatóval megmarad a belépés akkor is, ha a másik szolgáltatói munkamenet előzőleg elutasította ugyanazt a próbát.

## MUT-01. Napló-helyreállítási és cache-fallback minta

- Két célzott egységtesztcsomag 27/27 ellenőrzéssel sikerült. Az új állítások a függő auditbejegyzések indításkori feldolgozását, a sikertelen induláskori feldolgozás figyelmeztetését és a hibás Redis-kapcsolat lezárását ellenőrzik.
- A Stryker külön ideiglenes Git-másolatban, azonos kódtartományokon és tesztparancsokon fut. Következő: a nyers mutációs pár összehasonlítása, a lefedettség és a teljes regresszió.

## COV és QA. Mért, megismételt próbák

- A jelszó-visszaállítás azonos 429 majd 200 ingerrel forrástérképes Chromiumban előtte 64/67, utána 79/86 leképezhető sort ért el. A kompatibilitási mérés ugyanazt a próbát futtatta a két production builden. A késői válasz regresszió külön futás.
- A két termékjogosultsági versenyhelyzet és a jelszó-visszaállítás összesen 9/9 végrehajtása sikerült három friss PostgreSQL-adatbázison, külön Redis-névterekkel és három időzónával.
- A cache-mutáció második köréhez explicit timer-felszabadítási, lezárt kliens- és diagnosztikai állítás készült. A célzott cache-egységteszt 11/11.

## Záró mérés

- Helyi teljes egységcsomag 1874/1874 és kiegészítő audit-fixture 18/18. A HTTP-csomag 86/86, a frontend-egységcsomag 54/54.
- A hiányzó történeti szereplők és boltok megjelenítését önálló audit-fixture rögzíti. A teljes egységmérés és a kiegészítő fixturereport azonos kódpozíciókra vetül rá.
- A kiadási CSV és a nyers mutációs eredmények elkészültek. Következő: a záró SHA GitHub Actions ellenőrzése és az átadási csomag integritáspróbája.
