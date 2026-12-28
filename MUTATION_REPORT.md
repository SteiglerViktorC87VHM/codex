# Célzott mutációs jelentés

A StrykerJS 10.2.0 elkülönített Git-archívumokban futott. Mindkét mérési pár azonos forrástartományt és tesztparancsot használt. A mutációazonosság ellenőrzése a fájl és a teljes forráshely, az operátor és a csere egyezésén alapul.

| Tartomány | Revízió | Változat | Teszt által felismert | Időtúllépés | Túlélő | Pontszám |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Auditnapló helyreállítása alkalmazásinduláskor | `0546d66` | 4 | 0 | 0 | 4 | 0% |
| Auditnapló helyreállítása alkalmazásinduláskor | `008d3df` | 4 | 4 | 0 | 0 | 100% |
| Katalógus-cache Redis hibakezelése | `0546d66` | 10 | 4 | 0 | 6 | 40% |
| Katalógus-cache Redis hibakezelése | `008d3df` | 10 | 6 | 0 | 4 | 60% |
| Katalógus-cache Redis hibakezelése | `74d0271` | 10 | 10 | 0 | 0 | 100% |

A négy köztes cache-túlélő a diagnosztikai hiba számlálását, a már lezárt socket kezelését és a határidőt jelző timer törlését érintette. A záró állítások mindegyiket felismerték. A futtató nulla fordítási vagy futtatói hibát jelzett. Egyedi mutációs lefedettséget a parancsfuttató nem osztályoz. A mutált kód nem került a repositoryba vagy az alkalmazás buildjébe.

A Builder 70-es korábbi túlélőjénél a megfigyelt tartalmi azonosság fennáll. A futtatómotor memóriamegosztásának egyenértékűségét új próba nem igazolta. A 103-as változat az érvényes, egyedi és pontosan ábrázolható sorszámok mellett ekvivalens. A korábbi Builder 90 felismert, 16 időtúllépés és 2 túlélő eredménye változatlan. [Builder előzmények](coverage-acceptance/MUTATIONS.md)

Az Auth, OAuth, Store Team, webhook, fizetés és készlet új teljes mutációs köre nyitott. Ezekhez e fázis funkcionális regressziós eredményeket használ. [Biztonsági ellenőrzés](SECURITY_VERIFICATION_REPORT.md)
