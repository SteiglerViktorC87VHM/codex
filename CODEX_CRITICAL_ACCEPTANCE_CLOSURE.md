# 26. fázis – Kritikus funkcionális elfogadás

Kiindulás: `3d405c2acfacd86bcf396e3c2e26a0ec75995c51`. A négy kiinduló Verify-futás sikeres, a történeti mátrix 146 esetből áll. Az elkülönített futás PostgreSQL 15 és Redis 7 tárolókat, helyi szintetikus fiókokat használ. [25. fázis](CODEX_CROSS_BROWSER_AND_FINAL_ACCEPTANCE.md)

## AUD-153 – Katalógus- és kuponírás

Kilenc műveletet nyolc szerepállapotban ellenőrzött a PostgreSQL–Redis E2E. Önálló és kombinált termékkezelési joggal a termék- és kuponírás működött. Az önálló kategóriakezelés tulajdonossal és platformadminnal működött. A jogosultság nélküli, visszavont, eltávolított és idegen szerepnél a vizsgált írások 403-at adtak. A tiltott termék- és kuponírás után a rekordok, a készlet, a kuponhasználat és az auditrekordok száma változatlan volt. A teljes delegált pénzügyi és böngészős elfogadás nyitott. [Gépi mátrix](CODEX_CRITICAL_PERMISSION_MATRIX.csv) · [HTTP-próba](Backend/test/app.e2e-spec.ts)
