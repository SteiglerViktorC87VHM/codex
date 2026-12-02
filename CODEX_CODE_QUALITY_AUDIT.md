# 8. fázis – Kódminőség és karbantarthatóság

Kiindulópont a `6ba256ebdee71bf09046471524456bd2e2253ed0` commit a `codex/audit-phase-3` ágon.

| ID | Probléma és tervezett javítás | Érintettség, kompatibilitás és regresszió |
| --- | --- | --- |
| AUD-040 | A rendelés módosítási szabályai a tranzakciót kezelő szolgáltatásba ágyazódnak. A mezőengedélyezést és állapotátmeneteket külön, típusos függvénybe emeljük. | Az API mezői, hibaüzenetei, jogosultság-ellenőrzése és állapotátmenetei azonosak. Rendelésintegritási, fizetési és PG HTTP tesztek. |
| AUD-041 | A webhookszolgáltatásban két fizetési leképezés és vegyes felelősség található. A szolgáltató marad a tényleges leképezés forrása. Az auditnézet külön kezeli az ismeretlen JSON-t. | Az eseményfeldolgozás, a tárolt auditmezők, a legacy olvasás és a kapcsolódó jogosultság érintett. Webhook, Stripe és számlázási tesztek. |
| AUD-042 | A Builder mentése és dobása két DOM-méretszinkronizálást tart fenn. A katalógust és a mentett blokkformátumot külön modellezzük. | A legacy tartalom és az aktív nyolc blokk szerializációja megmarad. Böngészős blokk-, mentés-, érintés- és storefront-regresszió. |
| AUD-043 | Az értesítési fejléc korlátlan előzményt tölt le. Az új lapozott válasz megtartja az összesített és olvasatlan számlálót. | A két korábbi tömbválasz és az összes saját értesítést érintő művelet továbbra is elérhető. PG HTTP tenant- és kliensoldali próba. |

Az AUD-031-hez a gyorsítótárazott olvasás határidejét és a PostgreSQL-visszaesést ellenőrizzük. A Redis írási érvénytelenítése és a hitelesítési limiter külön útvonal. Elveszett érvénytelenítés esetén az elavult példányok visszakerülhetnek, ezért a több példányt érintő cache-feltöltés csak erre is kiterjedő bizonyítékkal zárható.

| ID | Probléma és tervezett javítás | Érintettség, kompatibilitás és regresszió |
| --- | --- | --- |
| AUD-044 | A checkout, a storefront és a termékoldal másképp olvassa és módosítja ugyanazt a kosáradatot. A termékoldal hibás tárolt adat után akár részlegesen renderel, és útvonalváltáskor csak a késői állapotfrissítést tiltja. | A tárolási kulcs, termékár, ismételt beküldés és kosárműveletek maradnak. A sérült sorokat kiszűrjük, a termékoldal lekéréseit váltáskor megszakítjuk. Célzott Node- és vendég/vásárlói Chromium-próbák. |
| AUD-045 | A 7. fázis négy képernyőjén megmaradt tíz kontrasztjelzés. A megjelölt feliratokhoz és táblázatfejlécekhez meglévő világosabb színárnyalatot használunk. | Változatlan szerkezet és funkció, ismételt axe-core futás 390 px-en. |

## Elvégzett javítások

- **AUD-040.** A szerkeszthető rendelésmezők és a megengedett állapotátmenetek közös, tiszta szabályba kerültek. A szűrt eredmény típusa csak az írható mezőket tartalmazza. A szerver továbbra is a mentett rendelés alapján dönt, a fizetési és utánvétes átmenetek saját szabályai érvényesülnek. Az `OrderService` 902 → 854 sor. [Rendelési szabály](Backend/src/modules/order/order-update.ts)
- **AUD-041.** A második fizetési mapper privát volt, a forrás-, teszt- és regisztrációs keresésben egyetlen hívója sem volt. Az aktív feldolgozó a kiválasztott provider `mapWebhookEvent` metódusát hívja. Az auditmezők előállítása saját, `unknown` bemenetet szűrő függvénybe került. A számlázási belépési pont ellenőrzi a kapott rendelésazonosítót, a szolgáltatói és számlaállapot-szerződés megmaradt. A webhookszolgáltatás 432 → 356 sor. [Auditnézet](Backend/src/modules/webhook-event/webhook-audit.ts)
- **AUD-042.** A mentés és a drag-and-drop ugyanazt a rekurzív méretszinkronizálást használja. A blokkmodell és az API-ból érkező forma külön típus. A korábbi, időbélyegből képzett NAV-link-azonosítók helyett determinisztikus, blokkhoz kötött azonosító készül. A videó és értékelés csak korábbi kezdeti értékekben szerepelt. A katalógusban, a Builder-renderelőben és a storefrontban sincs implementált megjelenítőjük. A már mentett blokktípus és konfiguráció továbbra is visszaírható. A Builder oldal 1 459 → 1 392 sor. [Blokkmodell](Frontend/modular-ecommerce/src/lib/builder-blocks.ts)
- **AUD-043 / AUD-032.** A fejléc az új végponton egyszerre 30 értesítést tölt be. Az összes és olvasatlan számláló a teljes saját postaládára vonatkozik. Az új végpont felső korlátja 100, a régi tömbválasz és a teljes postaládás műveletek megmaradtak. A Chromium-próbán az első 30 tételből továbblépve a korábbi értesítések is megjelentek. Sikertelen megjelölés után az olvasatlan állapot megmaradt. [API-szerződés](Backend/README.md)
- **AUD-044.** A kosár három oldala ugyanazt a típust, beolvasást és kulcsképzést használja. A régi kulcsok, decimális árak és termékmetaadatok megmaradnak, a hibás sorok kiszűrhetők. A termékrészletező megszakítja a korábbi útvonal lekéréseit. A checkout a meglévő JWT-könyvtárral olvassa a kliensoldali felhasználóazonosítót. [Kosármodell](Frontend/modular-ecommerce/src/lib/cart-storage.ts)
- **AUD-045 / AUD-039.** A négy érintett képernyőn a korábbi 10 axe-core kontrasztjelzés 0-ra csökkent a 390 px-es mintában. A boltnyitás mezői saját címkét kaptak. A WCAG-vizsgálat más nézetekre, egyedi témákra és képernyőolvasóra kiterjedő része nyitott. [Korábbi UI/UX audit](CODEX_UI_UX_AUDIT.md)
- **AUD-031, részleges.** A Redis olvasási határideje 200 ms, a kérés utána a meglévő adatbázisúton folytatódik. A lejárt olvasásból nincs késői cache-feltöltés. Elérhetetlen helyi Redisnél 231 ms volt az első, 5,5 és 4,6 ms a következő két válasz, mind 200-as státusszal. A 6. fázis azonos végponttípusú próbája az öt másodperces klienshatáron megállt. A helyi Redis indítása után ismét működött a MISS és HIT, a bejelentkezés Redis nélkül továbbra is 503-at adott. [Cache-interceptor](Backend/src/modules/catalog-cache.interceptor.ts)
- **AUD-046.** Kikerült a gyökérmodul importjai közé tett egyszerű entitásosztály. A bejelentkezési napló entitását az Auth modul TypeORM-regisztrációja biztosítja. A tiszta adatbázison futtatott E2E és a production indítás is sikeres volt. [Auth modul](Backend/src/modules/auth/auth.module.ts)

## Architektúra és fennmaradó feladatok

A 21 backend feature modul statikus importgráfjában az AuditLog, StoreTeam és Notification alkot függőségi kört. A jogosultságellenőrzés, az auditírás és az értesítési mellékhatások jelenleg ebben a körben találkoznak. A kör felbontásakor a közvetlen szolgáltatáshívásokat, a guardokat és a hibás értesítés utáni viselkedést együtt kell lefedni.

A rendelési tranzakció és a perzisztált készlet- és fizetési állapot az Order területén maradt. A számlázás a tranzakciós foglalás után küld a providernek, a webhookok a provider eredményeit a meglévő jogosultsági és állapotkapukon keresztül dolgozzák fel. A termék-, plugin- és Builder-írások tenantellenőrzése és TypeORM-határa megmaradt. A frontend a meglévő API- és checkout-szerződéseket használja. A fázis nem igényel migrációt.

**Szükséges, még nyitott.** A többpéldányos cache-feltöltés összevonása és az írást követő Redis-érvénytelenítés kiesési útja (AUD-031). A rendelés-, termék- és felhasználólisták kompatibilis kliensoldali átállása, valamint a legacy és bolti értesítési listák még korlátlan olvasási útjai (AUD-032). A szintetikus postgres/redis tesztek nem helyettesítik a külső fizetési és számlázási szolgáltatók sandboxát.

**Opcionális szerkezeti munka.** Az AUD-046-hoz kapcsolódó hárommodulos kör felbontása, további API-válaszmodellek és az admin webhookoldal UI-felosztása. A billing és coupon könyvtár két kuponos tesztpárja csak importútvonalakban tér el. Közös fixture-be szervezhetők, a jelenlegi futások és üzleti állítások megmaradtak. A Builder és storefront tetszőleges, régi konfigurációinál célzott szerződéstesztek segíthetik a további típusosítást.

## Statikus ellenőrzés és tesztelés

| Ellenőrzés | Eredmény |
| --- | --- |
| Backend Jest | 67 csomag, 1 710 sikeres teszt |
| PostgreSQL–Redis HTTP E2E | 21 sikeres teszt, köztük a stabil értesítési sorrend, a limites válasz, az idegen adat kizárása és a régi tömbválasz |
| Frontend Node | 9 sikeres teszt, köztük legacy NAV, mentett blokktípus, beágyazott méret, sérült kosár és decimális ár |
| Build és TypeScript | Mindkét production build és mindkét önálló típusellenőrzés sikeres |
| Chromium | Mindkét regresszió sikeres, köztük a Builder, vendég- és bejelentkezett checkout, a Mailpit, staff tenant-határok és az új értesítési műveletek |
| Axe-core | 4 érintett oldalon 10 → 0 megjelölt elem, 390 px |
| Jest backend sor- és áglefedettség | 68,27% sor, 68,52% ág. Az új rendelési szabály 96,96% sor, 94,73% ág. |

A lefedettség a Jest egységcsomagból származik. Az értesítési szolgáltatás egységsorainak 8,39%-a, a cache-interceptor ágainak 50%-a futott. Az új lapozást a PostgreSQL és a Chromium is lefedi. További célzott ág a tömeges címzettképzés, az invalidálással egyidejű Redis-visszatérés és a szolgáltatói egyeztetés.

A frontend ESLint a teljes `src` fán 178 → 160 hibát és 56 → 55 figyelmeztetést jelzett. Az explicit `any` jelzéseinek száma 129 → 112. A backend teljes `src` fáján 9 315 → 9 257 hiba volt, 760 figyelmeztetés mellett. Az új rendelési szabály, webhook-audit és cache-fájlok célzott ESLint-futtatáson hibamentesek. A projekt meglévő ESLint-beállításai és a TypeScript szigorúsági beállításai megmaradtak. A fennmaradó repószintű jelzések között backend formázás és típus nélküli adatút, frontend `any` és effektusállapot szerepel.

## 17. fázis

A Builder blokkjainak megjelenítése, az analitikai grafikonok és a két kuponűrlap termékválasztója célzott modulokba került. Az új kártya- és termékválasztó-válaszok az eredeti API-válaszok mellett érhetők el. [Frontend teljesítményaudit](CODEX_FRONTEND_PERFORMANCE_AUDIT.md)

## 18. fázis

A Verify a backend Jest-coverage összesítését és a HTTP-regressziónaplót archiválja. A kiválasztott kliens-, checkout- és Builder-szerződések a meglévő tesztfuttatókkal ellenőrzöttek. [Tesztlefedettségi audit](CODEX_TEST_COVERAGE_AUDIT.md)


## 19. fázis

Az AUD-099 felbontotta az AuditLog–StoreTeam–Notification kört. Az AUD-100 külön választotta a rendelési projekciókat, az AUD-101 a webhook táblát és az aktív laponkénti kéréseket. A jelenlegi lint és a nyitott típusbiztonsági tételek az AUD-103-nál vannak. [Aktuális kódminőségi audit](CODEX_FINAL_CODE_QUALITY_AUDIT.md)
