# 34. fázis – Builder UX és testreszabás

## Elhelyezés és vizuális paritás

A kiinduló állapot a `bddb640c3c3467dfe0fca2b13ca8602ee8264a76` commit. A régi, dobozba ágyazott abszolút blokk gyökérbe mozgatva megőrzi a szabad elhelyezést. Reszponzív előnézetben a doboz és a gyökér közötti szerkezeti mozgatás mindkét irányban tiltott. A szabad blokk vízszintes korlátozása figyelembe veszi a beállított maximális szélességet.

A valódi API-val futtatott Chromium-próba mind a 20 komponens gyökér- és dobozváltozatának geometriáját ellenőrizte 360, 390, 768, 1024, 1440 és 1920 px-en. A külön termékrácspróba az üres, feltöltött és beágyazott rácsot hasonlította össze, mindkét felületen vizsgálta a vízszintes túlcsordulást, és 12 képernyőképet készített. A célzott elhelyezési tesztek 6/6 arányban, a Builder böngészős elfogadási esetek 4/4 arányban sikerültek. A frontend produkciós build sikerült.

## Mérés és nyitott ellenőrzések

A kiinduló Chromium-profil helyi produkciós builden, izolált PostgreSQL- és Redis-környezettel, szintetikus adatokkal, 50, 200 és 500 blokkra három mintát tartalmaz. Egy blokk szerkesztése mintánként egy blokkot renderelt újra, húzáskor nem volt React-commit. A záró mérés azonos eljárással készül.

A kibővített Firefox- és WebKit-próba, a vizuális képpont-összehasonlítás, a csoportos szerkesztés és az igazítási segédvonalak ellenőrzése nyitott. A komponensmátrixban a típusonként külön nem vizsgált kombinációk korábbi státusza maradt érvényben.
