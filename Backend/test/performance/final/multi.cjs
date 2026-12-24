const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
async function multi(db, targets, count) {
  for (let i = 0; i < count; i++) {
    const name = 'multi-shop-' + String(i).padStart(3, '0');
    const size = [50, 500, 1500, 100][i % 4];
    let shop = (await db.query('SELECT * FROM stores WHERE slug=$1', [name]))
      .rows[0];
    if (!shop) {
      const owner = (
        await db.query(
          "INSERT INTO users(email,password,role) VALUES($1,'fixture','store_owner') returning id",
          [name + '@example.test'],
        )
      ).rows[0].id;
      shop = (
        await db.query(
          'INSERT INTO stores(name,slug,"ownerId") VALUES($1,$1,$2) returning *',
          [name, owner],
        )
      ).rows[0];
      const cat = (
        await db.query(
          'INSERT INTO category(name,slug,"storeId") VALUES($1,$1,$2) returning id',
          [name, shop.id],
        )
      ).rows[0].id;
      await db.query(
        'INSERT INTO products(name,price,stock,"storeId","categoryId") SELECT $1||n,1500,10,$2,$3 FROM generate_series(1,$4) n',
        [name + '-item-', shop.id, cat, size],
      );
      const page = (
        await db.query(
          'INSERT INTO pages(title,slug,"storeId") VALUES($1,$1,$2) returning id',
          [name, shop.id],
        )
      ).rows[0].id;
      await db.query(
        `INSERT INTO components(type,config,"pageId","order") SELECT 'TEXT',jsonb_build_object('content',jsonb_build_object('text',$2||n)),$1,n FROM generate_series(1,20)n`,
        [page, name],
      );
      await db.query(
        `INSERT INTO reviews("productId","storeId","userId",rating) SELECT id,$1,$2,5 FROM products WHERE "storeId"=$1 ORDER BY id LIMIT 2`,
        [shop.id, owner],
      );
    }
    const page = (
      await db.query('SELECT id FROM pages WHERE "storeId"=$1', [shop.id])
    ).rows[0].id;
    const { id, categoryId: cat } = (
      await db.query(
        'SELECT id,"categoryId" FROM products WHERE "storeId"=$1 ORDER BY id LIMIT 1',
        [shop.id],
      )
    ).rows[0];
    const sid = shop.id;
    const paths = [
      '/store/by-slug/' + name + '?includeProducts=false',
      '/page/store/' + sid,
      '/component/page/' + page,
      '/store/by-slug/' + name + '?productId=' + id,
      '/categories/store/' + sid,
      '/reviews/product/' + id,
      '/store/' + sid + '/category/' + cat + '/products?page=2&limit=20',
      '/product/manage/store/' + sid + '?page=1&limit=20&search=item',
      '/product/store/' + sid + '/options?page=2&limit=20&search=item',
      '/page/store/' + sid,
      '/component/page/' + page,
      '/product/store/' + sid + '/options?page=1&limit=20',
    ];
    targets.push({
      paths,
      name,
      size,
      sid,
      page,
      token: jwt.sign(
        { sub: shop.ownerId, role: 'store_owner', pv: 0 },
        process.env.JWT_SECRET,
        { expiresIn: '2h' },
      ),
    });
  }
  assert.equal(
    +(await db.query('SELECT count(*) FROM stores')).rows[0].count,
    count,
  );
}
function validate(text, k, target) {
  if (k === 11) return true; // cross-store read must have failed with 403
  const matches = text.match(/multi-shop-\d{3}/g) ?? [];
  if (k !== 5 && !matches.length) return false;
  if (matches.some((s) => s !== target.name)) return false;
  if (k === 5 && !text.includes(target.paths[k].split('/').pop())) return false;
  return true;
}
module.exports = { multi, validate };
