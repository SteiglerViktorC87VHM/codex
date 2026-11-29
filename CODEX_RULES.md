# Kötelező fejlesztési alapelvek

- Őrizd meg az eredeti funkcionalitást, üzleti logikát és felhasználói munkafolyamatokat. Funkciót ne távolíts el, és egyszerűsítéssel se okozz funkcionalitásvesztést.
- Törekedj az API- és adatkompatibilitásra. A szerződést vagy a tárolt adatot érintő indokolt változáshoz rögzítsd az átállás módját.
- A meglévő architektúrát és technológiai stacket tartsd meg, amíg a változtatásnak nincs igazolható oka. Újraírás esetén igazold a biztonsági, stabilitási, teljesítménybeli vagy karbantarthatósági előnyt.
- A hibás vagy sérülékeny viselkedés javítható. A javítás hatókörén belül ellenőrizd a jogos felhasználók meglévő műveleteit is.
- Minden jelentős módosítást indokolj és tesztelj. Tesztet sikeres eredmény érdekében törölni, kikapcsolni vagy gyengíteni tilos.
- Kizárólag elkülönített fejlesztői adatbázist, szintetikus adatokat és szükség esetén szolgáltatói tesztkörnyezetet használj. Éles adatbázis, valódi ügyféladat és éles fizetési szolgáltatás használata tilos.
- A fejlesztést munkafeladathoz tartozó ágon végezd. A fő Git-ág közvetlen módosítása és az automatikus merge tilos.
- Viselkedésváltozás előtt vesd össze az érintett folyamatot a [kiindulási dokumentummal](CODEX_BASELINE.md). A feltárt hibákat és a javításuk állapotát az [auditban](CODEX_AUDIT.md) szereplő azonosítóval kövesd.

## Git-verziókezelés

- Minden fejlesztési fázis elején ellenőrizd az aktuális ágat, a munkafát és a távoli állapotot.
- Folytasd a munkát a már létező közös Codex fejlesztési ágon. Ha még nincs ilyen távoli ág, hozd létre a `codex/development` ágat az eddigi javításokat tartalmazó állapotból. Kerüld a fázisonkénti új távoli ágakat.
- Minden fázis végén futtasd a releváns teszteket és buildeket, aktualizáld a `CODEX_AUDIT.md` fájlt, és készíts egyértelmű nevű commitot.
- A fázis végén külön kérés nélkül pushold a jóváhagyott változtatásokat a közös GitHub-ágra. Ellenőrizd a távoli commit pontos azonosítóját, és add meg az ág nevét, a commitot és a GitHub-hivatkozást.
- A `main` közvetlen módosítása, az automatikus merge és a force push tilos. Konfliktus vagy eltérő távoli állapot esetén őrizd meg a meglévő módosításokat.
- A commit előtt ellenőrizd a fájllistát és a hozzáadott tartalmat. Titkok, hitelesítési adatok, `.env` fájlok és szükségtelen generált állományok feltöltése tilos.
- Ha a közvetlen push akadályba ütközik, készítsd elő a Pull Request létrehozását, jelezd a manuális lépést, és pontosan közöld a feltöltés tényleges állapotát.

## Adatbázis-kezelés

- Tartsd meg a verziózott migrációs rendszert. Minden sémaváltozáshoz adj migrációt, és a már alkalmazott migrációt csak indokolt esetben módosítsd.
- Migrációt üres adatbázison és meglévő, szintetikus adatokat tartalmazó adatbázison ellenőrizz. A fejlesztési állapotban is őrizd meg az adatokat és az átállás reprodukálhatóságát.
- Automatikus sémaszinkronizálás kizárólag explicit módon engedélyezett, elkülönített helyi fejlesztői adatbázison használható.
- Dokumentáld az új migrációk futtatásához és az átállás ellenőrzéséhez szükséges parancsokat.

- Minden önálló, sikeresen ellenőrzött javítási egységet külön commitban ments. Ha lehetséges, közben is pushold a lezárt egységeket a közös ágra, és folyamatosan aktualizáld az auditot. Megszakítás után az utolsó ellenőrzött commitból folytasd a munkát.
