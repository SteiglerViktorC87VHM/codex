# Külső hitelesítés OAuth 2.0 és OpenID Connect használatával

## Közös folyamat és Google

A Google-integráció alapértelmezés szerint kikapcsolt. A helyi jelszavas belépés, regisztráció és jelszó-visszaállítás API-ja továbbra is használható. A hitelesítést a backend ellenőrzi, és ugyanazt a helyi JWT-t állítja ki, mint jelszavas belépéskor. Új külső fiók vásárlói szerepet kap. A bolti és delegált jogosultságokat továbbra is a helyi nyilvántartás határozza meg.

Az igazolt Gmail- vagy Workspace-címmel indított Google-regisztráció közvetlenül létrehozza a vásárlói fiókot. Egy létező e-mail-cím esetén a felhasználó a már hitelesített helyi fiók profiljából indítja a kapcsolást. A kapcsolás és leválasztás tíz percen belüli helyi belépést kér. A leválasztás legalább egy használható belépési módot megkövetel.

A visszatérés az indító lapfül rövid életű böngészőtitkához kötődik. A Redis egyszer használható state-et, PKCE-verifiert és nonce-ot kezel. A backend csak ellenőrzött szolgáltatói azonosítót tárol, a helyi munkamenet HTTPS-es JSON-válaszban érkezik. A checkout ugyanabban a böngészőlapban állítja vissza a kosarat, a megadott szállítási mezőket és a kuponkódot. A kupon érvényességét a platform ismét ellenőrzi. A kártyaadatokat a fizetési szolgáltató mezői kezelik. A már elindított fizetési kísérlet közben a checkout elrejti a külső belépést.

## Google-konfiguráció

1. A Google Cloud Console-ban konfiguráld az OAuth consent screen-t és hozz létre Web application típusú OAuth kliensazonosítót.
2. Vedd fel az engedélyezett átirányítási címek közé fejlesztéshez a `http://localhost:3001/auth/external/callback/google` címet, éles környezethez a `https://<frontend-domain>/auth/external/callback/google` címet. A portnak és a hosztnévnek pontosan egyeznie kell a backend `FRONTEND_URL` értékével.
3. A backend titoktárában add meg az `OAUTH_GOOGLE_CLIENT_ID` és `OAUTH_GOOGLE_CLIENT_SECRET` értéket. Állítsd az `OAUTH_GOOGLE_ENABLED` változót `true` értékre, majd indítsd újra a backendet. Külső HTTPS-hozzáférés kell az `oauth2.googleapis.com` és `www.googleapis.com` címekhez. A böngésző a Google bejelentkezési felületét a saját hálózatán éri el.
4. A callback útvonalhoz a reverse proxy hozzáférési naplójában csak az útvonalat rögzítsd. Az átirányítás query paramétereiben rövid életű szolgáltatói engedélykód és state szerepel.

A `1764100000009` migráció létrehozza az egyedi szolgáltató-azonosító és felhasználó-szolgáltató párral védett identitástáblát. A meglévő jelszóhasheket megőrzi. A `disabledAt` mező a letiltott fiókot a jelszavas, a külső, a jelszó-visszaállítási és a JWT-folyamatból is kizárja. A leválasztás után az identitás új bejelentkezésre már nem használható.

## Ellenőrzés és függőségek

Elkülönített PostgreSQL és Redis mellett a Google token- és JWKS-válaszait a fixture helyettesíti. A helyi JWT-kiadás, az RBAC, az adatbázis-egyediségi szabályok és a Redis state-kezelés valódi. A szolgáltatói elfogadás külön teszt, amelyhez az üzemeltető Google-kliensazonosítója, tesztfiókja és regisztrált callbackje szükséges.

## Microsoft és Facebook konfiguráció

| Szolgáltató | Backend környezeti változók | Helyi callback | Éles callback |
| --- | --- | --- | --- |
| Microsoft Entra | `OAUTH_MICROSOFT_ENABLED=true`, `OAUTH_MICROSOFT_CLIENT_ID`, `OAUTH_MICROSOFT_CLIENT_SECRET`, `OAUTH_MICROSOFT_TENANT_ID` | `http://localhost:3001/auth/external/callback/microsoft` | `https://<frontend-domain>/auth/external/callback/microsoft` |
| Facebook Login | `OAUTH_FACEBOOK_ENABLED=true`, `OAUTH_FACEBOOK_CLIENT_ID`, `OAUTH_FACEBOOK_CLIENT_SECRET`, opcionális `OAUTH_FACEBOOK_GRAPH_VERSION` | `http://localhost:3001/auth/external/callback/facebook` ahol a Meta a fejlesztői alkalmazásnál engedi | `https://<frontend-domain>/auth/external/callback/facebook` |

- A Microsoft Entra admin centerben regisztrálj Web alkalmazást a kiválasztott címtárban. A Directory (tenant) ID teljes UUID-ját add meg. Regisztráld a fenti callbacket és hozz létre kliens-titkot. Az integráció egy konfigurált Entra-címtárat ellenőriz, és az `openid email profile` kérést használja. A backendnek a `login.microsoftonline.com` hoszthoz kell hozzáférnie.
- A Meta fejlesztői felületen állítsd be a Facebook Login Web használatát, a Valid OAuth Redirect URIs listát és a szükséges alkalmazásmódot. A szolgáltató az `email` és `public_profile` engedélyeket kéri. A backend a `graph.facebook.com` hosztot éri el. Az alapértelmezett Graph API-verzió `v24.0`. Ha a helyi HTTP-callbacket a Meta nem engedélyezi, a tesztalkalmazásban regisztrált, saját HTTPS-es fejlesztői domaint használd.
- Microsoftnál és Facebooknál az első regisztrációhoz az alkalmazás egyszer használható, nyolcjegyű postafiók-ellenőrző kódot küld. A kód az indító lapfülhöz kötött, tíz percig használható, és öt hibás bevitel után lejár. A meglévő SMTP-beállításokat használja. Meglévő helyi fiókhoz a profilból indítható a kapcsolás. Ez a folyamat a nem Google által kezelt címekkel indított Google-regisztrációnál is használható.
- A Microsoft kódcsere PKCE-t és nonce-ellenőrzést használ. A Facebook webes OAuth-adapter a szolgáltató szerveroldali tokenvizsgálatával ellenőrzi az alkalmazást, a lejáratot és a stabil felhasználói azonosítót. A böngészőhöz kötött state mindhárom szolgáltatónál kötelező.

Az Apple beállítása nyitott. Az élő Sign in with Apple átadáshoz Apple Developer csapat, Services ID, társított webhely és HTTPS-es visszatérési cím, valamint az adott csapat privát aláírókulcsa szükséges. A jelenlegi környezetben ezek nem álltak rendelkezésre.

## Adatbázis-védelem és audit

A `1764100000010` migráció az új vagy módosított e-mail-címeket kis- és nagybetűtől függetlenül ellenőrzi. Az ellenőrzés a jelszavas és a külső regisztráció párhuzamos írásai között is érvényes. A régi, esetleg eltérő írásmóddal létező fiókok megmaradnak, az e-mail egyezése továbbra is csak arra szolgál, hogy a felhasználó a meglévő fiókjával jelentkezzen be. A bejelentkezési audit az OAuth-belépést, a kapcsolást és a leválasztást művelettel és szolgáltatóval rögzíti. A naplóba szolgáltatói token, jelszó, verifier, nonce vagy megerősítő kód nem kerül.

## Elfogadási határ

A szintetikus HTTP-sorozat ellenőrzi a Google- és Microsoft-aláírást és a kapcsolódó OIDC-állításokat, a Facebook alkalmazás- és felhasználói egyezést, az e-mail-kódot, a párhuzamos fiókírást és a delegált hozzáférés visszavonását. A böngészős fixture Google-belépést próbál mobil checkoutból, Microsoft- és Facebook-regisztrációt pedig Mailpiten át. A Microsoft, Google és Facebook valódi consent screenjéhez külön tesztalkalmazások és szolgáltatói hozzáférés szükséges. A projektgazda szolgáltatónként ellenőrizze a megszakítást, első regisztrációt, ismételt belépést és a profilbeli kapcsolást a regisztrált HTTPS-callbackkel.

## Helyi regresszió

A 1782 backend és 42 frontend egységteszt, a 65 PostgreSQL HTTP-próba, mindkét build, valamint a backend és frontend TypeScript-ellenőrzése sikerült. A kilenc célzott PostgreSQL HTTP-próba és a három szintetikus Chromium szolgáltatói folyamat sikerült. A migrációt új adatbázison és a korábbi sémából készített külön másolatokon is lefuttattam. A feltöltött szintetikus régi másolat két eltérő írásmóddal létrehozott fiókot, egy meglévő üzletet és tulajdonosi kapcsolatot tartalmazott. A frissítés megőrizte ezeket, a következő azonos című beszúrást elutasította, a sémaellenőrzés pedig sikerült.

A böngészős fixture a szolgáltatói oldalról ugyanabba a lapfülbe navigál, így a Chrome, Firefox és WebKit eltérő hálózati elfogási képessége mellett is ugyanazt a callbacket használja.
