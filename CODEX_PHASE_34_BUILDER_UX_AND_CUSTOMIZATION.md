# 34. fázis – Builder UX és testreszabás

## Elhelyezés és vizuális paritás

A kiinduló állapot a `bddb640c3c3467dfe0fca2b13ca8602ee8264a76` commit. A régi, dobozba ágyazott abszolút blokk gyökérbe mozgatva megőrzi a szabad elhelyezést. Reszponzív előnézetben a doboz és a gyökér közötti szerkezeti mozgatás mindkét irányban tiltott. A szabad blokk vízszintes korlátozása figyelembe veszi a beállított maximális szélességet.

A valódi API-val futtatott Chromium-próba mind a 20 komponens gyökér- és dobozváltozatának geometriáját ellenőrizte 360, 390, 768, 1024, 1440 és 1920 px-en. A külön termékrácspróba az üres, feltöltött és beágyazott rácsot hasonlította össze, mindkét felületen vizsgálta a vízszintes túlcsordulást, és 12 képernyőképet készített. A célzott elhelyezési tesztek 6/6 arányban, a Builder böngészős elfogadási esetek 4/4 arányban sikerültek. A frontend produkciós build sikerült.

## Mérés és nyitott ellenőrzések

A kiinduló Chromium-profil helyi produkciós builden, izolált PostgreSQL- és Redis-környezettel, szintetikus adatokkal, 50, 200 és 500 blokkra három mintát tartalmaz. Egy blokk szerkesztése mintánként egy blokkot renderelt újra, húzáskor nem volt React-commit. A záró mérés azonos eljárással készül.

A kibővített Firefox- és WebKit-próba, valamint a záró teljesítmény- és regressziós ellenőrzés nyitott. A komponensmátrixban a típusonként külön nem vizsgált kombinációk korábbi státusza maradt érvényben.

## Csoportos mozgatás

Asztali nézetben ugyanannak a vászonnak vagy doboznak a látható, feloldott, szabad blokkjai Shift+kattintással vagy Shift+Enterrel adhatók a kijelöléshez. A csoport drag-and-drop mozgatásakor közös eltolás érvényesül, a vízszintes határolást a teljes csoport alapján számítja a Builder. Egy visszavonás vagy újraalkalmazás az egész mozgatást érinti. A Chromium-próba valódi egérhúzással ellenőrizte a gyökérszintű csoport mozgását, relatív távolságát, a zárolt elem helyben maradását, a történetet és az Escape billentyűt. A TypeScript-ellenőrzés és a frontend produkciós build sikerült.

## Igazítás és mentési állapot

Az opcionális segédvonalak a szabad blokk széleit és középvonalait a szomszédos blokkokhoz és a vászonhoz igazítják. Az aktív dobási terület mérési adatai a húzás idejére tárolhatók, a jelzés React-frissítés nélkül jelenik meg és törlődik. A bekapcsolt nyolcpixeles rács elsőbbséget élvez. A státuszpanel külön jelzi a helyi vázlatot és a szerverre mentésre váró állapotot. A vászon a gyökérszintű és a beágyazott blokkok eltérő alapmagasságát egyaránt figyelembe veszi.

A hat nézetméretes termékrácspróba a három rács geometriai összehasonlítása mellett az emblémaszínű jelölő belső képpontjait automatizáltan összeveti. A Chromium-próba és a teljes 42 tesztes frontend egységcsomag sikerült.
