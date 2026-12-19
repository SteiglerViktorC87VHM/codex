# Külső hitelesítés OAuth 2.0 és OpenID Connect használatával

## Első átadási pont

A Google-integráció alapértelmezés szerint kikapcsolt. A helyi jelszavas belépés, regisztráció és jelszó-visszaállítás API-ja továbbra is használható. A hitelesítést a backend ellenőrzi, és ugyanazt a helyi JWT-t állítja ki, mint jelszavas belépéskor. Új külső fiók vásárlói szerepet kap. A bolti és delegált jogosultságokat továbbra is a helyi nyilvántartás határozza meg.

Új Google-fióknál a platform a Google által igazolt Gmail- vagy Workspace-címet fogadja el első regisztrációra. Egy létező e-mail-cím esetén a felhasználó a már hitelesített helyi fiók profiljából indítja a kapcsolást. A kapcsolás és leválasztás tíz percen belüli helyi belépést kér. A leválasztás legalább egy használható belépési módot megkövetel.

A visszatérés az indító lapfül rövid életű böngészőtitkához kötődik. A Redis egyszer használható state-et, PKCE-verifiert és nonce-ot kezel. A backend csak ellenőrzött szolgáltatói azonosítót tárol, a helyi munkamenet HTTPS-es JSON-válaszban érkezik. A checkout ugyanabban a böngészőlapban állítja vissza a kosarat, a megadott szállítási mezőket és a kuponkódot. A kupon érvényességét a platform ismét ellenőrzi. A kártyaadatokat a fizetési szolgáltató mezői kezelik. A már elindított fizetési kísérlet közben a checkout elrejti a külső belépést.

## Google-konfiguráció

1. A Google Cloud Console-ban konfiguráld az OAuth consent screen-t és hozz létre Web application típusú OAuth kliensazonosítót.
2. Vedd fel az engedélyezett átirányítási címek közé fejlesztéshez a `http://localhost:3001/auth/external/callback/google` címet, éles környezethez a `https://<frontend-domain>/auth/external/callback/google` címet. A portnak és a hosztnévnek pontosan egyeznie kell a backend `FRONTEND_URL` értékével.
3. A backend titoktárában add meg az `OAUTH_GOOGLE_CLIENT_ID` és `OAUTH_GOOGLE_CLIENT_SECRET` értéket. Állítsd az `OAUTH_GOOGLE_ENABLED` változót `true` értékre, majd indítsd újra a backendet. Külső HTTPS-hozzáférés kell az `oauth2.googleapis.com` és `www.googleapis.com` címekhez. A böngésző a Google bejelentkezési felületét a saját hálózatán éri el.
4. A callback útvonalhoz a reverse proxy hozzáférési naplójában csak az útvonalat rögzítsd. Az átirányítás query paramétereiben rövid életű szolgáltatói engedélykód és state szerepel.

A `1764100000009` migráció létrehozza az egyedi szolgáltató-azonosító és felhasználó-szolgáltató párral védett identitástáblát. A meglévő jelszóhasheket megőrzi. A `disabledAt` mező a letiltott fiókot a jelszavas, a külső, a jelszó-visszaállítási és a JWT-folyamatból is kizárja. A leválasztás után az identitás új bejelentkezésre már nem használható.

## Ellenőrzés és függőségek

Elkülönített PostgreSQL és Redis mellett a Google token- és JWKS-válaszait a fixture helyettesíti. A helyi JWT-kiadás, az RBAC, az adatbázis-egyediségi szabályok és a Redis state-kezelés valódi. A szolgáltatói elfogadás külön teszt, amelyhez az üzemeltető Google-kliensazonosítója, tesztfiókja és regisztrált callbackje szükséges.
