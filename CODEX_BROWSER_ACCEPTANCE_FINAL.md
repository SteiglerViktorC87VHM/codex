# 24. fázis – Böngészős funkcionális elfogadás

Kiindulás: `e8857da265688fbc7fbf6067e2b0ebf43498aa93` a `codex/audit-phase-3` ágon. A tesztmátrix 146 eredeti azonosítója és a 136 helyi esetből álló összehasonlítási alap megmaradt. Az eredeti forrás összevetési pontja `17448fed178cc643058b9709cd25116f9a380369`. [Tesztmátrix](CODEX_FUNCTIONAL_ACCEPTANCE_MATRIX.csv) · [Előző fázis](CODEX_BROWSER_ACCEPTANCE_COMPLETION.md)

| Állapot | 23. fázis | 24. fázis |
| --- | ---: | ---: |
| PASS | 94 | 105 |
| FIXED | 11 | 12 |
| FAIL | 0 | 0 |
| NOT TESTED | 31 | 19 |
| BLOCKED | 6 | 6 |
| NOT IMPLEMENTED | 4 | 4 |

A kiindulási 31 nyitott esetből 12 lezárt. A helyi igazolt lefedettség 117/136, azaz 86,0%. A részleges altesztek nem változtatták meg a szülőeset állapotát.

## AUD-131 – Delegált hozzáférés és kuponkezelés

A böngésző korábban jogosultság nélkül is megjelenítette a kuponűrlapot, miközben az API elutasította a listát. A kuponoldal most a meglévő termékkezelési kaput használja. A lista sikertelen betöltése látható és újrapróbálható. A bolti jogosultsági szabály és az API változatlan.

| Művelet | Sima csapattag | Termékes jog | Összetett jog | Törölt szerepkör | Idegen bolt |
| --- | --- | --- | --- | --- | --- |
| Termékkezelési hozzáférés | 403 | 204 | 204 | 403 | 403 |
| Kuponok listája | 403 | 200 | 200 | 403 | 403 |
| Rendelések listája | 403 | 403 | 200 | 403 | 403 |
| Telepített pluginok listája | 403 | 403 | 200 | 403 | 403 |
| Auditnapló | 403 | 403 | 200 | 403 | 403 |
| Marketing állapota | 403 | 403 | 200 | 403 | 403 |
| Csapattagok listája | 403 | 403 | 200 | 403 | 403 |
| Builder elérhetősége | 403 | 403 | 403 | 403 | 403 |

A tulajdonos a felületen hozta létre és törölte a szerepköröket. A tagsági szerepkör módosítása eltávolítással és új meghívással történt az API-n. A delegált eredeti munkamenetével a már kitöltött kuponűrlap elküldésére 403 érkezett. A böngésző jelezte a hibát, a beírt kód megmaradt, a PostgreSQL-ben egyetlen kupon sem keletkezett, a tag szerepköre pedig NULL lett. Az oldalt frissítve a kuponkezelés zárolt. Külön rendeléskezelő szereppel a saját bolt számlastátusza 200, az idegené és a visszavonás utáni lekérés 403. A teljes kiosztási, íróműveleti és fizetési mátrix nyitva. [Chromium-próba](Frontend/modular-ecommerce/test/browser-final-acceptance.cjs)

## AUD-132 – Adminoldalak és kategóriák

Az adminoldalak boltfiltere korábban minden boltot lekért. A szűrő most a meglévő `GET /page?storeId=…` API-t használja. A boltváltás megszakítja az előző lekérést. Az oldalszerkesztő a közös, billentyűzettel kezelhető dialógust használja. Egy helyi futásban a globális és a szűrt JSON-törzs 1083 és 221 bájt volt. A teszt a kiválasztott bolt rekordazonosítóit közvetlenül a PostgreSQL-ből hasonlítja össze. A globális válaszméret az izolált adatbázis tartalmától függ.

A Chromium ellenőrizte a név- és slugkeresést, az üres kategóriatalálatot, a boltválasztót, a kötelező mezőt, a szerkesztést, az újratöltést, a törlés megszakítását és megerősítését. A létrehozás az implementált admin API-val történt. A boltok adatainak elkülönítését módosítás és törlés után PostgreSQL igazolta. Szintetikus rekordra a közönséges felhasználó törlési kérelme 403, az érvénytelen adminazonosító 400 volt. Külön kategórialétrehozó űrlap és lapozó nincs az adminoldalon. [Chromium-próba](Frontend/modular-ecommerce/test/browser-final-acceptance.cjs)

## AUD-133 – Rendeléslista

Tulajdonosi és delegált böngészőlap a PostgreSQL-lel egyező sorrendben adta vissza mind a 31 saját rendelést, 30+1 bontásban. A visszalapozás, üres lista és a másik bolt rendelésének kizárása sikerült. A bolti kereső és állapotszűrő az eredeti és a jelenlegi felületen hiányzik. A szűréseket is magában foglaló H-ORDERS-FILTER státusza nyitott. [Chromium-próba](Frontend/modular-ecommerce/test/browser-final-acceptance.cjs)

## AUD-134 – Pluginéletciklus és konfiguráció

Chromiumban a szintetikus API-kulcsos plugin telepítése, letiltása, engedélyezése, archiválása, visszaállítása, újraaktiválása és újratelepítése megtörtént. A bolti eltávolítás a létező HTTP API-n futott. Archivált plugint a piactér elrejtett, az API 409-cel utasította el a telepítését. Az archiválás mindkét telepítést letiltotta, az újratelepítés csak a kijelölt boltot érintette. A bolti módosítások előtt és után a másik bolt telepítése azonos maradt.

A böngésző csak a két deklarált mezőt mutatta. Újratöltéskor a titkos értéket üres jelszómező és mentett állapot jelezte. A publikus érték változtatása megőrizte a korábbi titkot és az elrejtett mezőt. Az explicit csere a friss titkot tárolta. A PostgreSQL-ben AES-256-GCM boríték volt, amely a tesztkulccsal a várt értékre dekódolódott. A túl hosszú konfiguráció 400, a jogosultság-visszavonás után nyitott lapon elküldött frissítés 403 volt. A mezőtérkép nélküli ismeretlen legacy pluginek külön blokkolt esetben maradtak. [Chromium-próba](Frontend/modular-ecommerce/test/browser-final-acceptance.cjs) · [HTTP-regresszió](Backend/test/app.e2e-spec.ts)

## AUD-135 – Fiók és preferenciák

A vásárlói beállítások között a globális és bolti leiratkozás, a nyelv, időzóna, pénznem és rendelési riasztás mentése és visszatöltése igazolt. A globális kapcsoló kikapcsolásakor a boltonkénti választás megmaradt. A bolttulajdonosi két riasztás is megmaradt újratöltés után. A PostgreSQL igazolta mindkét fiók állapotát. A tényleges értesítési hatás és lokalizáció külön nyitott.

A saját fiók törlése a meglévő HTTP végponton megtörtént. Idegen felhasználó 403-at kapott, a törölt fiók eltűnt az adatbázisból, két aktív munkamenet ugyanazon védett végponton 401-et kapott. A böngészős törlés továbbra sem elérhető a vásárlói profilban. [Chromium- és HTTP-próbák](Frontend/modular-ecommerce/test/browser-final-acceptance.cjs)

## AUD-136 – Többéves analitika

Az üres bolt grafikonján megjelent a „Nincs adat” felirat. Az ISO-dátumú grafikonon a 2023–2025 közötti napok és a szökőnap külön pontot adtak. A böngésző által lekért összegek a PostgreSQL napi összesítésével egyeztek. A visszavont és az idegen bolti rendelés kimaradt. A globális növekedési grafikon többéves kumulált felhasználó- és boltszámai is egyeztek az önálló SQL-számítással, a szökőnap címkéje látszott. Az üres platform nézet további igazolása nyitott.

## AUD-137 – Külső és nyitott elfogadás

A nyitott böngészős és részben implementált esetek eredeti azonosítóval szerepelnek a CSV-ben. Külön nyitott a fizetési jogosultsági mátrix, a teljes rendelésállapot-gép, a fennmaradó adminfelületek, termék- és Builder-variációk, a marketinghatás, a böngészős kiesési mátrix és a dinamikus paritás. A hat blokkolt eset kiadási feltételei elkülönítve maradtak. A négy eredetileg sem implementált funkció állapota változatlan.

A két alkalmazásjavítás meglévő végpontokra és ugyanarra a tenantmodellre épül. A 23. fázis forrásalapú leltára szerint a bolti rendeléskereső, az állapotszűrő és a vásárlói fióktörlő felület az eredeti verzióban sem szerepelt. A 24. fázis nem végezte el a teljes dinamikus paritásvizsgálatot. [Eredeti összevetés](CODEX_BROWSER_ACCEPTANCE_COMPLETION.md#aud-130--eredeti-változat-fennmaradó-esetek-és-regresszió)

| Eredeti felület | Eredeti és jelenlegi művelet | Célzott eltérés |
| --- | --- | --- |
| Globális Oldalak | Szerkesztés és törlés, cím és slug, `PATCH/DELETE /page/:id` | A közös boltválasztó a meglévő `GET /page?storeId=…` szűrőt használja. Az űrlap fókuszkezelést és társított címkéket kapott. |
| Bolti kuponok | Létrehozás, szerkesztés, kuponkód, kedvezmény, `GET/POST /coupon/store/:storeId` és `PATCH/DELETE /coupon/:id` | A felület megnyitása a szervertől ellenőrzi a termékkezelési engedélyt. |
| Integrációk & API | Telepítés, kapcsoló és beállítások, `POST/PATCH /installed-plugins` | A korábbi biztonsági változtatások a titkos és nem deklarált értékeket kihagyják a kezelői válaszból. |
| Admin értékelések | Jelentettek szűrője, elutasítás, jóváhagyás, törlés | A jelenlegi lapozott API tenant-szűrését és a logikai törlést a 24. fázis igazolja. |

Az eredeti Next fejlesztői példányon és a jelenlegi production builden is megnyílt a szintetikus adminoldal. A címet és a slugot mindkét űrlap megjelenítette. A címszerkesztés és a megerősített törlés mindkét példányban HTTP 200-at adott, és a lista a megfelelő állapotot mutatta. A boltszűrő paraméterét a jelenlegi kliens továbbította. Az eredeti production build ismert Suspense-hibája miatt a teljes dinamikus összevetés nyitva maradt.

## AUD-138 – További adminműveletek

- **Boltok.** Tulajdonos- és boltazonosító szerinti szűrés, slugkeresés, üres találat, űrlapvalidáció, névmódosítás, újratöltés és mindkét törlési ág. A célbolt rendelései a megerősített törléssel megszűntek. A másik bolt megmaradt.
- **Termékek.** Boltszűrés, névkeresés, üres találat, 30+1 lapozás, kötelező mező, ár, akció előtti ár, készlet, újratöltés és mindkét törlési ág. A céltermék törlődött, az idegen termék változatlan.
- **Kuponok.** Boltszűrés és üres lista, túl magas százalék elutasítása, létrehozás, szerkesztés, deaktiválás, újratöltés és mindkét törlési ág. Az idegen bolt kuponja változatlan.
- **Értékelések.** Boltszűrés, 30+1 lapozás, csak jelentettek, üres lista, elutasítás, jóváhagyással törlés és közvetlen admin törlés. A törlések PostgreSQL-ben logikai törlésként jelentek meg, az idegen értékelés megmaradt.

## AUD-139 – Tényleges helyi kiesés

A szintetikus fiók a PostgreSQL- és Redis-konténer külön leállítása előtt és után be tudott jelentkezni ugyanabban a Chromiumpéldányban. Leállított Redis mellett a bejelentkezés HTTP 503-mal elutasítva, leállított PostgreSQL mellett HTTP 500 és látható hibaüzenet. A kitöltött jelszómező mindkét hibánál megmaradt. Hibás válasz után a böngészőben nem keletkezett hitelesítési token. A szolgáltatások újraindítása után ugyanaz az űrlap HTTP 201-et kapott és megnyílt a vásárlói felület. A többi kritikus oldal tényleges kiesési kombinációi nyitva maradtak. [Kézi reprodukció](MANUAL_ACCEPTANCE_TEST.md#elkülönített-bejelentkezési-kieséspróba)

## AUD-140 – Admin fiók- és naplókezelés

A felhasználólista boltra, e-mailre, névre és rangra szűrt. Az üres találat és a 30+2-es lapozás egyezett a PostgreSQL-lel. A szintetikus felhasználó mindhárom platformrangra állítása, a név megőrzése újratöltés után, a régi token elutasítása és mindkét törlési ág igazolt. Az idegen bolt tulajdonosi rekordja változatlan maradt.

A webhooklista 50+1 szintetikus eseményen lapozható. A részlet megjelenítette a megengedett státuszmezőt, a tárolt titok kimaradt. A belépési nézetben együttesen működött a sikeresség, e-mail, város és IP szerinti szűrés, valamint az üres eredmény és a User-Agent részlete. Ez a lista korlátozott elemszámmal működik, saját lapozó nélkül. Nem adminisztrátori lekérésre 403 érkezett.

## Környezet és regresszió

Elkülönített PostgreSQL 15, Redis 7, Mailpit, loopback API és frontend, Node.js 24 és Chromium. Az új böngészős futásban a címezhető szolgáltatások csak helyi fixture-ek. A fázis alkalmazásváltozásai két frontend kezelőoldalt érintenek. Adatbázis-migráció nem készült. Megismételt migráció és sémaellenőrzés sikerült.

- Backend: 72 egységtesztcsomag, 1734 teszt. PostgreSQL–Redis E2E: 46 teszt és 138 megfigyelt HTTP-útvonal.
- Frontend: 27 egységteszt, a helyi Chromium akadálymentességi csomagja és a Builder-vázlatpróba sikeres.
- Mindkét production build és TypeScript-ellenőrzés sikeres.
- Production audit: frontend 0 találat, backend 5 alacsony súlyosságú, jelenleg javítás nélküli tranzitív `minimatch` találat. Mindkét magas súlyossági küszöbbel futó ellenőrzés sikeres.
- A külön Firefox és WebKit munkafolyamat a fejlesztési ágról még nem regisztrálható a GitHub alapértelmezett ágában. A Verify kézi kompatibilitási bemenete az adott fejlesztési commiton ténylegesen elindította mindkét motort. Az első kompatibilitási próbák hibával zárultak. [Firefox](https://github.com/SteiglerViktorC87VHM/codex/actions/runs/47569971414) · [WebKit](https://github.com/SteiglerViktorC87VHM/codex/actions/runs/47569971213)

## 25. fázis

A motoronkénti eredmények, a PostgreSQL-alapú rendelésállapot-mátrix és a nyitott elfogadási esetek a 25. fázis jelentésében követhetők. [Jelentés](CODEX_CROSS_BROWSER_AND_FINAL_ACCEPTANCE.md) · [Tesztmátrix](CODEX_FUNCTIONAL_ACCEPTANCE_MATRIX.csv)
