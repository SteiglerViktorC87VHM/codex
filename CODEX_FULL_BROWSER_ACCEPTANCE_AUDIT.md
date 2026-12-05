# 22. fázis – Böngészős funkcionális elfogadás

A fejlesztési alap `06db89d65e6f0861199e8156d318115418057cae`. Az eredeti összehasonlítás alapja `17448fed178cc643058b9709cd25116f9a380369`. Az ellenőrzés Chromium 156, Node 24, production Next.js és lefordított NestJS mellett futott. Az alkalmazás és a HTTP E2E külön szintetikus PostgreSQL 15 adatbázist és Redis 7 példányt használt. A leveleket Mailpit fogadta, a böngészős csomag korlátozta a nem helyi hálózati kéréseket. A backend helyi futtatási konfigurációval indult, a hosted TLS-beállításokat ez a próba nem fedi.

## AUD-117 – Útvonalak, esetek és bizonyíték

Mind a 38 App Router oldal jelen van az eredeti és a jelenlegi commitban. A Chromium a jelenlegi ág mind a 38 oldalán elérte a felület azonosítható tartalmát. A kezdőoldal alapján a bolt nyilvános belépője eredetileg is slugot használt. UUID a termékrészlet és a checkout tartalékágán támogatott. A leltár megkülönbözteti a jelen lévő, részleges, szolgáltatófüggő és hiányzó funkciókat. Az eredeti menük, mezők és API-műveletek teljes régi–új interakciós összehasonlítása nyitott. [Mátrix](CODEX_FUNCTIONAL_ACCEPTANCE_MATRIX.csv)

| Útvonalcsoport | Oldalak |
| --- | --- |
| Nyilvános platform | `/`, `/login`, `/forgot-password` |
| Fiók és beállítások | `/customer/dashboard`, `/customer/profile`, `/customer/orders/[orderId]`, `/settings` |
| Áruház | `/shop/[storeId]`, `/shop/[storeId]/product/[productId]`, `/shop/[storeId]/checkout` |
| Boltlista és nyitás | `/stores`, `/stores/new` |
| Boltkezelés, `/stores/[storeId]` alatt | Áttekintő, `edit`, `builder`, `products`, `products/new`, `products/[productId]/edit`, `orders`, `orders/[orderId]`, `coupons`, `team`, `plugins`, `marketplaces`, `marketing`, `reviews`, `audit-logs` |
| Platform, `/admin` alatt | Dashboard, `users`, `stores`, `products`, `categories`, `pages`, `coupons`, `plugins`, `reviews`, `notifications`, `webhooks` |

A CSV 146 tételt tartalmaz, ebből 142 meglévő vagy környezethez kötött műveletcsoport és 4 jelenleg hiányzó funkció. A 142-ből 80 kapott végrehajtott elfogadási bizonyítékot (56,3%), köztük 79 böngészős eset és egy PostgreSQL HTTP-próba. Az önálló új Chromium-csomag 42 esete sikerült. A teljes leltárban 73 PASS, 7 FIXED, 56 NOT TESTED, 6 BLOCKED és 4 NOT IMPLEMENTED szerepel. A megnyitási próbák és a módosító műveletek külön esetek. A korábbi HTTP-bizonyíték önmagában nem minősít böngészős esetet sikeressé.

| Szerepköri csoport | Sikeres / vizsgálható eset |
| --- | ---: |
| Vendég | 5 / 8 |
| Vásárló | 6 / 12 |
| Nyilvános bolt vendég vagy vásárló | 10 / 18 |
| Hitelesített fiók közös preferenciái | 1 / 4 |
| Kizárólag bolttulajdonosi eset | 7 / 10 |
| Tulajdonosi és jogosultsághoz kötött delegált eset | 34 / 56 |
| Platformadminisztrátor | 17 / 29 |
| Több szerepet vagy külön tesztkörnyezetet igénylő keresztmetszet | 0 / 5 |

A tulajdonosi és delegált közös sorok a ténylegesen használt szerepet az eset leírásával és a hivatkozott csomaggal azonosítják. A teljes szerepköri keresztszorzat nyitott.

## AUD-118 – Rendszernaplók elérése

A beállításokból indított naplóművelet az admin dashboardra navigált egy figyelmen kívül maradó query paraméterrel. A hivatkozás most a `/admin/webhooks` útvonalat nyitja. A rendszeres Chromium-csomag belépés után ezt a hivatkozást követi és ellenőrzi a naplócím megjelenését. [Javítás](https://github.com/SteiglerViktorC87VHM/codex/commit/2d9ba7e69f20509a47f389646e265bc1913501d6)

## AUD-119 – Keskeny rendelési nézetek és storefront

320 px-en a rendeléstörténet 367 px, a storefront 362 px széles dokumentumot adott. A rendelés hosszú azonosítói tördelhetők maradtak. A rendelésrészletek címe, tételei és összegzése elfér, a nyilvános bolti fejléc kosárgombja elérhető. A kiemelt kezdő-, vásárlói és publikus vásárlási nézeteket 320, 390, 768, 1024, 1440 és 1920 px szélességen ellenőriztem. Az érintéses Builder-próba Chromium-emulációt használ.

## AUD-120 – Analitika sikertelen betöltése

A hibás válasz korábban alapértelmezett vagy mintaadatként jelenhetett meg. A javítás betöltési állapotot, jogosultsági tiltást és újrapróbálható hibát jelez. A böngésző 503 és üres JSON esetén ellenőrizte a hibaüzenetet, a mérőszámok elrejtését és az újrapróbálás után a tényleges PostgreSQL-adat megjelenését. A normál analitika kérésformája megmaradt.

## AUD-121 – Adminisztrátori felhasználószerkesztő

Axe névtelen mezőt és kontraszthibákat jelzett. Az Escape korábban nyitva hagyta a panelt. A szerkesztő az alkalmazás meglévő dialógusát használja, a név és a szerepkör felirata a mezőhöz kapcsolódik, és az Escape visszaadja a fókuszt. Chromiumon a próbafiók keresése, szerepkörének módosítása, a törlési megerősítés visszavonása, a megerősített törlés és a törlés utáni 404 ellenőrzött. A törölt próbafiók azonosítójára végzett közvetlen PostgreSQL-ellenőrzés nulla sort adott. Az axe-csomag a termék, egyedi terméktéma, kupon, kezdőlap, vásárlói dashboard és admin szerkesztő nézeteit vizsgálta. Fizikai eszközzel és képernyőolvasóval további ellenőrzés szükséges.

## AUD-122 – Közös új kategóriát használó párhuzamos termékmentések

A nagy katalógus felépítésekor egy új bolti kategória párhuzamos mentése HTTP 500-at okozott. A PostgreSQL-teszt megvárta, míg a nyolc kérés ugyanazt a hiányzó kategóriát olvassa. A javítás után valamennyi kérés 201-et ad, nyolc termék egy kategóriát használ, az idegen boltban nem keletkezik kategória. A PostgreSQL egyediségi hibája után a szolgáltatás ugyanazon bolt és slug kategóriáját olvassa vissza. Sémaváltozás nem történt.

## AUD-123 – Kritikus műveletek és záró regresszió

- **Builder és storefront.** Mind a nyolc implementált blokk hozzáadása, beágyazott szerkesztés, billentyűzetes mozgatás és érintéses paletta működött. Az offline vázlatot, 409 konfliktust, újraalapozást, undo/redo-t, elvetést és jogosultság-visszavonást a külön vázlatcsomag ellenőrizte. Az összetett boltban 105 terméket tartalmazó rács és egy második rács, egyedi téma és két, menüvel összekötött oldal jelent meg. A Builder második választóoldaláról keresésre váltva is megmaradt a kijelölés. A publikus, célzott lekérések 100 és 5 azonosítót tartalmaztak, a másik bolt terméke nem jelent meg. A VIDEO és REVIEWS konfiguráció tárolható, külön megjelenítő nincs.
- **Rendelés és levelek.** Vendég és bejelentkezett utánvét, rendelés-visszaigazolás és jelszó-visszaállítás helyi Mailpittel. Elveszett válasz és dupla kattintás mellett a meglévő Chromium-csomag ugyanazt a rendelésazonosítót látta. A külön belépett utánvétes eset PostgreSQL-ellenőrzése egy rendelést, egy tételt, egy egység fogyását, egy idempotenciarekordot, kupon nélküli és kártyás fizetési szándék nélküli készpénzes rendelést igazolt. [SQL-próba](Backend/test/browser-acceptance-checkout.sql)
- **Jogosultság és szolgáltatások.** A delegált termékműveletek, csapattagság és visszavonás, adminisztrátori szerepkör és törlés, a bolt auditválasztója, szintetikus plugintelepítés és maszkolt kulcs, a helyi piactéri XML és helyi marketingkampány ellenőrzött. Az összes törlési és szűrési kombináció, a végigfutó böngészős Stripe/Billingo mock és a szolgáltatói elfogadás a mátrixban nyitott.
- **Konzol és hálózat.** Az önálló elfogadási futás a figyelt folyamatokban nem jelzett JavaScript-kivételt, React-hidratációs hibát vagy nem várt CSP-sértést. Az utánvétes próbák külső Stripe-szkriptjét a hálózati elzárás megállította. UUID-s checkoutnál a slug-próba 404-e után az azonosító szerinti kérés sikerült. A megszakításokat, a késleltetett kérést és a Builder mentési hibáit célzott csomagok ellenőrizték. Az infrastruktúra-kiesés teljes böngészős mátrixa nyitott.
- **Környezet és csomagok.** 72 backend egységtesztcsomagban 1734 teszt, PostgreSQL–Redis E2E-ben 46 teszt és 138 érintett regisztrált HTTP-végpont, továbbá 27 frontend Node-teszt sikerült. Mindkét production build és TypeScript-ellenőrzés, mindkét meglévő Chromium-csomag, a Builder-vázlatpróba, a kibővített axe-csomag, a nyolc migráció alkalmazása, megismétlése és sémaellenőrzése sikerült. Mindkét production npm audit nulla sérülékenységet jelzett. Firefox és WebKit telepítését a hálózati szolgáltatás 403 válasza akadályozta.

A helyi és kézi GitHub Actions reprodukciós útmutató az [elfogadási tesztben](MANUAL_ACCEPTANCE_TEST.md#22-fázis--böngészős-elfogadási-futás) található. A képernyőképek és a JSONL-eredmények CI-artifactba kerülnek. A hibatrace szintetikus munkamenetadatot tartalmazhat, és csak kifejezett helyi kapcsolóval készül.

## 23. fázis

A 23. fázis 25 korábban nyitott elfogadási esetet igazolt. A böngészős és adatbázisos bizonyíték, valamint a nyitott esetek az [elfogadási jelentésben](CODEX_BROWSER_ACCEPTANCE_COMPLETION.md) és a [tesztmátrixban](CODEX_FUNCTIONAL_ACCEPTANCE_MATRIX.csv) követhetők.

## 24. fázis

A célzott Chromium- és PostgreSQL-elfogadás eredményei, a delegált kuponkezelés és az adminoldalak boltszűrésének javítása, valamint a nyitott esetek a 24. fázis jelentésében követhetők. [Elfogadási jelentés](CODEX_BROWSER_ACCEPTANCE_FINAL.md) · [Tesztmátrix](CODEX_FUNCTIONAL_ACCEPTANCE_MATRIX.csv)
