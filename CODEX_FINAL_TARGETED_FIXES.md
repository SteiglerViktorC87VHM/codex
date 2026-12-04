# 21. fázis – CI-stabilitás és célzott véglegesítés

A kiindulási commit `a5e4f26f91367dc0971c158c8bf44ebd3f98a02e`. A próbák Node 24, PostgreSQL 15, Redis 7 és Chromium mellett, szintetikus fiókokkal és helyi Mailpittel futottak.

## AUD-111 – PostgreSQL CI és a tesztmunkamenetek azonossága

A közölt GitHub Actions-hiba a jogosultsági mátrix első pozitív olvasási ciklusában HTTP 401 volt. A kiindulási forrás külön fában, mindkét aláírás idejét azonos másodpercre rögzítve reprodukálta a hibát. Érintett szerep a bolttulajdonos, érintett útvonal a `GET /order/store/:storeId`. A kijelentkezési teszt régi, `jti` nélküli JWT-je és a következő mátrix tulajdonosi JWT-je ekkor azonos `sub`, `role`, `pv`, `iat` és `exp` értéket kapott. Az azonos aláírt token lenyomatát az előző teszt visszavonta PostgreSQL-ben. A jobbára külön másodpercben futó aláírások magyarázzák az időzítésfüggést.

A normál tesztmunkamenetek egyedi `jti` értéket kapnak. A legacy JWT-hez külön regresszió igazolja, hogy ugyanabban a másodpercben egy eltérő munkamenet érvényes marad. A production tokenellenőrzés és az elvárt HTTP 200 változatlan. Az E2E assertion és a GitHub Checks hibaüzenete az érintett szerepet, HTTP-metódust, útvonalat és státuszkódot tartalmazza. A régi futás letölthető naplója ebből a környezetből 403-at adott. [Kiindulási futás](https://github.com/SteiglerViktorC87VHM/codex/actions/runs/46951213129) · [Első zöld javítás](https://github.com/SteiglerViktorC87VHM/codex/actions/runs/47234120476)

## AUD-112 – Többéves analitika

Az analitikai végpontok `calendar=iso` kapcsolója teljes `YYYY-MM-DD` dátum szerint, időrendben csoportosít. A bolti és a platformgrafikon ezt használja. Az eredeti mezők, a paraméter nélküli naptáralak és az üres adatok meglévő helyőrzői elérhetők maradtak. A grafikon tengelye évet is mutat. A dátum a PostgreSQL időzóna nélküli oszlopában tárolt UTC falióra szerinti nap. A korábban ettől eltérő zónában rögzített történeti adatok eredeti zónája az oszlopból nem következtethető vissza.

A különálló PostgreSQL-fixture az évváltás előtti és utáni másodpercet, a február 29-ét, az azonos hónap és nap külön éveit, a törölt rendelés kihagyását, a bevételt, az aktív és összes rendelés számát és a másik tenant kizárását ellenőrzi. Az időszakban rendeléssel nem rendelkező napokból a grafikon nem képez mesterséges értékeket, az üres bolt korábbi válasza megmarad.

90 000 rendelésen hét ismétlés mediánja mellett a régi tömörítő SQL-csoportosítás 71,31 ms alatt 366 sort, az időrendi változat 58,28 ms alatt 1876 sort adott. Az adatsorok száma az évmegőrzés miatt eltér. A forgalmi csúcsú hosztolt analitika továbbra is külön mérési tétel.

## AUD-113 – Korlátos kezelői és vásárlói listák

Az admin címzettválasztó egy kereshető, szerveroldali lapot kér bolt- és felhasználóprojekcióval. Megszakítja az elavult kérést, a kijelölt elemeit a találati oldaltól függetlenül tartja meg. Az admin auditnapló boltkeresője ezt a korlátos boltválasztót használja. A naplólekérésnél a használt boltok neve marad a bejegyzéseken, a teljes választható boltnévjegyzék opt-in kapcsolóval elhagyható.

A saját vásárlói rendelések lapozott nézetében csak a dashboard által megjelenített mezők érkeznek. A bolti és admin értékelési oldalak stabil rendezéssel, lapozva kérnek adatot. A lapozási paraméter nélküli régi tömbválaszok továbbra is elérhetők. A PostgreSQL-tesztek a manipulált boltazonosítót, második oldalt, aktív admin szűrést, illetéktelen szerepet, az auditnaplók maszkolását és a saját rendelésadatokra szűrést fedik. Chromiumban a címzett és az auditbolt kijelölése megmaradt keresésváltáskor.

Öt váltakozó helyi HTTP-minta mediánja, azonos adatbázison:

| Válasz | Régi bájt → új bájt | Medián (ms) |
| --- | ---: | ---: |
| 10 000+ admin címzett vs. első 30 találat | 2 144 368 → 3 537 | 196,37 → 10,54 |
| 2000 saját rendelés vs. első 30 kivonat | 1 672 106 → 4 661 | 51,87 → 19,84 |
| 2000 admin értékelés vs. első 30 | 2 268 894 → 34 074 | 63,54 → 12,51 |
| 1500+ boltos auditnévjegyzék a naplóválaszban vs. külön keresés | 116 065 → 35 | 7,29 → 2,62 |

A negyedik sor csak a naplóválasz méretét mutatja, a névjegyzék első lapja külön lekérés. Az audit részletes szereplőnévjegyzéke és egyes legacy teljes névjegyzékek további célzott munkát igényelnek.

## AUD-114 – Trigramindex mérlegelése

A helyi PostgreSQL-en 60 000 termékre, két tenantra és hét `EXPLAIN (ANALYZE, BUFFERS)` ismétlésre készült összevetés. A ritka részszavas találatszám 10,32 → 0,40 ms, a gyakori kifejezés 11,27 → 15,00 ms, a kétkarakteres minta 11,54 → 13,12 ms lett. Ötszáz visszagörgetett beszúrás mediánja 7,86 → 11,11 ms, a módosított blokkok száma 13 → 27. Az index 3 604 480 bájt volt. A minta vegyes eredménye mellett a meglévő, boltonkénti rendezőindex marad. A trigram Neonon is elérhető, onnan származó terhelési bizonyíték nyitott. [Neon pg_trgm](https://neon.com/docs/extensions/pg_trgm)

## AUD-115 – Szolgáltatói mezők és jogosultsági peremek

Mezőket deklaráló API-kulcs-manifest esetén a kezelői válasz csak a nyilvánosnak deklarált mezőket adja. A nem deklarált értékek és nevük kimaradnak, a belső konfigurációban és független szerkesztéskor megmaradnak. A Billingo és a Stripe ismert nyilvános szervermezői továbbra is elérhetők. Az üres vagy hiányzó manifesttel használt egyedi legacy konfiguráció megőrzi a korábbi szerződést, a felismert hitelesítési mezők kibővített maszkolásával. Teljes automatikus osztályozáshoz ezen legacy pluginoknál szolgáltatói mezőtérkép szükséges.

A valódi PostgreSQL-próba szintetikus, nem deklarált értékkel, titkosított nyers adattal és jogosultság-visszavonással ellenőrzi a szerződést. A kulcskezelés és rotáció változatlan. A szelektált auditfelhasználók lekérése csak az azonosító, név, email és szerep mezőket tölti be.

## AUD-116 – Záró ellenőrzés

A PostgreSQL–Redis E2E-csomag kétszer egymás után ugyanazon a teszt PostgreSQL- és Redis-példányon, majd elkülönített adatbázissal és Redis-példánnyal is sikerült. Futásonként 45 teszt ment át, a regisztrált végpontok és a megfigyelt módszer–útvonal párok száma egyaránt 138. A backend 1734 egységtesztet, a frontend 27 Node-tesztet futtatott. Mindkét Chromium-csomag, a Builder-vázlatpróba, a célzott akadálymentesség, mindkét build és TypeScript-ellenőrzés sikerült. A két production függőségi audit nulla találatot adott.

A fázis sémamódosítás nélkül használja a meglévő nyolc migrációt. Üres adatbázison a migráció, megismételt futás és sémaellenőrzés sikerült. A backend alkalmazáskód nem formázási jelzései 650 → 638. Ezen belül az unsafe member access 386 → 378, az unsafe assignment 155 → 153 és az unsafe argument 39 → 37. A teljes lint a fennmaradó jelzések miatt hibakódot ad. A cache alapértékei változatlanok, új 30 perces cache-mérés ebben a fázisban nem futott.

## Nyitott tételek

- Bizonyos legacy névjegyzékek, a bolti audit aktorválasztója és a teljes adminisztrátori törlési, szűrési és szolgáltatói keresztszorzat részben nyitott.
- Az ESLint örökölt jelzései, az egyedi, mezőtérkép nélküli szolgáltatók titokosztályozása és a hosztolt terhelési bizonyíték nyitott.
- A projektgazdai kulcstár, szolgáltatói elfogadás, Stripe-kulcs visszavonása és éles retenció a korábbi kiadási feltételek szerint kezelendő. [Kiadási kapuk](CODEX_RELEASE_CHECKLIST.md)

## 22. fázis

Az adminisztrátori felhasználókezelés új böngészős eredményeit és a nyitva maradt kombinációkat a [22. fázis mátrixa](CODEX_FUNCTIONAL_ACCEPTANCE_MATRIX.csv) tartalmazza.
