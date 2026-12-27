# Tesztminőségi, mutációs és üzleti invariáns audit

Az audit kiindulópontja a `codex/audit-phase-3` ág `ad6abe9832dffe565030fe4fce1eacec54f2fc65` commitja. A tesztjavítások izolált PostgreSQL- és Redis-környezetet, szintetikus fizetési eseményeket és rögzített seedeket használtak. A futtatható mutánsok külön ideiglenes Git-másolatban készültek és futottak.

## Előtte és utána

| Mérés | Előtte | Utána |
| --- | ---: | ---: |
| Sikeres backend egységteszt | 1841 (83 csomag) | 1846 (86 csomag) |
| Sikeres frontend egységteszt | 46 | 54 |
| Sikeres PostgreSQL HTTP-regresszió | 67 | 70 |
| Backend áglefedettség | 64,58% | 64,70% |
| Frontend áglefedettség az egységtesztekből | 6,80% | 6,86% |
| Számlázás áglefedettsége | 84,11% | 85,14% |
| Backend kupon áglefedettsége | 91,05% | 91,28% |
| Builder áglefedettsége az egységtesztekből | 10,23% | 10,41% |
| Checkout áglefedettsége az egységtesztekből | 23,54% | 23,54% |
| Stryker által felismert változat a három különálló tartományban | 138/198 | 178/198 |
| Stryker-pontszám a három különálló tartományban | 75,76% | 95,96% |
| Túlélő változat a három körben, a célzott utómérések előtt | 48 | 8 |
| Új, seedelt bemenetek vagy műveletsorok az auditban | 0 | 2100 |
| Bizonyított alkalmazáshiba | 0 | 0 |

A checkout 55/68 → 67/68 eredménye változatlan kódlefedettség mellett született. A megmaradt mutáció ekvivalens a szabványos `Number.isFinite` mellett. A Builder teljes mért körének 7 túlélőjéből további 5-öt észleltek az utómérések. A túlélők esetenkénti értékelése elkülöníti az ekvivalenciát, az észlelt hiányosságot, az időtúllépést és a nem mért allokációs hatást. [Mutációs jelentés](test-quality/MUTATION_REPORT.md) · [Modulonkénti lefedettség](test-quality/COVERAGE.md)

## Helyreállított ellenőrzések

- **Checkout, kupon és számla.** A tesztek megkülönböztetik a teljes és a túlzott kedvezményt, megőrzik a nulla értékű opcionális mezőket, és ellenőrzik a kedvezményplafont, a szabályos kerekítést, a darabsort, a felhasználói hibaüzenetet és a számlázhatóságot.
- **Rendelés és fizetés.** A seedelt modellek érvényes és érvénytelen átmeneteket, készletfoglalást, kuponkeretet, rendeléskori árat, illetve ismételt és későn érkező aláírt Stripe-eseményt vizsgálnak. A PostgreSQL-tesztek a tartós állapotot is ellenőrzik. Az első checkout-ellenpélda a foglalás tesztfixture-ének hibás mezőhivatkozását tárta fel. A javított fixture a termék kapcsolatán szűr.
- **Párhuzamosság.** Az azonos kulcsú checkout-próba a PostgreSQL zárolási gráfjában várja meg mindkét tranzakciót, majd egy rendelést és egy készlet- és kuponmódosítást ellenőriz. Két auditmunkás külön kapcsolatból verseng, a visszagörgetett igénylés ismét feldolgozható marad. A külön futtatott, poolonként egy PostgreSQL-kapcsolatos próbában a generált checkout és a késői Stripe-eseménysor is sikerült. A tranzakciókezelők átadását és a tranzakció utáni külső hívásokat a célzott folyamatokra vizsgáltuk át.
- **Builder.** Oldalankénti referencia-idővonal ellenőrzi a beágyazást és az undo/redo állapotát. A határtesztek a két verem közös 20 bejegyzéses, 2 MiB szöveges és 16 MiB képes keretét, a pontos határértékeket, az oldalfüggetlenséget és a globálisan legrégebbi bejegyzés törlését igazolják. Ezek az alkalmazásszintű memóriahatárok vizsgálatai. A böngésző heapjének és a JavaScript-motor sztringmegosztásának mérése nem része az eredménynek.
- **User-Agent adatvédelem.** A korábbi Chromium-elfogadás a nyers User-Agent megjelenítését várta. A javított teszt az API `null` értékét, a felületi helyettesítő szöveget és a nyers tesztadat hiányát ellenőrzi. Az alkalmazás korábbi adatvédelmi működése megmaradt.

A 2100 reprodukálható esetből 480 a backend kuponszámítást, 600 a számlát, 300 a rendelési állapotokat, 700 a frontendet, 8 az adatbázisos checkoutot és 12 a késői fizetési folyamatot vizsgálja. Az alap seed `350614`. A pontos tartományokat és a meglévő jogosultsági, Builder-revíziós és cache-bizonyítékot a mátrix rögzíti. [Üzleti invariánsok](test-quality/BUSINESS_INVARIANTS.csv) · [Ellenpéldák](test-quality/COUNTEREXAMPLES.md)

## Regresszió és fennmaradó korlátok

A helyi teljes PostgreSQL HTTP-regresszió 70/70, az érintett kiterjesztett Chromium-elfogadás 21/21 ellenőrzéssel sikerült. Mindkét production build, a TypeScript-ellenőrzések és a helyi PostgreSQL migrációs sémaellenőrzés sikerült. A migrációk és a production konfigurációk változatlanok.

A helyi PostgreSQL-regresszió faliórája 79,2 s-ról 43,3 s-ra változott. A backend lefedettségi egységregresszió 161,0 → 366,9 s, a frontend 23,1 → 27,9 s volt. A futtatók terhelése eltért, így ezekből nem állapítható meg gyorsulás vagy lassulás. Egy korábbi, párhuzamos futásban négy HTTP-teszt túllépte az alapértelmezett időkorlátot. A friss, elkülönített futás az alapértelmezett korláttal sikerült. A párhuzamos, instrumentált Jest-futás munkásleállítási figyelmeztetését a soros `--detectOpenHandles` futás nem reprodukálta. A figyelmeztetés oka nincs bizonyítva. [Ellenpéldák](test-quality/COUNTEREXAMPLES.md)

Az Auth, OAuth, Store Team, Product, Audit Log, Webhook, Cache és a teljes frontend üzleti felületein a modulonkénti lefedettségi jelentésben maradtak 85% alatti területek. A meglévő HTTP- és böngészőtesztek a kódszintű egységmérés nevezőjén kívül futnak. A jogosultság visszavonása utáni műveletek és a Builder ütközése igazolt. A jogosultság-visszavonás és ugyanazon termék két módosításának pontos, mesterségesen időzített versenyhelyzetére külön új bizonyíték nem készült. A többpéldányos cache-ellenőrzés meglévő kiadási bizonyítékból származik. A mutációs mérések és a szintetikus szolgáltatói tesztek hatóköre nem terjed ki az FK-02 és NFK-12 valódi szolgáltatói elfogadására. [Megismétlés](test-quality/README.md) · [Szakdolgozati kiegészítés](test-quality/THESIS_METHODS_ADDENDUM.md)
