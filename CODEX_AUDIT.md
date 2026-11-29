# Első fázis – kezdeti technikai audit

A vizsgált állapot a `17448fe` commit. A megállapítások forráskód-áttekintésből és a korábbi környezetbeállítás ellenőrzéseiből származnak. A jelen fázis célja a következő célzott fejlesztések kijelölése.

## Hatókör

Áttekintettem a NestJS és Next.js indítását, a modulbekötést, a fő útvonalakat és entitáskapcsolatokat, a belépést és a bolti jogosultságok működését. Mintavétellel követtem a publikus válaszok, az oldalszerkesztés, a rendelés–készlet–fizetés–számlázás, a webhookok, a pluginok és az analitika fő kódútjait. A tesztkonfigurációt és az elérhető korábbi Jest-naplót összevetettem a megadott eredményekkel.

A további audit hatóköre a teljes végpont–szerepkör mátrix, minden válaszmező és napló adatvédelmi ellenőrzése, a tranzakciók tényleges párhuzamos futása, a webhook és szolgáltatói sandbox end-to-end tesztje, a függőségaudit, a terhelésmérés, valamint a teljes böngészős és akadálymentességi ellenőrzés. A telepített külső proxy erőforrás- és hitelesítési korlátai külön ellenőrzendők.

A **forrásból igazolt** bejegyzésnél a hibás vagy kockázatos működés közvetlenül következik a kódból. A **vizsgálandó** bejegyzésnél a végső hatás további bizonyítékot igényel. Az alábbi két táblázat az első fázis megállapításait rögzíti. Az aktuális státuszokat a második fázis összesítése tartalmazza. A súlyosság a várható hatást és a kód alapján látható kitettséget jelöli.

## Forrásból igazolt hibák és konfigurációs kockázatok

| ID | Súlyosság | Megállapítás és érintett fájlok | Javasolt javítás |
| --- | --- | --- | --- |
| AUD-001 | Kritikus | A nyilvános boltazonosító szerinti API a teljes tulajdonosrelációt betölti és az entitást visszaadja. A `User.password` alapértelmezetten kiválasztott oszlop, a válasz egyéb belső felhasználói mezőket is tartalmazhat. [Controller](Backend/src/modules/store/store.controller.ts#L26), [lekérdezés](Backend/src/modules/store/store.service.ts#L160), [User](Backend/src/modules/user/entities/user.entity.ts#L16). | A publikus válaszhoz használj engedélyezett mezőkre korlátozott DTO-t és célzott lekérdezést. Ellenőrizd a többi boltválaszt is. Regressziós tesztben igazold a szükséges publikus mezők jelenlétét és a magánmezők hiányát. |
| AUD-002 | Magas | A mentett komponens címe HTML-ként kerül a szerkesztő előnézetébe és a nyilvános boltba. A sortöréscsere mellett a renderelésben nincs HTML-szűrés. A böngészőben tárolt token növeli a lehetséges hatást. [Mentés](Backend/src/modules/component/component.service.ts#L49), [előnézet](Frontend/modular-ecommerce/src/app/stores/%5BstoreId%5D/builder/page.tsx#L813), [publikus nézet](Frontend/modular-ecommerce/src/app/shop/%5BstoreId%5D/page.tsx#L202), [bejelentkezés](Frontend/modular-ecommerce/src/app/login/page.tsx#L40). | Rendereld a címet szövegként és jelenítsd meg a sortöréseket CSS-sel. Mérd fel a már mentett címszövegek formázási igényét, és teszteld mindkét megjelenítési helyet. |
| AUD-003 | Magas | Az oldalkomponensek tömeges mentése külön törli a meglévő rekordokat és menti az újakat. A két műveletet közös tranzakció nem fogja össze, így a mentési hiba vagy párhuzamos szerkesztés veszélyezteti az oldal tartalmát. [Szolgáltatás](Backend/src/modules/component/component.service.ts#L49), [controller](Backend/src/modules/component/component.controller.ts#L35). | Validáld a listát törlés előtt. A cserét végezd közös tranzakcióban, kezelve az egyidejű mentést. Cache-törlés sikeres commit után történjen. |
| AUD-004 | Magas | A TypeORM minden környezetben automatikusan szinkronizálja a sémát. A verziózott migrációs folyamat nem látható a checkoutban. [Gyökérmodul](Backend/src/app.module.ts#L55). | Készíts ellenőrzött migrációs kiindulópontot, és korlátozd az automatikus szinkronizálást explicit helyi fejlesztői beállításra. Teszteld üres és meglévő szintetikus adatokkal. |
| AUD-005 | Közepes | A piactéri oldal csatornát és feedet vár, miközben a MarketplaceModule nincs a gyökérmodul importlistájában. [Kezelőfelület](Frontend/modular-ecommerce/src/app/stores/%5BstoreId%5D/marketplaces/page.tsx#L50), [modul](Backend/src/modules/marketplace/marketplace.module.ts), [AppModule](Backend/src/app.module.ts). | Ellenőrizd a tervezett publikus feed adatmezőit és bolti elhatárolását, kösd be a modult, majd teszteld a csatornalistát és a feedet. |
| AUD-006 | Közepes | A jelszó-visszaállító űrlap hálózati kérés nélkül sikeres e-mail-küldést jelez. A kezdőlapi regisztrációs gombnak nincs művelete, miközben az auth oldalon van regisztrációs mód. [Visszaállító oldal](Frontend/modular-ecommerce/src/app/forgot-password/page.tsx#L9), [kezdőlap](Frontend/modular-ecommerce/src/app/page.tsx#L23), [auth oldal](Frontend/modular-ecommerce/src/app/login/page.tsx). | Kösd be a kezdőlapi belépési pontot a meglévő folyamatba. A visszaállításhoz tervezz valódi, egyszer használatos és lejáró folyamatot, egyértelmű felületi státuszokkal. |
| AUD-007 | Közepes | A bejelentkezés és piactéri nézet fix helyi API-címet használ, miközben más oldalak környezeti konfigurációból olvasnak. Ez eltérő hoszton töri a működést. [Bejelentkezés](Frontend/modular-ecommerce/src/app/login/page.tsx#L30), [piactér](Frontend/modular-ecommerce/src/app/stores/%5BstoreId%5D/marketplaces/page.tsx#L50), [pénztár](Frontend/modular-ecommerce/src/app/shop/%5BstoreId%5D/checkout/page.tsx#L9). | Egységesítsd a konfigurálható API-alapcímet, a helyi alapérték és a meglévő útvonalak megőrzésével. |
| AUD-008 | Közepes | A platformanalitika teljes rendeléslistát tölt memóriába, valamint a bolt- és felhasználólétrehozások időpontjait is tömegesen olvassa. [AnalyticsService](Backend/src/modules/analytics/analytics.service.ts#L100). | Mérj szintetikus nagyobb adathalmazon, majd helyezd az aggregációt SQL-be, a jelenlegi mutatók eredményének megőrzésével. |
| AUD-009 | Magas | A backend tesztcsomagban hibás kuponimportok, hiányos Nest tesztprovider-beállítások, üres tesztfájl és üzleti szerződéshez képest elavult tesztadatok vannak. Az E2E a cache ESM-importjánál leáll. [Jest alapkonfiguráció](Backend/package.json), [E2E konfiguráció](https://github.com/SteiglerViktorC87VHM/codex/blob/17448fe/Backend/test/jest-e2e.json), [E2E teszt](Backend/test/app.e2e-spec.ts), [kupon teszt](Backend/src/modules/billing/coupon-tenant.spec.ts), [controller teszt](Backend/src/modules/user/user.controller.spec.ts). | Javítsd az importokat és a tesztmodulokat. Az E2E-ben állítsd be a szükséges modultranszformációt és aliasokat. A meglévő sablonellenőrzés helyett valódi REST-szerződést ellenőrizz. Az üzleti eseteket egyenként vesd össze a jelenlegi elvárásokkal. |

## További bizonyítékot igénylő kockázatok

| ID | Súlyosság | Vizsgálandó terület | Következő ellenőrzés |
| --- | --- | --- | --- |
| AUD-010 | Magas | A tenantkötést részben guard, részben szolgáltatás végzi. A bolti kontextus több kérésmezőből jöhet, miközben az erőforrásnak saját tenantkapcsolata van. [Guard](Backend/src/modules/auth/guards/store-permission.guard.ts), [ProductService](Backend/src/modules/product/product.service.ts), [OrderService](Backend/src/modules/order/order.service.ts), [WebhookEventService](Backend/src/modules/webhook-event/webhook-event.service.ts). | Készíts hozzáférési mátrixot nyilvános látogatóra, két boltra, vevőre, tagra, tulajdonosra és adminra. Igazold, hogy a betöltött célrekord bolti kötése minden írásnál és érzékeny olvasásnál érvényesül. |
| AUD-011 | Magas | A rendelés, készletfoglalás, fizetési esemény és számlázás külön lépésekben érint adatbázist és külső szolgáltatót. [Rendelés](Backend/src/modules/order/order.service.ts), [készlet](Backend/src/modules/product/product.service.ts), [webhook](Backend/src/modules/webhook-event/webhook-event.service.ts), [számlázás](Backend/src/modules/billing/invoice.service.ts). | Ellenőrizd elkülönített PostgreSQL-en a párhuzamos rendelést, a duplikált esemény kezelését, a külső időtúllépést és a sikeres szolgáltatói művelet utáni helyi hibát. |
| AUD-012 | Közepes | A JWT-stratégia a token szerepkörét adja vissza. A controllerben nincs látható belépési próbálkozáskorlát. A bootstrap kétszer állít be CORS-t és nagy request body limiteket alkalmaz. A tényleges kitettség a telepítéstől is függ. [JWT-stratégia](Backend/src/modules/auth/strategies/jwt.strategy.ts), [AuthController](Backend/src/modules/auth/auth.controller.ts), [bootstrap](Backend/src/main.ts). | Ellenőrizd a szerepkör-változás utáni tokenviselkedést, az edge- és alkalmazásszintű limitálást, a tényleges CORS-fejléceket és az útvonalanként szükséges méretkorlátot. |
| AUD-013 | Közepes | A builder és a pénztár nagy kliensoldali komponensek. A builder több HTTP-műveletben menti az oldal- és blokkállapotot. [Builder](Frontend/modular-ecommerce/src/app/stores/%5BstoreId%5D/builder/page.tsx#L343), [pénztár](Frontend/modular-ecommerce/src/app/shop/%5BstoreId%5D/checkout/page.tsx). | Nézd meg a részleges mentés, megszakadt kérés és ismételt beküldés felületi állapotait. Mérd a mobilos használhatóságot, billentyűzetes kezelést és a lassú hálózati viselkedést. |

## Tesztelési kiindulópont

| Ellenőrzés | Korábbi eredmény és értelmezés |
| --- | --- |
| Backend `npm run build` | Sikeres. |
| Frontend `tsc --noEmit` | Sikeres. |
| Backend `npm test -- --maxWorkers=2` | 1534 sikeres, 37 sikertelen teszt. A 64 suite-ból 38 sikeres és 26 sikertelen. Az utóbbiak között betöltési hibák is vannak. A korábbi napló összesítését ebben a fázisban ellenőriztem. |
| Backend E2E | A külön konfiguráció a `@nestjs/cache-manager` ESM kódjánál megállt. Nulla teszt futott. Az E2E sablon `Hello World!` gyökérválaszt vár, ennek tényleges alkalmazásszerződését a teszt futtathatóvá tételekor felül kell vizsgálni. |
| Frontend production build | A [layout](Frontend/modular-ecommerce/src/app/layout.tsx) a `next/font/google` betűbetöltését használja. A korábbi buildet a Google Fonts hálózati korlátozása állította meg. A két domain engedélyezése piszkozatba került, eredményes production build még nincs igazolva. |
| Helyi HTTP és infrastruktúra | Korábban elindult a PostgreSQL, Redis, API és Next fejlesztői szerver. Az OpenAPI, a kezdőlap és a belépőoldal válaszolt. A nem létező boltra kapott alkalmazásspecifikus 404 adatbázis-lekérdezést is igazolt. |

A fenti build- és tesztfutások a környezetbeállításból származnak. Ez a fázis a konfiguráció és az eredmények forrásszintű auditja volt.

## Következő feladatok prioritási sorrendben

1. **AUD-001. Nyilvános boltadat-válasz javítása.** Szűkítsd a nyilvános bolt DTO-ját az igazolt fogyasztói mezőkre. Szintetikus tulajdonossal teszteld a tiltott mezők hiányát, a boltazonosító és slug szerinti nyilvános válaszokat, valamint a kezelői listázás meglévő működését. Ez a következő önálló fejlesztési feladat.
2. **AUD-002, AUD-010, AUD-012.** Távolítsd el a címszöveg nyers HTML-renderelését, majd végezd el a célzott jogosultsági és hitelesítési ellenőrzéseket.
3. **AUD-003, AUD-011.** Tedd atomivá a komponenscserét, majd ellenőrizd a rendelési és fizetési állapotátmeneteket párhuzamossági és újrapróbálkozási tesztekkel.
4. **AUD-009, AUD-004.** Hozd rendbe a tesztharness-t, majd ellenőrzött migrációval tedd reprodukálhatóvá a sémaváltást. Ismételd meg a frontend buildet a hálózati beállítás alkalmazása után.
5. **AUD-005–AUD-008, AUD-013.** Állítsd helyre a bekötetlen felületi folyamatokat, egységesítsd az API-konfigurációt, és méréssel célozd a teljesítmény- és UX-javításokat.

## Második fázis

| ID | Aktuális státusz | Ok, változás és ellenőrzés | Kompatibilitás és fennmaradó feladat |
| --- | --- | --- | --- |
| AUD-001 | Javítva és ellenőrizve | A publikus boltválasz külön mezőlistát és tulajdonos nélküli lekérdezést kapott. A jelszó- és visszaállítási mezők alapértelmezetten rejtettek az ORM-ben. A termékleírás bolti beágyazása szintén célzott mezőlistát használ. PostgreSQL-es HTTP-teszt igazolja az azonosító és slug szerinti olvasást, belépést és tulajdonosi listázást. [StoreService](Backend/src/modules/store/store.service.ts), [ProductService](Backend/src/modules/product/product.service.ts), [User](Backend/src/modules/user/entities/user.entity.ts), [E2E](Backend/test/app.e2e-spec.ts) | A publikus szerződés szándékosan elhagyja a tulajdonosi rekordot, Stripe-fiókazonosítót és marketingidőpontot. Ezek a Store útvonalak nem használják a Redis cache-interceptort. |
| AUD-002 | Javítva és ellenőrizve | Az előnézet és a storefront ugyanazt a React-szövegként renderelő címelemet használja. A sortöréseket CSS kezeli. A renderelési teszt ellenőrzi a megjelenő szöveget, sortöréseket és HTML-karakterek kódolását. [Komponens](Frontend/modular-ecommerce/src/components/StorefrontTitle.ts), [teszt](Frontend/modular-ecommerce/test/storefront-title.test.mjs) | A meglévő címstílusok és sortörések megmaradnak. A címmezőben tárolt HTML-jelölés szó szerint jelenik meg. |
| AUD-003 | Javítva és ellenőrizve | A komponenslista ellenőrzése megelőzi az írást. A parent oldal zárolása sorosítja a tömeges cseréket. A törlés és a mentés közös PostgreSQL-tranzakciót használ, a cache érvénytelenítése a commit után történik. Az E2E igazolja a megmaradó eredeti tartalmat és a párhuzamos cserét. [ComponentService](Backend/src/modules/component/component.service.ts), [E2E](Backend/test/app.e2e-spec.ts) | Az üres lista, a blokkok sorrendje, a JSON-konfiguráció és a régi konfigurációs mezők támogatottak. A bolti szintű többoldalas mentés továbbra is több kérésből áll. |
| AUD-004 | Javítva és ellenőrizve | Verziózott inicializáló és additív hitelesítési migráció készült. Az automatikus sémaírás csak explicit helyi fejlesztői beállítással indul. A meglévő, ellenőrzött séma külön paranccsal rögzíthető kezdeti migrációként. [Opciók](Backend/src/database/database-options.ts), [migrációk](Backend/src/database/migrations), [üzemeltetés](Backend/README.md) | Üres helyi adatbázisnál első indulás előtt migráció szükséges. Eltérő örökölt séma egyeztetendő. |
| AUD-005 | Javítva és ellenőrizve | Az AppModule regisztrálja a MarketplaceModule-t. A feed a kiválasztott bolt termékeit adja vissza, az idegen bolthoz kötött kategória nevét kizárja, és az érvényes storefront útvonalra mutat. Az E2E mindkét boltazonosítási módot, XML-kódolást és adatelkülönítést ellenőrzi. [Szolgáltatás](Backend/src/modules/marketplace/marketplace.service.ts), [E2E](Backend/test/app.e2e-spec.ts) | A feed útvonal publikus, a termékkatalógus meglévő koncepciójának megfelelően. Külső piactérbe importálás külön ellenőrzendő. |
| AUD-006 | Javítva, részben ellenőrizve | A kezdőlap a meglévő regisztrációs nézetet nyitja. A jelszó-visszaállítás egységes 202-es választ, Redis próbálkozáskorlátot, 30 perces egyszer használatos, hash-ként tárolt tokent, fiókszintű küldési várakozást és atomi tokencserét használ. A teszt mockolt levélből nyeri ki a tokent, ellenőrzi az egyszeri felhasználást és a régi JWT visszavonását. [Visszaállítás](Backend/src/modules/auth/password-reset.service.ts), [felület](Frontend/modular-ecommerce/src/app/forgot-password/page.tsx), [levélkonfiguráció](Backend/src/modules/mail/mail.module.ts) | A válasz a kérés befogadását jelzi. A tényleges levélkézbesítés SMTP-beállítást igényel és szolgáltatói tesztkörnyezetben ellenőrzendő. |
| AUD-007 | Javítva és ellenőrizve | Minden frontend API-hívás közös, záró perjelet kezelő `NEXT_PUBLIC_API_URL` értéket használ. A produkciós build és a típusellenőrzés lefedi a módosított oldalakat. A böngészős próba külön API-hoszton igazolta a belépést, a bolt megjelenítését és a checkoutot. [API-alapcím](Frontend/modular-ecommerce/src/lib/api-base.ts) | A helyi alapérték a 3000-es port. Eltérő hoszthoz a frontend build környezetében add meg az értéket. |
| AUD-008 | Javítva, részben ellenőrizve | A platformbevétel és a bolt-/felhasználónövekedés aggregálását PostgreSQL végzi. Az E2E 1200 szintetikus felhasználón hasonlítja össze az eredeti és az új számítást. A Node oldalára egy bevételi sor és táblánként legfeljebb 366 naptári csoport jut a teljes táblák helyett. [Analitika](Backend/src/modules/analytics/analytics.service.ts), [E2E](Backend/test/app.e2e-spec.ts) | A hónap–nap szerinti, évek között is összevont jelentés és a kumulatív értékek megmaradtak. A teljes tábla aggregációjához új index nem szükségszerű. A bolti analitika külön terhelésmérést igényel. |
| AUD-009 | Javítva és ellenőrizve | Javítva a kuponimportok, controller/service providerek és a kupon-, készlet-, fizetési, regisztrációs és rendelési tesztadatok. Az E2E újrahasználja a Jest transzformációkat és élő helyi adatbázison fut. A Google Fonts elérés helyreállt. A Turbopack projektgyökere explicit. A friss fejlesztői cache-ből a termékrészlet útvonala válaszol. A build által feltárt adminoldali `useSearchParams` határ javítva. [Jest](Backend/package.json), [E2E](Backend/test/jest-e2e.config.cjs), [admin layout](Frontend/modular-ecommerce/src/app/admin/layout.tsx) | A régi sablon helyén valós HTTP-szerződés ellenőrzése fut. A reprodukálható build továbbra is igényli a két Google Fonts hoszt elérését. |
| AUD-010 | Javítva, részben ellenőrizve | A bolti kezelői lista korábban külön ágban kezelte a megadott tulajdonosszűrőt. Most minden nem-admin lekérdezésben érvényesül a saját tulajdonosi vagy tagsági feltétel, ehhez adódnak a felhasználói szűrők. A kategória közvetlen létrehozásához immár a célbolt termékkezelési joga szükséges. A kétboltos PostgreSQL HTTP-tesztek mindkét hibát ellenőrzik. Emellett a meglévő termék-, kupon-, oldal-, plugin-, rendelési és hitelesítési jogosultságtesztek futottak. [StoreService](Backend/src/modules/store/store.service.ts), [E2E](Backend/test/app.e2e-spec.ts) | A konkrét hiba javítva. A forrásból levezetett végpontmátrix minden route-jának független negatív integrációs ellenőrzése külön feladat. |
| AUD-011 | Javítva, részben ellenőrizve | A PostgreSQL-es konkurenciateszt első futása párhuzamos rendszerbeállítás-inicializálásnál egyediségi hibát talált. Az idempotens beszúrás megtartja a meglévő értékeket. Újrafuttatva egy rendelés kapta meg az utolsó egységet, az ismétlés az eredeti rendelést adta vissza. A meglévő rendelési, kupon-, fizetési, készlet-, webhook- és számlázási regressziók a teljes tesztcsomagban futnak. [Rendszerbeállítások](Backend/src/modules/system-settings/system-settings.service.ts), [E2E](Backend/test/app.e2e-spec.ts) | Külső szolgáltatói időtúllépés és siker utáni helyi hiba mockokkal lefedett eseteit szolgáltatói sandboxban is érdemes igazolni. |
| AUD-012 | Javítva, részben ellenőrizve | A futó Passport-stratégia az aktuális fiók szerepköréhez és jelszóverziójához köti a JWT-t. A belépés megosztott Redis limitet kapott. Egyetlen konfigurált CORS-eredet és külön kérésméret-korlátok vannak. A Stripe webhook aláírása futásidőben konfigurált titkot használ. A helyi HTTP-próba igazolta a megengedett és az idegen CORS-eredetet, valamint a túlméretes hitelesítési kérés 413-as válaszát. [JWT](Backend/src/modules/auth/strategies/account-jwt.strategy.ts), [limit](Backend/src/modules/auth/guards/auth-rate-limit.guard.ts), [bootstrap](Backend/src/main.ts), [webhook](Backend/src/modules/auth/guards/payment-webhook.guard.ts) | A Bearer-token böngészőoldali tárolása megmaradt. A webhookhoz titok szükséges, a forrásban korábban szereplő Stripe-kulcsot a szolgáltatónál rotálni kell. Fordított proxy mögött a megbízható hopok száma telepítésfüggő. |
| AUD-013 | Javítva, részben ellenőrizve | A builder kizárja az egyidejű mentést, jelzi a részleges mentést, megtartja a mentés alatt szerkesztett változásokat, és egér mellett billentyűzettel vagy érintéssel is felvehetők blokkok. Egymásba ágyazott konténerhez a célblokkot ellenőrzi. A boltkezelő mobilon nyitható menüt ad. A checkout meglévő újrapróbálkozási kulcsát szerveroldali E2E igazolja. A 390 px széles Chromium-próbán a blokk billentyűzettel felvehető, menthető és a storefrontban megjelenik. A vendég utánvétes rendelés sikeres volt. [Builder](Frontend/modular-ecommerce/src/app/stores/%5BstoreId%5D/builder/page.tsx), [boltkezelő](Frontend/modular-ecommerce/src/app/stores/layout.tsx), [checkout](Frontend/modular-ecommerce/src/app/shop/%5BstoreId%5D/checkout/page.tsx) | A teljes többoldalas mentés atomikussága, mobilos húzás és teljes akadálymentességi ellenőrzés külön feladat. |
| AUD-014 | Javítva és ellenőrizve | Új megállapítás. A bejelentkezés utáni visszairányítás közvetlenül a query paramétert használta. Most csak érvényes, azonos eredetű belső útvonalra navigál. [Útvonal-ellenőrzés](Frontend/modular-ecommerce/src/lib/local-return-path.ts), [teszt](Frontend/modular-ecommerce/test/local-return-path.test.mjs) | Az érvényes belső cél útvonala, query paraméterei és fragmentuma megmaradnak. |

### Tenant-ellenőrzések a szolgáltatásokban

| Műveleti terület | Adathozzáférés és bizonyíték |
| --- | --- |
| Bolt, boltlista | A publikus azonosító/slug olvasás a publikus DTO-t adja. A kezelői lista tulajdonos vagy tag feltételt ad a szűrőkhöz. A patch bolti kezelési jogot, a törlés tulajdonost vagy adminisztrátort kér. Kétboltos E2E igazolja a listázást. |
| Oldal, komponens | A megjelenítés publikus. Az írás a betöltött oldal bolttulajdonosának és az adminnak érhető el. Áthelyezéskor a céloldal vagy célbolt is ellenőrzött. Az oldal- és komponens tenant-tesztek valamint a rollback E2E lefedik a fő műveleteket. |
| Termék, kategória | A publikus katalógus olvasható. A termékmódosítás a guard által hitelesített boltazonosítót a betöltött termékhez köti. A kategórialétrehozás a célbolt termékkezelési engedélyét ellenőrzi. A meglévő kategória módosítása és törlése a betöltött kategória boltja vagy platformadmin-szerep alapján engedélyezett. A termék tenant suite ellenőrzi a határt. |
| Rendelés, számlázás | A vásárlói olvasás a rendelés vásárlójához, a kezelői művelet a rendelés tényleges boltjához és rendeléskezelési joghoz kötött. A vendégfizetés rendeléshez és bolthoz kötött jogosultságot használ. Az elkülönített checkout, számlázás és kézbesítés tesztek futnak. |
| Kupon, csapat, plugin, analitika | A kezelői szolgáltatások a kért bolt tagságát és műveleti engedélyét vizsgálják. A kupon és telepített plugin szolgáltatás a tárolt rekordot is a célbolthoz köti. A csapatdelegálás a delegáló saját jogait korlátozza. A platformmutatók adminisztrátori útvonalon vannak. |
| Felhasználó, értékelés, értesítés | A felhasználói profil a tulajdonosához vagy admin szerephez kötött. A termékértékelés publikus olvasását szerzői, vevői vagy moderációs ellenőrzések egészítik ki az írási műveleteknél. Az értesítési elhatárolás teljes kétboltos HTTP-felmérése hátravan. |
| Webhook, feed | A webhook külön szolgáltatói vagy bolthoz kötött hitelesítést alkalmaz. A publikus marketplace feed lekérdezése célboltra szűkül, a kimenet csak feedmezőket tartalmaz. A Stripe és a logisztikai webhook meglévő tesztjei, valamint a feed kétboltos E2E-je futnak. |
### Végpont–szerepkör–jogosultság mátrix

A mátrix 127 végpont controllerben deklarált belépési feltételeit mutatja, beleértve a harmadik fázisban hozzáadott builder mentést. JWT esetén a szerepkör megnevezése az előfeltétel. A tényleges erőforrás-hozzáféréshez a fenti szolgáltatásszintű tenantfeltételek is szükségesek. A tulajdonos, a bolti munkatárs és a vásárló közötti különbséget a konkrét rekord kapcsolatai és a bolti engedélyek adják. A táblázat forrásleltár, a futtatott ellenőrzések az előző táblákban szerepelnek.

| Végpont | Controller belépési feltétel | További guard és bolti jog | Forrás |
| --- | --- | --- | --- |
| `GET /analytics/store/:storeId` | Minden JWT-szerepkör | `StorePermissionGuard`, `canManageAnalytics` | [AnalyticsController](Backend/src/modules/analytics/analytics.controller.ts#L17) |
| `GET /analytics/platform` | admin | — | [AnalyticsController](Backend/src/modules/analytics/analytics.controller.ts#L28) |
| `GET /audit-logs/store/:storeId` | Minden JWT-szerepkör | `StorePermissionGuard`, `canViewAuditLogs` | [AuditLogController](Backend/src/modules/audit-log/audit-log.controller.ts#L28) |
| `GET /audit-logs/admin` | admin | — | [AuditLogController](Backend/src/modules/audit-log/audit-log.controller.ts#L49) |
| `POST /auth/login` | Nyilvános belépési pont | `AuthRateLimitGuard` | [AuthController](Backend/src/modules/auth/auth.controller.ts#L33) |
| `GET /auth/login-logs` | admin | — | [AuthController](Backend/src/modules/auth/auth.controller.ts#L71) |
| `POST /auth/password-reset/request` | Nyilvános belépési pont | `AuthRateLimitGuard` | [PasswordResetController](Backend/src/modules/auth/password-reset.controller.ts#L10) |
| `POST /auth/password-reset/confirm` | Nyilvános belépési pont | `AuthRateLimitGuard` | [PasswordResetController](Backend/src/modules/auth/password-reset.controller.ts#L17) |
| `GET /order/:id/invoice-status` | Minden JWT-szerepkör | — | [InvoiceRecoveryController](Backend/src/modules/billing/invoice-recovery.controller.ts#L13) |
| `POST /order/:id/retry-invoice` | Minden JWT-szerepkör | — | [InvoiceRecoveryController](Backend/src/modules/billing/invoice-recovery.controller.ts#L19) |
| `POST /order/:id/reconcile-invoice` | Minden JWT-szerepkör | — | [InvoiceRecoveryController](Backend/src/modules/billing/invoice-recovery.controller.ts#L26) |
| `GET /order/:id/invoice-billing-details` | Minden JWT-szerepkör | — | [InvoiceRecoveryController](Backend/src/modules/billing/invoice-recovery.controller.ts#L33) |
| `PATCH /order/:id/invoice-billing-details` | Minden JWT-szerepkör | — | [InvoiceRecoveryController](Backend/src/modules/billing/invoice-recovery.controller.ts#L39) |
| `POST /order/:id/confirm-delivery` | Minden JWT-szerepkör | — | [ManualDeliveryController](Backend/src/modules/billing/manual-delivery.controller.ts#L12) |
| `GET /categories/store/:storeId` | Nyilvános belépési pont | — | [CategoryController](Backend/src/modules/category/category.controller.ts#L18) |
| `GET /categories/:id` | Nyilvános belépési pont | — | [CategoryController](Backend/src/modules/category/category.controller.ts#L23) |
| `GET /categories` | admin, store_owner | — | [CategoryController](Backend/src/modules/category/category.controller.ts#L28) |
| `POST /categories` | store_owner, admin | `StorePermissionGuard`, `canManageProducts` | [CategoryController](Backend/src/modules/category/category.controller.ts#L40) |
| `PATCH /categories/:id` | store_owner, admin | — | [CategoryController](Backend/src/modules/category/category.controller.ts#L49) |
| `DELETE /categories/:id` | store_owner, admin | — | [CategoryController](Backend/src/modules/category/category.controller.ts#L61) |
| `GET /component/page/:pageId` | Nyilvános belépési pont | — | [ComponentController](Backend/src/modules/component/component.controller.ts#L18) |
| `GET /component/:id` | Nyilvános belépési pont | — | [ComponentController](Backend/src/modules/component/component.controller.ts#L26) |
| `PUT /component/page/:pageId/sync` | store_owner, admin | — | [ComponentController](Backend/src/modules/component/component.controller.ts#L32) |
| `PUT /component/store/:storeId/builder` | store_owner, admin | Tényleges tulajdonos vagy admin, minden oldal a célbolthoz tartozik | [ComponentController](Backend/src/modules/component/component.controller.ts#L45) |
| `POST /component` | store_owner, admin | — | [ComponentController](Backend/src/modules/component/component.controller.ts#L45) |
| `PATCH /component/:id` | store_owner, admin | — | [ComponentController](Backend/src/modules/component/component.controller.ts#L54) |
| `DELETE /component/:id` | store_owner, admin | — | [ComponentController](Backend/src/modules/component/component.controller.ts#L67) |
| `GET /component` | admin | — | [ComponentController](Backend/src/modules/component/component.controller.ts#L76) |
| `POST /coupon/validate` | Nyilvános belépési pont | `MaintenanceGuard` | [CouponController](Backend/src/modules/coupon/coupon.controller.ts#L31) |
| `GET /coupon/store/:storeId` | Minden JWT-szerepkör | — | [CouponController](Backend/src/modules/coupon/coupon.controller.ts#L53) |
| `POST /coupon/store/:storeId` | Minden JWT-szerepkör | — | [CouponController](Backend/src/modules/coupon/coupon.controller.ts#L61) |
| `PATCH /coupon/:couponId` | Minden JWT-szerepkör | — | [CouponController](Backend/src/modules/coupon/coupon.controller.ts#L73) |
| `DELETE /coupon/:couponId` | Minden JWT-szerepkör | — | [CouponController](Backend/src/modules/coupon/coupon.controller.ts#L86) |
| `GET /coupon/admin/all` | admin | — | [CouponController](Backend/src/modules/coupon/coupon.controller.ts#L98) |
| `POST /installed-plugins` | Minden JWT-szerepkör | — | [InstalledPluginController](Backend/src/modules/installed-plugin/installed-plugin.controller.ts#L20) |
| `GET /installed-plugins` | admin | — | [InstalledPluginController](Backend/src/modules/installed-plugin/installed-plugin.controller.ts#L26) |
| `GET /installed-plugins/store/:storeId` | Minden JWT-szerepkör | — | [InstalledPluginController](Backend/src/modules/installed-plugin/installed-plugin.controller.ts#L33) |
| `GET /installed-plugins/:id` | Minden JWT-szerepkör | — | [InstalledPluginController](Backend/src/modules/installed-plugin/installed-plugin.controller.ts#L41) |
| `PATCH /installed-plugins/:id` | Minden JWT-szerepkör | — | [InstalledPluginController](Backend/src/modules/installed-plugin/installed-plugin.controller.ts#L47) |
| `DELETE /installed-plugins/:id` | Minden JWT-szerepkör | — | [InstalledPluginController](Backend/src/modules/installed-plugin/installed-plugin.controller.ts#L54) |
| `GET /marketplace/channels` | Nyilvános belépési pont | — | [MarketplaceController](Backend/src/modules/marketplace/marketplace.controller.ts#L9) |
| `GET /marketplace/feeds/:storeIdentifier/:channelKey` | Nyilvános belépési pont | — | [MarketplaceController](Backend/src/modules/marketplace/marketplace.controller.ts#L14) |
| `GET /notifications/my-notifications` | Minden JWT-szerepkör | — | [NotificationController](Backend/src/modules/notification/notification.controller.ts#L34) |
| `PATCH /notifications/read-all` | Minden JWT-szerepkör | — | [NotificationController](Backend/src/modules/notification/notification.controller.ts#L39) |
| `DELETE /notifications/delete-all` | Minden JWT-szerepkör | — | [NotificationController](Backend/src/modules/notification/notification.controller.ts#L44) |
| `GET /notifications/store/:storeId` | Minden JWT-szerepkör | — | [NotificationController](Backend/src/modules/notification/notification.controller.ts#L53) |
| `PATCH /notifications/store/:storeId/read-all` | Minden JWT-szerepkör | — | [NotificationController](Backend/src/modules/notification/notification.controller.ts#L58) |
| `DELETE /notifications/store/:storeId/delete-all` | Minden JWT-szerepkör | — | [NotificationController](Backend/src/modules/notification/notification.controller.ts#L63) |
| `DELETE /notifications/:id` | Minden JWT-szerepkör | — | [NotificationController](Backend/src/modules/notification/notification.controller.ts#L72) |
| `POST /notifications/send` | admin | — | [NotificationController](Backend/src/modules/notification/notification.controller.ts#L78) |
| `POST /notifications/send-user` | admin | — | [NotificationController](Backend/src/modules/notification/notification.controller.ts#L85) |
| `POST /notifications/broadcast` | admin | — | [NotificationController](Backend/src/modules/notification/notification.controller.ts#L94) |
| `POST /notifications/send-users` | admin | — | [NotificationController](Backend/src/modules/notification/notification.controller.ts#L103) |
| `GET /notifications/store/:storeId/marketing-status` | Minden JWT-szerepkör | `StorePermissionGuard`, `canManageCustomers` | [NotificationController](Backend/src/modules/notification/notification.controller.ts#L116) |
| `POST /notifications/store/:storeId/marketing` | Minden JWT-szerepkör | `StorePermissionGuard`, `canManageCustomers` | [NotificationController](Backend/src/modules/notification/notification.controller.ts#L123) |
| `POST /order/create-payment-intent` | Vendég vagy JWT | `MaintenanceGuard` | [OrderController](Backend/src/modules/order/order.controller.ts#L22) |
| `POST /order` | Vendég vagy JWT | `MaintenanceGuard` | [OrderController](Backend/src/modules/order/order.controller.ts#L42) |
| `GET /order/my-orders` | Minden JWT-szerepkör | — | [OrderController](Backend/src/modules/order/order.controller.ts#L60) |
| `GET /order/:id` | Minden JWT-szerepkör | — | [OrderController](Backend/src/modules/order/order.controller.ts#L69) |
| `GET /order/store/:storeId` | Minden JWT-szerepkör | `StorePermissionGuard`, `canManageOrders` | [OrderController](Backend/src/modules/order/order.controller.ts#L82) |
| `PATCH /order/:id` | Minden JWT-szerepkör | `StorePermissionGuard`, `canManageOrders` | [OrderController](Backend/src/modules/order/order.controller.ts#L90) |
| `POST /order/:id/reconcile-payment` | Minden JWT-szerepkör | `StorePermissionGuard`, `canManageOrders` | [OrderController](Backend/src/modules/order/order.controller.ts#L103) |
| `DELETE /order/:id` | Minden JWT-szerepkör | `StorePermissionGuard`, `canManageOrders` | [OrderController](Backend/src/modules/order/order.controller.ts#L112) |
| `GET /order` | admin | — | [OrderController](Backend/src/modules/order/order.controller.ts#L126) |
| `GET /page/store/:storeId` | Nyilvános belépési pont | — | [PageController](Backend/src/modules/page/page.controller.ts#L19) |
| `GET /page/:id` | Nyilvános belépési pont | — | [PageController](Backend/src/modules/page/page.controller.ts#L26) |
| `POST /page` | store_owner, admin | — | [PageController](Backend/src/modules/page/page.controller.ts#L33) |
| `PATCH /page/:id` | store_owner, admin | — | [PageController](Backend/src/modules/page/page.controller.ts#L41) |
| `DELETE /page/:id` | store_owner, admin | — | [PageController](Backend/src/modules/page/page.controller.ts#L53) |
| `GET /page` | admin, store_owner | — | [PageController](Backend/src/modules/page/page.controller.ts#L63) |
| `GET /stripe/connect` | Minden JWT-szerepkör | — | [StripeController](Backend/src/modules/payment/stripe.controller.ts#L94) |
| `GET /stripe/callback` | Nyilvános belépési pont | — | [StripeController](Backend/src/modules/payment/stripe.controller.ts#L153) |
| `POST /plugins` | admin | — | [PluginController](Backend/src/modules/plugin/plugin.controller.ts#L15) |
| `GET /plugins` | Minden JWT-szerepkör | — | [PluginController](Backend/src/modules/plugin/plugin.controller.ts#L21) |
| `GET /plugins/all` | admin | — | [PluginController](Backend/src/modules/plugin/plugin.controller.ts#L27) |
| `GET /plugins/:id` | Minden JWT-szerepkör | — | [PluginController](Backend/src/modules/plugin/plugin.controller.ts#L38) |
| `PATCH /plugins/:id` | admin | — | [PluginController](Backend/src/modules/plugin/plugin.controller.ts#L44) |
| `DELETE /plugins/:id` | admin | — | [PluginController](Backend/src/modules/plugin/plugin.controller.ts#L50) |
| `PATCH /plugins/:id/toggle-active` | admin | — | [PluginController](Backend/src/modules/plugin/plugin.controller.ts#L56) |
| `PATCH /plugins/:id/toggle-archive` | admin | — | [PluginController](Backend/src/modules/plugin/plugin.controller.ts#L62) |
| `GET /product/store/:storeId` | Minden JWT-szerepkör | `StorePermissionGuard` | [ProductController](Backend/src/modules/product/product.controller.ts#L21) |
| `GET /product/manage/store/:storeId` | Minden JWT-szerepkör | `StorePermissionGuard`, `canManageProducts` | [ProductController](Backend/src/modules/product/product.controller.ts#L29) |
| `POST /product/store/:storeId` | Minden JWT-szerepkör | `StorePermissionGuard`, `canManageProducts` | [ProductController](Backend/src/modules/product/product.controller.ts#L36) |
| `GET /product` | admin, store_owner | `StorePermissionGuard` | [ProductController](Backend/src/modules/product/product.controller.ts#L46) |
| `GET /product/:id` | Minden JWT-szerepkör | `StorePermissionGuard` | [ProductController](Backend/src/modules/product/product.controller.ts#L55) |
| `PATCH /product/:id` | Minden JWT-szerepkör | `StorePermissionGuard`, `canManageProducts` | [ProductController](Backend/src/modules/product/product.controller.ts#L60) |
| `DELETE /product/:id` | Minden JWT-szerepkör | `StorePermissionGuard`, `canManageProducts` | [ProductController](Backend/src/modules/product/product.controller.ts#L70) |
| `GET /reviews/product/:productId` | Nyilvános belépési pont | — | [ReviewController](Backend/src/modules/review/review.controller.ts#L36) |
| `POST /reviews/product/:productId` | Minden JWT-szerepkör | — | [ReviewController](Backend/src/modules/review/review.controller.ts#L45) |
| `PATCH /reviews/:reviewId` | Minden JWT-szerepkör | — | [ReviewController](Backend/src/modules/review/review.controller.ts#L57) |
| `DELETE /reviews/:reviewId` | Minden JWT-szerepkör | — | [ReviewController](Backend/src/modules/review/review.controller.ts#L69) |
| `GET /reviews/store/:storeId` | Minden JWT-szerepkör | `StorePermissionGuard`, `canManageReviews` | [ReviewController](Backend/src/modules/review/review.controller.ts#L77) |
| `POST /reviews/:reviewId/reply` | Minden JWT-szerepkör | — | [ReviewController](Backend/src/modules/review/review.controller.ts#L91) |
| `POST /reviews/:reviewId/flag` | Minden JWT-szerepkör | — | [ReviewController](Backend/src/modules/review/review.controller.ts#L104) |
| `GET /reviews/admin/all` | admin | — | [ReviewController](Backend/src/modules/review/review.controller.ts#L116) |
| `POST /reviews/:reviewId/resolve-flag` | admin | — | [ReviewController](Backend/src/modules/review/review.controller.ts#L131) |
| `GET /store-team/store/:storeId/access/:section` | Minden JWT-szerepkör | `StorePermissionGuard` | [StoreTeamController](Backend/src/modules/store-team/store-team.controller.ts#L18) |
| `GET /store-team/store/:storeId/roles` | Minden JWT-szerepkör | `StorePermissionGuard`, `canManageTeam` | [StoreTeamController](Backend/src/modules/store-team/store-team.controller.ts#L30) |
| `POST /store-team/store/:storeId/roles` | Minden JWT-szerepkör | `StorePermissionGuard`, `canManageTeam` | [StoreTeamController](Backend/src/modules/store-team/store-team.controller.ts#L36) |
| `DELETE /store-team/store/:storeId/roles/:roleId` | Minden JWT-szerepkör | `StorePermissionGuard`, `canManageTeam` | [StoreTeamController](Backend/src/modules/store-team/store-team.controller.ts#L46) |
| `GET /store-team/store/:storeId/members` | Minden JWT-szerepkör | `StorePermissionGuard`, `canManageTeam` | [StoreTeamController](Backend/src/modules/store-team/store-team.controller.ts#L57) |
| `POST /store-team/store/:storeId/members` | Minden JWT-szerepkör | `StorePermissionGuard`, `canManageTeam` | [StoreTeamController](Backend/src/modules/store-team/store-team.controller.ts#L63) |
| `DELETE /store-team/store/:storeId/members/:memberId` | Minden JWT-szerepkör | `StorePermissionGuard`, `canManageTeam` | [StoreTeamController](Backend/src/modules/store-team/store-team.controller.ts#L73) |
| `GET /store/my-stores` | store_owner, admin | — | [StoreController](Backend/src/modules/store/store.controller.ts#L19) |
| `GET /store/:id` | Nyilvános belépési pont | — | [StoreController](Backend/src/modules/store/store.controller.ts#L26) |
| `GET /store/by-slug/:slug` | Nyilvános belépési pont | — | [StoreController](Backend/src/modules/store/store.controller.ts#L32) |
| `POST /store` | store_owner, admin | — | [StoreController](Backend/src/modules/store/store.controller.ts#L37) |
| `GET /store` | admin, store_owner | — | [StoreController](Backend/src/modules/store/store.controller.ts#L44) |
| `PATCH /store/:storeId` | Minden JWT-szerepkör | `StorePermissionGuard`, `canManageStore` | [StoreController](Backend/src/modules/store/store.controller.ts#L58) |
| `DELETE /store/:id` | store_owner, admin | — | [StoreController](Backend/src/modules/store/store.controller.ts#L69) |
| `GET /system-settings` | Nyilvános belépési pont | — | [SystemSettingsController](Backend/src/modules/system-settings/system-settings.controller.ts#L12) |
| `PATCH /system-settings` | admin | — | [SystemSettingsController](Backend/src/modules/system-settings/system-settings.controller.ts#L19) |
| `POST /system-settings/cache/clear` | Nyilvános belépési pont | — | [SystemSettingsController](Backend/src/modules/system-settings/system-settings.controller.ts#L36) |
| `POST /user` | Nyilvános belépési pont | — | [UserController](Backend/src/modules/user/user.controller.ts#L16) |
| `GET /user/purchased-stores` | Minden JWT-szerepkör | — | [UserController](Backend/src/modules/user/user.controller.ts#L23) |
| `PATCH /user/change-password` | Minden JWT-szerepkör | — | [UserController](Backend/src/modules/user/user.controller.ts#L32) |
| `GET /user` | admin, store_owner | — | [UserController](Backend/src/modules/user/user.controller.ts#L40) |
| `GET /user/:id` | Minden JWT-szerepkör | — | [UserController](Backend/src/modules/user/user.controller.ts#L53) |
| `PATCH /user/:id/admin-update` | admin | — | [UserController](Backend/src/modules/user/user.controller.ts#L64) |
| `DELETE /user/:id/admin-delete` | admin | — | [UserController](Backend/src/modules/user/user.controller.ts#L72) |
| `PATCH /user/preferences` | Minden JWT-szerepkör | — | [UserController](Backend/src/modules/user/user.controller.ts#L84) |
| `PATCH /user/:id` | Minden JWT-szerepkör | — | [UserController](Backend/src/modules/user/user.controller.ts#L92) |
| `DELETE /user/:id` | Minden JWT-szerepkör | — | [UserController](Backend/src/modules/user/user.controller.ts#L99) |
| `POST /webhook-events/payment/:provider` | Szolgáltatói hitelesítés | `PaymentWebhookGuard` | [WebhookEventController](Backend/src/modules/webhook-event/webhook-event.controller.ts#L20) |
| `POST /webhook-events/logistics` | Szolgáltatói hitelesítés | `LogisticsWebhookGuard` | [WebhookEventController](Backend/src/modules/webhook-event/webhook-event.controller.ts#L31) |
| `GET /webhook-events` | admin, store_owner | — | [WebhookEventController](Backend/src/modules/webhook-event/webhook-event.controller.ts#L39) |
| `GET /webhook-events/:id` | Minden JWT-szerepkör | — | [WebhookEventController](Backend/src/modules/webhook-event/webhook-event.controller.ts#L51) |

### Ellenőrzési eredmények

| Ellenőrzés | Első fázis | Második fázis |
| --- | --- | --- |
| Backend build | Sikeres | Sikeres |
| Backend Jest | 1534 sikeres, 37 sikertelen teszt, 38 sikeres és 26 sikertelen csomag | 1706 sikeres, 0 sikertelen teszt, 65 sikeres tesztcsomag |
| Backend HTTP E2E | Nulla lefutott teszt, konfigurációs hiba | 10 sikeres teszt, 1 csomag, elkülönített PostgreSQL és helyi Redis |
| Frontend production build | Google Fonts hálózati hiba | Sikeres, a Geist és Geist Mono megmaradt |
| Frontend típusellenőrzés | Sikeres | Sikeres |
| Frontend regressziók | — | 2 sikeres Node-teszt, címszöveg és belső visszairányítás |
| Chromium | Helyi HTTP-smoke | 390 px szélességen regisztrációs nézet, bejelentkezés, billentyűzetes blokkfelvétel, mentett storefront és vendég utánvétes checkout |
| Adatbázis | TypeORM-szinkron | Mindkét migráció lefutott friss PostgreSQL-adatbázison. A korábbi sémán a baseline rögzítése és a frissítés után a szintetikus felhasználói rekord ellenőrzése sikerült. |

A teszteket szintetikus adatokkal, helyi adatbázison futtattam. A külső levélküldést az E2E mockolja. A böngészős rendelés az utánvétes ágat ellenőrizte.

### Fennmaradó feladatok

1. Stripe webhook- és SMTP-konfiguráció ellenőrzése szolgáltatói tesztkörnyezetben. A régi forrásbeli Stripe-kulcs rotációja.
2. A tenantmátrixban felsorolt érzékeny végpontok teljes kétboltos negatív HTTP-ellenőrzése, különösen értesítés, auditnapló és delegált bolti szerepkörök.
3. PostgreSQL tranzakciós tesztek kiterjesztése párhuzamos kuponhasználatra, fizetést követő helyi hibákra, webhook-ismétlésre és számlázási helyreállításra.
4. Több oldalt együtt érintő builder-mentési szerződés és akadálymentességi vizsgálat. Bolti analitika terhelésmérése.

## Harmadik fázis – ellenőrzés és lezárás

| ID | Státusz | Igazolt eredmény és fennmaradó feladat |
| --- | --- | --- |
| AUD-006 | Lezárva a helyi tesztkörnyezetben | A Chromium kérése után a tényleges SMTP-üzenet megérkezett a Mailpitbe. Az ugyanabban a böngészőfülben megnyitott link kezeli a változó URL-fragmentumot. Az új jelszóval sikeres a belépés, a régi jelszó és a már felhasznált token elutasított. PostgreSQL E2E ellenőrzi a hibás, lejárt és párhuzamosan használt tokeneket. A létező és hiányzó fiók kérése azonos 202-es választ ad. A helyi Redis próbában 12 kérés befogadása után a 13. 429-et és `Retry-After` fejlécet kapott. A külső SMTP-kézbesítés üzemeltetési ellenőrzés. [Felület](Frontend/modular-ecommerce/src/app/forgot-password/page.tsx), [E2E](Backend/test/app.e2e-spec.ts) |
| AUD-008 | Lezárva | A tenant szerinti rendelésszámlálás, bevétel, napi összesítés és kategóriamennyiség SQL-ben történik. Az E2E egyező mutatókat és idegen bolti adatok kizárását igazolja. A kategóriaadat név szerint rendezett. A korábbi adatbázis-visszaadási sorrend nem volt meghatározva. A törölt vagy örökölt idegen termék-/kategóriahivatkozás az általános kategóriába kerül. [Szolgáltatás](Backend/src/modules/analytics/analytics.service.ts), [indexmigráció](Backend/src/database/migrations/1764100000002-store-analytics-indexes.ts) |
| AUD-010 | Részben ellenőrizve | A PostgreSQL HTTP-próbák lefedik az azonosító és slug szerinti boltot, a kezelői boltlistát, kategórialétrehozást, bolt szerinti rendelésolvasást, termékkezelő listát, telepítettplugin-listát, bolti szerepkör- és taglistát, valamint a boltanalitikát. Külön ellenőriztem idegen rendelés és számlázási adatok olvasását, kétboltos termékmódosítást, szerepkör létrehozását és a builder idegen oldalt célzó kérését. A teljes 127 végpontos HTTP-keresztszorzat, különösen a delegált tagság, az auditnapló és az értesítés, további teszteket igényel. [E2E](Backend/test/app.e2e-spec.ts) |
| AUD-011 | Részben ellenőrizve | PostgreSQL-en az utolsó készletegységért versenyző rendelések és az egyszer használatos kupon versenyhelyzete külön tesztben szerepel. Helyi, aláírt Stripe eseményekkel ellenőrzött a sikertelen kísérlet utáni foglalás, a duplikált siker, a késői sikertelen és megszakítási esemény, valamint az egyszeri számlázási meghívás. A meglévő mockolt tesztek ellenőrzik a szolgáltatói bizonytalanságot, a fizetés utáni helyi íráshibát és az ismételt számlakiállítás tiltását. Stripe és Billingo szolgáltatói tesztkörnyezetben nem történt hívás. [E2E](Backend/test/app.e2e-spec.ts), [fizetési egyeztetés](Backend/src/modules/order/payment-reconciliation.spec.ts), [számlázási helyreállítás](Backend/src/modules/billing/invoice-recovery.spec.ts) |
| AUD-012 | Részben ellenőrizve | A szerepkör tényleges változásakor a tokenverzió atomikusan növekszik. A régi JWT a korábbi szerepkör visszaállításakor is érvénytelen marad. Az E2E igazolja a fióktörlés és jelszócsere hatását. A projekt külön fiókletiltási állapotot nem modellez. A futó API-n ellenőriztem a CORS-fejléceket, a 413-as méretkorlátot és a Redis limitet. A teljes webhook útvonal elfogadta az érvényes szintetikus Stripe aláírást. Az automatizált forráskeresés a megadott hitelesítési mintákra nem talált egyezést az alkalmazásforrásban. A Stripe-kulcs rotációja és a szolgáltatói ellenőrzés manuális. [Üzemeltetés](Backend/README.md), [E2E](Backend/test/app.e2e-spec.ts) |
| AUD-013 | Részben ellenőrizve | Egyetlen, tenantkötött tranzakció menti a bolti megjelenést, a betöltött oldalakat és azok komponenseit. Az E2E a második oldal hibájánál teljes rollbacket, párhuzamos mentésnél konzisztens állapotot igazol. A builder hálózati hiba esetén megtartja a szerkesztéseket, és újrapróbálható. A checkout mezők névvel és kitöltési célokkal rendelkeznek, a hiba helyben jelenik meg. A Chromium-próba 1280 és 390 px szélességen ellenőrizte a szerkesztő elérhetőségét. Igazolta a billentyűzetes blokkfelvételt, a beállításpanel fókuszát és a hálózati megszakítás utáni mentést. A vendég checkout hálózati megszakítás után ugyanazzal az idempotenciakulccsal folytatódott. A dupla kattintás egyetlen rendelési kérést küldött. A teljes hozzáférhetőségi audit és a billentyűzetes blokkmozgatás vizsgálata hátravan. [Builder API](Backend/src/modules/component/component.service.ts), [checkout](Frontend/modular-ecommerce/src/app/shop/%5BstoreId%5D/checkout/page.tsx), [E2E](Backend/test/app.e2e-spec.ts) |

### Bolti analitika mérése

Az elkülönített PostgreSQL 15 E2E mérésben 5000 rendeléssel és 15 000 rendelési tétellel a korábbi TypeORM entitásbetöltés **736,9 ms**, az új szolgáltatáshívás **41,8 ms** volt. A korábbi érték csak a rekordok és kapcsolataik Node-ba betöltését méri. Az új érték a jogosultsági ellenőrzést és a teljes aggregációt is tartalmazza. A mérés egy helyi mintavétel, általános késleltetési célokat nem állapít meg.

Egy külön, visszagörgetett tervvizsgálat 100 bolt, 10 000 rendelés és 30 000 tétel mellett a bolti rendeléskiválasztásban az `IDX_orders_store_id` indexet használta. A tételkapcsolathoz PostgreSQL hash join és szekvenciális beolvasás mellett döntött. A három új index jelenlétét az E2E is ellenőrzi.

### Regresszió és átállás

- Backend build, frontend production build és TypeScript-típusellenőrzés sikeres.
- Backend Jest **65 csomag, 1706 sikeres teszt**. PostgreSQL E2E **17 sikeres teszt**, az előző fázisban 10. Frontend Node **2 sikeres teszt**.
- A szintetikus telepítések ellenőrizték a friss, a második fázisból frissített és a kiinduló, migrációs napló nélküli PostgreSQL-sémát. A meglévő szintetikus felhasználói rekord megmaradt.
- A harmadik migráció három indexet ad hozzá. A frontend és backend együtt telepítendő, mert a builder új tranzakciós végpontot használ. A teljes mentési csomag JSON-korlátja 50 MB.
- A következő fázisban a szolgáltatói tesztkörnyezetek, a delegált tenantmátrix és a teljes billentyűzetes, illetve akadálymentességi ellenőrzés a nyitott feladat. A Stripe-kulcs rotációját a fiók kezelője tudja végrehajtani. [Üzemeltetési útmutató](Backend/README.md)
