# 30–33. fázis – Kézi elfogadás és Builder-véglegesítés

Kiindulás `503e5546b41e1e7ec9f6d6b3dcbb5118dfa36d0d`. A `dot/builder-interactions` ág három egymásra épülő commitját a közös `codex/audit-phase-3` ág megőrizte. A Chromiumos fixture-próba valódi Next.js oldallal és szimulált HTTP-válaszokkal fut. A valódi PostgreSQL–Redis E2E és a szolgáltatói elfogadás külön bizonyíték. [Dot ellenőrzés](BUILDER_FOLLOWUP_VERIFICATION.md) · [Komponensmátrix](CODEX_BUILDER_COMPONENT_ACCEPTANCE.csv) · [Tételes MAN-követelménymátrix](CODEX_MAN_REQUIREMENTS.csv)

| Tétel | Eredeti hiba, reprodukció és ok | Módosítás és ellenőrzés | Commit | Állapot |
| --- | --- | --- | --- | --- |
| MAN-001 | Hosszú oldal szerkesztésekor a vászon és az oldalsáv közös görgetése mozgatta az alsó sávot. | A fejléc és az oldalsáv saját flex sort, a vászon önálló görgetőt kapott. A Chromium-próba 60 blokkal 1440, 768 és 390 px szélességen mérte a sáv pozícióját, az átfedés hiányát és a vászon görgetését. | `ac6fbda` | VERIFIED |
| MAN-002 | A Builder és a storefront különböző méret- és igazítási szabályokat érvényesített. | A `builder-layout.ts` közös termékrács- és szabad pozíciós beállításait mindkét felület használja. Az üres, feltöltött és beágyazott termékrácsnál 1440 és 390 px-en mind az 54 mért érték egyezett. A valós backenddel futó 1440 és 390 px-es próbán mind a 20 gyökérblokk és a 20 beágyazott pár azonos koordinátát, méretet, margót, belső térközt és igazítást adott. A próba azonos mentett tartalmat és tárolt szélességeket hasonlított össze. | `a2601cb`, `7a39fca`, `0ca6195` | FIXED |
| MAN-003 | Admin a boltok felől csak URL-módosítással jutott vissza. | A közös `stores/layout.tsx` az adminlinket a Kijelentkezés mellé teszi. Chromiumban asztali és mobil útvonal, valamint bolttulajdonosi kizárás igazolt. | `8448f60` | VERIFIED |
| MAN-004 | Kézbesített rendelés után a bolti hírlevélkapcsoló állapota félreérthető volt. A tárolt mező igaz értéke leiratkozást jelentett. | A feliratkozás pozitív jelentésű, a globális tiltás láthatóan megelőzi. A marketingfelület mutatja a címzetteket, a várakozási időt és a küldési eredményt. PostgreSQL-próba igazolta a 0 → 1 jogosult címzettet, a globális és bolti kizárást, deduplikációt és két párhuzamos kérésből egy küldést. A tulajdonos eredeti rekordja nem része a szintetikus vizsgálatnak. | `a2601cb`, `8448f60` | FIXED |
| MAN-005 | A rendelés részletes oldala kihagyta az API meglévő bolti projekcióját. | A név aktuális adata és kódolt slug-link megjelenik. Hiányzó bolti adatnál visszajelzés látszik, az elavult rendelésbetöltés megszakad. A hozzáférést a szerver meglévő rendeléstulajdonosi ellenőrzése és PostgreSQL-próbája, a linket Chromium ellenőrzi. Bolttörlésnél a jelenlegi törlési szerződés érvényes. | `a2601cb`, `8448f60` | FIXED |
| MAN-006 | A checkout nem használta a profil címadatait, teljes név külön mezőben nem volt. | Csak érintetlen űrlapmezőket tölt fel, a profilmentés külön marad. Fiókazonosító szerint újraindul a checkout állapota. Az egységpróba ellenőrzi a késve érkező adatot, a kézi törlést, nevet és irányítószámot. Chromiumban az előtöltés és a kézi szerkesztés átment. Külön lapról végzett fiókváltáskor az új fiók neve és e-mail-címe töltődött be, az előző fiók irányítószáma eltűnt. A megszakított hálózati kérés és a következő HTTP 503 után a kitöltött adatok és az ismételt kérés törzse megmaradt. | `a2601cb` | FIXED |
| MAN-007 | Az értékelési blokk hiányzott. | Rács, kiemelt és interaktív mód a meglévő Review modulból. A publikált blokk és tenantbiztos adatforrás igazolt. A rács, függőleges és vízszintes nézet, rendezés, oldalméret és megjelenítési kapcsolók menthetők. A Review ugyanazt a lapozott bolti termékválasztót használja, mint a termékrács. A közös panel tipográfiát, keretet, háttérszínt és térközt ad, a blokk saját kártyaszélességgel is rendelkezik. A kapcsolók összes kombinációja és a kiemelés nagy adatkészlettel még nyitott. | `a2601cb`, `a738088`, `7a39fca` | IN_PROGRESS |
| MAN-008 | Boltonként nem volt önálló értékelési oldal. | Nyilvános bolti útvonal, szűrés, lapozás, stabil dátum- és csillagrendezés, valódi átlagszám és csillageloszlás. A PostgreSQL-próba ellenőrzi a tenantot, a törölt sor kizárását és az érzékeny mezők hiányát. A saját, kézbesített vásárlásból választható termék és a szerveroldali írásvédelem E2E-próbája, valamint a böngészős létrehozás, szerkesztés és törlés átment. Az adminisztrátori moderáció bővített CI-próbáját a lezárási ellenőrzés külön követi. | `a2601cb`, `a738088`, `1721a7a` | IN_PROGRESS |
| MAN-009 | Nyolc komponens, több kategóriában hiányos tulajdonságpanel. | Mind a 20 komponens implementálva. A tíz új interaktív vagy vizuális blokk létrehozása és publikálása Chromiumban ellenőrzött. A haladó panel mértékegységeit, színeit és HTTPS-háttérképét szerveroldali engedélylista ellenőrzi. A videó HTML5-lejátszó, HTTPS-borítókép és WebVTT-felirat útját helyi médiával, bekapcsolt CSP mellett is vizsgáltuk. A közös műveletek kipróbált kombinációi a komponensmátrixban szerepelnek. Az egyedi vázlat-, réteg- és gyorsbillentyű-kombinációk részben igazoltak. | `a2601cb`, `18655ae`, `48f1291` | IN_PROGRESS |
| MAN-010 | Szélsőséges képaránynál túlméretezés és levágás jelentkezett. | A Builder és a storefront alapértelmezett képillesztése `contain`. 2400×600, 600×2400 és 48×48 PNG, desktop és mobil, újraméretezés és publikálás Chromiumban átment. Az eredeti méret, arányzár, automatikus méret, visszaállítás, `contain`, `cover`, `fill` és a kivágási pozíció elérhető. A logó, a beágyazott 600×2400 PNG és a 2400×600 termékkép átment. A termékkártya eredeti `cover` illesztése mindkét felületen és képernyőméreten megmaradt. | `7487859`, `a2601cb`, `f63ee27` | IN_PROGRESS |
| MAN-011 | Delete és több gyorsbillentyű hiányzott vagy ütközött az űrlapokkal. | Delete, Escape, Undo/Redo, duplikálás, másolás, beillesztés, kivágás és mentés. A vágólap fiókhoz és bolthoz kötött. Nagy, vissza nem állítható törléshez megerősítés kell. A billentyűk tiszteletben tartják a szövegbevitelt és a nyitott dialógust. Chromiumban a natív szövegtörlés, duplikálás, kivágás, beillesztés és visszavonás átment. | `862a19b`, `6a688dd` | FIXED |
| MAN-012 | Korábbi natív mozgatás és szabad elrendezési képességek hiányoztak. | Közös struktúra és szabad elhelyezés blokkra, pixeles méret, gyökér és doboz, hierarchikus rétegnézet, láthatóság, név és zárak. Chromium egérpróba mozgatást és méretezést, réteg-visszaállítást és mentést igazolt. Az opcionális rács és segédvonal elkészült. A mobil méret és pozíció, a tabletes elrejtés és az asztali érték megőrzése átment. Az új gyökér- és beágyazott komponensek strukturáltan indulnak. A pozícióváltás egérrel is működik a gyökéren és a dobozon belül, a menthető mód független a többi blokktól. A mentett régi abszolút gyerekek megőrzik az elrendezésüket. Két átfedő gyermek közül ugyanaz maradt elöl Builderben és storefronton asztali és mobil Chromiumban. | `7487859`, `a2601cb`, `6a688dd`, `a10624d` | IN_PROGRESS |

## Migráció és visszafelé kompatibilitás

A dot `1764100000008` migrációja a választható teljes név mezőt adja hozzá. Üres PostgreSQL 15 adatbázison kilenc migráció futott le, a sémaegyezés sikerült. Külön próba az első nyolc migrációval létrehozott adatbázist szintetikus fiókkal frissítette. A fiók változatlanul megmaradt üres teljes névvel. A kapcsolt bolt, kezdőlap és a régi abszolút beágyazott blokk JSON-ja is megmaradt. Az ismételt futás nulla függő migrációt jelzett. A név csak a saját profil részletes lekérésében jelenik meg. A Builder konfigurációi meglévő JSON mezőkben maradnak.

## Mérési és regressziós bizonyíték

- A `7a39fca` helyi ellenőrzésén 1 758 backend unit, 56 PostgreSQL–Redis E2E és 40 frontend teszt ment át. A két production build, a TypeScript és a Chromium Builder-próba is sikerült. A két production függőségi audit nulla ismert sérülékenységet jelzett. [Verify](https://github.com/SteiglerViktorC87VHM/codex/actions/runs/48914531700)
- A termékrács 54 koordináta- és méretpárja előtte legfeljebb 970 px, a javítás után 0 px eltérést mutatott. A mentett képernyőképek a közös munkatér `shared/p30-evidence` könyvtárában vannak. Az előtte forrás `503e554`, a javított mérés forrása `7a39fca`. [Mérőpróba](Frontend/modular-ecommerce/test/browser-builder-layout-parity.cjs)
- Helyi headless Chromium és PostgreSQL–Redis mellett két futás oldalanként 50, 200 és 500 blokkra. Egy szövegszerkesztés egy blokkot renderelt újra, húzás közben nulla React commit volt. A legnagyobb megfigyelt képkockaidő 16,8 ms. A resize 25,7–38,4 ms között adta a következő mért frissítést. Az 500 blokkos heap 7,4–7,8 MiB, a vázlat 51 834–66 905 bájt volt. Navigáció után nulla mentési timer és nyugalmi állapotban nulla nyitott kérés maradt. Ezek helyi minták, az összes új komponens együttes terhelése külön ellenőrzésre vár.

A záró, kétismétléses Builder-mintában a szövegszerkesztés továbbra is egy blokkot renderelt újra, miközben a húzás nulla React commitot okozott. A hat minta maximuma 33,3 ms volt. Az 500 blokkos heap 7,3–7,9 MiB, a vázlat 51 913–66 891 bájt volt. A nagyobb, explicit szabad elrendezésű tesztdobozzal az egérátméretezés 34,7–64,5 ms volt. A korábbi tesztdoboz méretét és elrendezési módját érintő eltérés miatt ez a resize-idő külön minta. A mentési timerek és a nyugalmi állapotban maradt kérések száma nulla volt.

Az 500 termékes storefront négy kezdeti API-válasza 2 147 bájt maradt. A betöltéskor idő előtt megjelenő lapozó elmozdulást okozott. A lapozó az első oldal betöltése vagy hibája után jelenik meg, és a következő oldalak közötti váltáskor elérhető marad. A betöltési állapot és a betöltött tartalom külön DOM-azonosítót kapott, így a React tartalomváltáskor nem használja újra az eltérő méretű betöltési elemet. Azonos 500 termékes mintán, két hideg és két meleg futásban platformonként a hideg asztali CLS 0,838 → 0,000, a lassított mobil CLS 1,031 → 0,000. Ezek helyi Chromium-mérések. A 625 értékeléses PostgreSQL-mintában a válasz legfeljebb 40 értékelést és 24 763 bájtot tartalmazott, a 16. oldal 25 rekordot adott. Nyolc párhuzamos klienskérés mellett 32 próba hibamentes volt, p50 37 ms, p95 146 ms.

## Windows migrációs belépési pont

A hiányzó kimenet hibamódja reprodukálható volt Linuxon a Windows-jelentésben szereplő belépési ponttal. Az inkrementális TypeScript-fordítás nulla kilépési kódot adott, miközben a megmaradt `tsconfig.build.tsbuildinfo` mellett a törölt `dist/database/run-migrations.js` nem épült újra. A Nest saját tiszta buildje helyreállította. A production konfiguráció teljes kibocsátásra váltott. Az npm build a migrációs és sémaellenőrző belépési pontot is ellenőrzi. A Verify Windows-job ugyanazt a hiányos kimeneti állapotot vizsgálja. A `0a1d668` futásán a Windows-job sikeres. [Windows Verify](https://github.com/SteiglerViktorC87VHM/codex/actions/runs/49000511018)

A haladó panelek és a médiaellenőrzés után a helyi regresszióban 1 774 backend unit, 56 PostgreSQL–Redis E2E és 40 frontend teszt ment át. A build és a TypeScript mindkét oldalon sikerült. A valódi API-val futó Builder-mátrix 20 blokk létrehozását, méretét, módváltását, duplikálását, törlését, beágyazását, publikálását és újbóli betöltését ellenőrizte. A Chromium vázlat-, akadálymentességi és kibővített kereskedői próbái is átmentek. A publikált komponenskészlet axe-vizsgálata három gyenge kontrasztú képaláírást jelzett. A Builder és a storefront egyaránt a blokk kontrasztszínét kapta, és az ismételt célzott vizsgálat nem talált eltérést. A két production függőségi audit nulla sérülékenységet jelzett.

## Érintett források és tesztek

| Tételek | Fő források | Ellenőrzés |
| --- | --- | --- |
| MAN-001, MAN-002, MAN-010–012 | Builder oldal, `BuilderBlock.tsx`, `BuilderResizeHandle.tsx`, `builder-layout.ts`, `builder-history.ts` és storefront oldal | `browser-builder-layout-parity.cjs`, `browser-builder-interactions.cjs`, `browser-builder-acceptance.cjs`, `builder-drafts.cjs` |
| MAN-003, MAN-005–006 | Store Layout, boltok listája, vásárlói rendelések, checkout és profilmodul | `browser-ui.cjs`, `checkout-profile.test.mjs`, rendelési E2E |
| MAN-004 | Marketingoldal, értesítési modul és fiókpreferenciák | Valós SQL és a delegált marketing böngészőpróbája |
| MAN-007–009 | `StoreReviews.tsx`, `BuilderVideo.tsx`, `BuilderContent.tsx`, komponens-, Review- és Store-modul | 20 blokkos böngészőmátrix, tenant- és űrlap-E2E, stílus- és médiavalidálás |

## Manuális átvétel

A komponensenkénti korlátozásokat és a ténylegesen lefuttatott próbákat a komponensmátrix rögzíti. A követelménymátrix `VERIFIED` sora közvetlen tesztbizonyítékot jelöl. A `FIXED` és az `IN_PROGRESS` soroknál a megadott bizonyíték csak a követelmény egy részét fedi, vagy manuális megerősítésre vár.

| Komponens | Kipróbálható működés és határ |
| --- | --- |
| Főcím | Főcím és alcím, igazítás, mentés. A tartalmat a blokk szövegként jeleníti meg. |
| Szöveg | Formázás, másolás, beillesztés, mozgatás és visszavonás. |
| Gomb | Felirat és belső Builder-oldal célként. |
| Kép | Feltöltés, méretezés és vágás, `contain`, `cover`, `fill`. |
| Logó | Szöveges logó vagy feltöltött kép. |
| Menü | Szerkeszthető feliratok és belső oldalhivatkozások. |
| Termékrács | Bolti termékválasztás, kártyák, kosár és részletek, üres állapot. A termékkártya eredeti `cover` illesztése marad. |
| Doboz | Beágyazás, strukturált és szabad elrendezés, rétegek. |
| Értékelések | Bolti, termékszűrt vagy kézzel kiválasztott értékelések, megjelenítési kapcsolók. A kiválasztott blokkon érhető el az adatokat betöltő Builder-előnézet. |
| Videó | Közvetlen HTTPS MP4, WebM vagy Ogg, választható borító és WebVTT. Külső WebVTT esetén a médiahosztnak engedélyeznie kell a szükséges CORS-hozzáférést. |
| Galéria | Több kép és képfelirat soronként. |
| Lapozható képváltó | Előző és következő kép, pozíciójelző. |
| Kategóriarács | Bolti kategóriák és lapozott terméklista. |
| Elválasztó | Vizuális szakaszelválasztás. |
| Promóciós sáv | Cím, szöveg és opcionális HTTPS-hivatkozás. |
| Visszaszámláló | Határidő és lejárt állapot. |
| GYIK | Lenyitható kérdés–válasz párok. |
| Hírlevél | Fiókhoz tartozó bolti feliratkozás és leiratkozás. Ehhez korábbi vásárlás szükséges. A globális leiratkozás elsőbbséget élvez. |
| Kapcsolat | Kapcsolati szöveg és védett űrlap. Kézbesítés a bolt tulajdonosának az SMTP-kapcsolaton keresztül. |
| Közösségi hivatkozások | HTTPS-hivatkozások saját felirattal. |

A tesztkörnyezet telepítésekor a backend build után futtatandó az `npm run db:migrate` és az `npm run db:check-schema` a Backend könyvtárban. A csomaghoz egy új séma-migráció tartozik, a `1764100000008-customer-profile-full-name`. Új kötelező környezeti változó nincs. A kapcsolatűrlap az alkalmazás meglévő Redis- és SMTP-beállításait használja. Az SMTP-hez `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM` és `SMTP_SECURE`, hitelesítéskor `SMTP_USER` és `SMTP_PASS` szükséges. Az adatbázis, a publikus URL-ek, a Stripe és a titkosított pluginbeállítások kiadási értékei a meglévő ellenőrzőlistában vannak. [Kiadási ellenőrzőlista](CODEX_RELEASE_CHECKLIST.md)

A lezárási ellenőrzés kezdetén a `bf148dc` normál Verify és a Firefox sikeres volt. A bővített Chromium az admin értékelések lapozási és moderációs próbáján állt meg. A WebKit az értékelési blokk körüli geometriai összevetésen jelzett eltérést. A célzott módosítás az adminpróbát a pontos boltszűréshez, oldalszámhoz és befejezett megerősítéshez köti, a geometriai próba pedig bevárja a kategóriatartalmat és a renderelést. Az értékelési hivatkozás blokkszintű elrendezést kapott. [Verify](https://github.com/SteiglerViktorC87VHM/codex/actions/runs/49005091787) · [Bővített Chromium](https://github.com/SteiglerViktorC87VHM/codex/actions/runs/49005091094) · [Böngészőkompatibilitás](https://github.com/SteiglerViktorC87VHM/codex/actions/runs/49005091781)

## Elfogadási határok

Az eredeti vásárlási és fizetési útvonal, a platformon belüli értesítés, a Builder-revízió és a draftvédelem megmaradtak. A valós Stripe, Billingo és SMTP hozzáférés külön elfogadást igényel. A tiszta `main` érintetlen. Az aktuális ág és a futások a GitHubon követhetők. [Verify](https://github.com/SteiglerViktorC87VHM/codex/actions/workflows/verify.yml?query=branch%3Acodex%2Faudit-phase-3)
