# Helyi indítás

A lépések elkülönített helyi adatokhoz valók. A pontosan ellenőrzött környezet és a kiadási korlátok a [zárójelentésben](CODEX_FINAL_REPORT.md) szerepelnek.

## 1. Előfeltételek és letöltés

Szükséges a Git, a `.nvmrc` szerinti Node.js 24.22.3 és a hozzá tartozó npm 11.19.1, valamint a Docker és a Docker Compose v2. Windowson Docker Desktopot Linux konténerekkel indíts. A Docker daemon elérhetőségét a `docker info` paranccsal ellenőrizheted. Linuxon vagy macOS-en telepített nvm mellett a klónozás után az `nvm install && nvm use` felveszi a repository verzióját.

```sh
git clone --branch codex/audit-phase-3 --single-branch https://github.com/SteiglerViktorC87VHM/codex.git
cd codex
node --version
npm --version
docker compose version
```

PowerShellben a verziót `npm.cmd --version` paranccsal ellenőrizd. Az alábbi Bash-blokkokban `npm` és `npx`, PowerShellben `npm.cmd` és `npx.cmd` használható a PowerShell szkriptházirend módosítása nélkül.

## 2. PostgreSQL, Redis és helyi levélfogadó

A repository gyökerében futtasd. Ezek a parancsok Bash és PowerShell alatt is használhatók.

```sh
docker compose up -d --wait
docker compose ps
docker run --rm -d --name modular-mailpit -p 127.0.0.1:1025:1025 -p 127.0.0.1:8025:8025 axllent/mailpit:v1.27
```

A PostgreSQL a 5432-es, a Redis a 6379-es helyi portot használja. Mailpit SMTP a 1025-ös porton, a postafiók a 8025-ös porton elérhető. Ha a Mailpit már fut, újra használható. A Compose az adatbázist névvel ellátott Docker-kötetben tárolja.

## 3. Backend és az első adminisztrátor

Bash alatt, a repository gyökeréből:

```sh
cd Backend
cp .env.example .env
node -p "require('node:crypto').randomBytes(32).toString('hex')"
```

PowerShell alatt, a repository gyökeréből:

```powershell
Set-Location Backend
Copy-Item .env.example .env
node -p "require('node:crypto').randomBytes(32).toString('hex')"
notepad .env
```

A generált értéket írd a `JWT_SECRET=` után. A helyi Compose és Mailpit beállításait tartalmazza a minta. Az első adminhoz vedd ki a `#` jelet az `INITIAL_ADMIN_PASSWORD=` sor elől, és adj meg egyedi jelszót legalább 16 karakterrel, legfeljebb 72 UTF-8 bájttal. Indításkor az üres adatbázison létrejön az `admin@platform.hu` fiók. A változót az első sikeres belépés után eltávolíthatod a helyi fájlból. A fiók az adatbázisban marad. Az indítás meglévő admin jelszavát nem írja felül.

A helyi utánvétes próbához a minta Stripe szerverkulcs elegendő. A kártyás próbához külön szolgáltatói tesztkonfiguráció szükséges. A hitelesítőadatokat tartalmazó fájlokat tartsd a saját gépeden.

```sh
npm ci
npm run build
npm run db:migrate
npm run db:check-schema
npm run db:migrate
npm run start:prod
```

Az üres adatbázison tizenkét migráció alkalmazása, majd a sémaegyezés és az ismételt futásnál nulla új migráció a várt eredmény. A PostgreSQL-szerepnek létre kell tudnia hozni az `uuid-ossp` bővítményt, vagy egy adatbázis-adminisztrátor készítse elő. A `start:prod` a lefordított backendet a helyi `.env` beállításaival futtatja. Forrásmódosítás közbeni automatikus újraindításhoz használható az `npm run start:dev`.

Az AnalyticsUtc migráció a korábbi időbélyegeket UTC-ként értelmezi. Átállás előtt mentésen ellenőrizd a korábbi időzónát, különösen a napváltásoknál. Eltérő vagy vegyes forrás esetén külön adategyeztetés szükséges, az elveszett eltolást a migráció nem tudja kitalálni. A három tábla zárolása miatt tervezz karbantartási ablakot.

A pluginkonfiguráció titkosításához használj egyedi kulcsazonosítót és 32 véletlen bájtot. Bash és PowerShell alatt egyaránt fut:

```sh
node -e "console.log(JSON.stringify({local:require('node:crypto').randomBytes(32).toString('base64url')}))"
```

Írd a helyi `.env` fájlba a `PLUGIN_CONFIG_ACTIVE_KEY=local` beállítást és a generált JSON-t a `PLUGIN_CONFIG_KEYS` értékeként. A fájl maradjon a helyi gépen. Meglévő titkosított konfigurációk megnyitásához és mentésből visszaállításához őrizd meg a hozzájuk tartozó kulcsokat. [Rotáció](Backend/README.md#a-plugintelepítési-konfiguráció-titkosítása)

PowerShell backendparancsok a konfiguráció elkészítése után:

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd run db:migrate
npm.cmd run db:check-schema
npm.cmd run db:migrate
npm.cmd run start:prod
```

## 4. Frontend

Másik terminálban a repository gyökeréből Bash alatt:

```sh
cd Frontend/modular-ecommerce
cp .env.example .env.local
npm ci
npm run build
npm run start -- --port 3001
```

PowerShell alatt:

```powershell
Set-Location Frontend/modular-ecommerce
Copy-Item .env.example .env.local
npm.cmd ci
npm.cmd run build
npm.cmd run start -- --port 3001
```

A `NEXT_PUBLIC_API_URL=http://localhost:3000` az alapértelmezett. A szerverhez igazított URL-változtatás után készíts új frontend buildet. A fejlesztői frontend indítható az `npm run dev -- --port 3001` paranccsal is.

| Szolgáltatás | Helyi cím |
| --- | --- |
| Felület és belépés | http://localhost:3001 |
| API | http://localhost:3000 |
| Swagger fejlesztői módban | http://localhost:3000/api/docs |
| Liveness és readiness | http://localhost:3000/health/live és http://localhost:3000/health/ready |
| Helyi levelek | http://localhost:8025 |

Bash alatt például `curl -fsS http://localhost:3000/health/ready`, PowerShellben `Invoke-RestMethod http://localhost:3000/health/ready`. A readiness elvárt állapota `ready`, PostgreSQL és Redis `up`.

## 5. Tesztelés

Backend könyvtárból `npm run test:cov -- --runInBand --coverageReporters=json-summary --coverageReporters=text-summary`, `npx tsc --noEmit --incremental false` és `npm audit --omit=dev --audit-level=high`. Frontend könyvtárból `node --test "test/*.test.mjs"`, build után `npx tsc --noEmit`, majd `npm audit --omit=dev --audit-level=high`.

A PostgreSQL–Redis E2E ír az adatbázisba. Hozz létre külön tesztadatbázist és külön Redis konténert. A repo gyökerében mindkét shellben:

```sh
docker compose exec -T db createdb -U user modular_ecommerce_test
docker run --rm -d --name modular-test-redis -p 127.0.0.1:6380:6379 redis:7-alpine
cd Backend
```

Bash:

```sh
DATABASE_NAME=modular_ecommerce_test npm run db:migrate
DATABASE_NAME=modular_ecommerce_test REDIS_PORT=6380 E2E_ROUTE_REPORT=1 npm run test:e2e -- --runInBand
```

PowerShell:

```powershell
$env:DATABASE_NAME = 'modular_ecommerce_test'
$env:REDIS_PORT = '6380'
$env:E2E_ROUTE_REPORT = '1'
npm.cmd run db:migrate
npm.cmd run test:e2e -- --runInBand
Remove-Item Env:DATABASE_NAME, Env:REDIS_PORT, Env:E2E_ROUTE_REPORT
```

A böngészős csomagokhoz járasd az API-t és a frontendet a szintetikus helyi példányon. A Chromiumot a Playwright telepíti. A frontend könyvtárban, Bash alatt:

```sh
pw="$(mktemp -d)"
npm install --prefix "$pw" --no-save playwright@1.65.1 axe-core@4.11.2
node "$pw/node_modules/playwright/cli.js" install chromium
export PLAYWRIGHT_PACKAGE="$pw/node_modules/playwright"
export AXE_SCRIPT="$pw/node_modules/axe-core/axe.min.js"
export SMOKE_SYNTHETIC_DB=yes SMOKE_API_URL=http://localhost:3000 SMOKE_WEB_URL=http://localhost:3001
export SMOKE_MAILPIT_URL=http://localhost:8025
node test/browser-functional.cjs
node test/browser-ui.cjs
node test/builder-drafts.cjs
node test/browser-accessibility.cjs
```

PowerShell:

```powershell
$pw = Join-Path ([System.IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString())
New-Item -ItemType Directory -Path $pw | Out-Null
npm.cmd install --prefix $pw --no-save playwright@1.65.1 axe-core@4.11.2
node "$pw/node_modules/playwright/cli.js" install chromium
$env:PLAYWRIGHT_PACKAGE = "$pw/node_modules/playwright"
$env:AXE_SCRIPT = "$pw/node_modules/axe-core/axe.min.js"
$env:SMOKE_SYNTHETIC_DB = 'yes'
$env:SMOKE_API_URL = 'http://localhost:3000'
$env:SMOKE_WEB_URL = 'http://localhost:3001'
$env:SMOKE_MAILPIT_URL = 'http://localhost:8025'
node test/browser-functional.cjs
node test/browser-ui.cjs
node test/builder-drafts.cjs
node test/browser-accessibility.cjs
```

Az admin Chromium-esetekhez add át a helyi adminjelszót `SMOKE_ADMIN_PASSWORD` környezeti változóként. A CI CSP-ellenőrzésének helyi futtatásához állítsd a frontend `.env.local` fájljában a `CSP_ENFORCE=true` értéket, futtasd újra a buildet, indítsd újra a frontendet és add át a böngészőtesztnek a `SMOKE_CSP_ENFORCE=yes` értéket. A futások szintetikus boltokat és rendeléseket hagynak az adatbázisban. Az elfogadási lépéseket a [kézi ellenőrzőlista](MANUAL_ACCEPTANCE_TEST.md) vezeti végig.

## Meglévő adatbázis biztonságos frissítése

1. Jegyezd fel a jelenlegi commitot és a céladatbázist. Készíts titkosított pillanatképet vagy `pg_dump -Fc` mentést. Azonos PostgreSQL-főverzióval próbáld visszaállítani elkülönített adatbázisba, majd ellenőrizd a rekordszámokat és a szükséges archív pluginkulcsokat.
2. Buildeld a kiadásjelölt backendet. A visszaállított másolatban futtasd a `db:status`, `db:migrate` és `db:check-schema` parancsokat. Migrációs előzmény nélküli, korábbi sémánál a másolaton próbáld ki először a `db:adopt-baseline` parancsot, és vizsgáld ki az esetleges eltérést.
3. Ellenőrizd a mintarekordokat és a readiness végpontot, majd futtasd ismét a migrációt. Várt eredmény nulla új migráció és változatlan üzleti adatok. Tervezz karbantartási ablakot, ha a migráció írási zárolással járhat.
4. A jóváhagyott átállásnál állíts le minden párhuzamos migrációs feladatot és használd a kijelölt céladatbázist. A `DATABASE_SYNCHRONIZE` értéke legyen `false`. Visszaállításkor a klónon ellenőrzött mentésre és a hozzá kompatibilis alkalmazásverzióra válts. [Adatbázis-üzemeltetés](Backend/README.md#postgresql-migráció-és-helyreállítás)

## Gyakori hibák

- **Foglalt port.** A portot használó saját folyamatot állítsd le, vagy állíts be szabad portot. Backendport módosításakor állítsd át a `PORT`, `BACKEND_URL` és frontend `NEXT_PUBLIC_API_URL` értékeket. Más frontendporthoz a backend `FRONTEND_URL` értéke is változik.
- **Adatbázis vagy Redis nem érhető el.** Nézd meg a `docker compose ps` és `docker compose logs db redis` kimenetét. A `/health/ready` jelzi a hibás függőséget. Futtasd a migrációt a backend indítása előtt.
- **A felületről tiltott az API-hívás.** Egyezzen a böngészőben megnyitott origin a `FRONTEND_URL` értékével. A `localhost` és a `127.0.0.1` külön origin.
- **Kezdeti admin hiányzik.** Nézd meg a backend indítási naplóját. Ellenőrizd, hogy a változó az aktív `Backend/.env` fájlban szerepel, majd indítsd újra az API-t.
- **A frontend fontot vagy csomagot nem éri el.** A tiszta buildnek el kell érnie az npm registryt és a Next Google Fonts forrásait. Vállalati proxynál állítsd be a megbízható CA-t és hozzájárulást a hálózat üzemeltetőjénél.

## 20. fázis helyi próbái

A Builder termékválasztója és az új index a migrált, aktuális backenddel működik. Futtasd a 3. szakasz migrációját, majd ellenőrizd a sémát. A meglévő hét migrációval felépített adatbázison a nyolcadik migráció az új termékindexet adja hozzá.

Elkülönített adatbázisban az opcionális plugintitkosításhoz add meg a `PLUGIN_CONFIG_ACTIVE_KEY` és `PLUGIN_CONFIG_KEYS` változókat a backend helyi fájljában. A kulcsokat tartsd meg a tesztmentéstől elkülönítve. Először futtasd az `npm run db:rekey-plugin-configs` próbaüzemet. Az írást ezen a másolaton a `-- --apply` kapcsoló indítja. A takarítás száraz próbája `npm run db:prune-expired-auth`. A parancsok Bash és PowerShell alatt azonosak. [Kulcskezelés és rotáció](Backend/README.md#a-plugintelepítési-konfiguráció-titkosítása)
