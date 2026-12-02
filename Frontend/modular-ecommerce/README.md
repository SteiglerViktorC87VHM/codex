# Modular E-commerce frontend

Next.js alkalmazás a boltok kezeléséhez, a Builderhez, a storefront megjelenítéséhez és az online rendeléshez.

Node.js 24 alatt futtasd az `npm ci` parancsot, majd másold a `.env.example` fájlt `.env.local` néven. Az `npm run dev -- --port 3001` indítja a felületet a helyi API mellett. A teljes helyi környezet indítása a [helyi indítási útmutatóban](../../LOCAL_SETUP.md) található.

| Buildváltozó | Használat |
| --- | --- |
| `NEXT_PUBLIC_API_URL` | Publikus API origin. Helyi alapérték `http://localhost:3000`, Vercelen HTTPS origin kötelező. |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | A Stripe publikus, `pk_` előtagú kulcsa. Vercelen kötelező. Helyben kulcs nélkül az utánvét használható. |
| `CSP_REPORT_ONLY` | Opcionális `true` a böngészős CSP-próbához. A konzol jelzéseit a Stripe tesztfizetés, a Builder és különböző storefront témák során ellenőrizd. |
| `CSP_ENFORCE` | `true` mellett érvényesített tartalombiztonsági házirend. Ha mindkét CSP-kapcsoló be van állítva, ez adja az érvényesítést. |
| `VERCEL` | A Vercel által biztosított `1` érték kapcsolja be a hosztolt build ellenőrzéseit és a HSTS fejlécet. |

A Vercel-projekt gyökere `Frontend/modular-ecommerce`. Használj 24-es Node.js főverziót és a lockfile alapján telepíts `npm ci` paranccsal. A `NEXT_PUBLIC_` változók bekerülnek a böngészős buildbe. Értékváltoztatás után új build szükséges. A Stripe szerverkulcs, webhooktitok, adatbázis- és Redis-hozzáférés a backend futásidejű konfigurációjába tartozik.

Helyi kiadásellenőrzéshez futtasd az `npm run build`, `npx tsc --noEmit` és `node --test "test/*.test.mjs"` parancsokat. A Chromium-forgatókönyveket a [helyi útmutató](../../LOCAL_SETUP.md#5-tesztelés) ismerteti.

A Builder termékválasztója lapozott és a kiválasztott azonosítókat a blokkban tartja. Ehhez a 20. fázis backendje szükséges, ezért először a migrációt és az API-t telepítsd. A storefront az első képi blokkot gyorsan kéri, a további Builder-képeket a böngésző a nézethez közeledve tölti. A külső képforrások és az adat-URL-ek meglévő szabályai érvényesek. [Mérés és helyi elfogadás](../../CODEX_REMAINING_IMPROVEMENTS_AUDIT.md)
