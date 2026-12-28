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

A mátrix 127 végpont controllerben deklarált belépési feltételeit mutatja, beleértve a harmadik fázisban hozzáadott builder mentést. JWT esetén a szerepkör megnevezése az előfeltétel. A tényleges erőforrás-hozzáféréshez a fenti szolgáltatásszintű tenantfeltételek is szükségesek. A tulajdonos, a bolti munkatárs és a vásárló közötti különbséget a konkrét rekord kapcsolatai és a bolti engedélyek adják. A PostgreSQL HTTP jelzés az alkalmazás szintetikus tesztadatokkal futtatott konkrét kérését jelenti. A forrásjelzés a controller és guard deklarációját rögzíti. A HTTP jelzés az adott tesztágakat igazolja, a szerepkörök teljes kombinációit külön kell ellenőrizni.

| Végpont | Controller belépési feltétel | További guard és bolti jog | Forrás | Bizonyíték |
| --- | --- | --- | --- | --- |
| `GET /analytics/store/:storeId` | Minden JWT-szerepkör | `StorePermissionGuard`, `canManageAnalytics` | [AnalyticsController](Backend/src/modules/analytics/analytics.controller.ts#L17) | PostgreSQL HTTP |
| `GET /analytics/platform` | admin | — | [AnalyticsController](Backend/src/modules/analytics/analytics.controller.ts#L28) | Forrás |
| `GET /audit-logs/store/:storeId` | Minden JWT-szerepkör | `StorePermissionGuard`, `canViewAuditLogs` | [AuditLogController](Backend/src/modules/audit-log/audit-log.controller.ts#L28) | Forrás |
| `GET /audit-logs/admin` | admin | — | [AuditLogController](Backend/src/modules/audit-log/audit-log.controller.ts#L49) | Forrás |
| `POST /auth/login` | Nyilvános belépési pont | `AuthRateLimitGuard` | [AuthController](Backend/src/modules/auth/auth.controller.ts#L33) | PostgreSQL HTTP |
| `GET /auth/login-logs` | admin | — | [AuthController](Backend/src/modules/auth/auth.controller.ts#L71) | Forrás |
| `POST /auth/password-reset/request` | Nyilvános belépési pont | `AuthRateLimitGuard` | [PasswordResetController](Backend/src/modules/auth/password-reset.controller.ts#L10) | PostgreSQL HTTP |
| `POST /auth/password-reset/confirm` | Nyilvános belépési pont | `AuthRateLimitGuard` | [PasswordResetController](Backend/src/modules/auth/password-reset.controller.ts#L17) | PostgreSQL HTTP |
| `GET /order/:id/invoice-status` | Minden JWT-szerepkör | — | [InvoiceRecoveryController](Backend/src/modules/billing/invoice-recovery.controller.ts#L13) | PostgreSQL HTTP |
| `POST /order/:id/retry-invoice` | Minden JWT-szerepkör | — | [InvoiceRecoveryController](Backend/src/modules/billing/invoice-recovery.controller.ts#L19) | Forrás |
| `POST /order/:id/reconcile-invoice` | Minden JWT-szerepkör | — | [InvoiceRecoveryController](Backend/src/modules/billing/invoice-recovery.controller.ts#L26) | Forrás |
| `GET /order/:id/invoice-billing-details` | Minden JWT-szerepkör | — | [InvoiceRecoveryController](Backend/src/modules/billing/invoice-recovery.controller.ts#L33) | PostgreSQL HTTP |
| `PATCH /order/:id/invoice-billing-details` | Minden JWT-szerepkör | — | [InvoiceRecoveryController](Backend/src/modules/billing/invoice-recovery.controller.ts#L39) | Forrás |
| `POST /order/:id/confirm-delivery` | Minden JWT-szerepkör | — | [ManualDeliveryController](Backend/src/modules/billing/manual-delivery.controller.ts#L12) | Forrás |
| `GET /categories/store/:storeId` | Nyilvános belépési pont | — | [CategoryController](Backend/src/modules/category/category.controller.ts#L18) | Forrás |
| `GET /categories/:id` | Nyilvános belépési pont | — | [CategoryController](Backend/src/modules/category/category.controller.ts#L23) | Forrás |
| `GET /categories` | admin, store_owner | — | [CategoryController](Backend/src/modules/category/category.controller.ts#L28) | Forrás |
| `POST /categories` | store_owner, admin | `StorePermissionGuard`, `canManageProducts` | [CategoryController](Backend/src/modules/category/category.controller.ts#L40) | PostgreSQL HTTP |
| `PATCH /categories/:id` | store_owner, admin | — | [CategoryController](Backend/src/modules/category/category.controller.ts#L49) | Forrás |
| `DELETE /categories/:id` | store_owner, admin | — | [CategoryController](Backend/src/modules/category/category.controller.ts#L61) | Forrás |
| `GET /component/page/:pageId` | Nyilvános belépési pont | — | [ComponentController](Backend/src/modules/component/component.controller.ts#L18) | Forrás |
| `GET /component/:id` | Nyilvános belépési pont | — | [ComponentController](Backend/src/modules/component/component.controller.ts#L26) | Forrás |
| `PUT /component/page/:pageId/sync` | store_owner, admin | — | [ComponentController](Backend/src/modules/component/component.controller.ts#L32) | PostgreSQL HTTP |
| `PUT /component/store/:storeId/builder` | store_owner, admin | Tényleges tulajdonos vagy admin, minden oldal a célbolthoz tartozik | [ComponentController](Backend/src/modules/component/component.controller.ts#L45) | PostgreSQL HTTP |
| `POST /component` | store_owner, admin | — | [ComponentController](Backend/src/modules/component/component.controller.ts#L45) | Forrás |
| `PATCH /component/:id` | store_owner, admin | — | [ComponentController](Backend/src/modules/component/component.controller.ts#L54) | Forrás |
| `DELETE /component/:id` | store_owner, admin | — | [ComponentController](Backend/src/modules/component/component.controller.ts#L67) | Forrás |
| `GET /component` | admin | — | [ComponentController](Backend/src/modules/component/component.controller.ts#L76) | Forrás |
| `POST /coupon/validate` | Nyilvános belépési pont | `MaintenanceGuard` | [CouponController](Backend/src/modules/coupon/coupon.controller.ts#L31) | Forrás |
| `GET /coupon/store/:storeId` | Minden JWT-szerepkör | — | [CouponController](Backend/src/modules/coupon/coupon.controller.ts#L53) | Forrás |
| `POST /coupon/store/:storeId` | Minden JWT-szerepkör | — | [CouponController](Backend/src/modules/coupon/coupon.controller.ts#L61) | Forrás |
| `PATCH /coupon/:couponId` | Minden JWT-szerepkör | — | [CouponController](Backend/src/modules/coupon/coupon.controller.ts#L73) | Forrás |
| `DELETE /coupon/:couponId` | Minden JWT-szerepkör | — | [CouponController](Backend/src/modules/coupon/coupon.controller.ts#L86) | Forrás |
| `GET /coupon/admin/all` | admin | — | [CouponController](Backend/src/modules/coupon/coupon.controller.ts#L98) | Forrás |
| `POST /installed-plugins` | Minden JWT-szerepkör | — | [InstalledPluginController](Backend/src/modules/installed-plugin/installed-plugin.controller.ts#L20) | Forrás |
| `GET /installed-plugins` | admin | — | [InstalledPluginController](Backend/src/modules/installed-plugin/installed-plugin.controller.ts#L26) | Forrás |
| `GET /installed-plugins/store/:storeId` | Minden JWT-szerepkör | — | [InstalledPluginController](Backend/src/modules/installed-plugin/installed-plugin.controller.ts#L33) | PostgreSQL HTTP |
| `GET /installed-plugins/:id` | Minden JWT-szerepkör | — | [InstalledPluginController](Backend/src/modules/installed-plugin/installed-plugin.controller.ts#L41) | Forrás |
| `PATCH /installed-plugins/:id` | Minden JWT-szerepkör | — | [InstalledPluginController](Backend/src/modules/installed-plugin/installed-plugin.controller.ts#L47) | Forrás |
| `DELETE /installed-plugins/:id` | Minden JWT-szerepkör | — | [InstalledPluginController](Backend/src/modules/installed-plugin/installed-plugin.controller.ts#L54) | Forrás |
| `GET /marketplace/channels` | Nyilvános belépési pont | — | [MarketplaceController](Backend/src/modules/marketplace/marketplace.controller.ts#L9) | PostgreSQL HTTP |
| `GET /marketplace/feeds/:storeIdentifier/:channelKey` | Nyilvános belépési pont | — | [MarketplaceController](Backend/src/modules/marketplace/marketplace.controller.ts#L14) | PostgreSQL HTTP |
| `GET /notifications/my-notifications` | Minden JWT-szerepkör | — | [NotificationController](Backend/src/modules/notification/notification.controller.ts#L34) | PostgreSQL HTTP |
| `PATCH /notifications/read-all` | Minden JWT-szerepkör | — | [NotificationController](Backend/src/modules/notification/notification.controller.ts#L39) | PostgreSQL HTTP |
| `DELETE /notifications/delete-all` | Minden JWT-szerepkör | — | [NotificationController](Backend/src/modules/notification/notification.controller.ts#L44) | Forrás |
| `GET /notifications/store/:storeId` | Minden JWT-szerepkör | — | [NotificationController](Backend/src/modules/notification/notification.controller.ts#L53) | Forrás |
| `PATCH /notifications/store/:storeId/read-all` | Minden JWT-szerepkör | — | [NotificationController](Backend/src/modules/notification/notification.controller.ts#L58) | Forrás |
| `DELETE /notifications/store/:storeId/delete-all` | Minden JWT-szerepkör | — | [NotificationController](Backend/src/modules/notification/notification.controller.ts#L63) | Forrás |
| `DELETE /notifications/:id` | Minden JWT-szerepkör | — | [NotificationController](Backend/src/modules/notification/notification.controller.ts#L72) | PostgreSQL HTTP |
| `POST /notifications/send` | admin | — | [NotificationController](Backend/src/modules/notification/notification.controller.ts#L78) | Forrás |
| `POST /notifications/send-user` | admin | — | [NotificationController](Backend/src/modules/notification/notification.controller.ts#L85) | Forrás |
| `POST /notifications/broadcast` | admin | — | [NotificationController](Backend/src/modules/notification/notification.controller.ts#L94) | Forrás |
| `POST /notifications/send-users` | admin | — | [NotificationController](Backend/src/modules/notification/notification.controller.ts#L103) | Forrás |
| `GET /notifications/store/:storeId/marketing-status` | Minden JWT-szerepkör | `StorePermissionGuard`, `canManageCustomers` | [NotificationController](Backend/src/modules/notification/notification.controller.ts#L116) | Forrás |
| `POST /notifications/store/:storeId/marketing` | Minden JWT-szerepkör | `StorePermissionGuard`, `canManageCustomers` | [NotificationController](Backend/src/modules/notification/notification.controller.ts#L123) | Forrás |
| `POST /order/create-payment-intent` | Vendég vagy JWT | `MaintenanceGuard` | [OrderController](Backend/src/modules/order/order.controller.ts#L22) | Forrás |
| `POST /order` | Vendég vagy JWT | `MaintenanceGuard` | [OrderController](Backend/src/modules/order/order.controller.ts#L42) | PostgreSQL HTTP |
| `GET /order/my-orders` | Minden JWT-szerepkör | — | [OrderController](Backend/src/modules/order/order.controller.ts#L60) | Forrás |
| `GET /order/:id` | Minden JWT-szerepkör | — | [OrderController](Backend/src/modules/order/order.controller.ts#L69) | PostgreSQL HTTP |
| `GET /order/store/:storeId` | Minden JWT-szerepkör | `StorePermissionGuard`, `canManageOrders` | [OrderController](Backend/src/modules/order/order.controller.ts#L82) | PostgreSQL HTTP |
| `PATCH /order/:id` | Minden JWT-szerepkör | `StorePermissionGuard`, `canManageOrders` | [OrderController](Backend/src/modules/order/order.controller.ts#L90) | Forrás |
| `POST /order/:id/reconcile-payment` | Minden JWT-szerepkör | `StorePermissionGuard`, `canManageOrders` | [OrderController](Backend/src/modules/order/order.controller.ts#L103) | Forrás |
| `DELETE /order/:id` | Minden JWT-szerepkör | `StorePermissionGuard`, `canManageOrders` | [OrderController](Backend/src/modules/order/order.controller.ts#L112) | Forrás |
| `GET /order` | admin | — | [OrderController](Backend/src/modules/order/order.controller.ts#L126) | Forrás |
| `GET /page/store/:storeId` | Nyilvános belépési pont | — | [PageController](Backend/src/modules/page/page.controller.ts#L19) | Forrás |
| `GET /page/:id` | Nyilvános belépési pont | — | [PageController](Backend/src/modules/page/page.controller.ts#L26) | Forrás |
| `POST /page` | store_owner, admin | — | [PageController](Backend/src/modules/page/page.controller.ts#L33) | Forrás |
| `PATCH /page/:id` | store_owner, admin | — | [PageController](Backend/src/modules/page/page.controller.ts#L41) | Forrás |
| `DELETE /page/:id` | store_owner, admin | — | [PageController](Backend/src/modules/page/page.controller.ts#L53) | Forrás |
| `GET /page` | admin, store_owner | — | [PageController](Backend/src/modules/page/page.controller.ts#L63) | Forrás |
| `GET /stripe/connect` | Minden JWT-szerepkör | — | [StripeController](Backend/src/modules/payment/stripe.controller.ts#L94) | Forrás |
| `GET /stripe/callback` | Nyilvános belépési pont | — | [StripeController](Backend/src/modules/payment/stripe.controller.ts#L153) | Forrás |
| `POST /plugins` | admin | — | [PluginController](Backend/src/modules/plugin/plugin.controller.ts#L15) | Forrás |
| `GET /plugins` | Minden JWT-szerepkör | — | [PluginController](Backend/src/modules/plugin/plugin.controller.ts#L21) | Forrás |
| `GET /plugins/all` | admin | — | [PluginController](Backend/src/modules/plugin/plugin.controller.ts#L27) | Forrás |
| `GET /plugins/:id` | Minden JWT-szerepkör | — | [PluginController](Backend/src/modules/plugin/plugin.controller.ts#L38) | Forrás |
| `PATCH /plugins/:id` | admin | — | [PluginController](Backend/src/modules/plugin/plugin.controller.ts#L44) | Forrás |
| `DELETE /plugins/:id` | admin | — | [PluginController](Backend/src/modules/plugin/plugin.controller.ts#L50) | Forrás |
| `PATCH /plugins/:id/toggle-active` | admin | — | [PluginController](Backend/src/modules/plugin/plugin.controller.ts#L56) | Forrás |
| `PATCH /plugins/:id/toggle-archive` | admin | — | [PluginController](Backend/src/modules/plugin/plugin.controller.ts#L62) | Forrás |
| `GET /product/store/:storeId` | Minden JWT-szerepkör | `StorePermissionGuard` | [ProductController](Backend/src/modules/product/product.controller.ts#L21) | Forrás |
| `GET /product/manage/store/:storeId` | Minden JWT-szerepkör | `StorePermissionGuard`, `canManageProducts` | [ProductController](Backend/src/modules/product/product.controller.ts#L29) | PostgreSQL HTTP |
| `POST /product/store/:storeId` | Minden JWT-szerepkör | `StorePermissionGuard`, `canManageProducts` | [ProductController](Backend/src/modules/product/product.controller.ts#L36) | Forrás |
| `GET /product` | admin, store_owner | `StorePermissionGuard` | [ProductController](Backend/src/modules/product/product.controller.ts#L46) | Forrás |
| `GET /product/:id` | Minden JWT-szerepkör | `StorePermissionGuard` | [ProductController](Backend/src/modules/product/product.controller.ts#L55) | Forrás |
| `PATCH /product/:id` | Minden JWT-szerepkör | `StorePermissionGuard`, `canManageProducts` | [ProductController](Backend/src/modules/product/product.controller.ts#L60) | PostgreSQL HTTP |
| `DELETE /product/:id` | Minden JWT-szerepkör | `StorePermissionGuard`, `canManageProducts` | [ProductController](Backend/src/modules/product/product.controller.ts#L70) | Forrás |
| `GET /reviews/product/:productId` | Nyilvános belépési pont | — | [ReviewController](Backend/src/modules/review/review.controller.ts#L36) | Forrás |
| `POST /reviews/product/:productId` | Minden JWT-szerepkör | — | [ReviewController](Backend/src/modules/review/review.controller.ts#L45) | Forrás |
| `PATCH /reviews/:reviewId` | Minden JWT-szerepkör | — | [ReviewController](Backend/src/modules/review/review.controller.ts#L57) | Forrás |
| `DELETE /reviews/:reviewId` | Minden JWT-szerepkör | — | [ReviewController](Backend/src/modules/review/review.controller.ts#L69) | Forrás |
| `GET /reviews/store/:storeId` | Minden JWT-szerepkör | `StorePermissionGuard`, `canManageReviews` | [ReviewController](Backend/src/modules/review/review.controller.ts#L77) | Forrás |
| `POST /reviews/:reviewId/reply` | Minden JWT-szerepkör | — | [ReviewController](Backend/src/modules/review/review.controller.ts#L91) | Forrás |
| `POST /reviews/:reviewId/flag` | Minden JWT-szerepkör | — | [ReviewController](Backend/src/modules/review/review.controller.ts#L104) | Forrás |
| `GET /reviews/admin/all` | admin | — | [ReviewController](Backend/src/modules/review/review.controller.ts#L116) | Forrás |
| `POST /reviews/:reviewId/resolve-flag` | admin | — | [ReviewController](Backend/src/modules/review/review.controller.ts#L131) | Forrás |
| `GET /store-team/store/:storeId/access/:section` | Minden JWT-szerepkör | `StorePermissionGuard` | [StoreTeamController](Backend/src/modules/store-team/store-team.controller.ts#L18) | Forrás |
| `GET /store-team/store/:storeId/roles` | Minden JWT-szerepkör | `StorePermissionGuard`, `canManageTeam` | [StoreTeamController](Backend/src/modules/store-team/store-team.controller.ts#L30) | PostgreSQL HTTP |
| `POST /store-team/store/:storeId/roles` | Minden JWT-szerepkör | `StorePermissionGuard`, `canManageTeam` | [StoreTeamController](Backend/src/modules/store-team/store-team.controller.ts#L36) | PostgreSQL HTTP |
| `DELETE /store-team/store/:storeId/roles/:roleId` | Minden JWT-szerepkör | `StorePermissionGuard`, `canManageTeam` | [StoreTeamController](Backend/src/modules/store-team/store-team.controller.ts#L46) | Forrás |
| `GET /store-team/store/:storeId/members` | Minden JWT-szerepkör | `StorePermissionGuard`, `canManageTeam` | [StoreTeamController](Backend/src/modules/store-team/store-team.controller.ts#L57) | PostgreSQL HTTP |
| `POST /store-team/store/:storeId/members` | Minden JWT-szerepkör | `StorePermissionGuard`, `canManageTeam` | [StoreTeamController](Backend/src/modules/store-team/store-team.controller.ts#L63) | Forrás |
| `DELETE /store-team/store/:storeId/members/:memberId` | Minden JWT-szerepkör | `StorePermissionGuard`, `canManageTeam` | [StoreTeamController](Backend/src/modules/store-team/store-team.controller.ts#L73) | Forrás |
| `GET /store/my-stores` | store_owner, admin | — | [StoreController](Backend/src/modules/store/store.controller.ts#L19) | PostgreSQL HTTP |
| `GET /store/:id` | Nyilvános belépési pont | — | [StoreController](Backend/src/modules/store/store.controller.ts#L26) | PostgreSQL HTTP |
| `GET /store/by-slug/:slug` | Nyilvános belépési pont | — | [StoreController](Backend/src/modules/store/store.controller.ts#L32) | PostgreSQL HTTP |
| `POST /store` | store_owner, admin | — | [StoreController](Backend/src/modules/store/store.controller.ts#L37) | Forrás |
| `GET /store` | admin, store_owner | — | [StoreController](Backend/src/modules/store/store.controller.ts#L44) | PostgreSQL HTTP |
| `PATCH /store/:storeId` | Minden JWT-szerepkör | `StorePermissionGuard`, `canManageStore` | [StoreController](Backend/src/modules/store/store.controller.ts#L58) | Forrás |
| `DELETE /store/:id` | store_owner, admin | — | [StoreController](Backend/src/modules/store/store.controller.ts#L69) | Forrás |
| `GET /system-settings` | Nyilvános belépési pont | — | [SystemSettingsController](Backend/src/modules/system-settings/system-settings.controller.ts#L12) | Forrás |
| `PATCH /system-settings` | admin | — | [SystemSettingsController](Backend/src/modules/system-settings/system-settings.controller.ts#L19) | Forrás |
| `POST /system-settings/cache/clear` | admin | — | [SystemSettingsController](Backend/src/modules/system-settings/system-settings.controller.ts#L36) | PostgreSQL HTTP |
| `POST /user` | Nyilvános belépési pont | — | [UserController](Backend/src/modules/user/user.controller.ts#L16) | Forrás |
| `GET /user/purchased-stores` | Minden JWT-szerepkör | — | [UserController](Backend/src/modules/user/user.controller.ts#L23) | Forrás |
| `PATCH /user/change-password` | Minden JWT-szerepkör | — | [UserController](Backend/src/modules/user/user.controller.ts#L32) | Forrás |
| `GET /user` | admin, store_owner | — | [UserController](Backend/src/modules/user/user.controller.ts#L40) | Forrás |
| `GET /user/:id` | Minden JWT-szerepkör | — | [UserController](Backend/src/modules/user/user.controller.ts#L53) | PostgreSQL HTTP |
| `PATCH /user/:id/admin-update` | admin | — | [UserController](Backend/src/modules/user/user.controller.ts#L64) | Forrás |
| `DELETE /user/:id/admin-delete` | admin | — | [UserController](Backend/src/modules/user/user.controller.ts#L72) | Forrás |
| `PATCH /user/preferences` | Minden JWT-szerepkör | — | [UserController](Backend/src/modules/user/user.controller.ts#L84) | PostgreSQL HTTP |
| `PATCH /user/:id` | Minden JWT-szerepkör | — | [UserController](Backend/src/modules/user/user.controller.ts#L92) | Forrás |
| `DELETE /user/:id` | Minden JWT-szerepkör | — | [UserController](Backend/src/modules/user/user.controller.ts#L99) | Forrás |
| `POST /webhook-events/payment/:provider` | Szolgáltatói hitelesítés | `PaymentWebhookGuard` | [WebhookEventController](Backend/src/modules/webhook-event/webhook-event.controller.ts#L20) | PostgreSQL HTTP |
| `POST /webhook-events/logistics` | Szolgáltatói hitelesítés | `LogisticsWebhookGuard` | [WebhookEventController](Backend/src/modules/webhook-event/webhook-event.controller.ts#L31) | Forrás |
| `GET /webhook-events` | admin, store_owner | — | [WebhookEventController](Backend/src/modules/webhook-event/webhook-event.controller.ts#L39) | PostgreSQL HTTP |
| `GET /webhook-events/:id` | Minden JWT-szerepkör | — | [WebhookEventController](Backend/src/modules/webhook-event/webhook-event.controller.ts#L51) | PostgreSQL HTTP |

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

## Negyedik fázis – alkalmazásbiztonság

| ID | Súlyosság és állapot | Megállapítás, javítás és bizonyíték |
| --- | --- | --- |
| AUD-015 | Magas, javítva az alkalmazás adatútján | A plugintelepítés és módosítás az audit-metaadatba teljes konfigurációt másolt. Az `INSTALLED_PLUGIN` naplóknál az írás és mindkét olvasási útvonal elfedi a konfigurációt. A regresszió ellenőrzi az új és régi rekordokra alkalmazott maszkolást és a többi metaadat megőrzését. Az adatbázis korábbi nyers rekordjai és mentései külön üzemeltetési feladat. [AuditLogService](Backend/src/modules/audit-log/audit-log.service.ts) |
| AUD-016 | Közepes, javítva | A belépési audit nyers továbbítási fejléceket olvasott. Az IP most az Express által feloldott címből vagy a socketből származik, a napló csak érvényes IP-t kap. A teszt ellenőrzi az eltérő fejlécek figyelmen kívül hagyását és az IPv4-mapped cím normalizálását. A proxy bizalmi konfiguráció áttekintése telepítési feladat. [LoginAuditService](Backend/src/modules/auth/login-audit.service.ts) |
| AUD-017 | Magas, javítva az alkalmazás adatútján | A fizetési webhook nyers szolgáltatói mezőket tárolt, az olvasás teljes kapcsolt rendelést és plugint adhatott vissza. A mentés és az olvasás mezőlistát használ, a hitelesített üzleti feldolgozás az eredeti eseményt kapja. Javítva a kisbetűs admin szerep, a keresési oszlop és a nem létező kapcsolt reláció. Az E2E igazolja a jogos admin olvasását, a hozzáférés megtagadását és a legacy rekordból a fizetési titok kihagyását. [WebhookEventService](Backend/src/modules/webhook-event/webhook-event.service.ts) |
| AUD-018 | Közepes, javítva | A fejlesztői Compose fájl minden interfészre publikálta a PostgreSQL és Redis portját. A két port loopbackhez kötött. A Compose feloldott konfigurációját ellenőriztem. A meglévő konténerek a következő újralétrehozáskor veszik át a portkötést. A fejlesztői alapértékek elkülönített helyi futásra szolgálnak. [Compose](docker-compose.yml) |
| AUD-019 | Közepes, javítva | A produkciós API alapértelmezetten publikálta a Swagger-leírást. Produkcióban explicit bekapcsolást igényel. Az API és a Next.js kikapcsolja a technológiafejlécet, és `nosniff`, referrer- és keretvédelmi fejlécet alkalmaz. HTTP-próbán ellenőriztem a produkciós Swagger 404-et és a két szolgáltatás fejlécét. A CSP teljes bevezetéséhez Stripe- és builder-kompatibilitási próba szükséges. [API bootstrap](Backend/src/main.ts), [Next.js konfiguráció](Frontend/modular-ecommerce/next.config.ts) |
| AUD-020 | Magas, részben kezelve | A függőségaudit kritikus és magas súlyosságú jelzéseket adott. Azonos főverzión belül frissült a Next.js, az ESLint-konfigurációja, a js-cookie, a fő NestJS csomagok, a Nodemailer, az EasyPost SDK és több tranzitív függőség. Mindkét lockfile-lal sikeres volt a fagyasztott telepítés. Lásd a fennmaradó jelzéseket alább. [Backend](Backend/package.json), [frontend](Frontend/modular-ecommerce/package.json) |
| AUD-021 | Közepes, további fejlesztés | A webhook-admin lista szerveroldali lapozás nélkül adja vissza az egyező sorokat. A biztonságos mezőprojekció és a 120 karakterre korlátozott keresőkifejezés csökkenti az egyes válaszmezők kitettségét. A nagy naplóhalmazokra korlátozott, kliensoldalon használható lapozás szükséges. [WebhookEventService](Backend/src/modules/webhook-event/webhook-event.service.ts) |

### Ellenőrzött kockázati területek

- **Autentikáció és tenantok.** Átnéztem a JWT fiókkötését, a Redis limiter kulcsát, a szerepkör-visszavonást, az audit- és webhookolvasást, valamint a StorePermissionGuardot. Az új PostgreSQL HTTP-teszt igazolja a delegált termékkezelési olvasást, a másik bolttól és a csapatkezeléstől való elhatárolást, illetve a jog azonnali visszavonását változatlan JWT mellett. Az AUD-010 nyitott a mátrix fennmaradó szerepkör- és erőforrás-kombinációira.
- **Pluginok, webhookok és kimenő HTTP.** Ellenőriztem a plugin telepítési jogosultságot, a konfiguráció validálását, a webhook nyers body ellenőrzését, valamint a Billingo fix hosztját, időkorlátját és átirányítás-tiltását. A három nyilvános Redis cache-útvonal kulcsában a konkrét bolt vagy oldal azonosítója szerepel. A teljes plugin-hitelesítőadat-életciklus, a naplóretenció és a szolgáltatói sandbox vizsgálata nyitott.
- **API-bemenetek és frontend.** Átnéztem a globális validációt, a buildhez és webhookhoz tartozó kérésméret-korlátokat, a rendelés/készlet nyers SQL-hívásainak paramétereit, a tokenes böngészőfolyamatot és a navigációs pontokat. Az alkalmazás továbbra is Bearer-tokent használ a védett API-hívásokhoz és a token böngészőoldali tárolásához. A teljes útvonalankénti DTO-, erőforráslimit-, CSP- és akadálymentességi vizsgálat hátravan.
- **Üzemeltetés.** Célzott hitelesítési mintakeresés a jelenlegi alkalmazásforrásokon nem adott találatot. Az ellenőrzés nem terjedt ki a Git-előzmények és historikus archívumok tartalmi tisztítására. A korábbi Stripe-kulcs rotációja, valamint a történeti naplóadatok és mentések hozzáférésének felülvizsgálata manuális. [Üzemeltetési útmutató](Backend/README.md)

### Függőségaudit és regresszió

- Backend `npm audit`: **134 → 26** jelzés, kritikus **2 → 0**, magas **47 → 4**. A fennmaradó magas jelzéseket az audit a `js-yaml`, `minimatch`, `picomatch` és `serialize-javascript` függőségi ágakhoz rendelte.
- Frontend `npm audit`: **35 → 8** jelzés, kritikus **1 → 0**, magas **16 → 0**. A nyolc fennmaradó jelzés mérsékelt.
- Backend build, frontend production build, TypeScript és a két frontend Node-regresszió sikeres. A backend **1709 unit** és **19 PostgreSQL E2E** tesztje sikeres. A produkciós Chromium-próba igazolta a belépést, billentyűzetes builder-mentést, storefrontot és a vendég utánvétes rendelést, hálózati megszakítás utáni újrapróbálással. A PostgreSQL ellenőrzések a korábbi migrációkkal előkészített szintetikus adatbázison futottak.
- Ebben a fázisban nem készült adatbázis-migráció. Az AUD-011, AUD-012 és AUD-013 fennmaradó szolgáltatói, üzemeltetési és teljes akadálymentességi feladatai nyitottak.

## Ötödik fázis – funkcionális ellenőrzés

- **AUD-021, javítva.** A webhooklista alapértelmezett oldalmérete 50, a maximum 100, az oldalszám legfeljebb 1000. Az időbélyeg és az azonosító együtt ad stabil sorrendet. A PostgreSQL HTTP-teszt igazolta az azonos időbélyegű rekordok sorrendjét, a határértékeket, a keresést és a bolti elkülönítést. A korábbi tömbválasz az első korlátozott találati halmazt adja, az adminfelület az explicit lapozott válaszformátumot használja. [API-szerződés](Backend/README.md)
- **AUD-022, közepes, javítva.** A közös frontend API-segéd üres hibaválasz esetén sikeresen térhetett vissza. Az olvasó most minden nem sikeres státuszt elutasít, és megőrzi a strukturált validációs üzenetet. A 401 továbbra is törli a helyi tokent és a belépésre irányít. Node-regresszió ellenőrzi az üres 401, 403 és 500 választ, a 400-as üzenetet és a sikeres 204-et. [Válaszkezelő](Frontend/modular-ecommerce/src/lib/api-response.ts)
- **AUD-023, közepes, javítva.** A hiányzó vagy nem elérhető bolt checkoutja korábban betöltési állapotban maradt. A felület hibát, kosármegőrzést és újrapróbálási lehetőséget jelez. A Chromium-próba a hiányzó boltot és a sikeres vendég checkoutot is ellenőrzi. [Checkout](Frontend/modular-ecommerce/src/app/shop/%5BstoreId%5D/checkout/page.tsx)
- **AUD-024, magas, javítva.** A gyorsítótár ürítő végpont adminisztrátori felülethez tartozott, a backend guardjai ki voltak kommentezve. Az E2E látogatónak 401-et, tulajdonosnak 403-at, adminnak sikeres 201-et vár. [SystemSettingsController](Backend/src/modules/system-settings/system-settings.controller.ts)
- **AUD-025, közepes, javítva.** Kupon nélkül a checkout korábban a kosárban tárolt összeget mutathatta, de nem kötötte ehhez a megerősítést. A kliens most minden új rendelésnél megadja a megjelenített összeget. Eltérés esetén a 409 válasz tartalmazza az aktuális tételárakat. A kliens frissíti az összeget és ismételt megerősítést kér. A PostgreSQL-próba igazolta, hogy a 409 előtt nincs készlet- vagy rendelésváltozás. A Chromium ugyanazzal a rendeléssel és idempotenciakulccsal az új áron fejezte be a folyamatot. [Checkout](Frontend/modular-ecommerce/src/app/shop/%5BstoreId%5D/checkout/page.tsx), [rendelési szolgáltatás](Backend/src/modules/order/order.service.ts)
- **AUD-026, közepes, javítva.** A production build nem másolta a Handlebars rendelési sablont, és a levélmezők nevei eltértek a mentett rendelésétől. A Nest build másolja a sablont. A levél rendelési azonosítót, végösszeget és leképezett tételadatokat kap. A böngészős próba Mailpitben ellenőrzi a tárgyat, a terméknevet és az árat. [Build](Backend/nest-cli.json), [levélküldés](Backend/src/modules/mail/mail.service.ts)
- **AUD-027, közepes, javítva.** A fizetési JavaScript letöltési hibája kezeletlen elutasítást okozhatott. A checkout jelzi az átmenetileg elérhetetlen kártyás fizetést, és az utánvét működik. A Chromium-smoke célzottan blokkolja a Stripe szkriptet, ellenőrzi a visszajelzést és hiba nélkül fejezi be az utánvétet. A kártyás szolgáltatói sandbox nyitott. [Checkout](Frontend/modular-ecommerce/src/app/shop/%5BstoreId%5D/checkout/page.tsx)

A [funkcionális mátrix](CODEX_FUNCTIONAL_AUDIT.md) 33 műveletcsoportot leltároz. A 127 végpontból 33 rendelkezik a PostgreSQL E2E csomagban konkrét HTTP-bizonyítékkal, korábban 28. Az öt újonnan megjelölt útvonal a cache ürítése, preferenciák módosítása, személyes értesítések lekérése, olvasottnak jelölése és egy értesítés törlése. A delegált jogosultság HTTP-n ellenőrzött. A delegált munkatárs önálló Chromium-forgatókönyve, a teljes szerepkörmátrix és a builder típusonkénti paritása hátravan.

Mindkét build, a TypeScript-ellenőrzés, 1709 backend unit, 20 PostgreSQL E2E és 4 frontend regressziós teszt sikeres. A verziókövetett Chromium-smoke admin, bolttulajdonos, vásárló és vendég szerepben futott. A megszakított checkout ugyanazt a kulcsot használta, az egyszeri rendelés az API-n visszaolvasható volt. Az SMTP-, Stripe- és Billingo-szolgáltatói próba, a Stripe-kulcs rotációja, a historikus naplóretenció, a CSP és a négy korábban dokumentált magas backend függőségi jelzés további vizsgálatot igényel. Új migráció nem kellett.

## 6. fázis – Teljesítmény

- **AUD-028, javítva.** Összetett PostgreSQL-index az értesítések felhasználó szerinti olvasásához és a webhooknapló időrendi lapozásához.
- **AUD-029, javítva.** A checkout az explicit könnyített bolti válaszra váltott. A mérési katalógussal a válasz 1 994 678 bájtról 186 bájtra csökkent.
- **AUD-030, javítva.** A termék-, oldal- és komponenslisták query stringes változatai a már érvénytelenített Redis-kulcsot használják.
- **AUD-031, nyitott.** Redis-kiesésben a cache-elt olvasás és a párhuzamos hideg cache-feltöltés skálázása további munkát igényel.
- **AUD-032, nyitott.** A kompatibilis lapozás a korlátlan termék-, rendelés-, felhasználó- és értesítéslisták következő fejlesztési lépése.

A reprodukció, a késleltetési és memóriamérések, valamint a teljes tesztelési összefoglaló a fázis jelentésében szerepel. [Teljesítményaudit](CODEX_PERFORMANCE_AUDIT.md)

## 7. fázis – Frontend használhatóság és akadálymentesség

- **AUD-033–AUD-038, célzott javítások.** Reszponzív admin- és bolti navigáció, hárompaneles Builder, billentyűzetes és érintéses blokkkezelés, fókuszt kezelő kosár és adminűrlapok, címkézett checkout, valamint bolt- és oldalbetöltési helyreállítás.
- **AUD-039, nyitott.** További kontraszt- és képernyőolvasós ellenőrzés, egyedi bolttémák, valamint nagy Builder-oldalak és a storefront betöltésének további profilozása.

A böngészős hatókör, a mérések és a regressziók a fázis jelentésében szerepelnek. [UI/UX audit](CODEX_UI_UX_AUDIT.md)

## 8. fázis – Kódminőség

- **AUD-040–AUD-046.** Típusos rendelési szabály, külön webhook-auditnézet, közös Builder- és kosármodell, lapozott értesítési fejléc, célzott kontrasztjavítás és helyes modulregisztráció.
- **AUD-031 és AUD-032 részben javítva.** A katalógusolvasás Redis-kieséskor határidővel adatbázisra esik vissza. Az értesítési fejléc lapozott válaszra váltott. A többpéldányos cache-írás és a többi korlátlan lista nyitott.
- **AUD-039 mért kontrasztesetei lezárva.** A képernyőolvasós és egyedi témás ellenőrzés nyitott.

A regresszió, az architekturális adósság és a mérési hatókör a fázis jelentésében szerepel. [Kódminőségi audit](CODEX_CODE_QUALITY_AUDIT.md)

## Kilencedik fázis – telepítés és üzemeltetés

- **AUD-047–049.** Lockfile-alapú backend konténer, Node-verzió, ellenőrzött szolgáltatói TLS, Vercel buildbeállítás, tranzakciós migrációs zár, sémaellenőrzés, readiness és liveness. A migrációs láncot üres és legacy adatokkal, hibával és elkülönített visszaállítással próbáltam ki. A hosztolt proxy és platformpróba nyitott.
- **AUD-050 / AUD-031.** Két API processz igazolta a production cache-alapbeállítás mellett az aktuális adatot és a zárva maradó belépést Redis-kiesésben. Az opcionális cache többpéldányos konzisztenciája nyitott.
- **AUD-051–054.** Production függőségi javítások, biztonságos naplómezők, CSP Report-Only és CI. A magas fejlesztői csomagjelzések, a történeti titkok, az éles CSP, a teljes listaátállás és a szolgáltatói sandboxok nyitottak.
- [Telepítési audit és mérések](CODEX_DEPLOYMENT_AUDIT.md), [kiadási ellenőrzőlista](CODEX_RELEASE_CHECKLIST.md), [telepítési és fejlesztői útmutató](Backend/README.md).

## Tizedik fázis – Kiadáshoz szükséges javítások

- **AUD-055–056.** Kétboltos, szerepkörös PostgreSQL HTTP-mátrix, vásárlói rendelésadat-projekció, azonosítóvalidálás és ellenőrzött művelet a történeti auditadatok maszkolására. A korábbi exportok és titkok kezelése manuális.
- **AUD-057–058.** Kompatibilis kezelői lapozás, a részletes termék közvetlen betöltése, valamint a marketingküldés és cooldown atomi rögzítése. A nagy fixture-es mérések és a megmaradt legacy utak dokumentáltak.
- **AUD-059–060.** A katalóguscache alapbeállítása megőrzi a friss olvasást Redis-kiesésből visszatérve. Az opcionális cache koherenciája, a valódi szolgáltatói fizetés CSP-je és a hosztolt Actions bizonyítéka nyitott. A teljes backend npm audit magas és kritikus jelzései megszűntek a mért lockfile-on.
- [Kódjavítások és bizonyítékok](CODEX_FINAL_FIXES.md) · [Kiadási ellenőrzőlista](CODEX_RELEASE_CHECKLIST.md)

## 11. fázis – Végső jogosultsági bizonyíték

Az AUD-010 és AUD-012 továbbra is kiadási ellenőrzési tétel. A futó Nest API 132 egyedi metódus és útvonal párt regisztrált. A PostgreSQL–Redis E2E 91 külön útvonalon rögzített tényleges HTTP-választ. A számlálás útvonalanként legalább egy futtatott kérést jelent. Az egyes szerepkörök teljes keresztszorzata ennél több próbát igényel. Reprodukcióhoz `E2E_ROUTE_REPORT=1` mellett futtasd a backend E2E-t, és vesd össze a `HTTP_ROUTE_REPORT` listát az API indítási naplójának regisztrált útvonalaival.

| Műveletcsoport | Új PostgreSQL HTTP-bizonyíték | Nyitott, célzott próbák |
| --- | --- | --- |
| Bolt és analitika | Delegált boltmódosítás és analitika saját bolton, idegen erőforrás elutasítása, szerepkör-visszavonás és lejárt JWT. A platformanalitika megköveteli az adminjogot. | További platform és tulajdonosi szűrők szerepkör- és tenantkombinációi. |
| Builder | Egyedi komponens létrehozása, olvasása, írása és törlése, idegen céloldal és bolt elutasítása, delegált írás és hibás UUID visszautasítása. | A globális komponenslista, oldalkezelő lista és teljes admin keresztszorzat. |
| Szolgáltatói és admin hozzáférés | Jogosulatlan Stripe Connect indítás és jogosulatlan rendszerbeállítás-módosítás elutasítva. | Érvényes Connect callback szolgáltatói tesztben, logisztikai callback PostgreSQL HTTP-lefedettsége, pluginkatalógus admin teljes életciklusa. |
| Egyéb érzékeny utak | A 10. fázis rendelés-, számlázás-, plugintelepítés-, audit-, csapat- és értesítés-bizonyítéka újra lefutott. | Kategória és termék törlése/módosítása delegált és idegen szerepkörben, tagtörlés, bolti tömeges értesítés és összes admin küldési mód, kupon és értékelés összes kezelői szűrője. Egyes pozitív utakhoz Chromium-bizonyíték rendelkezésre áll. |

Az AUD-061 profilhiba és az AUD-062 Builder bemenetvalidálás bizonyítéka a [zárójelentésben](CODEX_FINAL_REPORT.md) szerepel.

## 12. fázis

A kategória nyilvános boltmezői és a tenantonkénti írás/törlés célzott HTTP-ellenőrzése elkészült. Az aktuális 109/132 útvonal és a még nyitott érzékeny esetek az AUD-063 pontban szerepelnek. [12. fázis](CODEX_ADVANCED_STABILITY_AUDIT.md#aud-063--kategóriaadatok-és-jogosultságok)

## 13. fázis

Az AUD-068–076 megállapításai lefedik a kategória-, kupon- és értékelés-válaszprojekciót, a beágyazott pluginhitelesítő adatok válaszszűrését, a tömeges postaláda-műveletek elkülönítését, a tokenenkénti kijelentkezést és a helyben ellenőrzött tartalom- és webhook-határokat. A nyitott jogosultsági kombinációkról és éles szolgáltatói ellenőrzésekről külön mátrix készült. [Emelt szintű alkalmazásbiztonsági audit](CODEX_ADVANCED_SECURITY_AUDIT.md)

## 14. fázis

Az AUD-077–080 a célzott termékrészlet, az opcionális lokális katalóguscache és az élő készlet- és platformbeállítás-olvasás eredményeit követi. [Gyorsítótárazási audit](CODEX_CACHE_OPTIMIZATION_AUDIT.md)

## 15. fázis

Az AUD-081–085 követi az elakadt readiness miatt megmaradó Promise-reakciókat, a Builder-időzítők felszabadítását, a két tenant vegyes terhelését és a függőségek helyreállását. A PostgreSQL HTTP-próba aktuális lefedettsége 128/133. [Tartós stabilitási audit](CODEX_LONG_TERM_STABILITY_AUDIT.md)

## 16. fázis

Az AUD-086–089 a helyi Builder-vázlatot, a jogosultságvédett visszaállítást, a tranzakciós konfliktuskezelést és a korlátos undo/redo történetet követi. [Builder-audit](CODEX_BUILDER_ENHANCEMENT_AUDIT.md)

## 17. fázis

Az AUD-090–093 a Builder újrarenderelését és húzását, a storefront vetített termékadatait, a lapozott kuponválasztást és az analitika JavaScript-betöltését követi. A célzott regressziók és a fennmaradó mérések szerepelnek a jelentésben. [Frontend teljesítményaudit](CODEX_FRONTEND_PERFORMANCE_AUDIT.md)

## 18. fázis

Az AUD-094–098 a jelenlegi egységteszt-lefedettséget, a 136 megfigyelt HTTP-útvonalat, a checkout-visszajátszást, a Builder-vázlat lejáratát és a célzott hozzáférhetőségi javításokat követi. [Tesztlefedettségi audit](CODEX_TEST_COVERAGE_AUDIT.md)


## 19. fázis

A NestJS modulfüggőség, a csapatmeghívás, a fizetési és webhook-projekció és az admin naplóoldal ellenőrzését az AUD-099–104 rögzíti. A teljes helyi PostgreSQL-próba 136/136 regisztrált útvonalat érint. [Aktuális kódminőségi audit](CODEX_FINAL_CODE_QUALITY_AUDIT.md)

## 20. fázis

Az AUD-105–110 a titkosított pluginadatokat, érzékeny tenantműveleteket, Builder-termékválasztást, termékindexet, lejárt auth adatokat és az ismételhető regressziót követi. [Aktuális audit](CODEX_REMAINING_IMPROVEMENTS_AUDIT.md)

## 21. fázis

Az AUD-111–116 rögzíti a CI tokenütközésének javítását, az időrendi analitikát, a listák optimalizálását és a szolgáltatói konfiguráció osztályozását. [Aktuális audit](CODEX_FINAL_TARGETED_FIXES.md)

## 22. fázis

A 22. fázis AUD-117–AUD-123 pontjai a [böngészős elfogadási jelentésben](CODEX_FULL_BROWSER_ACCEPTANCE_AUDIT.md) és a [tesztmátrixban](CODEX_FUNCTIONAL_ACCEPTANCE_MATRIX.csv) találhatók.

## 23. fázis

A 23. fázis 25 korábban nyitott elfogadási esetet igazolt. A böngészős és adatbázisos bizonyíték, valamint a nyitott esetek az [elfogadási jelentésben](CODEX_BROWSER_ACCEPTANCE_COMPLETION.md) és a [tesztmátrixban](CODEX_FUNCTIONAL_ACCEPTANCE_MATRIX.csv) követhetők.

## 24. fázis

A célzott Chromium- és PostgreSQL-elfogadás eredményei, a delegált kuponkezelés és az adminoldalak boltszűrésének javítása, valamint a nyitott esetek a 24. fázis jelentésében követhetők. [Elfogadási jelentés](CODEX_BROWSER_ACCEPTANCE_FINAL.md) · [Tesztmátrix](CODEX_FUNCTIONAL_ACCEPTANCE_MATRIX.csv)

## 25. fázis

A motoronkénti eredmények, a PostgreSQL-alapú rendelésállapot-mátrix és a nyitott elfogadási esetek a 25. fázis jelentésében követhetők. [Jelentés](CODEX_CROSS_BROWSER_AND_FINAL_ACCEPTANCE.md) · [Tesztmátrix](CODEX_FUNCTIONAL_ACCEPTANCE_MATRIX.csv)

## 26. fázis

A kritikus elfogadás kiegészült az élő jogosultsági és rendelési próbákkal, a nyolc Builder-blokk megőrzési ellenőrzésével, a delegált marketinggel és a részfunkciók külön leltárával. A nyitott kombinációk és a projektgazdai átvételi feladatok a fázisjelentésben szerepelnek. [Kritikus elfogadás](CODEX_CRITICAL_ACCEPTANCE_CLOSURE.md) · [Tesztmátrix](CODEX_FUNCTIONAL_ACCEPTANCE_MATRIX.csv)

## 27. fázis

Az AUD-162–167 a három cache-beállítás helyi terhelését, az izolált szolgáltatáskiesést, a Builder életciklusát és a PostgreSQL-mintavevő mért költségét követi. A hosztolt eredmény és a produkciós gyorsítótárazás átállítása nyitott. [Tartós terhelési és stabilitási audit](CODEX_FINAL_LOAD_AND_STABILITY_AUDIT.md)

## 28. fázis

Az AUD-168–173 a típusbiztonsági változásokat, az aktuális lint- és coverage-méréseket, a visszavont és eltávolított munkatárs írási próbáit, valamint a célzott cache-, Builder-, checkout- és katalógusregressziót követi. [Típusbiztonsági és lefedettségi audit](CODEX_FINAL_TYPE_SAFETY_AND_COVERAGE_AUDIT.md)

## 29. fázis

Az AUD-174–180 a záró típusbiztonsági javításokat, az aktuális lint- és lefedettségi mérést, a célzott regressziót és a projektgazdai kiadási előfeltételeket rögzíti. [Kiadási jelentés](CODEX_FINAL_RELEASE_PREPARATION.md)

## 30–33. fázis

A MAN-001–012 javításai, a dot Builder-ág megőrzött commitjai, a migrációs frissítési próba és a komponensenkénti bizonyítékok állapota a fázis jelentésében követhető. [Kézi elfogadási jelentés](CODEX_MANUAL_ACCEPTANCE_AND_BUILDER_FINALIZATION.md) · [Komponensmátrix](CODEX_BUILDER_COMPONENT_ACCEPTANCE.csv) · [Tételes MAN-mátrix](CODEX_MAN_REQUIREMENTS.csv)

## Külső hitelesítés

Az AUD-181 a Google-hitelesítés, a helyi fiókhoz kötött kapcsolás, a checkout-visszaállítás és a verziózott adatbázis-migráció bizonyítékait követi. [Külső hitelesítési jelentés](CODEX_OAUTH_AUTHENTICATION_INTEGRATION.md)

## AUD-182

Az ár és az összehasonlító ár változása csak a naplóval együtt véglegesül. Az új kategória ugyanabba a tranzakcióba kerül. A többi termékfrissítés naplózása változatlan. A 73 célzott Jest-eset és a build sikeres. A PostgreSQL beszúrási hibánál 123 maradt az ár, a kontroll 177-re módosított egyetlen eseménnyel.

## AUD-183

Az időpontok tárolása és a napi csoportosítás egységes UTC-határt használ. A 12. migráció üres és feltöltött PostgreSQL-adatbázison is lefutott, az öt időbélyeg UTC-értéke változatlan. A nyári időszámítás határával bővített E2E-próba UTC, Europe/Budapest és America/New_York folyamatidőzónában, Asia/Tokyo adatbázissal sikeres. A régi adatok UTC-feltételezését átállás előtt ellenőrizni kell.

## AUD-184

Utánvétes lemondásnál a fizikai visszavétel külön döntés marad. A versenyeztetett PostgreSQL-próba a kupon egyszeri felszabadítását, a változatlan négy darabot, a kézi korrekció utáni öt darabot és az elavult ismétlés 409-es válaszát is igazolta.

## AUD-185

A legalább 1 MiB-os base64 képhivatkozások az előzményeken belül megoszthatók, külön 16 MiB-os korláttal. A húsz bejegyzés és 2 MiB szerkezeti keret megmaradt. Négy egységpróba, a fordítás és két 1280 × 1024 képpontos PNG-vel végzett Chromium-ciklus sikeres, a visszavonást, újraalkalmazást és visszaolvasást is beleértve.

## AUD-186

A geometriai próba külön kapcsolja az igazítást és összeveti a várt helyet a megjelenített és az elküldött koordinátával. Kikapcsolt segédvonal esetén a CSS is korlátozza a látható helyet. A 45 klienspróba és az 500 blokkos sorozat mind a 15 szabad és 15 igazított lépése sikerült, a 30. lépésben 63 helyett helyesen 59 képponttal.

## AUD-187

Az NFK-11 próbája során a REVIEWS blokk null terméklistája az egész oldalt leállította. A normalizáló most mindkét hibás listát elhagyja. A 46 kliensoldali próba és a build sikeres. Chromium alatt 20 típus kétféle hibás konfigurációja mellett a szomszédos fejléc és termékrács 40 esetből 40-ben megjelent. A próba az API-válaszban helyettesítette a középső elemet.

## AUD-188

A GHSA-rfgr-cjwv-66j6 jelzéshez tartozó közvetett semver függőség 7.7.4 helyett 7.8.6, a két fejlesztési példány 6.3.2. A futásidejű backend npm audit nulla találatot adott. A szerepváltozás és törlés utáni JWT-visszavonás adatbázisos regressziója és a fordítás sikeres.

## AUD-189

Az új függőségvizsgálat a Recharts által használt es-toolkit 1.52.0 verzióra magas kockázatú GHSA-mc5p-3gj7-h877 találatot adott. Csak a zárolt példány frissült 1.54.0-ra. A futásidejű npm audit tiszta, 46 próba és a build sikeres. Chromium alatt egy szintetikus 7900 Ft-os rendelés napja és kategóriája mindkét diagramon a megfelelő tengelyen jelent meg.

## AUD-190

FK-07. Az AU1 belépés naplóhiba esetén 503-at ad, a kontroll sikeres. A külön mentett üzleti esemény tartalék táblába kerülhet, az AU12 kettős helyreállítás után egy rekordot igazolt. A 13. migráció üres és frissített adatbázison, a build, 21 célzott teszt és AU1–AU12 sikeres. Az adatbázissal együtt kieső tartalék és a külön írás előtti leállás határ marad. Következik az adatminimalizálás.

## AUD-191

NFK-14. Külső helymeghatározás csak külön engedéllyel, nyers böngészőazonosító nélkül. Beágyazott titkok és rendelési személyes mezők maszkolása beíráskor, visszaolvasáskor és a történeti eszközben. Build, 132 próba és a három szintetikus rekord előnézete, hibás darabszám miatti visszagörgetése, maszkolása és ismételt ellenőrzése sikeres. Valós mentések és megőrzési szabályok vizsgálata külön szükséges. Következik a szolgáltatói szerződés.

## AUD-192

NFK-13. A foglalás a szolgáltatóhoz kötött. Második helyi adapterrel az egyeztetés, téves összeg és rendelés, szolgáltatócsere, időtúllépés és ismételt esemény vizsgált. Az első negatív teszt 409-et várt a helyes 400 helyett, javítva. 501/501 célzott teszt, build és migráció rendben. Új nyilvános belépéshez továbbra is aláírás-ellenőrzés kell.

## AUD-193

FK-02 és NFK-12. Aktív EasyPost-telepítés és a tényleges bolt jogosultsága kell. Öt másodperces megszakítás, nincs automatikus ismétlés vagy külső válasz továbbítása. 109 célzott és 1806 egységteszt sikeres, köztük tíz egyidejű elakadás melletti független olvasás szimulált idővel. Külső összeköttetés, feladás, pénzügyi eredmény nem igazolt. A két új migráció statikus ellenőrzését még javítani kell.

## AUD-194

A két migráció visszagörgetése hibás alakú válasznál is leáll. A 46/44-es lint túllépés javítása után 44/44, a keret változatlan. Sikeres backend build, 14 migráció üres és 13-ról meglévő szintetikus adatokkal, sémaegyezés, 1806 egységteszt és 65 E2E ismételve, frontend 46 teszt és Next build, mindkét npm audit --omit=dev nulla találat. Az öt követelmény helyi módosításai elkészültek. Külső minősítés külön marad. A helyi mérésekhez rögzített alkalmazásfa innen változatlan.

## AUD-195

P1 mérőprogram. A helyi próba 10 VU mellett 312 kérésnél nem jelzett hibát, az első és ismételt oldallekérés MISS, majd HIT. A 10/50 lépcsők után 100 VU, két bolt, 60+300 s, ABC BCA CAB, új folyamat és új katalógusverzió futásonként. A teljes sorozat eredménye még nyitott.

## AUD-196

P3 mérőprogram. A 27. fázis eredeti programja változatlan. Az új változat saját adatbázist igényel, külön írja a HTTP- és műveleti időket, helyettesíti a külső szolgáltatásokat. A szintaktikai próbák sikeresek. Az érdemi futtatás a P1 után következik az erőforrások megosztásának elkerülésére.

## AUD-197

P6 tesztprogram. A böngészős próbát a kiindulási forrásból állítja elő. Külön méri a szerkesztő és a nyilvános oldal navigációját, a hosszú feladatokat, az előzménykezelést és a nagy PNG-t. A generálás és szintaxis ellenőrzött, az 1000 blokk feltételes próba.

## AUD-198

P2/P4 és skálázási mérőprogram. 2, 10, 50 és 100 bolt, 50–1500 termék, idegen bolti jogosultság és válaszban keresett bérlői jelölő. Öt ellenőrzés a válaszvizsgálón sikeres, a mérési adatok később következnek. A futó P1 változatlanul a 7bf0b3b indításkori programját használja.

## AUD-199

P5 és hibainjektálás. Szintetikus versenypróbák, együttes kapcsolathiba és azonos kulcsú ismétlés utáni adatbázis-ellenőrzés. A Redis szüneteltetése csak elkülönített 26429-es helyi példányon engedett. Szintaxis ellenőrizve, a futási eredmények még nyitottak.

## AUD-200

Hosztolt előkészítés. A program egy érvényes helyi konfigurációt elfogadott és nyolc hibásat elutasított. A tranzakciós tesztadat-generátor helyi üres adatbázison két boltot hozott létre. Hosztolt terhelést nem indítottam. A dff2fd7 alkalmazásverzió GitHub Verify és Browser compatibility eredménye sikeres (51481592368, 51481592373).

## AUD-201

P1. dff2fd78985fd3778a68e4e2ad11011125c5a008 alkalmazás, 7bf0b3b33f91d29922d007c7aec7f36bc0440dd6 mérőprogram. Kilenc stabil ablak 750 070 HTTP-kérése, nulla váratlan hiba. A, B, C egyesített p95 rendre 52,380, 136,181 és 73,685 ms, a végpontok külön a p1.csv-ben. C második körében 9 Redis-hibajelzés és 142 közvetlen tartalék olvasás mellett sem volt hibás válasz. A külön átadott nyers fájlok lenyomata p1.sha256.

## AUD-202

P3 kilenc rövid futása. 17 778 stabil HTTP-kérés, nulla váratlan hiba. A három mód p95 értéke rendre 23,061, 22,856 és 22,327 ms. Az eltérést az ismétlések szórásával együtt kell értelmezni. Mindegyik próbán egyezett az új rendelések, a kulcsok és a készletlevonások száma. A két példányon párhuzamosan megismételt aláírt fizetési eseményeknél az ellenőrzött számlázási hívásszám is egyezett. A számlázó helyi helyettesítő volt.

## AUD-203

P3 tartósság. A 93ec2a135acc8ca322cbbe0edace65cbcaefff3b mérőprogrammal 3600 s alatt 285 922 HTTP-kérés, 79,42 kérés/s, p95 18,085 ms, nulla váratlan hiba. Az 50 klienses csúcs után 10 kliens mellett a p95 18,308 ms. A teljes próbában 14 157 új rendelés és készletlevonás, 2831 ismétlés, 1573 duplán küldött tesztfizetés, 1573 számlázóhívás, nulla maradt foglalás. A külső szolgáltatások helyettesítettek.

## AUD-204

A stresszlépcső előtt a három P1 futás, utána az előző szint a döntés alapja. Megállás többek között 1,70 CPU-mag, 0,80 generátormag, 6,8 GB gépmemória, legalább három mintában 80% feletti kapcsolati várakozás, p95 legalább 1 s vagy 1% feletti hiba mellett. A három kizáró okot külön negatív egységpróba ellenőrizte.

## AUD-205

Külön, mérésen kívüli profilozás. A PostgreSQL a tesztbolt valódi API-hívásai során kiadott SELECT utasítások terveit írásvédett tranzakcióban adja vissza. A program nem ment kéréshitelesítést. Az újraszerializálási részpróba nem azonos a szerver teljes idejével. Szintaxis ellenőrizve.

## AUD-206

P2. Kilenc 50 klienses mérés stabil szakaszában összesen 20 250 kérés és 1692 elvárt, idegen bolti 403, váratlan hiba nélkül. A szűrt listák, lapozás, kategória, értékelés, nyilvános lapok és bolti tartalom tesztje a szintetikus névjelölőket is ellenőrizte.

## AUD-207

P4 nyolc feltáró mérés, két példány, Redis és LRU, 50 kliens. A stabil ablakokban 17 985 kérés, mindegyik bolt kapott forgalmat. 1504 jogosultsági próba várt 403 eredménnyel, nulla hibás válasz a vizsgált jelölők alapján. A nyolc cella egyedi mérése nem igazol tartós teljesítménykülönbséget.

## AUD-208

Tizenkét rövid futás, 100 kliens, azonos 1 s szünet és C mód. Az 1, 2 és 4 példány medián átbocsátása 281,4, 292,0 és 294,7 kérés/s körüli. A zárt terhelés elméleti üteme 300 kérés/s, ebből telítési kapacitás nem számítható. Az egy magra rögzítés a CPU-hozzárendelést változtatta, a teljes gép keretét nem.

## AUD-209

Az 1000 B lépcső 5168 ms mintáján 10 foglalt kapcsolat és 754 várakozó miatt leállt. Nem keletkezett stabil szakasz. Az összesítő először üres lista miatt hibázott. A javítás ezt sikertelen kapunak tekinti, továbblépést nem enged. A hibás naplót megőriztem. A leállási feltételek változatlanok, a negatív regressziós próbák sikeresek.

## AUD-210

Az A és a C mód 500 kliensnél 1,86 és 1,92 magot használt, ezért nem nőtt tovább a terhelés. A B az 1000 fős bemelegítéskor állt meg. A legutolsó elfogadott lépcsőn 30 + 300 s ellenőrzés következhet. A hibás 500 A kapu negatív tesztje megakadályozta az indítást.

## AUD-211

Folytatás a fbebddf8c4cd67bd3534e10a2797cd96c9d5516b változatról. A 21 előző commit és 207 fájl lenyomata egyezett. A gép újraindult, a korábbi adatok megmaradtak. A tartalék hitelesítési védelem Redis-hibánál 503-at adott. Együttes kiesésnél a pénztár 500-at jelzett, azonos kulccsal két 201-es ismétlés után egy rendelés és egy levonás maradt. Az ötven kártyás foglalásból egy nyert, 41 kapcsolati timeout történt, nyolc üzleti elutasítás. A hideg párhuzamos próba hét MISS miatt sikertelen, az eredeti elvárás egy. A további vizsgálat ezeket megőrzi.

## AUD-212

Az újraindítás előtti és utáni méréseket külön kell értelmezni. A P1 rövid kalibrációt követően 6, 10 és 16 kapcsolat vizsgálható, rotált sorrendben. Csak az elkülönített tesztfolyamat kap más poolméretet, az 5 másodperces kapcsolati korlát változatlan. A készletversenyben az üzleti elutasítástól eltérő hibák külön sikertelennek számítanak. A lokális biztonsági kapuk és a korábbi negatív próbák sikeresek.

## AUD-213

A párhuzamos hideg feltöltés egyetlen MISS feltétele változatlan. Az elkülönített diagnosztikai módban a többi utófeltételt is ellenőrzi a program, majd a hideg próba eltérésével hibát jelez. A helyi és Redis-lejárat 3,2 és további 61 másodperc valódi várakozással vizsgálható. Szintaxis ellenőrizve.

## AUD-214

Az első gépidőszakban öt perc alatt 250 klienssel A és C tartalékkal teljesített. Az 500 B HTTP-feltétele teljesült, de az átlagos gépterhelés 1,747 mag volt. Az újraindítás után a kiegészítő 250 B mérés 1,805 mag és 1700,25 ms legmagasabb p95 mellett nem teljesített. Azonos névleges erőforrás mellett sem összevonható a két időszak. A közös terhelési szintet rövid kalibráció alapján külön kell megállapítani.

## AUD-215

A második gépidőszak 10, 50 és 100 klienses kalibrációi közül kizárólag érvényes rövid próba után indulhat új 30 + 300 s ablak. Ha a hosszabb mérés nem teljesít, az alacsonyabb, már ellenőrzött lépcső következik. Ismételt futtatás megőrzi a lezárt mérést. Üres engedélyező naplóval nem indul kérés.

## AUD-216

A 6, 10 és 16 kapcsolatos, háromszor ismételt 50 klienses A-próba mediánja 109,2, 112,2 és 107,9 kérés/s. A csúcsban várakozók száma 44, 40 és 34. A 16-os készlet nem hozott következetes gyorsulást. A tízes alapérték változatlan. Az új időszakban a 100 A 1,70082 maggal a küszöb fölött volt, ezért csak az 50 A, 100 B és 100 C ellenőrizhető elsőként öt percig.

## AUD-217

Második időszak, közös gép. Ötperces elfogadott stabil szakaszok A 50 VU 120,15 kérés/s, B 100 VU 193,56 kérés/s, C 100 VU 211,11 kérés/s. Az első rövid C 250 mérésbe fájlellenőrzés esett. Külön megőrizve. Elkülönítve a p95 maximum 870,58 ms, 1,857 mag miatt nincs továbblépés. Az eredmény lépcsőnkénti becslés. Az 1000 B első időszaki megállítása továbbra is érvényes.

## AUD-218

Párhuzamos ismétlésben 12 kérésből egy MISS és 11 HIT, 3,2 s után HIT, további 61,137 s után MISS, majd HIT. Az eredeti hét MISS eredmény továbbra is sikertelen. Három LRU-próba és 27 valós olvasási terv mentve. A listázás 50, 500 és 1500 terméknél egyaránt két SELECT, a legnagyobb törzs 990 394 bájt volt.

## AUD-219

Ötven egyidejű kártyás foglalás egyetlen darabra, három ismétlés minden méretnél. Egy nyertes mellett 6 kapcsolattal 45, 10 kapcsolattal 41, 16 kapcsolattal 35 kapcsolatfelvételi időtúllépés volt mindhárom körben. A termék zárolása után a globális beállításlekérdezés második kapcsolatot kért. Az alkalmazáskód ebben a mérésben a dff2fd7 fordítása. A naplóban szereplő HEAD eltérései a mérési jegyzőkönyvek mentései.

## AUD-220

A készletfoglalás a tranzakcióhoz tartozó adattáron olvassa a beállítást. Hiányzó sor létrehozása is ugyanitt történik, a tranzakción kívüli lekérdezés változatlan. Az időtartam, a sorzár és a készletszabály maradt. Build és séma rendben, 1809 egységteszt és 65 E2E sikeres, a statikus keret teljesült. A javítás az élő foglalási ágat érinti, a P1–P4 olvasási és a közvetlenül szimulált fizetésindítási méréseket nem írjuk át az új verzióra.

## AUD-221

8df822cf51ab91527ce3e28fa4903d779cf13b3b. A javítás után kilenc sikeres ellenpróba, 450 kísérletből 9 nyertes, 441 készlethiány miatti szabályos elutasítás, nulla váratlan hiba. Korábban 363 kapcsolati timeout történt. Minden próba végén 53 rendelés, 53 kulcs, 53 tétel, egy kuponhasználat, nulla maradt foglalás. A többi mérésben nem használt foglalási ágat külön újramértük.

## AUD-222

A 8df822c helyi buildjén 50, 200, 500 és 1000 blokkot, továbbá 4,51 MB-os PNG-t vizsgáltunk Chromium alatt. Mind a 15 ciklusban 0 px volt a mért pozícióhiba. A képes mentés maximuma 2256 ms. Az egy munkameneten belüli ciklusokból nem becsülhető böngészők közötti megbízhatóság.

## AUD-223

A hosztolt útmutató elkülöníti a helyi P1 és a javított alkalmazás telepítési azonosítóját. A minta minden engedélye kikapcsolt, a konfigurációs teszt sikeres. Külső futás nem történt.

## AUD-224

A nyers adatokból külön könyvtárban újraszámolt CSV- és JSON-táblák bájtra egyeznek, a PNG-ábrák lenyomata egyezik. A confirm500B a CPU és három túl hosszú sor miatt, a confirm250B a p95, CPU és 21 hosszú sor miatt sem fogadható el. A mérőprogram három Node-próbája és a stressz negatív regressziója sikeres. A 8df822c Verify sikeres. A WebKit két kezdeti hibája után mindkét eset ugyanazon kódon sikerült, a hiba oka nyitott.

## AUD-225

Helyi zárás. A 25 elfogadási feltétel változatlan. Az NFK-13 és NFK-14 a vizsgált határokon teljesült, az FK-02, FK-07 és NFK-12 részleges. A 83 oldalas kiadás 92 jegyzékbejegyzése, 39 forrása és a követelménymátrix egyezik. A 385 mérési és ellenőrzési lenyomat ellenőrizve. A személyes dokumentumok a külön átadott csomagban maradnak. Hosztolt próbához a program és az útmutató elkészült, a külső eredmény, a hiteles iratok, hét forrás és a natív Word-ellenőrzés nyitott.

## AUD-226

Az e797e1e mentés 1414 fájlját újra kibontva is ellenőriztem. NFK-12. Az ismert kapcsolatszakadásokat az API szabályozott 503-as válaszra képezi, az alkalmazáshibák és a 4xx válaszok változatlanok. A két függőség együttes hibájánál 503, két ismétlés után egyetlen rendelés maradt. 1816 egységteszt, 65 HTTP-próba, 46 klienspróba, build és lintkeret sikeres. A korábbi WebKit-hiba a lezáró commiton is visszatért, célzott vizsgálata következik.

## AUD-227

A WebKit hibája az újabb futásban is a rendelés válaszának megvárásakor jelentkezett, még a számlázói hiba előidézése előtt. A teszt ellenőrzi a profil megjelenését, az összes beírt mezőt, az érvényességi okot és a böngésző fókuszát. Az eredeti állítások és a 7500 ms határ megmaradtak. A kérés elküldését a válasz mellett külön figyeli. Helyben 1816 + 65 + 46 teszt és a két build sikeres. A WebKit ellenőrzés a távoli futás feladata.

## AUD-228

Az öt sikertelen zárkísérlet után a 110 ms-os kontrollban 12 olvasó 12 betöltést indított. Két további csak olvasó ellenőrzéssel a 180 ms-os határ változatlan. Az első javítás utáni sorozat egy ismétlése 11 betöltést adott, ezt is megőriztem. A következő három teljes sorozatban mind a hat 110 ms-os eset 1 betöltés és 11 találat. Mindkét valódi kétpéldányos próba is 1 MISS, 11 HIT. A 240 ms-os eset továbbra is közvetlenül olvas. 1817 egységteszt, 65 HTTP-próba és 46 klienspróba, build és lint rendben.

## AUD-229

FK-07. Az üzleti változás és a szűrt esemény azonos tranzakcióban tartós. Induláskor legfeljebb 500 várakozó tétel pótlása, a többi köteghez replay-audits.sql. A kötelező műveleteknél közvetlen naplózás maradt. A fiókkapcsolás és leválasztás is tranzakciós, az elutasított próbálkozások naplózása megvárt, teljes adatbáziskiesésnél nem garantálható. AU13–AU15 PostgreSQL-ben igazolták a megszakított közzétételt, a párhuzamos egyszeri pótlást és a visszagörgetést. 1819 egységteszt, 65 HTTP-próba és 46 felületi teszt, fordítások, séma és lintkeret sikeres.

## AUD-230

FK-02 és NFK-12. A nyomkövetés a bolt, telepítés és rendelés ellenőrzése után indul. A 15. migráció tartósan rögzíti a kísérletet, bizonytalan kimenetnél csak azonosító szerinti egyeztetés engedett. A Stripe Connect időkorlátja 15 másodperc, automatikus ismétlés nélkül. 194 célzott teszt és a PostgreSQL-alapú HTTP-próba, majd 1840 egységteszt, 66 HTTP-próba és 46 kliensoldali teszt, fordítások, séma és lintkeret sikeres. A szolgáltatói válasz helyettesített, a tényleges feladás és az elszámolás nincs igazolva.

## AUD-231

A d3ee7e0 CI a tesztben névtérként importált Stripe típusánál megállt. A teszt közvetlenül a példányt vizsgálja, mindkét határérték változatlan. A teljes típusellenőrzés mindkét oldalon, 85 célzott teszt, 1840 egységteszt, 66 HTTP-próba, 46 felületi teszt, séma, lintkeret és fordítás sikeres. A hosztolt minta a mért d3ee7e0 kiadáshoz kötött, az alapbeállítás megtagadja az indítást. A 15 794 új stabil P3-mintában nulla váratlan válasz mellett mindhárom p95 nagyobb lett. Az FK-07 lezárható, FK-02 és NFK-12 külső igazolásig részleges. 23 teljes, 2 részleges követelmény.

## AUD-232 · FK-02 / TR2

Az adminisztrátori katalógus és a kezelőfelület a logistics értéket használja. Az EasyPost kizárólag shipping értéket fogadott el. Az adminisztrátori létrehozást és a tulajdonosi telepítést végigjáró tesztben a hitelesítőadat-ellenőrzés javítás előtt 400-at, utána 201-et adott. Az előző, közvetlenül felvett shipping rekord tesztje megmaradt. Más kategóriával még egyező azonosító esetén sem indulhat hívás. A szolgáltatói válasz helyettesített, a külső elfogadás nyitott. Az eredmény 195 célzott egységteszt és három célzott HTTP-próba, majd 1841 egységteszt, 67 adatbázisos teszt és 46 kliensoldali teszt. Mindkét build, típuselemzés, a séma és a lintküszöb ellenőrzése sikerült. A változás nem érinti a P1–P6 mérési útvonalakat.

## AUD-233 · Integrált lefedettség és kritikus modulok

A backend együttes áglefedettsége 78,86%-ról 79,38%-ra nőtt, 1870 egységteszt és 82 HTTP-teszt mellett. A frontend Chromium és Next.js futásidejű forrássor-lefedettsége külön mérésben szerepel. A záró jelentés tartalmazza a szerepmátrix további hiányait és a szintetikus OAuth/Redis elfogadás határait. [Záró lefedettségi és elfogadási audit](CODEX_FINAL_COVERAGE_ACCEPTANCE_AUDIT.md)

## AUD-234 · Tranzakciós termékdelegáció

A termékmódosítás és törlés az érintett terméksor zárolása után, a tranzakción belül újra ellenőrzi az aktív delegációt. A PostgreSQL-alapú regresszió a szerep és a tagság visszavonását, valamint az ár, készlet és auditesemény végállapotát követi. [Tenantizolációs jelentés](TENANT_ISOLATION_REPORT.md)

## AUD-235 · Elavult jelszó-visszaállítási válasz

A Chromium reprodukálta, hogy egy korábbi kérés sikeres válasza eltávolította az időközben megnyitott új visszaállítási hivatkozás URL-fragmentumát és lezárta az új űrlapot. Az űrlap most megszakítja az előző kérést hivatkozásváltáskor, és csak az aktuális kérésre alkalmazza az aszinkron választ. A böngészőpróba ellenőrzi a billentyűzetet, a megismételt küldést, a 429-es válasz utáni adatmegőrzést és a sikeres művelet eredményét.
