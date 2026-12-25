# Hosztolt próba elkülönített tesztpéldányon

A mintafájlban a javított alkalmazás (d3ee7e0612376ee8390c3a761d88ffbdc3a5d8e7) szerepel. A helyi P1 közvetlen összehasonlításához külön sorozatban a dff2fd78985fd3778a68e4e2ad11011125c5a008 változatot telepítsd és add meg. Eltérő változatok mintáit külön értékeld.

Ez a futtató a P1 olvasásait méri. A felhőben a többi profil helyi programját ne irányítsd át éles címre. A költség pénzügyi korlátját a szolgáltatónál kell beállítani. A kliens az indított kérések számát és a beérkezett választesteket korlátozza. A már folyamatban lévő kérések befejeződhetnek.

1. Külön Railway szolgáltatás, Neon tesztág, Upstash tesztpéldány és Vercel előnézet kell. Ellenőrizd a terhelési szabályokat, kérj tulajdonosi és szolgáltatói engedélyt. Rögzítsd a régiókat, csomagot, CPU, RAM, PostgreSQL-kapcsolat, Redis-parancs és adatforgalom keretét, induló díjakat és automatikus számlázási korlátot. Tiltsd a valódi levélküldést és a valódi pénzügyi kapcsolatokat. Kizárólag új szintetikus fiókokat használj. A program nem hoz létre felhős erőforrásokat.
2. Azonos alkalmazásverziót telepíts minden módhoz. A Backend könyvtárban futtasd az npm ci, npm run build, npm run db:migrate, majd npm run db:check-schema parancsokat a projekt telepítési útmutatója szerinti TLS-beállításokkal. A közzétett változat alkalmazásfáját az itt megadott verzióhoz ellenőrizd. Azonos darabszámú API-példányt használj. Mentsd a telepítési azonosítókat. A Vercel előnézet a teszt API-t használja, de a P1 közvetlenül az API-t hívja.
3. Üres, migrált tesztadatbázison hozz létre két tulajdonost, majd használd az alábbi hosted-seed.sql eljárást. Az eljárás hozza létre a két boltot. A helyi read.cjs seed függvényével azonos tartalom szükséges. A két bolt neve alfa és beta, boltonként egy kategória, 100 termék 1500 Ft árral, 10 készlettel, három oldal, oldalanként 10 TEXT elem. Bejelentkezés után a két tulajdonosi tokent és az első oldal azonosítóját a megfelelő bolt adataihoz rendeld. A titkos beállításokat a repón kívül, 0600 jogosultsággal tartsd. Ne készíts JWT-t szolgáltatói titok átadásával. A próba az elemszámokat is ellenőrzi.
4. Állítsd be a CATALOG_CACHE_ENABLED és CATALOG_LOCAL_CACHE_ENABLED értékpárt A esetén false és false, B esetén true és false, C esetén true és true értékre. Legyen CATALOG_CACHE_METRICS=true. Ne módosíts más Redis-funkciót. Induláskor rögzítsd a hideg példány első kész állapotának idejét és az alkalmazás régiójából a Neon SELECT 1 és az Upstash PING késleltetését húsz ismétléssel. Minden új sorozathoz a tesztadatok azonos pillanatképét és új katalógusverziót használj. Ne töröld a teljes Redis-adatbázist.
5. Node 22 vagy újabb alatt ebből a könyvtárból futtasd az alábbiakat.

```bash
node hosted.spec.cjs
umask 077
mkdir -p "$HOME/perf-private"
cp hosted.example.json "$HOME/perf-private/run.json"
chmod 600 "$HOME/perf-private/run.json"
```

6. A run.json fájlba írd be az engedélyezett HTTPS eredetet útvonal nélkül, külön a gépnevet, a telepített teljes commitot, a boltok id, page, token értékeit és a mérési környezet mezőit. A costCap pénznemmel megadott összeg. A maxVU, maxRequests és maxBytes jóváhagyott pozitív egész felső határ. Kéréskeret-becslés legfeljebb 12 + 3 × VU × (1 + bemelegítés + mérés). Az adatforgalomhoz az első ellenőrzésből számolj tartalékkal, külön számíts a Redis és SQL forgalomra. Csak tényleges jóváhagyás után legyen a négy igazolás true. Az első lépcső 10 VU.

```bash
node hosted.cjs "$HOME/perf-private/run.json" "$HOME/perf-private/A-1-10"
```

7. Vizsgáld meg a keletkező JSON- és CSV-fájlokat és az ugyanarra az UTC-időre exportált szolgáltatói mutatókat. A JSON pass mezője önmagában nem engedély a továbblépésre. Csak maradék szolgáltatói, költség- és generátorkapacitás mellett add meg previous értékként az előző JSON abszolút útvonalát, headroomReviewed értéknek true-t, vu értéknek a következő lépcsőt. Futtasd új kimeneti névvel. A sorrend 10, 50, 100, 250, 500, 1000, 2500, 5000, 10 000, opcionálisan 20 000. Az utolsó két szinthez külön írásos engedély, költség- és kapacitásigazolás, valamint highLoadApproval mező kell, benne gépnév/VU/teljesGitAzonosító. Egyetlen kliensgéppel telítődés közelében állj meg. A program nem osztja szét a forgalmat több gépre.
8. A 100-as szint 60 + 300 s, a többi 15 + 60 s. Három ismétlés sorrendje ABC, BCA, CAB. Minden módváltásnál kezdd a 10-es lépcsőn. Az ismétlést a repeat, a módot a mode mezőben vezesd. Minden kör után egy másodperc a szünet. Megállás 401, 403, 429, időtúllépés, 5 s feletti válasz, hibás próba, legalább száz befejezés után 1% feletti hiba, generátor- vagy költségkorlát esetén. Ha a szolgáltató riaszt vagy a korlát előbb közel kerül, szakítsd meg a futást. A sikertelen mérést és a részleges CSV-t is őrizd meg.
9. A kiértékeléshez csak a stable sorokat használd. Végpontonként az idő szerint rendezett n adat felső egészre kerekített 0,95n sorszámú értéke legyen 1000 ms alatt. A hibaarány legfeljebb 1%. A teljes nyers sorokból képezz összevont percentilist. Csatold a regionális késleltetéseket, költségkülönbséget és szolgáltatói exportot. A beállításfájl, token és titok nem melléklet.

## Az adatkészlet elkészítése

A harmadik lépésben a két fiók létrehozása után az üres tesztboltok és a teljes minta egy lépésben előállíthatók. Kizárólag kijelölt tesztkapcsolattal, titokfájlon keresztül beállított libpq környezettel futtasd. A két email-cím egyezzen a szintetikus fiókokkal. A program meglévő bolt esetén visszagörget.

```bash
PGAPPNAME=approved-synthetic-fixture psql -X -v alfa=alfa@example.test -v beta=beta@example.test -f hosted-seed.sql
```

## Kiadás és lezárás

A mintában a d3ee7e0 alkalmazásverzió szerepel, 15 migrációval. A tesztadatok betöltése előtt a kiszolgáló telepítési naplójából ellenőrizd a kódazonosítót és a sikeres sémaellenőrzést. A minta tiltott alapállapotú. A tesztfiókoknál csak rövid élettartamú tokent használj. Az első próba előtt a Backend/test/performance/final könyvtárban futtasd a helyi ellenőrzést.

```bash
node --test hosted.spec.cjs
```

A 100-as mérésnél a 300 másodperces stabil időszak előtt külön 60 másodperc a bemelegítés. A rövidebb lépcsők nem igazolnak ötperces kapacitást. A többpéldányos összevetéshez csak az API példányszámát változtasd, a terheléselosztó mögött egy, kettő és négy példánnyal, azonos teljes adatbázis-kapcsolati keret mellett. Ha bármelyik sorozatnál elfogy a tartalék, ne lépj tovább. A leállítás után érvénytelenítsd a próbafiókok tokenjeit, kapcsold le a tesztpéldányokat, ellenőrizd az utolsó költségkimutatást és a naplók titokmentességét. Kizárólag tisztított mérési adatokat archiválj.
