# Funkcionális audit – ötödik fázis

A táblázat üzleti műveleteket csoportosít. **Chromium** a tényleges klienssel ellenőrzött eset, **PG HTTP** az elkülönített PostgreSQL-en futó Nest API-próba, **egység** a mockolt vagy tiszta logikai regresszió, **forrás** a további futtatásra váró eset. Egy sor státusza csak a megjelölt esetre érvényes. A végpontok szerepkör szerinti leltára és a futtatott HTTP-bizonyíték a [biztonsági auditban](CODEX_AUDIT.md) található.

| Funkció | Frontend útvonal | Backend szerződés | Jogosult | Normál működés | Negatív eset | Ellenőrzés, eredmény és állapot |
| --- | --- | --- | --- | --- | --- | --- |
| Regisztráció | `/`, `/login?mode=register` | `POST /user` | Látogató | Vásárlói vagy tulajdonosi fiók | Foglalt email, tiltott admin szerep | Chromium űrlapnyitás és HTTP fixture-létrehozás, üzleti regresszió egységteszttel |
| Belépés és szerep szerinti navigáció | `/login` | `POST /auth/login` | Regisztrált fiók | Szerepkörnek megfelelő kezdőoldal | Hibás jelszó, lejárt JWT | Chromium, PG HTTP és egység sikeres az ellenőrzött ágakon |
| Kijelentkezés | Vásárlói és boltkezelő navigáció | Helyi Bearer munkamenet | Bejelentkezett fiók | Token törlése, átirányítás | Újratöltés és visszalépés | Forrás, teljes böngészős próba hátravan |
| Saját profil | `/customer/profile` | `GET/PATCH /user/:id` | Saját fiók, engedélyezett admin olvasás | Profiladatok megjelenítése és szerkesztése | Idegen profil, tiltott szerepkörmódosítás | Chromium megnyitás és PG HTTP olvasás, írás egységteszttel |
| Preferenciák | `/settings` | `PATCH /user/preferences` | Saját fiók | Beállításmentés és visszaolvasás | 401 és üres hibaválasz | PG HTTP és frontend regresszió, AUD-022 javítva |
| Jelszóváltás | `/settings` | `PATCH /user/change-password` | Saját fiók | Régi jelszó igazolása, tokenverzió emelése | Hibás régi jelszó, lejárt token | Egység, HTTP közvetlen váltás még külön futtatandó |
| Jelszó-visszaállítás | `/forgot-password` | `POST /auth/password-reset/{request,confirm}` | Látogató és token birtokosa | Kérés, egyszer használható hivatkozás | Hibás, lejárt, ismételt token | PG HTTP sikeres, külső SMTP próba nyitott |
| Fióktörlés és admin szerepkezelés | `/admin/users`, `/customer/profile` | `DELETE /user/:id`, `PATCH /user/:id/admin-update`, `DELETE /user/:id/admin-delete` | Saját fiók vagy admin az útvonaltól függően | Törlés, illetve szerepváltás után tokenvisszavonás | Törölt fiók tokenje | PG HTTP tokenviselkedés és egység, az összes admin írás nincs böngészőben lefedve |
| Boltlétrehozás és slug | `/stores/new` | `POST /store`, `GET /store/by-slug/:slug` | Tulajdonos vagy admin, publikus olvasás | Azonosító és slug alapján is feloldható bolt | Ütköző slug, karbantartási korlát | Chromiumhoz létrehozott HTTP fixture és PG HTTP publikus olvasás |
| Boltlista és váltás | `/stores`, `/admin/stores` | `GET /store/my-stores`, `GET /store` | Tulajdonos, admin | Saját lista és kiválasztás | Idegen tulajdonosszűrés | PG HTTP sikeres a szűrésre, többboltos UI-váltás hátravan |
| Boltadat és törlés | `/stores/[storeId]/edit`, `/admin/stores` | `PATCH /store/:storeId`, `DELETE /store/:id` | Bolti kezelési jog vagy tulajdonos/admin a művelettől függően | Adatmódosítás, kapcsolódó adatok kezelése | Idegen bolt, kapcsolt adatok | Forrás, a teljes törlési út tesztelése hátravan |
| Karbantartás és cache | `/settings` | `GET/PATCH /system-settings`, `POST /system-settings/cache/clear` | Publikus olvasás, admin írás | Beállítás és cache újratöltése | Látogató 401, tulajdonos 403 ürítésnél | PG HTTP a cache műveletre, AUD-024 javítva |
| Csapat és delegálás | `/stores/[storeId]/team` | `/store-team/store/:storeId/{roles,members,access/:section}` | Tulajdonos, admin, delegált szerepkör | Szerepkör és tagság a célboltban | Idegen bolt, visszavont jog | PG HTTP lista, szerepírás és visszavonás, meghívás UI hátravan |
| Oldalak életciklusa | Builder, `/admin/pages` | `GET /page/store/:storeId`, `POST /page`, `PATCH/DELETE /page/:id` | Publikus olvasás, tulajdonos/admin írás | Oldal létrehozása, rendezett megjelenítés | Más bolt vagy hiányzó oldal | Chromium kezdőoldal és PG HTTP többoldalas mentés, külön törlés hátravan |
| Komponens szerkesztése | `/stores/[storeId]/builder` | `GET /component/page/:pageId`, `PUT /component/page/:pageId/sync`, `PUT /component/store/:storeId/builder` | Publikus olvasás, tulajdonos/admin írás | Főcím, szöveg, termékrács, navigáció, kép, logó, gomb, videó, értékelés, konténer kezelése a meglévő szerkesztőben | Rossz adat, mentési hiba és egyidejű mentés | Chromium főcím, fókusz, helyreállás, PG rollback; típusszintű drag-and-drop, duplikálás és előnézeti paritás hátravan |
| Nyilvános bolt | `/shop/[storeId]` | `GET /store/by-slug/:slug`, `GET /page/store/:storeId`, `GET /component/page/:pageId` | Látogató | Mentett oldal és termékkatalógus | Nem létező bolt | Chromium mentett főcím és PG HTTP boltfeloldás |
| Termék és kategória | Terméklista, új/szerkesztő oldal, `/admin/categories` | `/product/store/:storeId`, `/product/manage/store/:storeId`, `/product/:id`, `/categories` | Tulajdonos/admin és jogosult tag | Kategóriás termék, ár és készlet | Idegen tenant, hibás ár/készlet, törölt termék | PG HTTP idegen termék és kategórialétrehozás, HTTP fixture a Chromium-próbában; teljes CRUD UI, lapozás és cache ellenőrzése hátravan |
| Termékoldal és kosár | `/shop/[storeId]/product/[productId]` | `GET /store/by-slug/:slug`, `GET /product/:id`, helyi tároló | Látogató | Termék megnyitása és kosárba adása | Hiányzó termék, elfogyott készlet, idegen kosár | Chromium alapfolyamat sikeres, mennyiség és több bolt újratöltéses mátrixa hátravan |
| Kupon | `/stores/[storeId]/coupons`, `/admin/coupons`, checkout | `/coupon/store/:storeId`, `POST /coupon/validate` | Bolti jog/admin kezeléshez, vásárló validáláshoz | Érvényes kedvezmény és felhasználásszám | Lejárat, limit, konkurens felhasználás | PG HTTP checkout konkurencia és egység regresszió, admin UI nyitott |
| Checkout és utánvét | `/shop/[storeId]/checkout` | `POST /order`, boltfeloldás | Vendég vagy vásárló | Hiteles szerverösszeg és tartós rendelés | Megszakítás, újrabeküldés, hiányzó bolt | Chromium vendégút és tartós rendelés, PG HTTP konkurencia; árváltozás újramegerősítése sikeres, vásárlói végigvásárlás nyitott |
| Online fizetés és egyeztetés | Checkout, bolti rendelés | `POST /order/create-payment-intent`, `POST /order/:id/reconcile-payment` | Rendelés vevője vagy vendégjogosultság, egyeztetéshez kezelő | Fizetési kísérlet és igazolt állapot | Szolgáltatói timeout, késleltetett eredmény | Egység és aláírt PG HTTP események, Chromium szkripthiba és utánvét, szolgáltatói sandbox nyitott |
| Rendeléstörténet és bolti kezelés | `/customer/dashboard`, `/customer/orders/[orderId]`, bolti rendeléslista és részlet | `GET /order/my-orders`, `GET /order/:id`, `GET /order/store/:storeId`, `PATCH/DELETE /order/:id` | Saját vásárló, jogosult kezelő/admin | Rendelt tételek és állapotok | Idegen azonosító, lezárt állapot | PG HTTP olvasás és egység állapotátmenet; teljes böngészős módosítás nyitott |
| Számlázás és kézi kézbesítés | Bolti rendelésrészlet | `/order/:id/invoice-*`, `POST /order/:id/confirm-delivery` | Jogosult kezelő/admin | Állapot, korrekció, biztonságos egyeztetés | Idegen rendelés, kettős kiállítás | PG HTTP érzékeny olvasás, egység helyreállítás; Billingo és logisztikai sandbox nyitott |
| Webhook feldolgozása | `/admin/webhooks` események | `POST /webhook-events/payment/:provider`, `POST /webhook-events/logistics` | Hitelesített szolgáltatói integráció | Esemény alapján állapotfrissítés | Ismételt, késői és érvénytelen esemény | Aláírt PG HTTP Stripe, mockolt logisztika; szolgáltatói sandbox nyitott |
| Webhooknapló | `/admin/webhooks` | `GET /webhook-events`, `GET /webhook-events/:id` | Admin vagy saját eseményre tulajdonos | Keresés, stabil lapozás, maszkolt JSON | Hibás oldalméret, idegen esemény | Chromium lapozás és PG HTTP határérték, AUD-021 javítva |
| Bolt- és belépési auditnapló | `/admin/webhooks`, `/stores/[storeId]/audit-logs` | `GET /audit-logs/{admin,store/:storeId}`, `GET /auth/login-logs` | Admin vagy delegált auditengedély | Szűrt és maszkolt napló | Hiányzó jog, titkos konfiguráció | Egység hozzáférés és maszkolás, teljes HTTP-szerepmátrix hátravan |
| Pluginkatalógus és telepítés | `/admin/plugins`, `/stores/[storeId]/plugins` | `/plugins`, `/installed-plugins` | Admin katalógusírás, jogosult kezelő telepítéshez | Konfiguráció, aktiválás, eltávolítás | Idegen telepítés, hibás konfiguráció | PG HTTP kezelői lista, tenant egységtesztek; teljes UI konfiguráció nyitott |
| Piactéri feed | `/stores/[storeId]/marketplaces` | `GET /marketplace/channels`, `GET /marketplace/feeds/:storeIdentifier/:channelKey` | Publikus feed, védett bolti kezelői oldal | Csatorna és tenantkatalógus XML | Idegen termék, ismeretlen csatorna | PG HTTP egyező tenant, külső piactéri import nyitott |
| Értesítési postaláda | Fejléc, `/admin/notifications` | `GET /notifications/my-notifications`, `PATCH /notifications/read-all`, `DELETE /notifications/:id` | Saját fiók, admin küldéshez | Olvasás, megjelölés, törlés | Más fiók értesítése | PG HTTP saját műveletek és adatbázisban megmaradó idegen értesítés, admin küldés nyitott |
| Marketing | `/stores/[storeId]/marketing` | `/notifications/store/:storeId/{marketing,marketing-status}` | Ügyfélkezelési jog | Közönség elérése a várakozási idő után | Tiltott szerep, aktív cooldown | Forrás, szolgáltatói és böngészős teszt hátravan |
| Értékelések és moderáció | Termékoldal, bolt- és adminértékelések | `/reviews/product/:productId`, `/reviews/:reviewId`, `/reviews/admin/all` és kapcsolódó válasz/jelentés utak | Publikus olvasás, vásárló vagy jogosult moderátor | Értékelés, válasz, jelentés | Idegen értékelés és hiányzó jog | Egység és forrás, teljes HTTP/UI mátrix hátravan |
| Analitika | `/admin`, `/stores/[storeId]` | `GET /analytics/platform`, `GET /analytics/store/:storeId` | Platformadmin vagy bolti analitikaengedély | Kumulált mutatók, bolti aggregáció | Idegen bolti nézet | PG HTTP bolti határ és PostgreSQL számítási regresszió |
| Rendelés-visszaigazoló e-mail | Checkout | `POST /order` után, SMTP | Rendelés email címe | Azonosító, végösszeg és tételnevek kiküldése | Hiányzó production sablon, hibás mezőleképezés | Chromium és helyi Mailpit, AUD-026 javítva. Külső SMTP szolgáltató nyitott |

## 7. fázis – Kiegészítő Chromium-bizonyíték

- A delegált munkatárs az engedélyezett bolt terméklistáját látja. A másik bolt, a csapatkezelés és a tulajdonosokra vagy adminokra korlátozott Builder megfelelően elutasítja a hozzáférést.
- A böngészőben ellenőriztük a termék létrehozását, kategóriába sorolását, módosítását és törlését, a kategória szerkesztését és törlését, valamint a szintetikus plugin telepítését és a beállítás visszaolvasását.
- A nyolc Builder-típus, a beágyazás, a mozgatás, a duplikálás, a törlés és a mentett storefront megjelenése lefedett. A vendég és a bejelentkezett vásárló utánvétes rendelése Chromiumban megtörtént. A szolgáltatói sandboxok korábbi státusza nyitott. [UI/UX audit](CODEX_UI_UX_AUDIT.md)

## 8. fázis – Kódminőségi regresszió

A PostgreSQL–Redis E2E igazolta a régi értesítési tömböt és az új lapozott választ, a sorrendet és a felhasználói elkülönítést. A Chromium-próba lefedte az első 30 tételt, a régebbi értesítések betöltését, az olvasottnak jelölés hibája utáni helyreállást és az egyedi törlést. A Builder és mindkét checkout útvonal meglévő böngészős regressziója újrafutott. [Kódminőségi audit](CODEX_CODE_QUALITY_AUDIT.md)

## 10. fázis – PostgreSQL és böngészős folytatás

Az AUD-055 és AUD-058 lefedi a kiemelt kétboltos szerepköröket, a jogosultság-visszavonást, a profil- és jelszóváltást, a csapatmeghívást, az admin szerep- és értesítésműveletet, a kupon CRUD-ot, a rendelésmódosítást, az értékelési moderációt, valamint a bolt- és oldaltörlést. A Chromium ellenőrzi a kijelentkezést és a védett profil újbóli betöltését. A pontos HTTP, forrás és szolgáltatói bizonyítékokról lásd a [10. fázis dokumentumát](CODEX_FINAL_FIXES.md).

## 11. fázis – Helyi elfogadás

A Chromium-regresszió bővült a tényleges eladói regisztrációval, bolt létrehozásával és szerkesztésével, profilmentéssel, jelszóváltoztatás utáni érvénytelen munkamenettel, két bolt kosarának újratöltésével, valamint rendelés-, analitika- és kampányfolyamattal. Az éles szolgáltatói és a fennmaradó kézi forgatókönyvekre a [manuális ellenőrzőlista](MANUAL_ACCEPTANCE_TEST.md) vonatkozik.

## 12. fázis

A PostgreSQL HTTP-csomag ellenőrzi a kategória nyilvános válaszát és a tenantvédelmet, a saját vásárlási boltok listáját, valamint a többboltos és admin értesítések címzettjeit. A leiratkozások és a célcsoport-ellenőrzés regressziói az AUD-066 pontban szerepelnek. [12. fázis](CODEX_ADVANCED_STABILITY_AUDIT.md#aud-066--tömeges-küldés-és-vásárlási-boltok)

## 18. fázis

A teljes PostgreSQL HTTP-mátrix minden regisztrált útvonalat érintett. Chromiumban a válasz elvesztése utáni checkout-újrapróbálkozás ugyanazt a rendelést és egyszeri készletcsökkentést eredményezett. [Tesztlefedettségi audit](CODEX_TEST_COVERAGE_AUDIT.md)

## 21. fázis

Az admin címzettválasztó, az értékelések, a vásárlói rendeléstörténet és az admin audit boltkeresője lapozott adatot használ. Az AUD-113 a régi végpontok kompatibilitását és a tenantpróbákat rögzíti. [Aktuális audit](CODEX_FINAL_TARGETED_FIXES.md)

## 22. fázis

A [böngészős elfogadás](CODEX_FULL_BROWSER_ACCEPTANCE_AUDIT.md) az aktuális oldalakat, alkalmazásműveleteket és a 21. fázison túl igazolt eseteket a [tesztmátrixhoz](CODEX_FUNCTIONAL_ACCEPTANCE_MATRIX.csv) köti.

## 23. fázis

A 23. fázis 25 korábban nyitott elfogadási esetet igazolt. A böngészős és adatbázisos bizonyíték, valamint a nyitott esetek az [elfogadási jelentésben](CODEX_BROWSER_ACCEPTANCE_COMPLETION.md) és a [tesztmátrixban](CODEX_FUNCTIONAL_ACCEPTANCE_MATRIX.csv) követhetők.

## 24. fázis

A célzott Chromium- és PostgreSQL-elfogadás eredményei, a delegált kuponkezelés és az adminoldalak boltszűrésének javítása, valamint a nyitott esetek a 24. fázis jelentésében követhetők. [Elfogadási jelentés](CODEX_BROWSER_ACCEPTANCE_FINAL.md) · [Tesztmátrix](CODEX_FUNCTIONAL_ACCEPTANCE_MATRIX.csv)

## 25. fázis

A motoronkénti eredmények, a PostgreSQL-alapú rendelésállapot-mátrix és a nyitott elfogadási esetek a 25. fázis jelentésében követhetők. [Jelentés](CODEX_CROSS_BROWSER_AND_FINAL_ACCEPTANCE.md) · [Tesztmátrix](CODEX_FUNCTIONAL_ACCEPTANCE_MATRIX.csv)

## 26. fázis

A kritikus elfogadás kiegészült az élő jogosultsági és rendelési próbákkal, a nyolc Builder-blokk megőrzési ellenőrzésével, a delegált marketinggel és a részfunkciók külön leltárával. A nyitott kombinációk és a projektgazdai átvételi feladatok a fázisjelentésben szerepelnek. [Kritikus elfogadás](CODEX_CRITICAL_ACCEPTANCE_CLOSURE.md) · [Tesztmátrix](CODEX_FUNCTIONAL_ACCEPTANCE_MATRIX.csv)
