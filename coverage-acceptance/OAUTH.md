# OAuth-elfogadás szintetikus szolgáltatóval

| Viselkedés | HTTP és tartós állapot | Bizonyíték |
| --- | --- | --- |
| Szolgáltatói lista | Csak a nyilvános nevek, `Cache-Control: no-store` | Új közvetlen HTTP-ellenőrzés |
| Redis nem érhető el | A folyamat tárolása és visszaolvasása 503-mal áll le | Új valós socket-próba, a helyi kapcsolatot egy dedikált TCP-fixture azonnal lezárja |
| Regisztráció, új belépés, párhuzamos regisztráció | Egy vásárló és egy külső azonosító, a helyi szerep megmarad | Meglévő párhuzamos callback és OAuth–jelszó regisztráció |
| Kapcsolás és leválasztás | Hitelesített helyi munkamenet szükséges, leválasztás után megmarad a jelszavas belépés | Meglévő kapcsolási és utolsó bejelentkezési mód próbák |
| Foglalt e-mail és szerepkör | A szolgáltató egyező címe és szerepállítása nem írja felül a helyi fiókot | Meglévő 409 és három szolgáltatóval összekapcsolt admin |
| Érvénytelen state, ismételt callback, hibás OIDC-állítás | 401, a meglévő fixture ellenőrzi a PKCE-kihívás és verifier egyezését | Meglévő szintetikus state, proof, nonce, lejárt token, audience, issuer és aláírás próbák |
| Lejárt Redis state | 401, a szolgáltatói csere nem indul el, nem jön létre fiók | Új próba, a fixture kulcsának lejárata a helyi Redisben rögzített múltbeli időpontra állítva |
| Hiányzó és igazolatlan Google e-mail | Nincs JWT, fiók vagy külső identitás, külön e-mail-igazolási jegy keletkezik | Két új HTTP-adatsor |
| Szolgáltatói timeout és érvénytelen JSON | 401, nincs JWT vagy fiók, ugyanaz a callback már érvénytelen, friss belépéssel helyreáll a folyamat | Két új HTTP-adatsor, szintetikus fetch-hiba és a bekötött AbortSignal ellenőrzése |
| Tiltás és delegáció visszavonása | Letiltott fiók elutasított, a delegált csak a hozzárendelt boltban és érvényes tagsággal fér hozzá | Meglévő HTTP- és adatbázistesztek |

Az OAuth HTTP-csomag korábbi 14/14 futása sikerült, a két záró OAuth-eset célzottan szintén átment PostgreSQL 15 és Redis 7 mellett. A timeout próba a hibás szolgáltatói válasz kezelését igazolja. A nyolc másodperces határ faliórás mérésére és a teljes HTTP-alkalmazás lekapcsolt Redis melletti próbájára nem készült új bizonyíték. A nonce lejárata az OIDC-token lejáratán keresztül volt vizsgálva, önálló nonce-óra nélkül.

A szolgáltatói elfogadás szintetikus. Az FK-02 és NFK-12 külön elfogadása továbbra is nyitott. [OAuth HTTP-tesztek](../Backend/test/oauth.e2e-spec.ts) · [Korábbi jogosultsági bizonyíték](../CODEX_OAUTH_PERMISSION_MATRIX.csv)
