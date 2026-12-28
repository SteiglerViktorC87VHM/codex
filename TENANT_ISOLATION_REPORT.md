# Tenantizoláció és HTTP-jogosultság

Az AUTH-01 futás az Express-router 156 bejegyzését egyenként párosította a Nest vezérlők deklaratív szabályaival. A jogosultsági mátrix külön mutatja a deklarált guardot, a szerepeket, a tenantengedély nevét, a közvetlenül ellenőrzött HTTP-eredményeket és a korábbi több szerepkörös bizonyítékot.

A 121 kötelező JWT-végponton 363 kérés igazolta a vendég, az érvénytelen munkamenet és a lejárt munkamenet 401-es elutasítását. További 45 kérés igazolta a vásárló 403-as elutasítását ott, ahol a deklarált platformszerep kizárja a vásárlót. A hét megfigyelt üzleti és audit tábla elemszáma változatlan maradt, a megfigyelt szerveroldali HTTP-kliens nem indított külső kérést. A számlálópróba nem helyettesíti a mezőszintű végállapot-ellenőrzést vagy a Redis-kulcsok megfigyelését.

A 35 egyéb végpont egy része nyilvános, opcionálisan hitelesített vagy szolgáltatói szabállyal védett. Ezekre a kötelező JWT mintája nem alkalmazható. A tulajdonszintű hozzáférés, a szolgáltatói ellenőrzés és a cache- vagy egyéb mellékhatás külön célpróbát igényel. Üres cella esetén az adott állítás e mérésben nincs igazolva. [Végpontonkénti mátrix](FULL_HTTP_AUTHORIZATION_MATRIX.csv)

## Tranzakciós delegáció

A termékmódosítás és törlés a terméksor zárolása után ugyanabban a tranzakcióban ellenőrzi és osztott zárral védi a jegyzett delegált szerepet és tagságot. Ha a visszavonás addig befejeződött, az írás 403-mal leáll. Ha az írás már megszerezte a jogosultsági zárakat, a kapcsolódó szerep vagy tagság írása a terméktranzakció befejezéséig várhat. A tulajdonos és a platformadmin korábbi jogosultsági szabálya megmarad.

Öt célzott PostgreSQL-eset sikerült. Ezek közül kettő igazolja a szerep és tagság törlését olyan delegált ármódosítás alatt, amelynek várakozását a PostgreSQL zárolási gráfja megfigyelte. Az ár, készlet és termékaudit ellenőrzése a tartós állapoton történt. A feltöltött regresszió a már megszerzett termékírási jogosultságot és az ismételt visszavonást is a meglévő próbákkal együtt futtatja.

A javítás a meglévő termék módosítását és törlését érinti. A terméklétrehozás, a rendelések, kuponok, marketing, Builder, pénzügy és csapatkezelés azonos tranzakciós pontjain a teljes bizonyíték nyitott.
