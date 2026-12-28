# Funkcionális biztonsági ellenőrzés

| Terület | Új bizonyíték | Hatókör |
| --- | --- | --- |
| Munkamenet | 121 kötelező JWT-útvonal vendég, érvénytelen és lejárt munkamenettel, mindenütt 401 | A korábbi aláírás-, szerep- és fiókéletciklus-próbák külön maradnak |
| Párhuzamos jelszó-visszaállítás | Mindkét kérés PostgreSQL-sorzárra várt. Pontosan egy 200, egy 400, egy verziónövelés, a tokentároló mezők törlődtek és a vesztes jelszó inaktív maradt | Szintetikus fiók és levélfixture |
| OAuth szolgáltatói elkülönítés | A másik szintetikus szolgáltatói folyamatban nincs HTTP-csere vagy fiók, a megfelelő folyamattal egy fiók jön létre | Helyi provider fixture |
| Delegált termékírás | A szerep és tagság visszavonása után a tranzakció nem ment árat vagy készletet, és nem ír termékauditot | Termékmódosítás és törlés közös tranzakciós ellenőrzése |
| Jelszó-visszaállító UI | Elavult válasz nem változtathatja meg az új böngészős űrlap állapotát | Szintetikus HTTP-válaszú, production builden futó Chromium-próba |

A korábbi OAuth igazolások a state, nonce, PKCE, szolgáltatóválasz, scope, fiók-egyezés, e-mail-igazolás, lejárat, callback megismétlése és Redis-elérhetetlenség eseteit részletezik. A korábbi HTTPS- és aláírási tesztek megmaradtak. Az FK-02 és NFK-12 külső szolgáltatói eredménye változatlanul nyitott. [OAuth bizonyíték](coverage-acceptance/OAUTH.md) · [Jogosultsági jelentés](TENANT_ISOLATION_REPORT.md)
