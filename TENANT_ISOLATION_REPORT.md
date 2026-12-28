# Tenantizoláció és HTTP-jogosultság

Az AUTH-01 futás az Express-router 156 bejegyzését egyenként párosította a Nest vezérlők deklaratív szabályaival. A jogosultsági mátrix külön mutatja a deklarált guardot, a szerepeket, a tenantengedély nevét, a közvetlenül ellenőrzött HTTP-eredményeket és a korábbi több szerepkörös bizonyítékot.

A 121 kötelező JWT-végponton 363 kérés igazolta a vendég, az érvénytelen munkamenet és a lejárt munkamenet 401-es elutasítását. További 45 kérés igazolta a vásárló 403-as elutasítását ott, ahol a deklarált platformszerep kizárja a vásárlót. A hét megfigyelt üzleti és audit tábla elemszáma változatlan maradt, a megfigyelt szerveroldali HTTP-kliens nem indított külső kérést. A számlálópróba nem helyettesíti a mezőszintű végállapot-ellenőrzést vagy a Redis-kulcsok megfigyelését.

A 35 egyéb végpont egy része nyilvános, opcionálisan hitelesített vagy szolgáltatói szabállyal védett. Ezekre a kötelező JWT mintája nem alkalmazható. A tulajdonszintű hozzáférés, a szolgáltatói ellenőrzés és a cache- vagy egyéb mellékhatás külön célpróbát igényel. Üres cella esetén az adott állítás e mérésben nincs igazolva. [Végpontonkénti mátrix](FULL_HTTP_AUTHORIZATION_MATRIX.csv)
