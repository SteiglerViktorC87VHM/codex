# A végleges mérés munkanaplója

Kiindulás 548057c5f0f04fa863cd20e9e7e98859e153dcfb, codex/audit-phase-3. A hivatkozott napló nem szerepelt az ellenőrzött ágban, itt indul a követés. A 27. fázis és az e270e627 történeti adatai külön maradnak.

A kapacitásmérés feltétele az FK-02, FK-07, NFK-12, NFK-13, NFK-14 helyi implementációs ellenőrzése és a teljes regresszió. A külső igazolások nem helyettesíthetők szimulációval. Az izolált helyi próbákhoz nincs szükség szolgáltatói kulcsra. Aktív hosztolt cél, költségkeret és terhelési engedély hiányában hosztolt terhelés nem indul.

## AUD-190

FK-07. Az AU1 belépés naplóhiba esetén 503-at ad, a kontroll sikeres. A külön mentett üzleti esemény tartalék táblába kerülhet, az AU12 kettős helyreállítás után egy rekordot igazolt. A 13. migráció üres és frissített adatbázison, a build, 21 célzott teszt és AU1–AU12 sikeres. Az adatbázissal együtt kieső tartalék és a külön írás előtti leállás határ marad. Következik az adatminimalizálás.

## AUD-191

NFK-14. Külső helymeghatározás csak külön engedéllyel, nyers böngészőazonosító nélkül. Beágyazott titkok és rendelési személyes mezők maszkolása beíráskor, visszaolvasáskor és a történeti eszközben. Build, 132 próba és a három szintetikus rekord előnézete, hibás darabszám miatti visszagörgetése, maszkolása és ismételt ellenőrzése sikeres. Valós mentések és megőrzési szabályok vizsgálata külön szükséges. Következik a szolgáltatói szerződés.

## AUD-192

NFK-13. A foglalás a szolgáltatóhoz kötött. Második helyi adapterrel az egyeztetés, téves összeg és rendelés, szolgáltatócsere, időtúllépés és ismételt esemény vizsgált. Az első negatív teszt 409-et várt a helyes 400 helyett, javítva. 501/501 célzott teszt, build és migráció rendben. Új nyilvános belépéshez továbbra is aláírás-ellenőrzés kell.

## AUD-193

FK-02 és NFK-12. Aktív EasyPost-telepítés és a tényleges bolt jogosultsága kell. Öt másodperces megszakítás, nincs automatikus ismétlés vagy külső válasz továbbítása. 109 célzott és 1806 egységteszt sikeres, köztük tíz egyidejű elakadás melletti független olvasás szimulált idővel. Külső összeköttetés, feladás, pénzügyi eredmény nem igazolt. A két új migráció statikus ellenőrzését még javítani kell.

## AUD-194

A két migráció visszagörgetése hibás alakú válasznál is leáll. A 46/44-es lint túllépés javítása után 44/44, a keret változatlan. Sikeres backend build, 14 migráció üres és 13-ról meglévő szintetikus adatokkal, sémaegyezés, 1806 egységteszt és 65 E2E ismételve, frontend 46 teszt és Next build, mindkét npm audit --omit=dev nulla találat. Az öt követelmény helyi módosításai elkészültek. Külső minősítés külön marad. A helyi mérésekhez rögzített alkalmazásfa innen változatlan.

## AUD-195

P1 mérőprogram. A helyi próba 10 VU mellett 312 kérésnél nem jelzett hibát, az első és ismételt oldallekérés MISS, majd HIT. A 10/50 lépcsők után 100 VU, két bolt, 60+300 s, ABC BCA CAB, új folyamat és új katalógusverzió futásonként. A teljes sorozat eredménye még nyitott.

## AUD-196

P3 mérőprogram. A 27. fázis eredeti programja változatlan. Az új változat saját adatbázist igényel, külön írja a HTTP- és műveleti időket, helyettesíti a külső szolgáltatásokat. A szintaktikai próbák sikeresek. Az érdemi futtatás a P1 után következik az erőforrások megosztásának elkerülésére.

## AUD-197

P6 tesztprogram. A böngészős próbát a kiindulási forrásból állítja elő. Külön méri a szerkesztő és a nyilvános oldal navigációját, a hosszú feladatokat, az előzménykezelést és a nagy PNG-t. A generálás és szintaxis ellenőrzött, az 1000 blokk feltételes próba.

## AUD-198

P2/P4 és skálázási mérőprogram. 2, 10, 50 és 100 bolt, 50–1500 termék, idegen bolti jogosultság és válaszban keresett bérlői jelölő. Öt ellenőrzés a válaszvizsgálón sikeres, a mérési adatok később következnek. A futó P1 változatlanul a 7bf0b3b indításkori programját használja.

## AUD-199

P5 és hibainjektálás. Szintetikus versenypróbák, együttes kapcsolathiba és azonos kulcsú ismétlés utáni adatbázis-ellenőrzés. A Redis szüneteltetése csak elkülönített 26429-es helyi példányon engedett. Szintaxis ellenőrizve, a futási eredmények még nyitottak.

## AUD-200

Hosztolt előkészítés. A program egy érvényes helyi konfigurációt elfogadott és nyolc hibásat elutasított. A tranzakciós tesztadat-generátor helyi üres adatbázison két boltot hozott létre. Hosztolt terhelést nem indítottam. A dff2fd7 alkalmazásverzió GitHub Verify és Browser compatibility eredménye sikeres (51481592368, 51481592373).

## AUD-201

P1. dff2fd78985fd3778a68e4e2ad11011125c5a008 alkalmazás, 7bf0b3b33f91d29922d007c7aec7f36bc0440dd6 mérőprogram. Kilenc stabil ablak 750 070 HTTP-kérése, nulla váratlan hiba. A, B, C egyesített p95 rendre 52,380, 136,181 és 73,685 ms, a végpontok külön a p1.csv-ben. C második körében 9 Redis-hibajelzés és 142 közvetlen tartalék olvasás mellett sem volt hibás válasz. A külön átadott nyers fájlok lenyomata p1.sha256.

## AUD-202

P3 kilenc rövid futása. 17 778 stabil HTTP-kérés, nulla váratlan hiba. A három mód p95 értéke rendre 23,061, 22,856 és 22,327 ms. Az eltérést az ismétlések szórásával együtt kell értelmezni. Mindegyik próbán egyezett az új rendelések, a kulcsok és a készletlevonások száma. A két példányon párhuzamosan megismételt aláírt fizetési eseményeknél az ellenőrzött számlázási hívásszám is egyezett. A számlázó helyi helyettesítő volt.

## AUD-203

P3 tartósság. A 93ec2a135acc8ca322cbbe0edace65cbcaefff3b mérőprogrammal 3600 s alatt 285 922 HTTP-kérés, 79,42 kérés/s, p95 18,085 ms, nulla váratlan hiba. Az 50 klienses csúcs után 10 kliens mellett a p95 18,308 ms. A teljes próbában 14 157 új rendelés és készletlevonás, 2831 ismétlés, 1573 duplán küldött tesztfizetés, 1573 számlázóhívás, nulla maradt foglalás. A külső szolgáltatások helyettesítettek.

## AUD-204

A stresszlépcső előtt a három P1 futás, utána az előző szint a döntés alapja. Megállás többek között 1,70 CPU-mag, 0,80 generátormag, 6,8 GB gépmemória, legalább három mintában 80% feletti kapcsolati várakozás, p95 legalább 1 s vagy 1% feletti hiba mellett. A három kizáró okot külön negatív egységpróba ellenőrizte.

## AUD-205

Külön, mérésen kívüli profilozás. A PostgreSQL a tesztbolt valódi API-hívásai során kiadott SELECT utasítások terveit írásvédett tranzakcióban adja vissza. A program nem ment kéréshitelesítést. Az újraszerializálási részpróba nem azonos a szerver teljes idejével. Szintaxis ellenőrizve.

## AUD-206

P2. Kilenc 50 klienses mérés stabil szakaszában összesen 20 250 kérés és 1692 elvárt, idegen bolti 403, váratlan hiba nélkül. A szűrt listák, lapozás, kategória, értékelés, nyilvános lapok és bolti tartalom tesztje a szintetikus névjelölőket is ellenőrizte.

## AUD-207

P4 nyolc feltáró mérés, két példány, Redis és LRU, 50 kliens. A stabil ablakokban 17 985 kérés, mindegyik bolt kapott forgalmat. 1504 jogosultsági próba várt 403 eredménnyel, nulla hibás válasz a vizsgált jelölők alapján. A nyolc cella egyedi mérése nem igazol tartós teljesítménykülönbséget.

## AUD-208

Tizenkét rövid futás, 100 kliens, azonos 1 s szünet és C mód. Az 1, 2 és 4 példány medián átbocsátása 281,4, 292,0 és 294,7 kérés/s körüli. A zárt terhelés elméleti üteme 300 kérés/s, ebből telítési kapacitás nem számítható. Az egy magra rögzítés a CPU-hozzárendelést változtatta, a teljes gép keretét nem.

## AUD-209

Az 1000 B lépcső 5168 ms mintáján 10 foglalt kapcsolat és 754 várakozó miatt leállt. Nem keletkezett stabil szakasz. Az összesítő először üres lista miatt hibázott. A javítás ezt sikertelen kapunak tekinti, továbblépést nem enged. A hibás naplót megőriztem. A leállási feltételek változatlanok, a negatív regressziós próbák sikeresek.

## AUD-210

Az A és a C mód 500 kliensnél 1,86 és 1,92 magot használt, ezért nem nőtt tovább a terhelés. A B az 1000 fős bemelegítéskor állt meg. A legutolsó elfogadott lépcsőn 30 + 300 s ellenőrzés következhet. A hibás 500 A kapu negatív tesztje megakadályozta az indítást.

## AUD-211

Folytatás a fbebddf8c4cd67bd3534e10a2797cd96c9d5516b változatról. A 21 előző commit és 207 fájl lenyomata egyezett. A gép újraindult, a korábbi adatok megmaradtak. A tartalék hitelesítési védelem Redis-hibánál 503-at adott. Együttes kiesésnél a pénztár 500-at jelzett, azonos kulccsal két 201-es ismétlés után egy rendelés és egy levonás maradt. Az ötven kártyás foglalásból egy nyert, 41 kapcsolati timeout történt, nyolc üzleti elutasítás. A hideg párhuzamos próba hét MISS miatt sikertelen, az eredeti elvárás egy. A további vizsgálat ezeket megőrzi.

## AUD-212

Az újraindítás előtti és utáni méréseket külön kell értelmezni. A P1 rövid kalibrációt követően 6, 10 és 16 kapcsolat vizsgálható, rotált sorrendben. Csak az elkülönített tesztfolyamat kap más poolméretet, az 5 másodperces kapcsolati korlát változatlan. A készletversenyben az üzleti elutasítástól eltérő hibák külön sikertelennek számítanak. A lokális biztonsági kapuk és a korábbi negatív próbák sikeresek.

## AUD-213

A párhuzamos hideg feltöltés egyetlen MISS feltétele változatlan. Az elkülönített diagnosztikai módban a többi utófeltételt is ellenőrzi a program, majd a hideg próba eltérésével hibát jelez. A helyi és Redis-lejárat 3,2 és további 61 másodperc valódi várakozással vizsgálható. Szintaxis ellenőrizve.

## AUD-214

Az első gépidőszakban öt perc alatt 250 klienssel A és C tartalékkal teljesített. Az 500 B HTTP-feltétele teljesült, de az átlagos gépterhelés 1,747 mag volt. Az újraindítás után a kiegészítő 250 B mérés 1,805 mag és 1700,25 ms legmagasabb p95 mellett nem teljesített. Azonos névleges erőforrás mellett sem összevonható a két időszak. A közös terhelési szintet rövid kalibráció alapján külön kell megállapítani.

## AUD-215

A második gépidőszak 10, 50 és 100 klienses kalibrációi közül kizárólag érvényes rövid próba után indulhat új 30 + 300 s ablak. Ha a hosszabb mérés nem teljesít, az alacsonyabb, már ellenőrzött lépcső következik. Ismételt futtatás megőrzi a lezárt mérést. Üres engedélyező naplóval nem indul kérés.

## AUD-216

A 6, 10 és 16 kapcsolatos, háromszor ismételt 50 klienses A-próba mediánja 109,2, 112,2 és 107,9 kérés/s. A csúcsban várakozók száma 44, 40 és 34. A 16-os készlet nem hozott következetes gyorsulást. A tízes alapérték változatlan. Az új időszakban a 100 A 1,70082 maggal a küszöb fölött volt, ezért csak az 50 A, 100 B és 100 C ellenőrizhető elsőként öt percig.

## AUD-217

Második időszak, közös gép. Ötperces elfogadott stabil szakaszok A 50 VU 120,15 kérés/s, B 100 VU 193,56 kérés/s, C 100 VU 211,11 kérés/s. Az első rövid C 250 mérésbe fájlellenőrzés esett. Külön megőrizve. Elkülönítve a p95 maximum 870,58 ms, 1,857 mag miatt nincs továbblépés. Az eredmény lépcsőnkénti becslés. Az 1000 B első időszaki megállítása továbbra is érvényes.

## AUD-218

Párhuzamos ismétlésben 12 kérésből egy MISS és 11 HIT, 3,2 s után HIT, további 61,137 s után MISS, majd HIT. Az eredeti hét MISS eredmény továbbra is sikertelen. Három LRU-próba és 27 valós olvasási terv mentve. A listázás 50, 500 és 1500 terméknél egyaránt két SELECT, a legnagyobb törzs 990 394 bájt volt.

## AUD-219

Ötven egyidejű kártyás foglalás egyetlen darabra, három ismétlés minden méretnél. Egy nyertes mellett 6 kapcsolattal 45, 10 kapcsolattal 41, 16 kapcsolattal 35 kapcsolatfelvételi időtúllépés volt mindhárom körben. A termék zárolása után a globális beállításlekérdezés második kapcsolatot kért. Az alkalmazáskód ebben a mérésben a dff2fd7 fordítása. A naplóban szereplő HEAD eltérései a mérési jegyzőkönyvek mentései.

## AUD-220

A készletfoglalás a tranzakcióhoz tartozó adattáron olvassa a beállítást. Hiányzó sor létrehozása is ugyanitt történik, a tranzakción kívüli lekérdezés változatlan. Az időtartam, a sorzár és a készletszabály maradt. Build és séma rendben, 1809 egységteszt és 65 E2E sikeres, a statikus keret teljesült. A javítás az élő foglalási ágat érinti, a P1–P4 olvasási és a közvetlenül szimulált fizetésindítási méréseket nem írjuk át az új verzióra.

## AUD-221

8df822cf51ab91527ce3e28fa4903d779cf13b3b. A javítás után kilenc sikeres ellenpróba, 450 kísérletből 9 nyertes, 441 készlethiány miatti szabályos elutasítás, nulla váratlan hiba. Korábban 363 kapcsolati timeout történt. Minden próba végén 53 rendelés, 53 kulcs, 53 tétel, egy kuponhasználat, nulla maradt foglalás. A többi mérésben nem használt foglalási ágat külön újramértük.

## AUD-222

A 8df822c helyi buildjén 50, 200, 500 és 1000 blokkot, továbbá 4,51 MB-os PNG-t vizsgáltunk Chromium alatt. Mind a 15 ciklusban 0 px volt a mért pozícióhiba. A képes mentés maximuma 2256 ms. Az egy munkameneten belüli ciklusokból nem becsülhető böngészők közötti megbízhatóság.

## AUD-223

A hosztolt útmutató elkülöníti a helyi P1 és a javított alkalmazás telepítési azonosítóját. A minta minden engedélye kikapcsolt, a konfigurációs teszt sikeres. Külső futás nem történt.

## AUD-224

A nyers adatokból külön könyvtárban újraszámolt CSV- és JSON-táblák bájtra egyeznek, a PNG-ábrák lenyomata egyezik. A confirm500B a CPU és három túl hosszú sor miatt, a confirm250B a p95, CPU és 21 hosszú sor miatt sem fogadható el. A mérőprogram három Node-próbája és a stressz negatív regressziója sikeres. A 8df822c Verify sikeres. A WebKit két kezdeti hibája után mindkét eset ugyanazon kódon sikerült, a hiba oka nyitott.

## AUD-225

Helyi zárás. A 25 elfogadási feltétel változatlan. Az NFK-13 és NFK-14 a vizsgált határokon teljesült, az FK-02, FK-07 és NFK-12 részleges. A 83 oldalas kiadás 92 jegyzékbejegyzése, 39 forrása és a követelménymátrix egyezik. A 385 mérési és ellenőrzési lenyomat ellenőrizve. A személyes dokumentumok a külön átadott csomagban maradnak. Hosztolt próbához a program és az útmutató elkészült, a külső eredmény, a hiteles iratok, hét forrás és a natív Word-ellenőrzés nyitott.

## AUD-226

Az e797e1e mentés 1414 fájlját újra kibontva is ellenőriztem. NFK-12. Az ismert kapcsolatszakadásokat az API szabályozott 503-as válaszra képezi, az alkalmazáshibák és a 4xx válaszok változatlanok. A két függőség együttes hibájánál 503, két ismétlés után egyetlen rendelés maradt. 1816 egységteszt, 65 HTTP-próba, 46 klienspróba, build és lintkeret sikeres. A korábbi WebKit-hiba a lezáró commiton is visszatért, célzott vizsgálata következik.

## AUD-227

A WebKit hibája az újabb futásban is a rendelés válaszának megvárásakor jelentkezett, még a számlázói hiba előidézése előtt. A teszt ellenőrzi a profil megjelenését, az összes beírt mezőt, az érvényességi okot és a böngésző fókuszát. Az eredeti állítások és a 7500 ms határ megmaradtak. A kérés elküldését a válasz mellett külön figyeli. Helyben 1816 + 65 + 46 teszt és a két build sikeres. A WebKit ellenőrzés a távoli futás feladata.

## AUD-228

Az öt sikertelen zárkísérlet után a 110 ms-os kontrollban 12 olvasó 12 betöltést indított. Két további csak olvasó ellenőrzéssel a 180 ms-os határ változatlan. Az első javítás utáni sorozat egy ismétlése 11 betöltést adott, ezt is megőriztem. A következő három teljes sorozatban mind a hat 110 ms-os eset 1 betöltés és 11 találat. Mindkét valódi kétpéldányos próba is 1 MISS, 11 HIT. A 240 ms-os eset továbbra is közvetlenül olvas. 1817 egységteszt, 65 HTTP-próba és 46 klienspróba, build és lint rendben.

## AUD-229

FK-07. Az üzleti változás és a szűrt esemény azonos tranzakcióban tartós. Induláskor legfeljebb 500 várakozó tétel pótlása, a többi köteghez replay-audits.sql. A kötelező műveleteknél közvetlen naplózás maradt. A fiókkapcsolás és leválasztás is tranzakciós, az elutasított próbálkozások naplózása megvárt, teljes adatbáziskiesésnél nem garantálható. AU13–AU15 PostgreSQL-ben igazolták a megszakított közzétételt, a párhuzamos egyszeri pótlást és a visszagörgetést. 1819 egységteszt, 65 HTTP-próba és 46 felületi teszt, fordítások, séma és lintkeret sikeres.

## AUD-230

FK-02 és NFK-12. A nyomkövetés a bolt, telepítés és rendelés ellenőrzése után indul. A 15. migráció tartósan rögzíti a kísérletet, bizonytalan kimenetnél csak azonosító szerinti egyeztetés engedett. A Stripe Connect időkorlátja 15 másodperc, automatikus ismétlés nélkül. 194 célzott teszt és a PostgreSQL-alapú HTTP-próba, majd 1840 egységteszt, 66 HTTP-próba és 46 kliensoldali teszt, fordítások, séma és lintkeret sikeres. A szolgáltatói válasz helyettesített, a tényleges feladás és az elszámolás nincs igazolva.

## AUD-231

A d3ee7e0 CI a tesztben névtérként importált Stripe típusánál megállt. A teszt közvetlenül a példányt vizsgálja, mindkét határérték változatlan. A teljes típusellenőrzés mindkét oldalon, 85 célzott teszt, 1840 egységteszt, 66 HTTP-próba, 46 felületi teszt, séma, lintkeret és fordítás sikeres. A hosztolt minta a mért d3ee7e0 kiadáshoz kötött, az alapbeállítás megtagadja az indítást. A 15 794 új stabil P3-mintában nulla váratlan válasz mellett mindhárom p95 nagyobb lett. Az FK-07 lezárható, FK-02 és NFK-12 külső igazolásig részleges. 23 teljes, 2 részleges követelmény.

## AUD-232 · FK-02 / TR2

Az adminisztrátori katalógus és a kezelőfelület a logistics értéket használja. Az EasyPost kizárólag shipping értéket fogadott el. Az adminisztrátori létrehozást és a tulajdonosi telepítést végigjáró tesztben a hitelesítőadat-ellenőrzés javítás előtt 400-at, utána 201-et adott. Az előző, közvetlenül felvett shipping rekord tesztje megmaradt. Más kategóriával még egyező azonosító esetén sem indulhat hívás. A szolgáltatói válasz helyettesített, a külső elfogadás nyitott. Az eredmény 195 célzott egységteszt és három célzott HTTP-próba, majd 1841 egységteszt, 67 adatbázisos teszt és 46 kliensoldali teszt. Mindkét build, típuselemzés, a séma és a lintküszöb ellenőrzése sikerült. A változás nem érinti a P1–P6 mérési útvonalakat.
