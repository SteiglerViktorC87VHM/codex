# 10. fázis – A fennmaradó auditpontok javítása

Kiindulás `8406b39da99156c310f63fe2d57bfbd2200d4bab`, ág `codex/audit-phase-3`. A futtatások elkülönített szintetikus adatokkal történtek.

## AUD-055 – Jogosultsági mátrix és rendelési adatok

A vásárló saját rendelésének boltobjektuma a boltazonosítót, nevet és slugot adja vissza. A rendelés tételei és saját adatai továbbra is elérhetők. A hibás bolt-, csapattag- és szerepkör-azonosítók 400-as választ adnak. Az azonosítók a tényleges PostgreSQL-lekérdezés előtt ellenőrződnek. A korábban szöveges azonosítókat használó mockok szintetikus UUID-t használnak.

| Terület | PostgreSQL HTTP-bizonyíték | Csak forrás- vagy egységteszt-szint |
| --- | --- | --- |
| Rendelés, fizetés és számlázás | Tulajdonos, jogosult és visszavont munkatárs, admin, vásárló, idegen tulajdonos és vendég. Vásárlói adatredukció, jogosulatlan írás/törlés, fizetésindítás és idegen számla/kézbesítés elutasítása, admin újrapróbálkozási állapot. | Szolgáltatói fizetés és Billingo egyeztetés. |
| Pluginok és audit | Saját és idegen telepítés, jogosult és visszavont olvasás, idegen módosítás és törlés, platformszintű lista, audit metaadat-maszkolás. | Az összes pluginkatalógus-életciklus és minden delegált művelet teljes keresztszorzata. |
| Csapat, értesítés, admin | Csapatlista, meghívás, idegen bolti szerepkör elutasítása, tagság visszavonása, személyes értesítés és boltra szűrt törlés, platformküldés, marketing hozzáférés, admin szerepváltás és törlés. | Összes küldési változat és pozitív promóciós tömegterhelés. |

Az AUD-010 és AUD-012 célzottan bővült. A teljes korábbi végpontmátrix és a hosztolt proxyellenőrzés nyitott.

## AUD-056 – Történeti auditadatok

A `db:redact-audits` alapértelmezésben írásmentes előnézetet ad. Az alkalmazáshoz pontos céladatbázis és mindkét előnézeti darabszám szükséges. Eltérésnél a tranzakció visszagördül. A szintetikus mentésből visszaállított másolaton az előnézet 1 plugin- és 1 webhookrekordot jelzett. A téves darabszám után a másolat változatlan volt, a megerősített futás után a következő előnézet 0/0. A logisztikai duplikációvédelmi jelző és a független auditrekord megmaradt. Az eredeti szintetikus adatbázison nem történt maszkolás. A korábbi mentések és kulcsrotáció kezelése manuális. [Üzemeltetési eljárás](Backend/README.md#történeti-auditadatok-maszkolása)

## AUD-057 – Kezelői listák

A bolti rendelés- és terméklista, az admin felhasználó- és terméklista szerveroldali lapozást használ. A termékszerkesztő pontos termékazonosítóval, a bolt jogosultságán keresztül olvas. A kereső és a bolti szűrő végig az egész találati halmazra vonatkozik. A bolti értesítéshez külön lapozott út tartozik, a személyes értesítési fejléc továbbra is a saját lapozott gyűjteményt használja. A régi, lapozási paraméter nélküli tömbök, a kuponválasztók, a storefront teljes katalógusa és a marketplace feed továbbra is elérhetők.

| Szintetikus lista | Válasz bájt, teljes → 30 elem | Medián ms | API csúcs RSS növekmény KiB |
| --- | --- | --- | --- |
| 8 000 rendelés, 16 000 tétel | 13 654 894 → 5 798 | 533 → 23 | 287 772 → 3 356 |
| 5 000 bolti termék | 9 208 894 → 55 297 | 199 → 26 | 204 060 → 18 596 |
| 6 000 szűrt admin fiók | 1 114 894 → 5 615 | 131 → 32 | 135 936 → 20 512 |
| 12 000 bolti értesítés | 4 128 001 → 10 381 | 122 → 17 | 147 000 → 3 544 |

Loopback PostgreSQL 15 és Node 24.22.3, Redis katalóguscache kikapcsolva. Alapesetenként hét egymás utáni kérés, friss API folyamat és 10 ms-os RSS mintavétel. Az eredmény az első 30 elemre vonatkozik. A késői oldalak, a teljes katalógus és az exportok fogyasztói külön kapacitásmérést igényelnek. A reprodukció a [tesztscriptben](Backend/test/performance/management-pages.cjs) szerepel. Futtatás előtt a dedikált `codex_…perf` adatbázist migrálni kell, majd `PERF_SYNTHETIC=yes node test/performance/management-pages.cjs seed` és ugyanaz a parancs `seed` nélkül a Backend mappában.

## AUD-058 – Marketing állapot és funkcionális regresszió

A korábbi kampány küldés és a cooldown mentése két önálló művelet volt. Boltsorszintű PostgreSQL-zár alatt ellenőrződik a cooldown, és az értesítések beszúrása ugyanabban a tranzakcióban történik, mint a küldési idő rögzítése. Az adatbázis deduplikálja a korábbi vásárlókat, alkalmazza a globális és bolti leiratkozást, és darabszámot ad vissza. A Node folyamat nem tölti be a rendeléseket, felhasználókat és értesítéseket a kampányhoz. Az E2E két párhuzamos kérésből egy sikeres küldést és egy cooldown elutasítást igazolt, három célfiókból pontosan egy címzetthez. A tömeges admin értesítés, több bolt címzettjei és a hosszú távú kapacitás külön mérendő.

A helyi funkcionális HTTP-próbák igazolják a profilszerkesztést, hibás és érvényes jelszóváltást, tokenvisszavonást, fióktörlést, a rendelésmódosítás perzisztenciáját, a kupon létrehozását, módosítását és törlését, a bolti értékelésválaszt és moderációt, a bolt- és oldaltörlést. A delegált csapatmeghívás, admin szerepkör és küldés az AUD-055-ben szerepel. Az ismétlődő fizetési és számlázási egyeztetést a meglévő szintetikus HTTP és egységcsomag fedi, szolgáltatói igazolás külön szükséges.

## AUD-059 – Redis konzervatív alapbeállítás

Két backend, közös szintetikus PostgreSQL és Redis. A Builder korábbi állapotát az alkalmazás Keyv Redis adapterével helyeztem el a katalógus névterében. Az adapter a próba után is ugyanazt a régi értéket olvasta. Öt másodperces Redis parancsszünetben a readiness és a belépés körülbelül 1046–1047 ms alatt 503 lett. A már hitelesített módosítás sikeres volt. Mindkét API-ról összesen 12 párhuzamos olvasás ellenőrizte az új adatot, maximum 37 ms a szünetben, 62 ms a Redis visszatérésekor. A régi Redis-kulcs ezután is jelen volt, a belépés és a readiness helyreállt.

A production katalóguscache alapértéke kikapcsolt. Az opt-in cache kiadási újraengedélyezésének feltétele egy tartós, írással egy tranzakcióban változó érvénytelenítési verzió vagy más igazolt koherenciaeljárás, a többpéldányos feltöltési verseny tesztje és a valós DB/Redis késleltetések mellett mért előny. Ehhez az AUD-031 és AUD-050 nyitott.

## AUD-060 – Függőségek, CSP és CI

A friss auditadatbázis alapján a teljes backend függőségfában három magas jelzés volt. A minimatch és picomatch támogatott ágai, valamint a webpack terser pluginja frissült. Az azonos napon készült teljes backend ellenőrzés nulla magas vagy kritikus, 23 közepes és egy alacsony jelzést adott. A CSP Report-Only fejlécet és a helyi Chromium regressziókat ellenőriztem. A kártyás folyamathoz szolgáltatói tesztbizonyíték szükséges, így az enforcement nyitott. A GitHub Actions API 403-at adott. A workflow YAML-ját és a benne lévő shell szkriptek szintaxisát helyben ellenőriztem.

## Záró regresszió

| Ellenőrzés | Eredmény |
| --- | --- |
| Backend Jest | 67 suite, 1711 sikeres teszt |
| PostgreSQL–Redis HTTP E2E | 27 sikeres teszt |
| Frontend Node | 9 sikeres teszt |
| Chromium | Mindkét csomag sikeres, beleértve a lapozás és kijelentkezés új ellenőrzéseit |
| Build és TypeScript | Mindkét production build és mindkét önálló típuselemzés sikeres, fagyasztott csomagtelepítés után |
| Migráció és séma | Üres adatbázison 4 migráció, ismétléskor 0, a séma egyezik |
| Production függőségi audit | Backend és frontend külön ellenőrzésében 0 jelzés |

## Állapot és kiadási akadályok

| Besorolás | Auditpontok és hátralévő munka |
| --- | --- |
| Bizonyítékkal lezárt | AUD-055 konkrét adatprojekció és bemenetellenőrzés, AUD-056 szintetikus másolat maszkolási eljárása, AUD-057 átállított kezelői fogyasztók, AUD-058 helyi marketingverseny és kijelölt funkcionális utak. |
| Részben javított | AUD-010/012 független teljes jogosultsági mátrix, AUD-015/017 történeti tárolók hozzáférése, AUD-020 közepes függőségi jelzések és későbbi audit, AUD-031/050 production biztonságos profil és opt-in cache, AUD-032/053 régi és teljes katalógus fogyasztók, AUD-039 teljes képernyőolvasós/egyedi témás lefedettség. |
| Programozással megoldható | Cache koherencia és stampede, legacy fogyasztók átállítása, késői oldalak és részszavas keresés, tömeges értesítés és megmaradt Browser funkcionális utak. AUD-008, AUD-021, AUD-028–032, AUD-052, AUD-053, AUD-059. |
| Manuális vagy szolgáltatói | Stripe kulcsrotáció és szolgáltatói teszt, Billingo, SMTP, platform TLS/proxy/backup, régi mentések és hozzáféréskezelés, CSP tesztfizetés és a GitHub Actions runner eredménye. AUD-006, AUD-011/012, AUD-015–020, AUD-026/027, AUD-047–052, AUD-054, AUD-060. |
| Opcionális későbbi | A hosszú Builder render/memória profil, draft és böngésző-visszalépés, az opcionális szerkezeti javítások. AUD-013, AUD-028–030, AUD-039–046. |

**Kiadási akadályok.** A korábban kiszivárgott Stripe-kulcs visszavonása, a kiadásban engedélyezett Stripe és Billingo éles funkciók szolgáltatói tesztje, a fennmaradó érzékeny tenant utak lezárása, a korábbi érzékeny exportok és mentések kezelése, valamint az infrastruktúra és visszaállítás hosztolt bizonyítéka. Tényleges automata fuvar esetén az integráció igazolása is nyitott. [Kiadási ellenőrzőlista](CODEX_RELEASE_CHECKLIST.md)

## Kézi és szolgáltatói elfogadás

- **Stripe.** A fiók kezelője a [rotációs útmutatót](Backend/README.md#rotate-the-previously-exposed-stripe-api-key) kövesse. Elkülönített hosztokhoz tesztmódú szerver- és publikus kulcs kell, valamint az adott tesztvégpont aláíró titka. Tesztben igazolja a Connect visszatérést, kártyás fizetés sikerét és hibáját, webhook újraküldését, egyszeri állapotváltását és az egyeztetést. A CSP készültségéhez a jelentett sértéseket a kártyás és Builder/storefront utakból gyűjtse.
- **Billingo.** Külön tesztfiók, bolti plugin API-kulcs és dokumentumtömb szükséges. Ellenőrizendő a hibás konfiguráció, időkorlát, és a szolgáltatói siker utáni újraindított egyeztetés egyetlen számlával. Az ehhez használt tárolt szolgáltatói hozzáférést a privát környezet kezelje.
- **SMTP.** Teszt SMTP relay és szintetikus címzett. Állítsa be a hostot, portot, TLS-módot és hitelesítési párt, majd igazolja a sikeres rendelés- és jelszó-visszaállítási kézbesítést, a hibás hitelesítést és a feladó DNS beállítását. [Változóleltár](Backend/README.md#környezeti-változók)
- **Hosztolt próba.** Elkülönített Vercel, Railway, Neon és Upstash projekten ellenőrizendő a TLS, CORS, trusted proxy, Redis-kiesés és recovery, a forgalomból kivétel, a backup/restore idő és a Builder kéréshatára. A GitHub Actions felületén a kiadási commit `Verify` futásának eredményét kell rögzíteni. [Üzemeltetési útmutató](Backend/README.md#railway-neon-upstash-és-vercel)
