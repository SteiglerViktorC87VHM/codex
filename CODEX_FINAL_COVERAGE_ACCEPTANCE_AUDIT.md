# Final Coverage and Critical Module Acceptance Audit

A kiinduló revízió `caf59f4ccd0c5783d658092738e02e5e2e44627b` a `codex/audit-phase-3` ágon. A fázis regressziós próbákat és mérési eszközöket adott hozzá. A mérések elkülönített, szintetikus PostgreSQL 15 és Redis 7 adatbázisokon, Node.js 24.22.3 alatt futottak.

## Eredmények

| Mérőszám | Kiindulás | Záró helyi mérés |
| --- | ---: | ---: |
| Backend egységteszt | 1846 | 1870 |
| PostgreSQL–Redis HTTP | 70 | 82 |
| Frontend Node-egységteszt | 54 | 54 |
| Backend egységtesztes áglefedettség | 64,70% | 65,98% |
| Backend HTTP áglefedettség | 54,45% | 54,90% |
| Backend együttes áglefedettség | 78,86% | 79,38% |
| Frontend Node-egységtesztes áglefedettség | 6,86% | 6,86% |
| Chromium + Next.js futásidejű, leképezhető forrássor | Nem mért | 5613 / 12 476 |
| Azonosított és meghívott futásidejű HTTP-végpont | Külön korábbi mátrixok | 156 / 156 |
| Igazolt production alkalmazásmódosítást igénylő hiba | — | 0 |

A négy lefedettségi mutató, a nyers számlálók és a modulonkénti előtte–utána adatok kísérő állományokban szerepelnek. Az OAuth együttes áglefedettsége 79,86%-ról 80,53%-ra nőtt. Az Auth 78,47%, a Store Team 77,24%. A Marketplace elérte a 80%-os egységtesztes célt. A System Settings, Notification és Marketplace a kombinált mérésben meghaladja a saját 80%-os célszámát. Az egységtesztes és együttes értékek külön szerepelnek. [Backend-mátrix](coverage-acceptance/BACKEND.md) · [Frontend-mátrix](coverage-acceptance/FRONTEND.md) · [Mérési módszer](coverage-acceptance/MEASUREMENT.md)

A korábbi instrumentált backend egységmérés Jest-ideje 358,65 s, az újé 62,67 s. Az ebben a fázisban műszerezett 70 és 82 tesztes HTTP-futás 54,42, illetve 84,00 s volt. Ezek futási adatok eltérő párhuzamos terhelés mellett. Teljesítményjavulásra nem adnak bizonyítékot. Az utolsó beállítási határellenőrzés célzott lefedettségi futása ugyanazokat az egyedi pozíciókat érte el, mint a teljes egységmérés.

## Elfogadás és üzleti állapot

- OAuth szintetikus szolgáltatóval. Új próba ellenőrzi a nyilvános szolgáltatólistát, a Redis-flow lejáratát, a Redis-kapcsolat megszakadását, a hiányzó vagy igazolatlan címet és a szolgáltatói hiba utáni friss belépést. A Chromium-, Firefox- és WebKit-folyamatban is van kontrollált hitelesítési felületi hibapróba. [OAuth-jelentés](coverage-acceptance/OAUTH.md)
- Jogosultság. A 156 Express-végpont mindegyikéhez van HTTP-elérési bizonyíték. A korábbi több szerepkörös állítások 17 eltérő végpontra adnak tételes összevetést. Az új visszavonási próba valódi tagságtörlés után ellenőrzi a 403-at és a termékírás, árváltozás és auditesemény hiányát. [Végpont- és szerepmátrix](coverage-acceptance/HTTP_PERMISSION_MATRIX.csv)
- Párhuzamosság. Két árírás, ár/készlet/kategória, checkout melletti árváltozás és törlés adatbáziszárolással volt vezérelve. A kétpéldányos cache-próba a felmelegítést, a rollbacket, a kiesést, az átfedő töltést és a friss tenantadatot ellenőrizte. [Párhuzamossági jelentés](coverage-acceptance/CONCURRENCY.md)
- Célzott tesztek. A piactéri feed elkülönítésére, az értesítési címzettcsoportra, az értékelési aggregátumra, a beállítási határokra, valamint az SMTP címzésére és hibaterjedésére új állítás készült. A korábbi rendelési, készlet-, kupon-, számla-, jogosultsági és Builder-invariánsok megmaradtak. [Üzleti invariánsok](test-quality/BUSINESS_INVARIANTS.csv) · [Mutációs vizsgálat](coverage-acceptance/MUTATIONS.md)

## Fennmaradó elfogadási határok

- Az egységtesztes célértékek az OAuth, Auth, Store Team és további modulok több ágán még nyitottak. A végpontok elérése bizonyított. A teljes végpont × szerepkör × adatbázisállapot × külső mellékhatás kombinációit a jelen mérés nem fedi.
- A visszavonás szinkronizált próbája a jogosultsági olvasás előtti commitot vizsgálja. A már sikeres jogosultsági ellenőrzés után blokkolt íróműveletre nincs új bizonyíték.
- Az első frontend V8-mérés hét Chromium-próba futása alapján 89/92 nyilvántartott TS/TSX fájlhoz ad leképezett sorokat. A teljes szerver- és kliensoldali Istanbul–V8 águnió és a minden felületre külön React komponenspróba továbbra is nyitott.
- Az audit mutációs mérése a Builderre és a beállítások numerikus tartományára készült. Az Auth, OAuth, Store Team, auditnapló, cache és webhook jelen jelentéséhez funkcionális bizonyíték tartozik, új modulonkénti mutációs pontszám nélkül.
- Az FK-02 és NFK-12 valódi szolgáltatói elfogadása nyitott. A szakdolgozat szerkeszthető Word-forrása nem volt elérhető. [Beilleszthető szöveg és szakirodalom](test-quality/THESIS_METHODS_ADDENDUM.md)
