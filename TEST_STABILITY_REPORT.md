# Tesztstabilitás

A termékírás jogosultsági zárának két esetét és a párhuzamos jelszó-visszaállítást három külön PostgreSQL-adatbázison és Redis-névtérben futtattuk. A futások UTC, Europe/Budapest és America/Los_Angeles időzónát használtak. Mindhárom futás 3/3 tesztje sikerült. A versenyhelyzeteket a zárolási gráfhoz kötött állítás vezérli. A várakozási ciklus csak megfigyeli a PostgreSQL által jelentett állapotot, és időkorláttal áll le.

A jelszó-visszaállító böngészőteszt az eredeti build hibáját közvetlenül kimutatta, a két HTTP-válasz sorrendjét vezérelt ígéret rögzíti. A szerveroldali első jelszómódosítási futás rejtett tesztmezők explicit kiválasztása nélkül hibázott. A javított fixture-rel a három külön futás ellenőrizte a végállapotot. Mindkét sikertelen napló megmaradt.

A Redis teszt a hibajelzést, a kapcsolat lezárását és a timer törlését hamis órával ellenőrzi. Az időzónák és új adatbázisok eredménye a kijelölt három próbára vonatkozik. A korábbi teljes böngészőcsomag összes történeti ingadozására nincs ismétlési bizonyíték.
