# Kiadási ellenőrzőlista

A helyi elfogadás és a 18. fázis után fennmaradó kiadási feltételek. [Telepítési audit](CODEX_DEPLOYMENT_AUDIT.md) · [10. fázis, mérések és állapotok](CODEX_FINAL_FIXES.md)

## Helyi elfogadási állapot

A szintetikus Linux környezetben a friss GitHub-klón telepítése, adatbázismigrációja, backend és frontend buildje és a helyi regresszió sikeres. A Windows és PowerShell lépések dokumentáltak. A natív Windows futtatás és a projektgazda kézi elfogadása nyitott. [Telepítés](LOCAL_SETUP.md) · [Kézi elfogadás](MANUAL_ACCEPTANCE_TEST.md) · [Végső jelentés](CODEX_FINAL_REPORT.md)

A 18. fázisban minden regisztrált HTTP-útvonalat érintett a helyi PostgreSQL-próba. A célzott checkout-visszajátszás, Builder-vázlat és akadálymentességi próbák sikeresek. [Tesztlefedettségi audit](CODEX_TEST_COVERAGE_AUDIT.md)

## Kiadást blokkoló feladatok

| Audit | Állapot | Lezárási bizonyíték |
| --- | --- | --- |
| AUD-012, AUD-051 | A korábban kiszivárgott Stripe szerverkulcs rotációra vár. | Stripe Dashboard visszavonás, cserekulcs tesztmódú próbája, érintett webhooktitok és használati előzmények ellenőrzése. [Rotáció](Backend/README.md#rotate-the-previously-exposed-stripe-api-key) |
| AUD-011, AUD-027, AUD-054 | A helyi fizetési és számlázási regressziók sikeresek. | A kiadásban használt Stripe és Billingo szolgáltatói bizonyíték az alábbi táblázat szerint. |
| AUD-010 | Az AUD-055 kétboltos HTTP-mátrixa lefedi a kiemelt rendelés-, számla- és fizetési hozzáférést, a pluginokat, auditot, csapatot és értesítést. Az aktuális PostgreSQL HTTP-csomag 136/136 útvonalat érint. A teljes szerepkör- és bemeneti kombinációk lefedettsége részleges. A korábban nyitott plugintelepítés, kuponlista, terméktörlés, értékeléslista és callback PostgreSQL HTTP-próbája elkészült. A kategóriaműveletek tenantvédelmét és a nyilvános válasz projekcióját az AUD-063 igazolja. A tömeges postaláda-műveleteknél igazolt a felhasználók és boltok elkülönítése. A teljes érzékeny keresztszorzat részben fedett. [Aktuális mátrix](CODEX_ADVANCED_SECURITY_AUDIT.md#aud-074--jogosultságok-webhookok-és-üzleti-invariánsok) | Kétboltos HTTP-mátrix minden érzékeny végponton, saját és idegen azonosítóval, delegált és visszavont joggal, audit- és szerepkörműveletekkel. |
| AUD-015, AUD-017, AUD-051 | Alkalmazásoldali maszkolás és szintetikus másolaton igazolt AUD-056 eljárás. A célkörnyezetek, korábbi exportok és mentések kezelése manuális. | A korábbi titkok rotációja, hozzáférés- és retenciófelülvizsgálat, jóváhagyott maszkolási/törlési eljárás, próba elkülönített másolaton. |
| AUD-069, AUD-076 | A pluginválaszokból a manifestben jelölt jelszómezők és a felismert hitelesítési adatokat tartalmazó beágyazott beállítások kimaradnak. A konfiguráció megőrzése és cseréje PostgreSQL HTTP-próbával igazolt. | A tetszőlegesen elnevezett örökölt titkok leltára, a mentési hozzáférések felülvizsgálata és az alkalmazásszintű nyugalmi titkosítás kulcskezelési és helyreállítási próbája. |
| AUD-016, AUD-047–049 | A helyi konténer, mentés/visszaállítás, TLS, CORS és readiness tesztelve. | Hosztolt tesztkörnyezetben igazolt Neon/Upstash hozzáférés, backup és restore ideje, Railway/Vercel proxy, IP-feloldás, CORS és a Builder platformoldali kérésméret-korlátja. Próbálni kell a forgalomból kivételt és visszaállást is. |
| AUD-054 | A tracker szimuláció, a saját logisztikai webhook helyben ellenőrzött. | Ha a kiadás automatikus szállítást tartalmaz, teljes tesztfuvar a tényleges integrációban. Kézi kézbesítéses kiadáshoz igazolt kézi üzemeltetési folyamat. |

## Kiadás előtt erősen ajánlott

| Audit | Állapot | Lezárási bizonyíték |
| --- | --- | --- |
| AUD-019 | Az opt-in frontend CSP enforcement a helyi Chromium-csomagokon átment (AUD-075). | A hosztolt enforcement, Stripe tesztfizetés és az egyedi ügyféltémák ellenőrzése. |
| AUD-020, AUD-051 | A 15. fázisban a backend audit egy tranzitív glob advisoryhoz négy közepes bejegyzést, a frontend nulla bejegyzést adott. | Reprodukálható CI audit a kiadási commitra és az advisory javításának ellenőrzése a függőségi láncon. |
| AUD-031, AUD-050, AUD-078 | Két helyi backendpéldányon három cache-konfigurációval futott a szintetikus vegyes profil. A readiness a PG-válasz elakadása után egy közös határidőt használ. | Hosztolt topológián ismételt, vegyes terhelés, tartós stabilitás, kulcsszám, memória és íráskori zárvárakozás. Mindkét production alapérték kikapcsolt. [Cache-audit](CODEX_CACHE_OPTIMIZATION_AUDIT.md) |
| AUD-032, AUD-053 | A bolti rendelés és termék, az admin termék és felhasználó, valamint a bolti értesítési API lapozott az AUD-057 szerint. A legacy kompatibilitási utak és a teljes katalógust/névjegyzéket igénylő fogyasztók megmaradtak. | A megmaradt fogyasztókhoz kompatibilis keresés, teljes export vagy katalógus, valamint késői oldalak terhelési próbája. |
| AUD-008, AUD-021, AUD-028–030 | Az indexek és a célzott PG mérések megvannak. A teljes történeti analitika, audit szűrőértékek, részszavas keresés és késői lapok költsége nyitott. | Nagy, eltérő méretű tenantok lekérdezési tervei, szélső lapok, szűrések és egyező analitikai eredmények. |
| AUD-032, AUD-053 | A marketing címzettkiválasztása adatbázisban fut, a cooldown és az értesítés atomi (AUD-058). A tömeges admin küldés és a többboltos címzettkiválasztás PostgreSQL-ben történik. A deduplikáció és a preferencia-regresszió igazolt (AUD-066). | Nagy párhuzamos kampányok memória-, átfutás- és zárprofilmérése. |
| AUD-013, AUD-039, AUD-045 | A vizsgált kontraszt-, billentyűzetes és érintéses esetek igazoltak. A teljes WCAG és egyedi témák nyitottak. | Képernyőolvasós és billentyűzetes mátrix egyedi témákkal, checkouttal, Builderrel és mobileszközös gesztusokkal. |
| AUD-010, AUD-012, AUD-013, AUD-022, AUD-033–039 | Maradék funkcionális lefedettség. | A 10. fázisban igazolt a profil, jelszó, admin szerep, fiók, bolt és oldal, csapatmeghívás, kupon, admin küldés, rendelésállapot és moderáció kijelölt HTTP-esete. A két kosár elkülönülése és újratöltése Chromiumban igazolt. A teljes böngészős admin és boltkezelő műveletmátrix, valamint a szolgáltatói helyreállási próbák nyitottak. [Funkcionális audit](CODEX_FUNCTIONAL_AUDIT.md) |
| AUD-052 | A CI konfiguráció és a helyi lépések ellenőrzöttek. Az Actions API 403. | Zöld GitHub Actions futás a kiadási commitra, a magas auditjelzések és lintadósság trendjének felülvizsgálata. |

## Manuális üzemeltetési feladatok

| Audit | Állapot | Lezárási bizonyíték |
| --- | --- | --- |
| AUD-012, AUD-047, AUD-051 | Környezeti változók és titkok leltára kész. | Elkülönített titkos tároló, szerepkörönkénti DB- és backuphozzáférés, érvényes originek, kezdeti admin ellenőrzése és ideiglenes jelszó eltávolítása. |
| AUD-018 | A Compose konfiguráció loopbackhez köti a portokat. A korábbi példányok újralétrehozása szükséges. | A saját stack újralétrehozása és csak loopbacken figyelő helyi DB/Redis portok. |
| AUD-049, AUD-051 | Liveness, readiness, kérésazonosító, szolgáltatói napló és auditnézet rendelkezésre áll. | Retenciós és hozzáférési szabályok, 5xx/adatbázis/Redis/backup riasztási próba, elakadt fizetési/számlázási egyeztetés kezelési próba. |
| AUD-024, AUD-031, AUD-050 | Jogosultságvédett cache-ürítés, a production katalóguscache alapból kikapcsolva. | Cache beállítás ellenőrzése minden példányon, majd visszakapcsoláskor az adminművelet hatókörének ellenőrzése. |

## Külső szolgáltató hozzáférését igénylő ellenőrzések

| Audit | Állapot | Lezárási bizonyíték |
| --- | --- | --- |
| AUD-011, AUD-012, AUD-025, AUD-027, AUD-054 | Stripe tranzakciós és helyi aláírt HTTP teszt, Chromium szkripthiba és utánvét. | Stripe tesztfiókban Connect átirányítás, sikeres/hibás fizetés, webhook ismétlés és késői esemény, timeout utáni egyeztetés és kártyás CSP-próba. |
| AUD-011, AUD-054 | Billingo mockok igazolják a korlátozott újrapróbálkozást és a dokumentumhoz kötött helyreállítást. | Tesztfiók megfelelő dokumentumtömbbel, hibás kulcs, timeout, szolgáltatói siker utáni helyi hiba és egyeztetés egyetlen számlával. |
| AUD-006, AUD-026, AUD-054 | Helyi Mailpit fogadja a visszaállító és rendelési levelet. | Teszt SMTP-szolgáltatón STARTTLS vagy implicit TLS, hibás hitelesítés, szintetikus kézbesítés és DNS feladóazonosítás. |
| AUD-017, AUD-054 | Saját logisztikai callback HMAC- és állapottesztje, EasyPost tracker szimuláció. | Ha a kiadás fuvarszolgáltatót kapcsol be, sandbox hitelesítés, ismételt webhook, sorrend és állapot-egyeztetés. |
| AUD-010, AUD-054 | Helyi tenantkötött piactéri XML. | Külső piactéri tesztimport, helyes ár, elérhetőség és termék-URL. |

## Opcionális későbbi fejlesztés

| Audit | Állapot | Lezárási bizonyíték |
| --- | --- | --- |
| AUD-012 | A böngésző Bearer tokent használ, a szerveroldali kijelentkezés tokenenkénti visszavonását a helyi regresszió igazolja (AUD-070). | HttpOnly próba külön origin, CSRF és párhuzamos munkamenet regressziójával. |
| AUD-013, AUD-033–039, AUD-086–089 | Helyi vázlat, helyreállítás, publikálási konfliktus és komponens-undo/redo Chromiumban és PostgreSQL-en ellenőrzött. | Migráció és backend a frontend előtt. Hosztolt kvóták, mobil bezárás és hosszabb szerkesztői regresszió. [Builder-audit](CODEX_BUILDER_ENHANCEMENT_AUDIT.md) |
| AUD-028–030, AUD-039, AUD-090–093 | Builder blokk- és húzásprofil 50/200/500 blokkon. A storefront és a kuponválasztó csökkentett válaszmérete, az analitika külön JavaScript-csomagja helyben igazolt. | Az új backend végpontjai a frontend előtt. Hosztolt CDN és valódi mobileszközök mérése, 50 blokkos lassított eltérés, képprofil és tartós memória. [Frontend teljesítményaudit](CODEX_FRONTEND_PERFORMANCE_AUDIT.md) |
| AUD-040–046, AUD-052 | Célzott kódminőségi javítások készültek. Az AuditLog–StoreTeam–Notification kör, válaszmodellek, admin webhook UI és duplikált kuponos fixture, valamint a lintadósság nyitott. | Kisebb, tesztelt refaktorok. A modulhatárhoz guard és sikertelen mellékhatás regresszió, a típusosításhoz legacy Builder/storefront szerződésteszt. |

A 12. fázis helyi bizonyítékai és a nyitott esetek az [emelt szintű stabilitási auditban](CODEX_ADVANCED_STABILITY_AUDIT.md) szerepelnek.

A 13. fázis alkalmazásbiztonsági bizonyítékai, a migráció és a cookie-átállás feltételei az [emelt szintű alkalmazásbiztonsági auditban](CODEX_ADVANCED_SECURITY_AUDIT.md) szerepelnek.

A 15. fázis vegyes futása, helyi kiesési próbái és produkciós beállításai a [tartós stabilitási auditban](CODEX_LONG_TERM_STABILITY_AUDIT.md) szerepelnek.
