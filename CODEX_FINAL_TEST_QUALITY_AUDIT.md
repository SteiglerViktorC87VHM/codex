# Tesztminőségi, mutációs és üzleti invariáns audit

Kiindulás a `codex/audit-phase-3` fejlesztői ág `ad6abe9832dffe565030fe4fce1eacec54f2fc65` commitja. A mutációk külön, Git-archívumból készített ideiglenes másolatban futnak.

## Első ellenőrzési pont

A StrykerJS 10.2.0 kontrollja a checkout kuponválasz-feldolgozására 68 mutációt hozott létre. A kiinduló tesztek 55-öt észleltek, 13 túlélő maradt. A pontszám 80,88%. Az első regressziók a teljes összegű kedvezményre, a nulla értékű opcionális adatokra, az összegen felüli kedvezmény elutasítására és a használható hibaüzenetre rögzítenek megfigyelhető elvárásokat.

A fast-check 4.8.0 kuponpróbái 480 szintetikus bemenetet, a checkout és a Builder próbái további 700 bemenetet futtatnak. A kupon referencia a kosár darabonkénti sorrendjét értelmezi. A Builder modell oldalanként külön dokumentumverziót és pozíciót követ. Az alap seed `350614`, a két következő próba `350615` és `350616` seedet is használ. Hibakor a fast-check megadja a zsugorított ellenpéldát, a seedet és az útvonalat.

Az alap backend egységcsomagban 1841, a frontend egységcsomagban 46 teszt sikerült. A bővített mutációs és adatbázisos mérés eredményei a következő ellenőrzési pontban kerülnek a jelentésbe.

## Második ellenőrzési pont

A checkout kuponválasz-feldolgozásának változatlan mutációs körében a felismert esetek száma 55-ről 67-re nőtt, a pontszám 80,88%-ról 98,53%-ra. A fennmaradó mutáció ekvivalens. A típusvizsgálat nélkül is kizárja a nem szám típusokat a `Number.isFinite`.

Az adatbázisos modell a checkout ismétlését, készletet, kuponkeretet, rendelési állapotot és az eredeti darabárat ellenőrzi. Az azonos kulcsú párhuzamos próba a két várakozó tranzakciót a PostgreSQL zárolási gráfjában figyeli meg a blokkoló tranzakció feloldása előtt. A számlázási és rendelési állapotmodellek további 900 paraméterezett esetet futtatnak. A beállítási és mérési eltérések a részletes jelentésekben szerepelnek.
