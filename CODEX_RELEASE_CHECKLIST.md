# Kiadási ellenőrzőlista

A helyi elfogadás és a 21. fázis után fennmaradó kiadási feltételek. [Telepítési audit](CODEX_DEPLOYMENT_AUDIT.md) · [10. fázis, mérések és állapotok](CODEX_FINAL_FIXES.md)

## Helyi elfogadási állapot

A szintetikus Linux környezetben a friss GitHub-klón telepítése, adatbázismigrációja, backend és frontend buildje és a helyi regresszió sikeres. A Windows és PowerShell lépések dokumentáltak. A natív Windows futtatás és a projektgazda kézi elfogadása nyitott. [Telepítés](LOCAL_SETUP.md) · [Kézi elfogadás](MANUAL_ACCEPTANCE_TEST.md) · [Végső jelentés](CODEX_FINAL_REPORT.md)

A 19. fázisban 69 Jest-csomag 1728 backend tesztje, 43 PostgreSQL–Redis E2E-teszt 136/136 regisztrált HTTP-útvonallal, 27 frontend egységteszt, valamint mindkét Chromium-csomag, a Builder-vázlat és a célzott akadálymentesség sikerült. A friss adatbázisokra hét migráció került, a megismételt futás és a sémaellenőrzés sikerült. [Aktuális kódminőségi audit](CODEX_FINAL_CODE_QUALITY_AUDIT.md) · [18. fázis tesztlefedettsége](CODEX_TEST_COVERAGE_AUDIT.md)

A 20. fázis 137 HTTP-útvonalat érintett. A 8. migráció, a pluginrotáció és mentés-visszaállítás, a lejárt tokenek kötegelt kezelése és a két megismételt PostgreSQL–Redis próba helyben sikerült. [Aktuális bizonyíték](CODEX_REMAINING_IMPROVEMENTS_AUDIT.md)

A 21. fázis három helyi PostgreSQL–Redis futásán 45 teszt ment át, 138/138 útvonallal. A JWT-ütközés reprodukcióját, a többéves naptárt, a szolgáltatói mezőosztályozást és a listaméréseket az új audit rögzíti. [21. fázis](CODEX_FINAL_TARGETED_FIXES.md)

## Kiadást blokkoló feladatok

| Audit | Állapot | Lezárási bizonyíték |
| --- | --- | --- |
| AUD-012, AUD-051 | A korábban kiszivárgott Stripe szerverkulcs rotációra vár. | Stripe Dashboard visszavonás, cserekulcs tesztmódú próbája, érintett webhooktitok és használati előzmények ellenőrzése. [Rotáció](Backend/README.md#rotate-the-previously-exposed-stripe-api-key) |
| AUD-011, AUD-027, AUD-054 | A helyi fizetési és számlázási regressziók sikeresek. | A kiadásban használt Stripe és Billingo szolgáltatói bizonyíték az alábbi táblázat szerint. |
| AUD-010 | Az AUD-055 kétboltos HTTP-mátrixa lefedi a kiemelt rendelés-, számla- és fizetési hozzáférést, a pluginokat, auditot, csapatot és értesítést. Az aktuális PostgreSQL HTTP-csomag 138/138 útvonalat érint. A visszavont szerep író műveleteit az AUD-106 kiegészíti. A teljes szerepkör- és bemeneti keresztszorzat részleges. A korábban nyitott plugintelepítés, kuponlista, terméktörlés, értékeléslista és callback PostgreSQL HTTP-próbája elkészült. A kategóriaműveletek tenantvédelmét és a nyilvános válasz projekcióját az AUD-063 igazolja. A tömeges postaláda-műveleteknél igazolt a felhasználók és boltok elkülönítése. A teljes érzékeny keresztszorzat részben fedett. [Aktuális mátrix](CODEX_ADVANCED_SECURITY_AUDIT.md#aud-074--jogosultságok-webhookok-és-üzleti-invariánsok) | Kétboltos HTTP-mátrix minden érzékeny végponton, saját és idegen azonosítóval, delegált és visszavont joggal, audit- és szerepkörműveletekkel. |
| AUD-015, AUD-017, AUD-051 | Alkalmazásoldali maszkolás és szintetikus másolaton igazolt AUD-056 eljárás. A célkörnyezetek, korábbi exportok és mentések kezelése manuális. | A korábbi titkok rotációja, hozzáférés- és retenciófelülvizsgálat, jóváhagyott maszkolási/törlési eljárás, próba elkülönített másolaton. |
| AUD-069, AUD-076, AUD-105 | A maszkok mellett a nyugalmi AES-256-GCM titkosítás, rotáció és visszaállítás szintetikus PostgreSQL-en igazolt. | Az éles kulcstár és elkülönített kulcsmentés jóváhagyása, rollout, régi mentések retenciója, szokatlan legacy mezők leltára és a szolgáltatói tesztfiókok ellenőrzése. [Átállás](Backend/README.md#a-plugintelepítési-konfiguráció-titkosítása) |
| AUD-016, AUD-047–049 | A helyi konténer, mentés/visszaállítás, TLS, CORS és readiness tesztelve. | Hosztolt tesztkörnyezetben igazolt Neon/Upstash hozzáférés, backup és restore ideje, Railway/Vercel proxy, IP-feloldás, CORS és a Builder platformoldali kérésméret-korlátja. Próbálni kell a forgalomból kivételt és visszaállást is. |
| AUD-054 | A tracker API helyettesített válasszal ellenőrzött, a saját logisztikai webhook helyben ellenőrzött. | Ha a kiadás automatikus szállítást tartalmaz, teljes tesztfuvar a tényleges integrációban. Kézi kézbesítéses kiadáshoz igazolt kézi üzemeltetési folyamat. |

## Kiadás előtt erősen ajánlott

| Audit | Állapot | Lezárási bizonyíték |
| --- | --- | --- |
| AUD-019 | Az opt-in frontend CSP enforcement a helyi Chromium-csomagokon átment (AUD-075). | A hosztolt enforcement, Stripe tesztfizetés és az egyedi ügyféltémák ellenőrzése. |
| AUD-020, AUD-051 | A 19. fázis két aktuális backend glob találatát a két production lánc 14.0.7-re frissítése zárta. Mindkét production audit nulla találatot adott. | CI audit a kiadási commitra. [AUD-102](CODEX_FINAL_CODE_QUALITY_AUDIT.md#aud-102--függőségek) |
| AUD-031, AUD-050, AUD-078 | Két helyi backendpéldányon három cache-konfigurációval futott a szintetikus vegyes profil. A readiness a PG-válasz elakadása után egy közös határidőt használ. | Hosztolt topológián ismételt, vegyes terhelés, tartós stabilitás, kulcsszám, memória és íráskori zárvárakozás. Mindkét production alapérték kikapcsolt. [Cache-audit](CODEX_CACHE_OPTIMIZATION_AUDIT.md) |
| AUD-032, AUD-053 | A bolti rendelés és termék, az admin termék és felhasználó, valamint a bolti értesítési API lapozott az AUD-057 szerint. A Builder lapozott keresést és célzott kártyákat használ. Az admin címzettválasztó, a vásárlói rendeléstörténet, az értékelési oldalak és az admin audit boltkeresője is szerveroldali lapokat kér. A legacy kompatibilitási utak és a teljes katalógust/névjegyzéket igénylő fogyasztók megmaradtak. | A megmaradt fogyasztókhoz kompatibilis keresés, teljes export vagy katalógus, valamint késői oldalak terhelési próbája. |
| AUD-008, AUD-021, AUD-028–030 | Az indexek és a célzott PG mérések megvannak. A grafikonok megőrzik az év szerinti pontosságot az új naptármódban. A nagy történeti analitika hosztolt költsége, a maradék audit szűrőértékek és a részszavas találatszám nyitott. | Nagy, eltérő méretű tenantok lekérdezési tervei, szélső lapok, szűrések és egyező analitikai eredmények. |
| AUD-032, AUD-053 | A marketing címzettkiválasztása adatbázisban fut, a cooldown és az értesítés atomi (AUD-058). A tömeges admin küldés és a többboltos címzettkiválasztás PostgreSQL-ben történik. A deduplikáció és a preferencia-regresszió igazolt (AUD-066). | Nagy párhuzamos kampányok memória-, átfutás- és zárprofilmérése. |
| AUD-013, AUD-039, AUD-045 | A vizsgált kontraszt-, billentyűzetes és érintéses esetek igazoltak. A teljes WCAG és egyedi témák nyitottak. | Képernyőolvasós és billentyűzetes mátrix egyedi témákkal, checkouttal, Builderrel és mobileszközös gesztusokkal. |
| AUD-010, AUD-012, AUD-013, AUD-022, AUD-033–039 | Maradék funkcionális lefedettség. | A 10. fázisban igazolt a profil, jelszó, admin szerep, fiók, bolt és oldal, csapatmeghívás, kupon, admin küldés, rendelésállapot és moderáció kijelölt HTTP-esete. A két kosár elkülönülése és újratöltése Chromiumban igazolt. A teljes böngészős admin és boltkezelő műveletmátrix, valamint a szolgáltatói helyreállási próbák nyitottak. [Funkcionális audit](CODEX_FUNCTIONAL_AUDIT.md) |
| AUD-052 | A friss klónból a teljes helyi ellenőrzési lista futott. A hosztolt eredmény a Verify workflow-ban követhető. | Zöld GitHub Actions futás a kiadási commitra, a magas auditjelzések és lintadósság trendjének felülvizsgálata. |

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
| AUD-017, AUD-054 | Saját logisztikai callback HMAC- és állapottesztje, EasyPost nyomkövetés és egyeztetés helyettesített válasszal. | Ha a kiadás fuvarszolgáltatót kapcsol be, sandbox hitelesítés, ismételt webhook, sorrend és állapot-egyeztetés. |
| AUD-010, AUD-054 | Helyi tenantkötött piactéri XML. | Külső piactéri tesztimport, helyes ár, elérhetőség és termék-URL. |

## Opcionális későbbi fejlesztés

| Audit | Állapot | Lezárási bizonyíték |
| --- | --- | --- |
| AUD-012 | A böngésző Bearer tokent használ, a szerveroldali kijelentkezés tokenenkénti visszavonását a helyi regresszió igazolja (AUD-070). | HttpOnly próba külön origin, CSRF és párhuzamos munkamenet regressziójával. |
| AUD-013, AUD-033–039, AUD-086–089 | Helyi vázlat, helyreállítás, publikálási konfliktus és komponens-undo/redo Chromiumban és PostgreSQL-en ellenőrzött. | Migráció és backend a frontend előtt. Hosztolt kvóták, mobil bezárás és hosszabb szerkesztői regresszió. [Builder-audit](CODEX_BUILDER_ENHANCEMENT_AUDIT.md) |
| AUD-028–030, AUD-039, AUD-090–093 | Builder blokk- és húzásprofil 50/200/500 blokkon. A storefront és a kuponválasztó csökkentett válaszmérete, az analitika külön JavaScript-csomagja helyben igazolt. | Az új backend végpontjai a frontend előtt. Hosztolt CDN és valódi mobileszközök mérése, A vegyes terhelésben megfigyelt képkockaszórás valós eszközön, egyedi témák képprofilja és hosztolt tartós memória. [Frontend teljesítményaudit](CODEX_FRONTEND_PERFORMANCE_AUDIT.md) |
| AUD-040–046, AUD-052 | Az AUD-099 felbontotta a NestJS-köröket. A rendelési és webhook-válaszmodell, valamint az admin webhook UI célzott regresszióval javítva. | A duplikált kuponfixture, a típusozatlan peremek és a lintadósság célzott, tesztelt csökkentése. [19. fázis](CODEX_FINAL_CODE_QUALITY_AUDIT.md) |

A 12. fázis helyi bizonyítékai és a nyitott esetek az [emelt szintű stabilitási auditban](CODEX_ADVANCED_STABILITY_AUDIT.md) szerepelnek.

A 13. fázis alkalmazásbiztonsági bizonyítékai, a migráció és a cookie-átállás feltételei az [emelt szintű alkalmazásbiztonsági auditban](CODEX_ADVANCED_SECURITY_AUDIT.md) szerepelnek.

A 15. fázis vegyes futása, helyi kiesési próbái és produkciós beállításai a [tartós stabilitási auditban](CODEX_LONG_TERM_STABILITY_AUDIT.md) szerepelnek.

## 22. fázis

A [22. fázis mátrixában](CODEX_FUNCTIONAL_ACCEPTANCE_MATRIX.csv) a FAIL, BLOCKED és NOT TESTED állapotú tételek további ellenőrzést igényelnek. A Chromium-emulációt, a szolgáltatói tesztfiókokat és a fizikai eszközös elfogadást az [aktuális jelentés](CODEX_FULL_BROWSER_ACCEPTANCE_AUDIT.md) rögzíti.

## 23. fázis

A 23. fázis 25 korábban nyitott elfogadási esetet igazolt. A böngészős és adatbázisos bizonyíték, valamint a nyitott esetek az [elfogadási jelentésben](CODEX_BROWSER_ACCEPTANCE_COMPLETION.md) és a [tesztmátrixban](CODEX_FUNCTIONAL_ACCEPTANCE_MATRIX.csv) követhetők.

## 24. fázis

A célzott Chromium- és PostgreSQL-elfogadás eredményei, a delegált kuponkezelés és az adminoldalak boltszűrésének javítása, valamint a nyitott esetek a 24. fázis jelentésében követhetők. [Elfogadási jelentés](CODEX_BROWSER_ACCEPTANCE_FINAL.md) · [Tesztmátrix](CODEX_FUNCTIONAL_ACCEPTANCE_MATRIX.csv)

## 25. fázis

A Chromium, Firefox és WebKit kritikus csomagjai sikeresek. A végleges commiton külön Verify-futás tartozik a teljes Chromium-elfogadáshoz és mindkét kompatibilitási motorhoz. Fizikai eszközös elfogadás, külső szolgáltatói hozzáférés és a részleges tesztmátrix sorai külön nyitott tételek. [Jelentés](CODEX_CROSS_BROWSER_AND_FINAL_ACCEPTANCE.md) · [Tesztmátrix](CODEX_FUNCTIONAL_ACCEPTANCE_MATRIX.csv)

## 26. fázis

A kritikus elfogadás kiegészült az élő jogosultsági és rendelési próbákkal, a nyolc Builder-blokk megőrzési ellenőrzésével, a delegált marketinggel és a részfunkciók külön leltárával. A nyitott kombinációk és a projektgazdai átvételi feladatok a fázisjelentésben szerepelnek. [Kritikus elfogadás](CODEX_CRITICAL_ACCEPTANCE_CLOSURE.md) · [Tesztmátrix](CODEX_FUNCTIONAL_ACCEPTANCE_MATRIX.csv)

## 27. fázis

Az AUD-162–167 pontokban a három, egyenként 30 perces helyi vegyes futás, a kérésmentes helyreállás, a fizetési invariánsok és a Builder hosszabb munkamenete igazolt. A kiadási környezetben továbbra is szükséges az egyező szintetikus terhelés, a szolgáltatói tesztkörnyezet és a hálózati késleltetés mérése. A két produkciós katalóguscache-kapcsoló alapértéke kikapcsolt. [Tartós terhelési és stabilitási audit](CODEX_FINAL_LOAD_AND_STABILITY_AUDIT.md)

## 28. fázis

A helyi unit és PostgreSQL–Redis regresszió, mindkét production build és TypeScript-ellenőrzés, valamint a friss és ismételt migráció és a sémaegyezés sikerült. Új migráció nincs. A backend production audit öt alacsony találata kompatibilis automatikus javításra vár. A frontend production audit tiszta. A tényleges hosztolt kapacitás, a szolgáltatói tesztfiókok és a nyitott delegálási kombinációk külön elfogadási pontok maradnak. [Mérések és fennmaradó pontok](CODEX_FINAL_TYPE_SAFETY_AND_COVERAGE_AUDIT.md)

## 29. fázis – Hosztolt kiadási sorrend

| Lépés | Beállítás és ellenőrzés |
| --- | --- |
| 1. Verzió és CI | Ugyanazt a SHA-t ellenőrizd a normál Verify, a teljes Chromium, a Firefox és a WebKit futásában. A kiadási jelölt külön staging környezetet használjon. |
| 2. Neon | A backend `DATABASE_URL` értéke az adott Neon környezet runtime kapcsolata. A `DATABASE_MIGRATION_URL` közvetlen kapcsolat. Használj ellenőrzött TLS-t (`DATABASE_SSL_MODE=verify-full`) és `DATABASE_SYNCHRONIZE=false` beállítást. Mérd a csatlakozásokat minden backendpéldány és migrációs feladat mellett. A jelenlegi adapterben nincs környezeti poolméret-kapcsoló. A példányszámot a Neon-limit és a mért kapcsolathasználat alapján hagyd jóvá. |
| 3. Upstash | `REDIS_URL` hitelesített `rediss://` URI-val, elkülönített adatbázissal. Ellenőrizd a readiness, belépés és helyreállás válaszát. Kövesd a kapcsolat- és kvótaterhelést. A production `CATALOG_CACHE_ENABLED` és `CATALOG_LOCAL_CACHE_ENABLED` alapból kikapcsolt. |
| 4. Railway runtime | A gyökér `Backend`, a build a meglévő Dockerfile. `NODE_ENV=production`, szolgáltatói `PORT`, HTTPS `BACKEND_URL` és `FRONTEND_URL`. Mérd fel a tényleges proxyláncot a `TRUST_PROXY_HOPS` értékéhez. Ellenőrizd az engedélyezett és eltérő CORS origint. A health check `/health/ready`. |
| 5. Titkok és szolgáltatók | Adj külön 32 karakternél hosszabb `JWT_SECRET` értéket. A `PLUGIN_CONFIG_ACTIVE_KEY` mutasson a titoktárban tárolt `PLUGIN_CONFIG_KEYS` egyik 32 bájtos kulcsára. Add meg a megfelelő `STRIPE_SECRET_KEY` és `STRIPE_WEBHOOK_SECRET` értékeket, valamint a `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM`, `SMTP_SECURE` beállításokat. SMTP-hitelesítésnél a `SMTP_USER` és `SMTP_PASS` párban szükséges. A Billingo API-kulcs és dokumentumtömb a megfelelő bolt titkosított pluginbeállítása. |
| 6. Mentés és API | Készíts mentést, gyakorold a visszaállítást elkülönített klónra. Egyetlen migrációs feladattal futtasd a `db:migrate` és `db:check-schema` parancsot a jelölt image-ből. Readiness 200 és megfelelő naplók után ellenőrizd az API üzleti próbáit. |
| 7. Vercel | A gyökér `Frontend/modular-ecommerce`, Next.js és Node 24. Build előtt add meg a staging `NEXT_PUBLIC_API_URL` és `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` értékét. Ellenőrizd a HTTPS-t, a CSP-t, a dinamikus útvonalakat és a Stripe-kéréseket. A buildváltozók cseréjéhez új build kell. |
| 8. Visszaállás és kiadási döntés | Gyakorold az előző, adatbázissal kompatibilis API és Vercel build visszaállítását. Sérült adatállapotnál a próbával ellenőrzött mentésből állíts vissza elkülönítve. Csak projektgazdai szolgáltatói próba, kulcsrotáció és staging elfogadás után válts éles forgalmat. |

A telepítési beállítások kódoldali ellenőrzésen alapulnak. A valódi Vercel, Railway, Neon és Upstash konfiguráció, valamint a szerződéses szolgáltatói próba a projektgazdai átvétel része. [Sorrendben végrehajtható elfogadás](MANUAL_ACCEPTANCE_TEST.md#a-kiadásjelölt-átvételi-sorrendje) · [Kiadási jelentés](CODEX_FINAL_RELEASE_PREPARATION.md)
