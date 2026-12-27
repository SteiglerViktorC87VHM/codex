# A kódlefedettség mérési módszere

## Backend

Node.js 24.22.3 és a meglévő Jest/ts-jest/Istanbul beállítás. Az egységmérés és a PostgreSQL 15 + Redis 7 HTTP-mérés külön készült. A baseline egységmérést az előző audit nyers adataiból vettük át. A különbség csak számlálók összevonásával mérhető a teljes forrásfájl-készleten.

```bash
cd Backend
npm test -- --maxWorkers=2 --coverage --coverageReporters=json --coverageDirectory="$AUDIT_DIR/backend-unit"
E2E_ROUTE_REPORT=1 npm run test:e2e -- --runInBand --coverage --coverageReporters=json   --coverageDirectory="$AUDIT_DIR/backend-http"   --collectCoverageFrom='src/**/*.(t|j)s' --collectCoverageFrom='!src/**/*.spec.ts'
cd ..
node coverage-acceptance/backend.cjs "$AUDIT_DIR/backend-unit/coverage-final.json" "$AUDIT_DIR/backend-http/coverage-final.json"
node --test coverage-acceptance/backend.test.cjs
```

A mérés két teljes fájlkészletet vár, és forráspozíció szerint párosít. Eltérés esetén jelzi a különbséget. A sor-, utasítás-, ág- és függvénynevező változatlan. Az egységteszt-fájlok tesztforrások, ezért a HTTP alkalmazáskód-nevezőből is hiányoznak.

## Frontend

A mérés elkülönített, localhoston futó Next.js 16.4.6 Turbopack production másolaton készült. A projekt eredeti konfigurációjának egyetlen mérési eltérése a `productionBrowserSourceMaps: true` beállítás volt. A záró termelési build beállításaiban nincs változás. A Playwright Chromium a JS-lefedettséget az új oldal navigációja előtt elindította és az oldal vagy böngésző bezárása előtt mentette. A külön Next.js folyamatot `NODE_V8_COVERAGE` könyvtárral indítottuk. A build folyamatának V8-adatai nem szerepelnek a futásidejű számlálókban.

```bash
# Az AUDIT_FRONTEND_DIR egy elkülönített, forrástérképes production build gyökere.
# A Playwright és a meglévő tesztfixture beállításai a Verify workflow szerintiek.
BROWSER_V8_DIRECTORY="$AUDIT_DIR/browser-raw" \
  node --require ./coverage-acceptance/chromium.cjs \
  Frontend/modular-ecommerce/test/browser-functional.cjs

node coverage-acceptance/next-v8.cjs "$AUDIT_FRONTEND_DIR" static "$AUDIT_DIR/browser-raw"
node coverage-acceptance/next-v8.cjs "$AUDIT_FRONTEND_DIR" server "$AUDIT_DIR/next-server-raw"
node coverage-acceptance/frontend-summary.cjs "$AUDIT_DIR/frontend-unit-modules.json" \
  "$AUDIT_DIR/browser-mapped.json" "$AUDIT_DIR/next-server-mapped.json"
```

A forrástérképek eredeti TS/TSX tartalma és a mért Chromium JS egyezik a build fájljaival. A futtató a számított V8-tartományokból forrássoronként képez halmazmetszetet és egyesítést. Azonos sor több böngészőoldalról, több chunkból vagy a szerverről egyszer számít. Külső függőségek, Next belső kód és generált wrapper nem kerül az alkalmazáskód táblájába. A TS/TSX nyilvántartott fájlszám külön oszlop, így a nem leképezhető fájlok is látszanak. A nem Playwright által megnyitott felugró lapok külön instrumentációt igényelnek.

Sikeres Chromium-gyűjtések a funkcionális, UI-, Builder-vázlat-, akadálymentességi, katalógus-, Builder-elfogadási és új hitelesítési próbák. A V8-adatok sorokra térképezhetők. Az optimalizált build sorpozíciói és az Istanbul ág- és függvényszámlálói között nincs általános egyértelmű megfelelés, ezért a V8–Istanbul együttes százalék nincs megadva. A mérés kontrollált helyi tesztbuildből származó részhalmaz. A Firefox és WebKit funkcionális CI-ellenőrzése külön bizonyíték. [Frontend-mátrix](FRONTEND.md)
