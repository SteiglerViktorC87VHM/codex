# Fennmaradó elfogadás

- **FK-02 és NFK-12.** Külső szolgáltató tényleges elfogadási bizonyítéka hiányzik. A szintetikus OAuth, a fizetési fixture és a REDIS-próbák helyi regressziót igazolnak. A szakdolgozat korábbi 23/25 tétele és 47/50 előzetes pontszáma változatlan.
- **AUTH-01.** A 156 végponthoz tartozik leltár és deklaratív szabály. A végpont–szerepkör–erőforrás összes alkalmazható kombinációjához további tartalmi, adatbázis-, cache-, audit- és szolgáltatói bizonyíték szükséges. A prioritás az export, publikálás, pénzügy és a delegálható írások.
- **AUTH-02.** A termékmódosítás és törlés tranzakciós ellenőrzése elkészült. A létrehozás, rendelés, kupon, Builder, marketing, pénzügy és csapat esetében külön üzleti tranzakciós próbák maradtak. A többpéldányos eltérő cache-állapotot ezekhez a visszavonási műveletekhez újonnan nem ellenőriztük.
- **FE-01 és FE-02.** A célzott űrlap- és 320 px-es termékrács-próbák mellett nyitott a 20 komponens teljes műveleti és viewport mátrixa, valamint a többi felsorolt felület teljes React-állapotmátrixa.
- **MUT-01 és COV-01.** Az audit-helyreállítási és Redis-fallback tartományhoz új mutációs pár tartozik. A teljes Auth, OAuth, Store Team, webhook, fizetés és készlet mutációs vizsgálata, valamint a teljes backend 85%-os kombinált célja nyitott. [Mutációs jelentés](MUTATION_REPORT.md)
