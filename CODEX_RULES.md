# Kötelező fejlesztési alapelvek

- Őrizd meg az eredeti funkcionalitást, üzleti logikát és felhasználói munkafolyamatokat. Funkciót ne távolíts el, és egyszerűsítéssel se okozz funkcionalitásvesztést.
- Törekedj az API- és adatkompatibilitásra. A szerződést vagy a tárolt adatot érintő indokolt változáshoz rögzítsd az átállás módját.
- A meglévő architektúrát és technológiai stacket tartsd meg, amíg a változtatásnak nincs igazolható oka. Újraírás esetén igazold a biztonsági, stabilitási, teljesítménybeli vagy karbantarthatósági előnyt.
- A hibás vagy sérülékeny viselkedés javítható. A javítás hatókörén belül ellenőrizd a jogos felhasználók meglévő műveleteit is.
- Minden jelentős módosítást indokolj és tesztelj. Tesztet sikeres eredmény érdekében törölni, kikapcsolni vagy gyengíteni tilos.
- Kizárólag elkülönített fejlesztői adatbázist, szintetikus adatokat és szükség esetén szolgáltatói tesztkörnyezetet használj. Éles adatbázis, valódi ügyféladat és éles fizetési szolgáltatás használata tilos.
- A fejlesztést munkafeladathoz tartozó ágon végezd. A fő Git-ág közvetlen módosítása és az automatikus merge tilos.
- Viselkedésváltozás előtt vesd össze az érintett folyamatot a [kiindulási dokumentummal](CODEX_BASELINE.md). A feltárt hibákat és a javításuk állapotát az [auditban](CODEX_AUDIT.md) szereplő azonosítóval kövesd.
