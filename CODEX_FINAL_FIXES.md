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
