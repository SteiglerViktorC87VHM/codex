# Kiadási ellenőrzőlista

A 10. fázis kiindulópontja. A helyi próbák eredményei és korlátai a [telepítési auditban](CODEX_DEPLOYMENT_AUDIT.md) szerepelnek.

## Kiadást blokkoló feladatok

| Audit | Állapot | Lezárási bizonyíték |
| --- | --- | --- |
| AUD-012, AUD-051 | A korábban kiszivárgott Stripe szerverkulcs rotációra vár. | Stripe Dashboard visszavonás, cserekulcs tesztmódú próbája, érintett webhooktitok és használati előzmények ellenőrzése. [Rotáció](Backend/README.md#rotate-the-previously-exposed-stripe-api-key) |
| AUD-011, AUD-027, AUD-054 | A helyi fizetési és számlázási regressziók sikeresek. | A kiadásban használt Stripe és Billingo szolgáltatói bizonyíték az alábbi táblázat szerint. |
| AUD-010 | Célzott tenant-, delegált jog-, Builder-, termék-, audit- és értesítési esetek részben lefedve. | Kétboltos HTTP-mátrix minden érzékeny végponton, saját és idegen azonosítóval, delegált és visszavont joggal, audit- és szerepkörműveletekkel. |
| AUD-015, AUD-017, AUD-051 | Alkalmazásoldali maszkolás kész. A korábbi DB-rekordok, exportok és másolatok nyitottak. | A korábbi titkok rotációja, hozzáférés- és retenciófelülvizsgálat, jóváhagyott maszkolási/törlési eljárás, próba elkülönített másolaton. |
| AUD-016, AUD-047–049 | A helyi konténer, mentés/visszaállítás, TLS, CORS és readiness tesztelve. | Hosztolt tesztkörnyezetben igazolt Neon/Upstash hozzáférés, backup és restore ideje, Railway/Vercel proxy, IP-feloldás, CORS és a Builder platformoldali kérésméret-korlátja. Próbálni kell a forgalomból kivételt és visszaállást is. |
| AUD-054 | A tracker szimuláció, a saját logisztikai webhook helyben ellenőrzött. | Ha a kiadás automatikus szállítást tartalmaz, teljes tesztfuvar a tényleges integrációban. Kézi kézbesítéses kiadáshoz igazolt kézi üzemeltetési folyamat. |

## Kiadás előtt erősen ajánlott

| Audit | Állapot | Lezárási bizonyíték |
| --- | --- | --- |
| AUD-019 | Frontend CSP Report-Only választható. Enforcement nyitott. | Jelzések áttekintése Stripe tesztfizetéssel, Builder médiával, beágyazott videóval és egyedi témákkal, majd enforce regresszió. |
| AUD-020, AUD-051 | A production audit magas küszöbe zöld. A teljes backend csomagfában 16 magas fejlesztői jelzés maradt. | Lockfile-frissítés a maradék jelzésekre, reprodukálható CI audit és egység/build regresszió. |
| AUD-031, AUD-050 | Két példányon production alapbeállítással konzisztens olvasás. Az opt-in cache többpéldányos érvénytelenítése és stampede-védelme nyitott. | Kapacitásmérés kikapcsolt cache mellett. Visszakapcsoláshoz összevont feltöltés, verziózott érvénytelenítés és kétpéldányos kiesési teszt megtartott Redis-adatokkal. |
| AUD-032, AUD-053 | A személyes fejléc lapozott. A legacy és bolti értesítés, a teljes termék-, rendelés- és felhasználólista nyitott. | Klienssel együtt bevezetett lapozás, stabil sorrend, teljes szűrés/összesítés/export, tenantnegatív teszt, payload- és p95-összehasonlítás. |
| AUD-008, AUD-021, AUD-028–030 | Az indexek és a célzott PG mérések megvannak. A teljes történeti analitika, audit szűrőértékek, részszavas keresés és késői lapok költsége nyitott. | Nagy, eltérő méretű tenantok lekérdezési tervei, szélső lapok, szűrések és egyező analitikai eredmények. |
| AUD-032, AUD-053 | A tömeges értesítési és marketingműveletek terhelése külön kérdés. | Többboltos SQL-számlálás, memória/átfutás, címzett-deduplikáció, preferenciák és cooldown regresszió. |
| AUD-013, AUD-039, AUD-045 | A vizsgált kontraszt-, billentyűzetes és érintéses esetek igazoltak. A teljes WCAG és egyedi témák nyitottak. | Képernyőolvasós és billentyűzetes mátrix egyedi témákkal, checkouttal, Builderrel és mobileszközös gesztusokkal. |
| AUD-010, AUD-012, AUD-013, AUD-022, AUD-033–039 | Maradék funkcionális lefedettség. | Böngészős kijelentkezés és újratöltés, profilszerkesztés, közvetlen HTTP jelszóváltás, admin szerepmódosítás/törlés, bolt- és oldaltörlés, csapatmeghívás, admin kupon/értesítés, rendelésmódosítás, több kosár újratöltése, marketing és moderáció negatív esetei. A többboltos váltás, a típusonkénti Builder, a delegált személyzet, a termék/kategória, a helyi pluginmentés és az utánvétes vásárlás már igazolt. [Funkcionális audit](CODEX_FUNCTIONAL_AUDIT.md) |
| AUD-052 | CI konfiguráció elérhető. | Zöld GitHub Actions futás a kiadási commitra, a magas auditjelzések és lintadósság trendjének felülvizsgálata. |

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
| AUD-012 | A böngészős Bearer munkamenet az eredeti tárolást használja. | Külön munkamenetterv és regresszió több szerepkörrel, kijelentkezéssel és tokenvisszavonással. |
| AUD-013, AUD-033–039 | A szerkesztés megtartása megszakadt mentésnél igazolt. | Böngésző-visszalépés, automatikus draft és helyreállás újratöltés után. |
| AUD-028–030, AUD-039 | Nagy Builder-, storefront- és tömeges tranzakciós profil nyitott. | Render-, kép-, bundle- és tartós memória/CPU-profil, nagy mentés zárvárakozása, rendelési/készletkonkurencia. |
| AUD-040–046, AUD-052 | Célzott kódminőségi javítások készültek. Az AuditLog–StoreTeam–Notification kör, válaszmodellek, admin webhook UI és duplikált kuponos fixture, valamint a lintadósság nyitott. | Kisebb, tesztelt refaktorok. A modulhatárhoz guard és sikertelen mellékhatás regresszió, a típusosításhoz legacy Builder/storefront szerződésteszt. |
