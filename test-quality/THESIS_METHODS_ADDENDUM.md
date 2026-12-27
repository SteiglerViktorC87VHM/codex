# Rövid kiegészítés a tesztelési módszertanhoz

Az egységteszt a választott bemenet és az ellenőrzött következmény helyességét mutatja meg. A lefedettség azt jelzi, a program mely részei futottak le. A hibafelismeréshez olyan állítás szükséges, amely hibás viselkedés esetén is megváltozik. Az empirikus kutatás a tesztcsomag méretének figyelembevétele mellett gyenge vagy közepes kapcsolatot talált a lefedettség és a hibafelismerés között. [Inozemtseva és Holmes, ICSE 2014](https://doi.org/10.1145/2568225.2568271)

A mutációs tesztelés apró, mesterséges változatokat futtat a tesztekkel, majd méri, hány változatot észlel a tesztcsomag. Ekvivalens mutáció esetén a megfigyelhető viselkedés megmarad. A kuponválasz-feldolgozás azonos 68 mutációján az észlelés 55-ről 67-re nőtt. A megmaradt változat ekvivalens. Az egységszintű áglefedettség 23,54% maradt a checkoutban. A három kijelölt kódrészben együtt 138-ról 178-ra nőtt a tesztállítással felismert mutációk száma 198-ból. Mindkét mérésben 12 időtúllépést külön rögzítettünk. [Jia és Harman, IEEE TSE 2011](https://doi.org/10.1109/TSE.2010.62)

A tulajdonságalapú tesztelés reprodukálható bemeneteket generál, és sikertelenség esetén kisebb ellenpéldát keres. A modellalapú ellenőrzés a műveletsorok során összeveti a rendszer állapotát egy egyszerű referenciával. A projekt az egységenként bővített kuponkosarat, a centben ellenőrzött számlatételeket, az oldalankénti Builder-idővonalat és a PostgreSQL-ben megfigyelt checkout-állapotot használta referenciaként. A 2100 reprodukálható bemenet és műveletsor közül 20 keresztülment a teljes PostgreSQL HTTP-folyamaton, ahol a tartós állapotot is ellenőriztük. A seedek és az ellenpéldák a mellékletben szerepelnek. [Claessen és Hughes, ICFP 2000](https://doi.org/10.1145/351240.351266) · [Utting, Pretschner és Legeard, STVR 2012](https://doi.org/10.1002/stvr.456)

A mérés izolált tesztkörnyezetre és szintetikus szolgáltatói válaszokra vonatkozik. Az FK-02 és NFK-12 külön, valódi szolgáltatói elfogadást igényel. [Mérési jelentés](../CODEX_FINAL_TEST_QUALITY_AUDIT.md)

## Záró lefedettségi és elfogadási vizsgálat

Az új mérés külön futtatta a Jest-egységcsomagot és a PostgreSQL–Redis HTTP-integrációs teszteket. Az azonos forráshelyeken megfigyelt ágak uniója a backendben 78,86%-ról 79,38%-ra nőtt, miközben az egységtesztes áglefedettség 64,70%-ról 65,98%-ra emelkedett. A teljes csomag 1870 egységtesztet és 82 HTTP-tesztet tartalmazott. A százalékokat forráshelyenkénti számlálók alapján számítottuk.

A frontend Node-egységtesztes áglefedettsége 6,86%. A Chromium és a Next.js külön futásidejű V8-mérésében, az azonos forrásfájlokra és sorokra visszavetítve, 5613 futtatott sor esett 12 476 leképezhető forrássorra. A V8-sormutató nevezője különbözik az Istanbul ágnevezőjétől, ezért a kettő együtt nem alkot áglefedettségi százalékot.

Az egységes Builder-utómérés 108 változatból 90-re adott tesztállítással észlelt hibát, 16 futás túllépte az időkorlátot és 2 túlélőt elemeztünk. A Stryker 98,15%-os pontszáma az időtúllépéseket is beszámítja. Az állítással felismert esetek aránya 83,33%. A mérések szintetikus környezetre érvényesek. Az FK-02 és NFK-12 külön szolgáltatói elfogadást igényel. [Mérési melléklet](../CODEX_FINAL_COVERAGE_ACCEPTANCE_AUDIT.md) · [Mutációs eredmények](../coverage-acceptance/MUTATIONS.md)
