# Builder: képek, egérhúzás és Delete

Kiindulás: `503e5546b41e1e7ec9f6d6b3dcbb5118dfa36d0d`.

- A képet alapértelmezésben nem vágja meg a Builder vagy a publikus oldal. Automatikus magasságnál megtartja a képarányt, fix méretnél a teljes kép a rendelkezésre álló helybe illeszkedik.
- A legfelső szintű blokkok egérrel az előttük vagy utánuk megcélzott helyre húzhatók. A strukturált sorrend megmarad; ez nem abszolút szabad pozicionálás. A sarokfogantyú szélességet és magasságot is állít.
- A Delete a vászonról a kijelölt blokkot törli; szerkeszthető mezőben nem töröl blokkot. A művelet a meglévő előzményekből visszavonható.

A frontend production build, a TypeScript-ellenőrzés és a nyolc Builder blokk/előzményteszt sikeres. A Chromium-próba a tényleges Next.js oldalakon fut, helyi, memóriában tárolt API-próbaválaszokkal. Lefedi a három különböző méretű PNG feltöltését, az egérhúzást és méretezést, a Delete/visszavonás eseteket, a publikálást és az újratöltést, valamint az 1440 és 390 px-es megjelenítést. Az adatbázisos E2E, a Firefox/WebKit és az érintőképernyős ellenőrzés nem része ennek a futásnak.

A próba `Frontend/modular-ecommerce` mappából, futó helyi frontend és telepített Playwright mellett indítható. A két URL-nek a helyi frontend címét és a buildben használt helyi API-címet kell megadni:

```sh
SMOKE_WEB_URL=http://127.0.0.1:3001 SMOKE_API_URL=http://localhost:3000 node test/browser-builder-interactions.cjs
```

A Playwright-modul külön telepítés esetén a `PLAYWRIGHT_PACKAGE` változóban, egy Chromium-bináris pedig a `CHROMIUM_PATH` változóban adható meg.
