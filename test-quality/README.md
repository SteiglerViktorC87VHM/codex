# A tesztminőségi mérés megismétlése

A mérések Node.js 24-en, az alkalmazások lockfile-ja alapján telepített csomagokkal futnak. A mutációs eszköz StrykerJS 10.2.0. A tulajdonságalapú tesztek a fejlesztői függőségként rögzített fast-check 4.8.0-t használják.

## Lefedettség

A repository gyökérkönyvtárából futtatható. Két külön revízió méréséhez külön Git-munkafák és kimeneti könyvtárak használhatók.

```bash
audit_dir="$(mktemp -d)"
mkdir -p "$audit_dir/frontend"
(cd Backend && npm test -- --maxWorkers=2 --coverage --coverageReporters=json --coverageDirectory="$audit_dir/backend")
(
  cd Frontend/modular-ecommerce
  FRONTEND_COVERAGE_DIRECTORY="$audit_dir/frontend" node --require ./test/coverage.cjs --test test/*.test.mjs src/app/shop/'[storeId]'/checkout/*.test.mjs
)
node test-quality/coverage.cjs "$audit_dir/backend/coverage-final.json" "$audit_dir/frontend" > "$audit_dir/modules.json"
```

A backend táblája az Istanbul által felmért alkalmazáskódot összesíti. A frontend a Node alatt futó tesztekből gyűjti a számlálókat, majd a nyilvántartott, egységtesztben el nem ért TS és TSX forráshoz nulla számlálót rendel. A Playwright-esetek funkcionális bizonyítékai külön szerepelnek. Az áglefedettség nevezője ezért a frontend alkalmazáskódját is tartalmazza az egységtesztben közvetlenül elérhető segédfüggvényeken túl.

## Elkülönített mutáció

A futtató a választott biztonságos üzleti kódrészletet Git-archívumba menti, majd külön ideiglenes másolaton indítja a Strykertet. A forrásfájlok esetleges mutált változatai az ideiglenes másolatban maradnak.

```bash
mutation_root="$(mktemp -d)"
npm install --prefix "$mutation_root/tools" --save-exact @stryker-mutator/core@10.2.0
export STRYKER_BIN="$mutation_root/tools/node_modules/.bin/stryker"
export MUTATION_TEMP_DIRECTORY="$mutation_root"
node test-quality/mutate.cjs frontend-coupon ad6abe9 "$mutation_root/coupon-before.json"
node test-quality/mutate.cjs frontend-coupon HEAD "$mutation_root/coupon-after.json"
node test-quality/mutate.cjs frontend-history HEAD "$mutation_root/history-after.json"
node test-quality/mutate.cjs backend-coupon HEAD "$mutation_root/backend-after.json"
```

A Stryker parancsfuttatója az egész kiválasztott tesztcsoportot futtatja minden változaton. Ebben a módban a futtató az egyedi mutációk tesztlefedettségét külön nem sorolja be. Az időtúllépést külön kell olvasni a ténylegesen hibázó teszttől, akkor is, ha a Stryker mindkettőt beszámítja a pontszámba.

## Seedelt tesztek

```bash
(cd Backend && BUSINESS_TEST_SEED=350614 npm test -- --runInBand coupon-invariants invoice-invariants order-flow-model)
(cd Frontend/modular-ecommerce && BUSINESS_TEST_SEED=350614 node --test test/business-invariants.test.mjs)
```

A PostgreSQL HTTP-próbákhoz a [helyi beállítási útmutató](../LOCAL_SETUP.md) szerinti külön PostgreSQL és Redis szükséges. A seed alapértéke `350614`. A fast-check jelentésében szereplő seed és zsugorítási útvonal használható visszajátszásra. Az adatbázisos tesztek szintetikus fiók- és rendelésazonosítókat kapnak, hogy párhuzamos futások között is elkülönüljenek.

Az egykapcsolatos helyi próba a checkout és a Stripe-események modelljét futtatja a `pool.cjs` tesztfixture segítségével. A fixture a `codex_test_quality_*_test` mintájú helyi, migrált adatbázison engedi a futást.

```bash
cd Backend
TEST_QUALITY_POOL=one npm run test:e2e -- --runInBand --testTimeout=30000 \
  --setupFilesAfterEnv=../test-quality/pool.cjs --runTestsByPath test/app.e2e-spec.ts \
  -t 'generated checkout|settles signed Stripe success'
```

## Megőrzött mérési pontok

A teljes Builder-tartomány mérési párja `ad6abe9` és `c8d24e0`. A `frontend-budget` szűkített pár `c8d24e0` és `90e9bd7`. A `frontend-count` célzott záró mérés `7fc7de4` kódján futott. A szűkített próbák átfednek a teljes tartománnyal. A checkout eredeti mérési adatainak megőrzött példányai és SHA-256 összegei az auditbizonyíték-csomagban vannak. [Mutációs jelentés](MUTATION_REPORT.md)
