# 34. fázis – Builder UX és testreszabás

## Elhelyezés és vizuális paritás

A kiinduló állapot a `bddb640c3c3467dfe0fca2b13ca8602ee8264a76` commit. A régi, dobozba ágyazott abszolút blokk gyökérbe mozgatva megőrzi a szabad elhelyezést. Reszponzív előnézetben a doboz és a gyökér közötti szerkezeti mozgatás mindkét irányban tiltott. A szabad blokk vízszintes korlátozása figyelembe veszi a beállított maximális szélességet.

A valódi API-val futtatott Chromium-próba mind a 20 komponens gyökér- és dobozváltozatának geometriáját ellenőrizte 360, 390, 768, 1024, 1440 és 1920 px-en. A külön termékrácspróba az üres, feltöltött és beágyazott rácsot hasonlította össze, mindkét felületen vizsgálta a vízszintes túlcsordulást, és 12 képernyőképet készített. A célzott elhelyezési tesztek 6/6 arányban, a Builder böngészős elfogadási esetek 4/4 arányban sikerültek. A frontend produkciós build sikerült.

## Csoportos mozgatás

Asztali nézetben ugyanannak a vászonnak vagy doboznak a látható, feloldott, szabad blokkjai Shift+kattintással vagy Shift+Enterrel adhatók a kijelöléshez. A csoport drag-and-drop mozgatásakor közös eltolás érvényesül, a vízszintes határolást a teljes csoport alapján számítja a Builder. Egy visszavonás vagy újraalkalmazás az egész mozgatást érinti. A Chromium-próba valódi egérhúzással ellenőrizte a gyökérszintű csoport mozgását, relatív távolságát, a zárolt elem helyben maradását, a történetet és az Escape billentyűt. A TypeScript-ellenőrzés és a frontend produkciós build sikerült.

## Igazítás és mentési állapot

Az opcionális segédvonalak a szabad blokk széleit és középvonalait a szomszédos blokkokhoz és a vászonhoz igazítják. Az aktív dobási terület mérési adatai a húzás idejére tárolhatók, a jelzés React-frissítés nélkül jelenik meg és törlődik. A bekapcsolt nyolcpixeles rács elsőbbséget élvez. A státuszpanel külön jelzi a helyi vázlatot és a szerverre mentésre váró állapotot. A vászon a gyökérszintű és a beágyazott blokkok eltérő alapmagasságát egyaránt figyelembe veszi.

A hat nézetméretes termékrácspróba a három rács geometriai összehasonlítása mellett az emblémaszínű jelölő belső képpontjait automatizáltan összeveti. A Chromium-próba és a teljes 42 tesztes frontend egységcsomag sikerült.

## Záró összehasonlítás

A `Frontend/modular-ecommerce/test/builder-performance.cjs` helyi Chromiumot, produkciós Next buildet, külön PostgreSQL-adatbázist, külön Redis-logikai adatbázist és szintetikus tartalmat használt. Mindkét mérésben blokkszámonként három azonos szerkesztési, drag-and-drop, átméretezési, vázlatmentési és oldalváltási ciklus futott. Az igazítási segédvonalak alapértelmezett állásban voltak.

| Blokkok | Húzási képkockaidő p95 előtte → utána | Átméretezés medián előtte → utána | Builder JS heap medián előtte → utána | Heap üresjáratban előtte → utána |
| --- | ---: | ---: | ---: | ---: |
| 50 | 16,7 → 16,7 ms | 21,9 → 25,3 ms | 6,3 → 6,3 MiB | 6,1 → 6,1 MiB |
| 200 | 16,7 → 16,7 ms | 33,6 → 29,7 ms | 6,9 → 6,9 MiB | 6,3 → 6,3 MiB |
| 500 | 16,7 → 16,7 ms | 59,3 → 40,3 ms | 7,9 → 7,9 MiB | 6,4 → 6,4 MiB |

Minden mintában egy blokkfrissítés jutott egy szerkesztésre, húzás alatt nulla React-commit volt. Üresjáratban nulla aktív kérés, nulla megtartott mentési időzítő és nulla levált DOM-gyökér maradt. Az 50 blokkos mintában mért átméretezési medián 3,4 ms-mal nőtt. A hárommintás futás alapján az eltérés és a nagyobb oldalakon mért csökkenés sem általánosítható. A képpontpróba hat nézetméretben a termékrács-jelölőkre terjed ki. Teljes oldalas képernyőképek készültek kézi összehasonlításhoz.

A külön 500 blokkos hosszabb próbában 12 ciklus futott ugyanabban a böngésződokumentumban. A 40,9 és 40,4 másodperces futásokban a kényszerített szemétgyűjtés utáni üresjárati heap mindkét változatnál 6,0-ról 7,4 MiB-ra nőtt. Az utolsó három minta a kiinduló builden 7,3–7,4 MiB, a javított builden 7,3–7,4 MiB volt. Mindkét futásban nulla levált DOM-gyökér, megtartott mentési időzítő és üresjáratban függő kérés maradt. Ez a próba az azonos terhelés melletti változást fedi le, az órás vagy napos használat nyitott.

A célzott Chromium-fixture-ben a termékadatok betöltéséig mért legnagyobb elrendezésváltozási érték a Builderben 0,0146, a Storefronton mind a hat méreten 0 volt. A mérés az első megjelenítésre vonatkozik. A 2400×600 és 600×2400 képek vágását, illesztését és beágyazását külön böngészős próba ellenőrizte.

## Elfogadás és regresszió

A valódi API-val futtatott Builder-csomag 4/4 esetben sikerült. A 20 blokk mindegyike végigment a gyökérszintű egérátméretezésen, a kétirányú elrendezési módváltáson, a duplikáláson, törlésen, a dobozba ágyazott létrehozáson, a publikáláson és az újbóli betöltésen. A külön interakciós próba igazolta az egyréteges mozgatás mindkét irányát, a képaránytartó méretezést, az átlátszóságot, a színátmenetet és a régi abszolút blokk kiemelését, majd visszahelyezését. Az oldalak közötti másolás és a Ctrl+S publikálás a valódi API-s próbában is sikerült. A vázlatpróba ellenőrizte a helyreállítást, a párhuzamos szerkesztést, a konfliktust, valamint a bolt- és fiókhatárokat. A Chromium akadálymentességi csomag sikerült.

A helyi teljes regresszióban a backend 78 egységtesztcsomagjának 1774 tesztje, az 56 PostgreSQL HTTP-próba és a 42 frontend egységteszt sikerült. Mindkét produkciós build és a TypeScript-ellenőrzés sikerült. Az új szintetikus PostgreSQL-adatbázison az első és a megismételt migráció, majd a sémaellenőrzés is sikerült. A fázis nem igényel új migrációt vagy környezeti változót.

A MAN-mátrix a tételes bizonyítékokat, a komponensmátrix a 20 típuson elvégzett próbákat mutatja. Külön típusonkénti húzási, réteg- és billentyűtesztek továbbra is részben fedettek. A teljes oldalas pixel-összehasonlítás és a nagy képes, mélyen beágyazott tartalom hosszú memóriaprofilja nyitott. Jelenleg a csoportos húzás az asztali nézetben azonos szülőhöz tartozó szabad blokkokra, a segédvonalak egy szabad blokk húzására érvényesek.

A Firefox és WebKit hatméretes geometriai tesztje a `b18e635` Builder-kódon sikerült. A változatlan Builder-kódhoz a lezáró commit további Chromium-próbákat tartalmaz. [Firefox és WebKit CI](https://github.com/SteiglerViktorC87VHM/codex/actions/runs/50210143800)
