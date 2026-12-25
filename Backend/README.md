# Modular E-commerce API

NestJS API a Next.js adminisztrációs felület, a bolti Builder, a storefront és a checkout számára. Az üzleti adatokat PostgreSQL tárolja. A belépési és jelszó-visszaállítási limithez Redis szükséges.

## Helyi fejlesztés

A repository gyökerében kapcsold be a `.nvmrc` szerinti Node.js-verziót, majd indítsd a PostgreSQL-t, a Redist és a helyi SMTP-nyelőt.

```sh
nvm install
nvm use
docker compose up -d --wait
docker run --rm -d --name modular-mailpit -p 127.0.0.1:1025:1025 -p 127.0.0.1:8025:8025 axllent/mailpit:v1.27
cd Backend
cp .env.example .env
npm ci
```

Add meg a saját helyi `JWT_SECRET` értéket a backend `.env` fájlban. Új helyi adminhoz add meg az opcionális `INITIAL_ADMIN_PASSWORD` változót.

```sh
openssl rand -hex 32
npm run build
npm run db:migrate
npm run db:check-schema
npm run start:dev
```

Egy másik terminálban a repository gyökeréből indítsd a frontendet.

```sh
cd Frontend/modular-ecommerce
cp .env.example .env.local
npm ci
npm run dev -- --port 3001
```

Frontend: `http://localhost:3001`. API: `http://localhost:3000`. Swagger: `http://localhost:3000/api/docs`. Mailpit: `http://localhost:8025`. Használj szintetikus címeket.

## Környezeti változók

| Változó | Alapérték és követelmény |
| --- | --- |
| `NODE_ENV`, `PORT` | Konténerben `production`. Alapértelmezett port 3000, Railwayen a szolgáltató adhatja. |
| `FRONTEND_URL`, `BACKEND_URL` | HTTPS origin kötelező productionben. A frontend origin adja a CORS-t és a visszaállítási linket. A Stripe Connect a két origint használja visszatéréshez. Helyi frontend alapérték `http://localhost:3001`. |
| `TRUST_PROXY_HOPS` | 0. A tényleges hálózati útvonal alapján állítsd be. |
| `DATABASE_URL` | Titkos PostgreSQL URI. Ha nincs, `DATABASE_HOST`, `DATABASE_USER`, `DATABASE_PASS`, `DATABASE_NAME` kötelező, `DATABASE_PORT` alapértéke 5432. A jelszó titok. |
| `DATABASE_MIGRATION_URL` | Opcionális, titkos, közvetlen PostgreSQL URI migrációhoz, sémaellenőrzéshez és baseline átvételhez. |
| `DATABASE_SSL_MODE`, `DATABASE_SSL_CA` | Productionben ellenőrzött TLS. `require`, `verify-ca` és `verify-full` egyaránt ellenőrzi a tanúsítványt és a szervernevet. `disable` helyi fejlesztéshez. Egyedi CA PEM opcionális. |
| `DATABASE_SYNCHRONIZE` | Alapérték `false`. `true` kizárólag eldobható fejlesztői adatbázishoz. Hagyományos migráció kell a perzisztens környezetekben. A szinkronizáláshoz szükséges `uuid-ossp` bővítményt előre hozd létre. |
| `REDIS_URL` | Titkos, hitelesített `rediss://` URI productionben. Helyi alternatíva `REDIS_HOST` (localhost), `REDIS_PORT` (6379). |
| `CATALOG_CACHE_ENABLED` | Production alapérték `false`, helyben `true`. A verziózott Redis cache az oldallistát és a Builder-komponenseket kezeli. |
| `CATALOG_LOCAL_CACHE_ENABLED` | Alapérték `false`. A Redisszel együtt 3 másodpercig tárolja az érvényes payloadot példányonként, maximum 128 elem vagy 8 MiB UTF-8 payload. |
| `CATALOG_CACHE_METRICS` | Alapérték `false`. Bekapcsolva 60 másodpercenként példányonkénti kumulatív, azonosítómentes cache-összesítés. |
| `JWT_SECRET` | Kötelező titok, legalább 32 karakter. Környezetenként külön véletlen érték. |
| `INITIAL_ADMIN_PASSWORD` | Opcionális titok az első adminhoz. Legalább 16 karakter, legfeljebb 72 UTF-8 bájt. A létrehozás után távolítsd el a konfigurációból. |
| `STRIPE_SECRET_KEY` | Kötelező titok, a környezethez tartozó Stripe szerverkulcs. Helyi mockhoz elegendő a mintaérték. |
| `STRIPE_WEBHOOK_SECRET` | Productionben kötelező titok. A webhook végpont saját aláíró kulcsa. |
| `LOGISTICS_WEBHOOK_SECRETS` | Opcionális titkos JSON-térkép. Egyedi, 32 bájtos hexadecimális kulcs rendelhető minden callbacket használó bolt UUID-jéhez. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM` | Productionben kötelező. Helyi host/port `127.0.0.1:1025`. |
| `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` | `false` mellett productionben kötelező a STARTTLS. `true` implicit TLS. Az opcionális SMTP azonosítót és jelszót párban add meg titokként. |
| `SWAGGER_ENABLED`, `REQUEST_LOG` | Swagger productionben alapból kikapcsolva. A teljes HTTP összegzés alapból kikapcsolva, 5xx válaszoknál mindig készül kérésnapló. |
| `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, `CSP_REPORT_ONLY`, `CSP_ENFORCE`, `VERCEL` | Frontend buildváltozók és Vercel által adott jelző. Az első kettő publikus. [Frontend konfiguráció](../Frontend/modular-ecommerce/README.md) |

A Billingo API-kulcs és a dokumentumtömb azonosítója bolti pluginbeállítás. A Stripe Connect számlaazonosítója bolthoz kötött. Ezeket a megfelelő kezelőfelületen állítsd be. A hozzáférési és retenciós követelményeket lásd a [kiadási ellenőrzőlistán](../CODEX_RELEASE_CHECKLIST.md).

## PostgreSQL migráció és helyreállítás

1. Ellenőrizd a céladatbázist, készíts titkosított pillanatképet vagy `pg_dump -Fc` mentést, és próbáld visszaállítani elkülönített célba. Állítsd le az írásokat, ha régi, szinkronizálással létrehozott adatbázist veszel át vagy a migráció hosszú táblazárral járhat.
2. Üres adatbázison a lefordított API-ból futtasd a `npm run db:migrate` parancsot. A migrációs szerepnek létre kell tudnia hozni a `uuid-ossp` bővítményt, vagy az adatbázis adminisztrátora készítse elő.
3. Korábbi, migrációs előzmény nélküli adatbázison először a visszaállított másolaton futtasd a `npm run db:adopt-baseline` parancsot. A program ismert sémát fogad el. Utána futtasd a `npm run db:migrate` parancsot. Eltérésnél az adott sémát kell kivizsgálni.
4. Futtasd a `npm run db:status` és `npm run db:check-schema` parancsokat. A migráció ismételt futásánál nulla új migráció az elvárt eredmény.
5. Sikertelen migrációnál ellenőrizd az okot és a sémát. A futtató egy tranzakcióban alkalmazza a migrációs csomagot. Az advisory lock miatt a második futtató leáll, és az első futás után ismételhető. Adatvesztés vagy hibás állapot esetén írható elkülönített példányra állítsd vissza a mentést, ellenőrizd az adatokat és a futtatott verziót, majd kontrolláltan válts kapcsolatot.

A mentés és visszaállítás szintetikus reprodukciója a [telepítési auditban](../CODEX_DEPLOYMENT_AUDIT.md) található.

## Railway, Neon, Upstash és Vercel

- Railwayen a projekt gyökere `Backend`, a konténerleírás `Dockerfile`. Helyi ellenőrzéshez a repository gyökerében futtasd a `docker build -t modular-api Backend` parancsot. Vállalati registry-proxy esetén a Docker build az operátor által átadott `--secret id=npm_ca,src=/path/to/ca.pem` paramétert tudja használni.
- Add meg a Neon runtime URI-t. A migrációs feladat közvetlen PostgreSQL URI-t használjon. Az Upstash TLS Redis URI-t add meg `REDIS_URL` néven. Minden backendpéldány ugyanahhoz az adott környezethez elkülönített Redishez kapcsolódjon.
- Az API indítása előtt az adott image-ből külön futtasd a migrációt és a sémaellenőrzést. Docker esetén az image alapértelmezett parancsa `node dist/main.js`. Az image a build után csak futásidejű csomagokat tartalmaz, és a `node` felhasználó futtatja. A Railway állapotvégpontja legyen `/health/ready`.
- Vercelen a projekt gyökere `Frontend/modular-ecommerce`, a keretrendszer Next.js, a Node főverziója 24. A böngészős API origin és a Stripe publikus kulcs buildidőben szükséges. A preview és az éles origint külön API-konfigurációhoz kösd. Ellenőrizd a CORS-t a jóváhagyott originről, majd egy attól eltérő originről.
- Az elérési útvonalon mérd fel a proxyhopokat. Csak a proxy által tisztított továbbított IP-fejlécekre alapozz a `TRUST_PROXY_HOPS` beállításakor. Ellenőrizd a TLS-átirányítást, a CORS-t, a builder kérések platformlimitjét és a dinamikus útvonalakat a teszttelepítésben.
- `/health/live` a futó HTTP folyamatot jelzi. `/health/ready` PostgreSQL és Redis hiba esetén 503-at ad. Redis-kieséskor a belépés és a jelszó-visszaállítás 503-at ad, miközben a PostgreSQL-alapú olvasás és az érvényes JWT-vel végzett művelet tovább működhet közvetlenül elérhető API-n. A readinessre kötött proxy ilyenkor kiveheti a példányt a forgalomból. PostgreSQL-kieséskor az üzleti műveletek az adatbázis helyreállását igénylik.
- A szerver `X-Request-ID` értéket ad minden kéréshez. Hibakereséskor az időpontot és a kérésazonosítót keresd a platformnaplóban, fizetésnél az üzemeltetői rendelés- és webhooknézetet is vizsgáld. Az adott környezethez a kiadási ellenőrzőlista alapján rögzítsd a riasztásokat és a naplóretenciót.

## Tesztek

A backend `npm test -- --maxWorkers=2` parancsa futtatja az egységteszteket. A coverage riporthoz használd az `npm run test:cov -- --runInBand --coverageReporters=json-summary --coverageReporters=text-summary` parancsot. Az `npm run test:e2e -- --runInBand` parancs migrált, külön PostgreSQL adatbázist és Redis példányt használjon. A frontend `node --test "test/*.test.mjs"` parancsa futtatja a Node regressziókat. Mindkét csomagban `npm run build` és `npx tsc --noEmit` ellenőrzi a buildet és a típusokat. A Next.js típusellenőrzése előtt futtasd a buildet.

### Phase 3 deployment

Run `npm run build` and `npm run db:migrate` before deploying the updated API.
The new migration adds indexes for `orders.store_id`, `order_items.order_id`,
and `products.storeId`. The migration uses regular transactional index
creation. Schedule it for a maintenance window on databases with large
tables or sustained writes. Deploy the frontend and API together.
The builder now sends its loaded pages as one atomic JSON request with a
50 MB total body limit. The existing individual write endpoints remain
available.

For local password-reset validation, point `SMTP_HOST` and `SMTP_PORT` at
a loopback Mailpit instance, leave SMTP authentication unset, and set
`FRONTEND_URL` to the local frontend's origin. Use only synthetic addresses.
Production SMTP delivery requires deployment-specific credentials and TLS
configuration.

### Rotate the previously exposed Stripe API key

1. In the Stripe Dashboard identify the affected API key by its metadata and
   activity. Review activity and the API key's permissions.
2. Create a replacement with the permissions the integration requires. Store
   it in the deployment's secure configuration as `STRIPE_SECRET_KEY`.
3. Deploy the replacement to every process that uses the previous key.
   Validate the replacement in the appropriate Stripe test environment.
4. Revoke the exposed key through the Stripe Dashboard and review usage
   around the exposure period. The key's presence in past Git commits
   persists until repository history is independently remediated.
5. Verify that the configured webhook endpoint has its own
   `STRIPE_WEBHOOK_SECRET`. Rotate that secret independently if it was
   exposed. Use the signing secret from the corresponding endpoint and
   verify delivery in Stripe's test environment.

### Phase 4 production defaults

Swagger is disabled by default when `NODE_ENV=production`. Set
`SWAGGER_ENABLED=true` only if the deployment intentionally serves the
documentation. Set `SWAGGER_ENABLED=false` to disable it in development.
Configure `TRUST_PROXY_HOPS` to match the deployment's trusted proxy topology.
The rate limiter and login audit both use the address resolved by Express.

Webhook audit views return selected event fields and associated identifiers.
New payment event records omit payload fields outside this allowlist. Audit
views also mask full configuration values in historical plugin audit records.
Review access to historical backups and database snapshots and rotate provider
credentials previously stored in raw logs in accordance with retention policy.

### Webhook audit pagination

`GET /webhook-events?page=1&limit=50&search=...` returns
`{ items, page, limit, hasNext }`. Page starts at 1, with a maximum of 1000.
Limit defaults to 50 and accepts 1 through 100. Results are sorted by
creation timestamp and ID descending. Invalid numeric parameters return 400.
Without a page parameter the response retains its array shape and returns
the first bounded result set. Search, tenant access and payload projection
apply to both modes.

### Notification inbox pagination

`GET /notifications/my-notifications/page?offset=0&limit=30` returns
`{ items, total, unreadCount, nextOffset }` for the authenticated user.
Offset defaults to 0. Limit defaults to 30 and accepts 1 through 100.
Results use descending creation timestamp and ID. A null `nextOffset`
indicates the last page. Invalid parameters return 400.

The previous notification array endpoint remains available. Marking all as
read and deleting all still apply to the caller's entire inbox.

### Functional Chromium smoke test

Start the API against a migrated, dedicated synthetic database, with local
Redis and a loopback SMTP sink or an unused loopback SMTP port. Start the
production frontend with its API origin configured. The defaults in the
smoke script are API port 3500 and frontend port 3501.

From `Frontend/modular-ecommerce`, run
`SMOKE_SYNTHETIC_DB=yes node test/browser-functional.cjs` with Playwright
available. `PLAYWRIGHT_PACKAGE` can point to an existing Playwright package,
and `CHROMIUM_PATH` can select an installed Chromium binary. Set
`SMOKE_ADMIN_PASSWORD` in the test process for the synthetic administrator
case. The default synthetic admin address is `admin@platform.hu`, which can
be overridden with `SMOKE_ADMIN_EMAIL`. The suite writes fixtures and leaves
them in the dedicated test database for inspection.

Set `SMOKE_MAILPIT_URL` to the local Mailpit HTTP origin to also assert real
SMTP delivery, including the order ID, product and price in the confirmation.
The test interrupts the Stripe JavaScript request and verifies that cash-on-delivery
still completes. It changes the fixture product price after the cart was populated
to check the 409 response and explicit reconfirmation.

A Verify futás mindkét production buildet és TypeScript-ellenőrzést végrehajtja. A backend coverage-összesítést és a PostgreSQL HTTP-próba naplóját külön műtermékként archiválja. A böngészőpróba érvényesített CSP-vel fut. A migráció és a sématörténet parancsai azonosak Bash és PowerShell alatt. [Helyi tesztparancsok](../LOCAL_SETUP.md#5-tesztelés) · [Verify workflow](../.github/workflows/verify.yml)

A `GET /webhook-events` lapozatlan választ, explicit `page` paraméterrel `items`, `page`, `limit` és `hasNext` mezős választ ad. Mindkét forma a meglévő naplómezőket, maszkolt payloadot, rendelésazonosítót és a plugin azonosítóját, illetve nevét adja. A bolti jogosultságellenőrzés a StoreAccess modul feladata.

## Történeti auditadatok maszkolása

Állíts vissza egy ellenőrzött mentést elkülönített adatbázisba, és állítsd a migrációs kapcsolatot erre a másolatra. Az előnézet csak a két érintett rekordcsoport darabszámát jelzi. A script az alkalmazás által használt plugin-maszkolást és webhookmezőlistát követi. Megőrzi az eseményazonosítókat és a logisztikai duplikációvédelemhez használt jelzőt.

```sh
npm run build
npm run db:redact-audits
npm run db:redact-audits -- --apply "$CONFIRMED_DATABASE" "$PREVIEW_PLUGIN_AUDIT_COUNT" "$PREVIEW_WEBHOOK_COUNT"
npm run db:redact-audits
```

A megerősített futtatás előtt ellenőrizd a céladatbázist és állítsd le a vizsgált naplók írását. A zárak és a tranzakció időtartamát nagy másolaton mérd meg. Váratlan darabszámnál a tranzakció visszagördül. Alkalmazás után ellenőrizd a 0/0-s előnézetet, a naplónézetet és az üzleti állapotjelzőket. A mentéseket, a korábbi logexportokat és a kulcsrotációt az üzemeltető kezeli külön. A fajlagos jogosultság- és retenciós teendők a [kiadási ellenőrzőlistán](../CODEX_RELEASE_CHECKLIST.md) szerepelnek.

## Kezelői listák lapozása

A `GET /order/store/:storeId`, a `GET /user`, a `GET /product` és a `GET /product/manage/store/:storeId` lapozási paraméterrel `{ items, total, page, limit }` választ ad. Az oldal 1-től indul, az alapértelmezett limit 30, a maximum 100. A szűrők a teljes halmazhoz tartoznak. Paraméter nélkül megmarad a korábbi tömbforma. A termék szerkesztőnézetéhez a `GET /product/manage/store/:storeId/:id` a tényleges bolthoz kötött részletes végpont.

A `GET /notifications/store/:storeId/page?offset=0&limit=30` az adott fiók adott bolthoz kapcsolódó értesítéseit listázza. A válasz formája megegyezik a személyes postaláda lapozásával, a teljes és olvasatlan darabszám ugyanahhoz a fiókhoz és bolthoz tartozik.

## Katalóguscache és adatbázisszerepek

Futtasd a migrációkat az API frissítése előtt. A termék-, kategória-, oldal- és komponensírások tranzakciós triggerei a cache alapbeállításától függetlenül működnek. Külön migrációs szerep esetén a futtató szerepnek a `public` sémán a meglévő hozzáférésen felül `SELECT, INSERT, UPDATE` jog kell a `public.catalog_cache_revisions` táblára, és `SELECT, INSERT, DELETE` jog a `public.catalog_cache_pending` táblára. Ezeken a táblákon kívül a meglévő migrációs és futtatási jogosultságok érvényesek. A Redis cache engedélyezésekor a kliensnek a verziózott érték- és lease-kulcsok olvasásához, írásához és az atomi Lua-művelethez kell hozzáférés. A production alapérték kikapcsolt. A visszakapcsolási feltételek a [kiadási ellenőrzőlistán](../CODEX_RELEASE_CHECKLIST.md) vannak.

A két publikus boltlekérdezés `productId` UUID-t is elfogad. A válasz ugyanazt a publikus termékprojekciót tartalmazza a kért termékre, ha az az adott bolthoz tartozik, egyébként a `products` üres. Szűrő nélkül megmarad a teljes lista. Az `includeProducts=false` mindkét esetben kihagyja a termékeket.

A production opt-in és a visszaállítás feltételeit a [cache-audit](../CODEX_CACHE_OPTIMIZATION_AUDIT.md) rögzíti. A Redis limiter tárolójára a cache méretezése miatt se alkalmazz a limiterállapotot idő előtt kilakoltató közös memóriapolitikát.

## A plugintelepítési konfiguráció titkosítása

A `PLUGIN_CONFIG_ACTIVE_KEY` az írókulcs azonosítója. A `PLUGIN_CONFIG_KEYS` JSON objektum a kulcsazonosítókat 32 véletlen bájt base64url kódolásához rendeli. Új kulcshoz használható a `node -p "require('node:crypto').randomBytes(32).toString('base64url')"` parancs egy védett helyi terminálban. A nyers kulcs titoktárolóba kerüljön. A konfiguráció ugyanabban a JSONB oszlopban marad. Az AES-256-GCM boríték verziót, kulcsazonosítót, nonce-ot és hitelesítési címkét tárol. A hitelesítés a telepítés, a bolt és a katalógusplugin azonosítójához kötött. Konfigurált kulcstár mellett az új írások már titkosítottak. A régi JSON konfigurációk az átállásig olvashatók.

1. Készíts adatbázismentést. Ellenőrizd a visszaállítást elkülönített példányon. Az adatbázis-mentéstől elkülönítve mentsd és ellenőrizd az összes szükséges kulcsverziót.
2. Ürítsd ki a forgalmat és állítsd le az összes régi backendpéldányt, illetve konfigurációt író háttérfolyamatot. A régi bináris a titkosított konfigurációt nem tudja értelmezni. Ugyanazt az új buildet és kulcstárat kapja minden új backend és az átállást végző folyamat.
3. Build után futtasd az `npm run db:rekey-plugin-configs` próbaüzemet. Ellenőrizd a feldolgozandó sorok számát, majd futtasd az `npm run db:rekey-plugin-configs -- --apply` parancsot. A parancs sorzárakkal, legfeljebb 100 soros tranzakciókban dolgozik és csak összesített darabszámot ír ki. Hiba esetén az éppen futó köteg visszagörgethető, a korábban lezárt kötegek titkosítva maradnak. A javítás után futtasd újra az átállást.
4. Ismételd meg a próbaüzemet. Az elvárt eredmény `pending: 0`. Újraindítás előtt külön teszteld a szolgáltatói konfiguráció olvasását egy helyi visszaállításon. A hiányzó vagy hibás kulcs miatt az érintett művelet zártan hibázik.
5. Rotációhoz add hozzá az új kulcsot az olvasókulcsok listájához minden példányon, majd állítsd át az aktív kulcsazonosítót. Az összes író átállítása után ismételd meg a száraz és az író futást. A régi kulcsot csak az aktuális adatok és a megőrzött mentések hozzáférési igényének ellenőrzése után vedd ki az aktív környezetből. A régebbi mentésekhez szükséges kulcsot tartsd meg védett archívumban.

Az átállás előtti mentések és a PostgreSQL fizikai előzményei tartalmazhatnak nyílt szöveget. A mentések retenciójáról és hozzáféréséről külön kell gondoskodni. A korábban kiszivárgott Stripe-kulcs visszavonása továbbra is kiadási feltétel. [Kiadási ellenőrzőlista](../CODEX_RELEASE_CHECKLIST.md)

## Lejárt hitelesítési adatok takarítása

A migrált adatbázison az `npm run db:prune-expired-auth` parancs megszámolja a legalább egy órája lejárt tiltólista- és visszaállítási adatokat. Az `npm run db:prune-expired-auth -- --apply` parancs táblánként legfeljebb 500 sort kezel. A köteg újra futtatható. A visszaállítás két segédmezője ürül, a fiók, a jelszó és verziója megmarad. A párhuzamos futások kihagyják a másik tranzakció által fogott sorokat. A parancsot a tesztadatbázison próbáld ki, és a kiadási környezetben jóváhagyott ütemezés szerint futtasd. Az üzleti és auditadatok retenciójáról a kiadási folyamat rendelkezik.

## Builder termékválasztás

A `GET /product/store/:storeId/builder-options` lapozott `id` és `name` projekciót ad. A Builder-jogot az URL boltjára ellenőrzi. Az eredeti termékkezelő `/options` a termékkezelési jogosultságot használja. A `POST /store/:id/catalog-cards?includeCategory=true` kérés a kiválasztott termékekhez a kategória nevét is visszaadja. A korábbi alapválasz és teljes terméklista továbbra is rendelkezésre áll.

A 8. migráció a termékek boltonkénti névsorrendjét indexeli. A tranzakciós indexépítés a terméktábla írásaival ütközhet, ezért nagy adatbázison az alkalmazás és az adatbázis állapotához igazított karbantartási ablakban futtasd. Sikeres futás után ellenőrizd a sémát, majd a termékválasztó első és késői lapját. [Mérési eredmény](../CODEX_REMAINING_IMPROVEMENTS_AUDIT.md#aud-107--builder-és-postgresql-terméklistázás)

### Audit-helyreállítás a 13. migrációtól

Sikeres jelszavas vagy külső bejelentkezés munkamenete naplóhiba esetén nem adható ki. A kötelező tranzakciós események hibája továbbra is visszagörgetést okoz. A külön mentett üzleti események elsődleges írási hibájakor az audit_pending tábla őrzi az eseményt. Felügyeld a SELECT count(*) FROM audit_pending eredményét és a hibajelzéseket. Az elsődleges hiba javítása után az üzemeltető a Backend könyvtárban, a megfelelő adatbázisra állított psql klienssel futtathatja a következő parancsot.

    psql -v ON_ERROR_STOP=1 -f src/database/replay-audits.sql

Egy tranzakció legfeljebb 500 sort vesz át. Ismételd nulla függő sorig. A közös eseményazonosító kiszűri az ismétlést. A függő táblára ugyanazokat a hozzáférési és adatmegőrzési korlátokat alkalmazd, mint az audit_logs táblára. Teljes adatbázis-kiesés vagy a külön mentés előtti folyamatleállás esetén ez nem biztosít atomosságot. A migráció visszavonása előtt az összes függő sort át kell venni.

### Naplóadatok minimalizálása

A LOGIN_GEO_LOOKUP csak kifejezett true értékkel engedélyezi a külső IP-helymeghatározást. Ehhez külön adatkezelési döntés szükséges. A nyers User-Agent helyett az eszköz összefoglalója marad. A történeti maszkolás pluginAudit mezője a parancssori kompatibilitás miatt megtartotta nevét, de már minden audit_logs típus módosítandó sorait számolja. Futtatás előtt rendezd a függő auditokat. A mezőalapú maszkolás nem azonosít minden szabad szövegben szereplő személyes adatot. A szerepkörhöz kötött biztonsági naplóban használt azonosítókhoz, IP-címhez és bejelentkezési adatokhoz külön megőrzési döntés kell.

### Payment binding (migration 1764100000013)
An attempt is bound to the registered adapter at reservation. Legacy attempts without a key resolve to Stripe. The historical intent column is retained. Register additional adapters in trusted startup code only, with an ID predicate and a mapper from authenticated payload to payment evidence. Public ingress still requires its own signature validation. The local second adapter in payment-reconciliation.spec.ts is a contract test, never a settlement service. Apply migrations before serving traffic.

### Carrier configuration check
For a trusted active plugin with identifier easypost-shipping and category logistics (existing shipping entries are also accepted), declare apiKey as a secret in the manifest. Install and enable for the intended store. POST /installed-plugins/{installationUUID}/check-shipping with a JWT and canManagePlugins checks read access to EasyPost trackers, with a five-second timeout and no retry. It returns only verified=true on success. Use a test key in staging. This check creates no tracker.

### EasyPost tracking (migration 1764100000014)

Use only a dedicated test key and a synthetic order in staging. Activate a trusted shipping installation as above. The store owner or a member with both canManagePlugins and canManageOrders can call the authenticated endpoint below for a PROCESSING or SHIPPED order in the same store. Do not send customer details, store overrides, payment data or the provider key in this request.

```http
POST /installed-plugins/{installationUUID}/orders/{orderUUID}/tracking
Authorization: Bearer <test-user-token>
Content-Type: application/json

{"carrier":"USPS","trackingCode":"EZ1000000001"}
```

Confirm the current test code in the provider sandbox before use. Verify the returned trackerId, trackingCode and orderId against the test dashboard. An identical completed request reads the stored result. A conflicting parcel returns 409. An explicit provider rejection (400, 401, 403, 422) releases the reservation and is reported as a generic 400. An uncertain registration stays pending. Check the carrier account first. Reconcile by sending the same body with an additional trackerId field from that account. The server reads the tracker by ID and requires an exact match. If no tracker exists, confirm absence with the carrier and register the same parcel in its sandbox before reconciling. Never buy a shipping label as part of this test. Issuing postage and physical dispatch are outside this tracking endpoint. The signed logistics callback remains separate. Stripe Connect calls now have the same 15-second SDK timeout and zero automatic retries as card payments.
