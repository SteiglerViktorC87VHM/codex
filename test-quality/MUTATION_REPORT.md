# Mutációs eredmények

Mindkét oszlop ugyanazokat a változatokat tartalmazza az adott sorban. A Stryker pontszáma az állítással felismert eseteket és az időtúllépéseket összeadja. Eredmények a StrykerJS 10.2.0 parancsfuttatójából.

| Kódrészlet | Változat | Felismert előtte → utána | Időtúllépés előtte → utána | Túlélő előtte → utána | Pontszám előtte → utána |
| --- | ---: | ---: | ---: | ---: | ---: |
| Checkout kuponválasz | 68 | 55 → 67 | 0 → 0 | 13 → 1 | 80,88% → 98,53% |
| Backend kedvezményszámítás | 22 | 19 → 22 | 0 → 0 | 3 → 0 | 86,36% → 100% |
| Builder előzmények teljes kijelölt tartománya | 108 | 64 → 89 | 12 → 12 | 32 → 7 | 70,37% → 93,52% |
| Három különálló tartomány összesen | 198 | 138 → 178 | 12 → 12 | 48 → 8 | 75,76% → 95,96% |
| Builder bájtkeret célzott utómérése | 31 | 25 → 27 | 0 → 2 | 6 → 2 | 80,65% → 93,55% |

Az összesített, időtúllépés nélküli felismerési arány 69,70%-ról 89,90%-ra nőtt. A táblázat Builder-sorai közül a bájtkeret-utómérés átfed a teljes tartománnyal, ezért külön értékelendő. A későbbi, szintén átfedő darabszámpróba 4/4 változatot ismert fel, időtúllépés nélkül. Ez a próba az előzményvermek összeadását kivonásra cserélő változatot is észlelte. A teljes 108-as kör a korábbi lezárt mérést mutatja. [Esetenkénti értékelés](MUTATION_SURVIVORS.csv)

## Ekvivalencia és határértékek

A checkout 15-ös változata a `typeof v === 'number'` feltételt igazra cseréli. Az eredeti és a módosított ág a `Number.isFinite(v)` eredményétől függ. A szabványos függvény konverzió nélkül hamisat ad minden nem szám típusra és a nem véges számokra. Véges szám esetén a kivett típusfeltétel eleve igaz, ezért mindkét változat ugyanazt a `v >= 0` vizsgálatot futtatja. A bizonyítást 25 reprezentatív értéken végzett próba ellenőrizte, köztük negatív nullával, numerikus sztringgel, `BigInt`-tel, szimbólummal és konverziókor kivételt dobó objektummal. [ECMAScript, Number.isFinite](https://tc39.es/ecma262/#sec-number.isfinite)

A Builder 103-as változatánál (a bájtkeret-körben 27-es) az egyedi, számban pontosan ábrázolható sorszámok mellett a szigorú és a megengedő összehasonlítás ugyanazt a régebbi bejegyzést választja. Ha a két verem egyike üres, az üres-verem ág vagy az `undefined` összehasonlítás azonos választást ad. A 70-es változatnál a képsztringek értéke, a referencia-bájtszámlálás és az előzményekből visszaállított tartalom megmarad. A motor memóriamegosztására és a futásidőre ebből nem adható ekvivalenciagarancia.

Az utómérések a teljes Builder-kör hét túlélőjéből ötöt felismertek. A határon elfogadott és a határon túli bejegyzések, a legrégebbi undo vagy redo elem kiválasztása, valamint a két verem közös kerete mind külön megfigyelhető állítást kaptak. A két célzott időtúllépést külön rögzítettük. Mindkét változat az eltávolító ciklus előrehaladását érinti. A vizsgált jelentésekben nulla `NoCoverage` és nulla érvénytelen mutáció szerepel. A futtatóban a `coverageAnalysis` ki volt kapcsolva, és nem futott mutációnként külön TypeScript-validálás.

A pontszám a kijelölt üzleti és előzménykezelési kódrészletekre érvényes. Rendelés, fizetés, készlet, audit, jogosultság és cache esetén a jelen fázisban műveletsorok, állapotellenőrzések vagy korábbi többpéldányos bizonyíték áll rendelkezésre. A teljes modulokra mutációs pontszám nem áll rendelkezésre. A két eredeti checkout JSON és futási napló az ellenőrzőösszeggel ellátott auditbizonyíték-csomag része. [Mérési parancsok](README.md) · [Üzleti invariánsok](BUSINESS_INVARIANTS.csv)
