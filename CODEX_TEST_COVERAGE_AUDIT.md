# 18. fázis – Kritikus tesztlefedettség és regressziós védelem

Kiindulás `1462e407cdb2825f1e9462e13312b02020d50b79`. A kiindulási és végső backend mérés azonos Jest instrumentálással, Node 24.22.3 alatt történt. A HTTP-próbák PostgreSQL 15 és Redis 7 szintetikus példányokat használtak. A Chromium 156 futások Next.js production builden, érvényesített CSP-vel és helyi Mailpittel futottak.

## AUD-094 – Lefedettség és tesztrétegek

| Backend egységteszt-mérés | Kiindulás | Végső |
|---|---:|---:|
| Statements | 64,94% (4118/6341) | 65,49% (4159/6350) |
| Branches | 65,60% (3330/5076) | 66,04% (3359/5086) |
| Functions | 53,37% (475/890) | 54,20% (483/891) |
| Lines | 66,10% (3659/5535) | 66,73% (3700/5544) |

A kritikus backend szolgáltatások és verziókezelő fájlok Jest-sor- és áglefedettsége. A számok az egységteszt-rétegből származnak. Az alacsony értékű szolgáltatások egy része a PostgreSQL integrációs csomagban kap érdemi ellenőrzést.

| Szolgáltatás | Sor előtte → utána | Ág előtte → utána |
|---|---:|---:|
| Auth | 95,23 → 95,23% | 86,36 → 86,36% |
| Store | 17,17 → 41,66% | 16,12 → 36,89% |
| StoreTeam | 80,86 → 80,86% | 68,34 → 68,34% |
| Product | 72,44 → 72,44% | 57,47 → 57,47% |
| Category | 70,42 → 70,42% | 51,47 → 51,47% |
| Coupon | 96,12 → 96,12% | 92,11 → 92,11% |
| Order | 93,42 → 93,42% | 88,03 → 88,03% |
| Component | 62,16 → 62,16% | 58,00 → 58,00% |
| Builder-revízió | 38,09 → 100,00% | 0,00 → 100,00% |
| Page | 78,87 → 78,87% | 75,92 → 75,92% |
| Plugin | 100,00 → 100,00% | 90,24 → 90,24% |
| InstalledPlugin | 98,38 → 98,38% | 87,87 → 87,87% |
| Notification | 14,13 → 14,13% | 17,39 → 17,39% |
| Invoice | 99,03 → 99,03% | 84,84 → 84,84% |
| InvoiceRecovery | 97,36 → 97,36% | 91,02 → 91,02% |
| Stripe HTTP-vezérlő | 98,26 → 98,26% | 90,90 → 90,90% |
| Stripe provider | 96,49 → 96,49% | 92,10 → 92,10% |
| WebhookEvent | 78,83 → 78,83% | 80,64 → 80,64% |
| Analytics | 0,00 → 0,00% | 0,00 → 0,00% |
| AuditLog | 88,37 → 88,37% | 73,07 → 73,07% |
| Katalóguscache | 72,09 → 72,09% | 48,71 → 48,71% |
| Katalóguscache interceptor | 94,44 → 94,44% | 91,66 → 91,66% |

A Stripe callbacket, elérhetőséget, fizetési állapotátmenetet és webhookokat célzott provider-mockok és a meglévő PostgreSQL-tesztek fedik. Az analitika valós PostgreSQL-összegek és tenantelkülönítés mellett fut. A 85–90%-os áglefedettségi cél több szolgáltatásnál nyitott. A Store- és Component-könyvtárban több adatbázisos ág, a Notification területen a régebbi és lapozott utak kombinációi, az Analytics területen a közvetlen egységtesztek igényelnek további munkát.

A frontend meglévő Node tesztfuttatója és production Chromium-rétege megmaradt. Az egységtesztekkel közvetlenül elért `src` fájlok száma 6 → 10. A tesztelt fájlokon a sor-, ág- és függvényarány rendre 96,47 → 97,66%, 86,67 → 88,84% és 92,31 → 94,44%. A hitelesített kliens, a checkout-kísérlet és a kuponajánlat soraránya 100%, ágértékei 72,73%, 83,33% és 96,00%. Ez a Node alatt importált modulok coverage-e. A komponensek szerepneveit, fókuszát, aszinkron viselkedését, valamint a valós HTTP- és IndexedDB-integrációt Chromium vizsgálja.

## AUD-095 – HTTP-útvonalak és boltlétrehozás

A PostgreSQL HTTP-csomag **131/136 → 136/136** alkalmazásútvonalat érintett. A nevező a Nest regisztrált HTTP-útvonalai, a számláló a Supertest-futtatás során megfigyelt metódus és teljes útvonalminta metszete.

| Újonnan megfigyelt végpont | Ellenőrzött szerződés |
|---|---|
| `POST /user` | Vendégregisztráció, hibás e-mail, duplikáció, jelszó nélküli válasz, utána valódi belépés |
| `POST /store` | Vendég és vásárló elutasítása, hibás név, tulajdonosi siker, tartós tulajdonos és téma, név- és slug-konfliktus |
| `GET /page/store/:storeId` | Publikus tenant szerinti oldallista, ismeretlen típusú azonosító elutasítása |
| `GET /product/store/:storeId` | Hitelesítést igénylő legacy tömb, célbolt, készlet- és kategóriamezők, `no-store` |
| `GET /product/:id` | Hitelesítést igénylő legacy részlet, 400/404, szűkített bolti válasz, friss készlet, `no-store` |

A névütközés külön slug mellett korábban eljutott az adatbázisig, és a PostgreSQL egyediségi hibája 500-as válaszként jelent meg. A mentés most a két ismert egyediségi constraint hibáját 409-re fordítja létrehozáskor és szerkesztéskor. Az egyéb adatbázishibák az eredeti hibakezelőhöz jutnak. Az egységteszt ellenőrzi a boltnyitási kapcsoló admin-kivételét is. A teljes útvonalérintés nem fedi egyenként valamennyi szerep, tenant, állapot és bemenet kombinációját. A meglévő delegálási és tokenvisszavonási mátrix lefutott. Chromiumban a tulajdonos a csapatkezelő felületen meghívta, majd eltávolította a munkatársat. A munkatárs korábban kiadott tokenje ezután megtagadott hozzáférést kapott a bolt termékkezeléséhez.

## AUD-096 – Checkout és munkamenet

A PostgreSQL-teszt a párhuzamos utolsó készletegységet, az azonos kulccsal ismételt rendelést, az eltérő címmel elutasított újraküldést, a szerverár használatát és a tartós tételsort együtt ellenőrzi. Az új böngészős esetben a szerver commitolta az utánvétes rendelést, a böngésző elvesztette a választ, majd ugyanazzal a kulccsal az eredeti rendelést kapta vissza. A készlet egy egységgel csökkent. A korábbi kupon, kártyás tesztmock, számlázási újrapróbálkozás, késedelmes vagy ismételt logisztikai esemény és készletfoglalás ellenőrzése megmaradt.

A hitelesített kliens a válaszdekódolás végén is ellenőrzi a megszakítást és a munkamenetet. Így egy régi munkamenet késve feldolgozott hibája, illetve egy közben megszakított sikeres válasz nem módosíthatja az aktuális felületet. A célzott hibafelismerési próbában az új teszteket a kiindulási klienssel futtattam egy elkülönített másolatban. Két teszt elbukott, a végleges kliens mindkettőt teljesítette. Az új egységtesztek bolti checkout-kulcsokat, kártyás állapotokat és a bolt-, kosár- vagy árváltozás miatt elévült kuponajánlatot is ellenőrzik.

## AUD-097 – Builder, cache és erőforrások

Az új Builder-egységteszt az utólagos PostgreSQL-revízióellenőrzés és a halasztott invalidálás sorrendjét védi. A frontend teszt a módosított és változatlan ágak viselkedését vizsgálja beágyazott blokk méretezésekor. A Chromium-vázlatpróba ellenőrzi a lejárt bejegyzés metaadatának és tartalmának törlését, valamint az offline visszaállítást, a párhuzamos lapokat, a 409-et, az undo/redo-t, a fiók- és boltelkülönítést. A meglévő Builder Chromium-próba lefedi a nyolc blokkot, a beágyazást és a szimulált kvótahibát.

A két backendpéldányos cache-próba Redis-only és Redis+LRU módban sikerült. Ellenőrizte az egyetlen hideg feltöltést, a visszagörgetést, a megmaradt régi kulcsokat, a Redis-kieséskori mentést, a PostgreSQL-ből friss termékárat és a hozzáférés visszavonását. Az alapértelmezett alkalmazáskatalógus-cache nélküli regresszió külön futott. A PostgreSQL TCP-proxy leállítása és lassítása után mindkét példány helyreállt. A 24 párhuzamos readiness kérés 503-at adott, a szimultán liveness mintában 113 sikeres válasz érkezett. Ezek rövid hibainjektálási próbák. A tartós terhelés a külön teljesítményscriptekben maradt.

## AUD-098 – Hozzáférhetőség és CI

A termékoldali kosárgomb felirata a bolt kiemelőszínéhez igazított kontrasztot kapott. A visszalépés és a képgaléria kezelői billentyűzettel azonosíthatók. A bolti és admin kuponűrlap mezői állandó nevet, a látható címkék kapcsolt vezérlőt kaptak. A 390 px-es axe-core 4.11.2 próbákban a termékoldal alapértelmezett és egyedi témával, továbbá mindkét kuponűrlap vizsgált állapota nulla sértést adott. A Chromium igazolta a valódi kuponlétrehozást és a megelőzött, későn válaszoló termékkeresés elvetését. Az automatizált minta a korábbi jelzéseket ellenőrzi, és nem teljes WCAG-tanúsítás.

A Verify workflow külön lépésben futtatja a buildet, a migrációt és a PostgreSQL HTTP-próbát, majd archiválja a coverage-összesítést és a HTTP-regressziós naplót. A több tucat HTTP-kérést végző jogosultsági mátrix saját 15 másodperces időkeretet kapott a helyben már megfigyelt öt másodperces időtúllépés után. Az assertionök és a többi teszt időkerete megmaradtak. A CSP enforcement, a Builder-vázlat és a célzott axe-core próba a Chromium-szakaszban fut. A hosszú teljesítmény- és hibainjektálási mérések külön parancsok maradtak. A Jest és a Node tesztfuttító működéséhez nem kellett új alkalmazásfüggőség.

## Végső helyi regresszió

| Ellenőrzés | Eredmény |
|---|---|
| Backend unit coverage | 68 → 69 csomag, 1717 → 1724 teszt. Mért idő 28,5 → 35,1 s |
| PostgreSQL–Redis E2E | 40 → 42 teszt, 12,6–15,7 s |
| Frontend unit | 13 → 25 teszt, Node coverage esetén kevesebb mint 1 s |
| Chromium | Mindkét meglévő csomag, Builder-vázlat, axe és kuponfolyamat, csapatmeghívás és visszavonás, valamint 101 termékes többcsomagos storefront-rács |
| Build és típusellenőrzés | Mindkét production build és TypeScript-ellenőrzés sikerült |
| Migráció | 7 meglévő migráció friss sémán, ismételt futás elvégzendő migráció nélkül, egyező séma. Sémaváltozás nem történt |
| Production függőségek | Frontend 0 tétel, backend 4 korábbról ismert közepes `glob`-láncbeli tétel |

A külső Stripe és Billingo hozzáférés, a szolgáltatói DNS és időzítés, a hosztolt Redis/PostgreSQL failover és a teljes képernyőolvasós mátrix külön elfogadást igényel. A külső rendszerekre a helyi csomag nem küldött terhelést.

## Reprodukció

A backendben `npm run test:cov -- --runInBand --coverageReporters=json-summary --coverageReporters=text-summary` és a migrált szintetikus adatbázissal `E2E_ROUTE_REPORT=1 npm run test:e2e -- --runInBand`. A frontend könyvtárban `node --test --experimental-test-coverage --test-coverage-include='src/**' test/*.test.mjs`, majd a Verify workflow-ban rögzített Chromium-parancsok. [Verify workflow](.github/workflows/verify.yml) · [Kiadási feltételek](CODEX_RELEASE_CHECKLIST.md)


## 19. fázis

Az aktuális 1728 backend és 27 frontend egységtesztet, 43 PostgreSQL–Redis E2E-tesztet, a megőrzött 136/136 útvonal-érintettséget és a lefedettségi trendet az AUD-104 dokumentálja. [Aktuális kódminőségi audit](CODEX_FINAL_CODE_QUALITY_AUDIT.md)

## 20. fázis

Az AUD-106 a visszavont író jogokat, az AUD-110 az elkülönített Redis-limitet és az új lefedettségi állapotot rögzíti. [Aktuális audit](CODEX_REMAINING_IMPROVEMENTS_AUDIT.md)

## 22. fázis

A [22. fázis](CODEX_FULL_BROWSER_ACCEPTANCE_AUDIT.md) a kritikus Chromium-csomagokat kibővítette, és külön indítható böngészős elfogadási csomagot vezetett be.

## 28. fázis

A teljes backend Jest-mérés ág-lefedettsége 65,60%-ról 66,66%-ra nőtt. A frontend 11 betöltött unit forrásfájlján 86,58%-ról 88,54%-ra nőtt. A helyi regresszióban 1 748 backend unit, 52 PostgreSQL–Redis E2E és 30 frontend unit teszt ment át, 138/138 megfigyelt HTTP-végponttal. A visszavont és eltávolított munkatárs korábbi munkamenetét íróműveletenként vizsgáltuk. [Mérési hatókör és modulok](CODEX_FINAL_TYPE_SAFETY_AND_COVERAGE_AUDIT.md) · [Jogosultsági mátrix](CODEX_CRITICAL_PERMISSION_MATRIX.csv)

## 29. fázis

Az AUD-174–180 a záró típusbiztonsági javításokat, az aktuális lint- és lefedettségi mérést, a célzott regressziót és a projektgazdai kiadási előfeltételeket rögzíti. [Kiadási jelentés](CODEX_FINAL_RELEASE_PREPARATION.md)
