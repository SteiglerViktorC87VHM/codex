# Builder és vásárlói folyamatok: második ellenőrzési kör

A munka kizárólag a `dot/builder-interactions` ágra került. Az első ellenőrzött csomaghoz lásd a [Builder-interakciók tesztjegyzetét](BUILDER_INTERACTION_VERIFICATION.md).

| Tétel | Változás és ellenőrzés |
| --- | --- |
| MAN-001, MAN-003, MAN-005 | Az oldalválasztó egy sorban, saját túlcsordulással jelenik meg; a platformadmin visszaléphet az adminfelületre; rendelésrészleteknél elérhető a bolt neve és hivatkozása. |
| MAN-002, MAN-009–012 | Közös termékrács-elrendezés a szerkesztőben és a nyilvános bolton. Blokkonkénti strukturált vagy szabad mód, egész pixeles X/Y/szélesség/magasság, rétegezés, mentés, visszavonás. Keskeny nézetben a vízszintes pozíció visszaszorulhat, hogy a blokk beleférjen. A régi, szabad módra nem állított blokkok megtartják elhelyezési módjukat. A képkezelés, egérhúzás és gyors törlés az előző csomagból is megmarad. |
| MAN-004 | Látható a vásárlók és a jogosult címzettek száma, sikertelen státuszlekérés újrapróbálható, a küldés eredménye a várakozási idő nézetében is látszik. Helyi PostgreSQL-próbán egy engedélyezett vásárló kapott üzenetet, egy globálisan leiratkozott nem; a második küldést a korlát blokkolta. A felhasználó konkrét környezetében jelzett eredeti hibát nem állítottuk elő. A feliratkozási szabályok és a címzettkör nem bővült. |
| MAN-006 | A pénztár a bejelentkezett fiók elérhető profiladatait tölti ki, a kézzel szerkesztett mezőket nem írja felül. A teljes név külön választható profilmező; a felhasználónév nem kerül automatikusan a név helyére. A név alapértelmezett entitáslekérdezésben nem jelenik meg. |
| MAN-007–009 | Önálló áruházi értékelési oldal, termék-, csillag- és vásárlásellenőrzés szerinti szűrés, lapozás és bejelentkezett értékelésírás; Builder értékelésblokk három móddal, valamint közvetlen HTTPS-videó blokk. A publikus lekérdezés nem tartalmaz e-mailt, felhasználói azonosítót vagy moderációs mezőket. |

## Ellenőrzés

- Helyi PostgreSQL: migrációk friss adatbázison, a név alapértelmezett elrejtése, boltra szűrt publikus értékelések, marketing-státusz és egyetlen szintetikus értesítés.
- Chromium, valódi Next.js oldalak és szimulált HTTP API: képek, egér, billentyűzet, pixeles igazítás, rétegek, publikálás és újratöltés, admin- és rendelésilink, értékelési oldal és értékelésírás, értékelés- és videóblokk, marketing-visszajelzés és checkout-profil.
- A fejlesztői adatbázison a backend build után futtatandó az `npm run db:migrate` parancs, az új profilmező migrációja: `1764100000008`.
- Éles fizetést, éles levelezést, szolgáltatói elfogadást, Firefoxot/WebKitet és Windowsos futtatást ez a helyi ellenőrzés nem igazol.
