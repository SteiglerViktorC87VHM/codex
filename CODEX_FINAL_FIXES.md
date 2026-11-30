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
