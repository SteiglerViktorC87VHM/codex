# Új mutációs mérések

StrykerJS 10.2.0, izolált Git-másolatok, parancsfuttató, `coverageAnalysis: off`. A pontszám a Stryker szabálya szerint az időtúllépéseket is beszámítja. Az alkalmazás megfigyelhető eltérését jelző tesztbukás külön oszlopban van.

| Tartomány és revízió | Változat | Teszttel felismert | Időtúllépés | Túlélő | Stryker |
| --- | ---: | ---: | ---: | ---: | ---: |
| Beállítások, `caf59f4` | 37 | 0 | 3 | 34 | 8,11% |
| Beállítások, `fb48e74` | 37 | 31 | 2 | 4 | 89,19% |
| Beállítások, `ceafaa8` | 37 | 36 | 0 | 1 | 97,30% |
| Beállítások, `a0ded12` | 37 | 37 | 0 | 0 | 100,00% |
| Builder, előző teljes mérés `c8d24e0` | 108 | 89 | 12 | 7 | 93,52% |
| Builder, új teljes utómérés `fb48e74` | 108 | 90 | 16 | 2 | 98,15% |

A beállítások kontrollja a kosárfoglalási idő és a marketing cooldown egészérték-normalizálását, korlátait és hibaüzeneteit mutálta. Az első utómérés a két felső határ és két felhasználói hibaüzenet hiányosságát jelezte. Ezeket külön állítások zárták le. Az utolsó valódi túlélő az 1 percet is elutasító összehasonlítás volt. Az inkluzív minimum- és maximumteszt után mind a 37 változat tesztállítással bukott.

A Builder 108 változatát a teljes korábbi tartomány helyazonosítóival párosítottuk. Az előző hét túlélőből az előzménydarabszámot, a szöveges és képes kerethatárt, valamint a legrégebbi elem kiválasztását érintő 78, 90, 93, 98 és 105 azonosítókat az új teljes mérés felismerte. A 39, 51, 52 és 53 azonosítójú korábbi tesztbukás az új, egyidejű mérések mellett időtúllépésként jelent meg. A tesztállítással felismert mutációk aránya 82,41%-ról 83,33%-ra változott.

A két Builder-túlélő értékelése:

- **70.** Az azonos primitív képsztringek belső újrahasznosítását szünteti meg. A mentett tartalom és a referencia szerinti logikai költségvetés megmarad. A JavaScript-motor memóriamegosztására és a futásidőre nincs külön ekvivalenciabizonyíték.
- **103.** A szigorú sorszám-összehasonlítást megengedővé alakítja. Az érvényes, egyedi és pontosan ábrázolható pillanatkép-sorszámok mellett a két összehasonlítás ugyanazt a bejegyzést választja.

A futtató nulla `NoCoverage` és nulla érvénytelen változatot jelentett. Egyedi mutációs lefedettséget nem számol, mutációnkénti TypeScript-ellenőrzés nincs. A checkout és backend kupon korábbi mérési bizonyítéka változatlan. Az Auth, OAuth, Store Team, auditnapló, cache és webhook erre a fázisra vonatkozó teljes mutációs mintája nyitott. [Korábbi nyers eredmények értelmezése](../test-quality/MUTATION_REPORT.md) · [Elkülönített futtató](../test-quality/mutate.cjs)
