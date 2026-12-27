# Párhuzamos üzleti műveletek

Mind az öt célzott PostgreSQL HTTP-próba sikerült. A termékpróbák egy harmadik tranzakcióval zárolták az érintett sort. Feloldás előtt a `pg_blocking_pids` zárolási gráf mindkét kérés várakozását igazolta.

| Művelet | Ellenőrzött tartós állapot |
| --- | --- |
| Két ármódosítás | Mindkét átmenet auditált. A végső ár az auditlánc utolsó értéke, a készlet változatlan. |
| Ár, kategória és készlet egyidejű módosítása | Mindhárom mező megmarad. A két auditesemény külön rögzíti az ár/kategória, illetve a készlet változását. |
| Ármódosítás checkout közben | A fizetendő összeg és a rendelési ártörténet a tranzakcióban olvasott árhoz tartozik, a készlet pontosan eggyel fogy. |
| Terméktörlés checkout közben | A rendelés vagy 404-gyel megszakad kuponbeváltás nélkül, vagy megőrzi a termék nevét, darabszámát és árát. A törölt termék idegen kulcsa a meglévő séma alapján nullázódik. |
| Delegáció visszavonása egy már beérkezett termékírás jogosultsági lekérdezése előtt | A tagság ténylegesen törlődik. A kérés 403, a termékíró szolgáltatás nem fut, az ár és az auditnapló változatlan. |

A párhuzamos árírásnál az auditált sorosítás a jelenlegi üzleti viselkedés. A jogosultsági próba a visszavonás commitja után induló jogosultsági lekérdezést fedi. A már engedélyezett, később blokkolt íróművelet utólagos jogosultsági viselkedése külön vizsgálat marad. [HTTP-próbák](../Backend/test/app.e2e-spec.ts)

A meglévő kétpéldányos helyreállítási programot külön PostgreSQL-adatbázissal és dedikált Redis-példánnyal futtattuk. A 12 szinkronizált olvasásból 1 töltötte fel a hideg cache-t, 11 a kész értéket kapta. A teszt ellenőrizte a tenantok elkülönítését, a rollbacket, a kiesés közben mentett friss verziót, az elavult töltés és friss írás átfedését, a termékkártya friss árát és az admin cache-érvénytelenítést. Az átfedő töltés a Builder-tartalmat érinti. A termékkártya és a kategória a változtatás után mindkét példányon frissen olvasható a cache-t szándékosan mellőző API-n. [Kétpéldányos próba](../Backend/test/performance/catalog-recovery.cjs)
