import { ArukeresoXmlAdapter } from './marketplace-adapters';

describe('Marketplace XML feed', () => {
  const adapter = new ArukeresoXmlAdapter();

  it('encodes markup in shop and product fields while retaining stock and price', () => {
    const xml = adapter.serialize('Shop "A" & B', [
      {
        id: 'id-1',
        name: '<Fixture>',
        description: 'One & two',
        price: 1270,
        stock: 0,
        currency: 'HUF',
        productUrl: 'https://example.test/shop?variant=1&color=2',
      },
    ]);
    expect(xml).toContain('store="Shop &quot;A&quot; &amp; B"');
    expect(xml).toContain('<name>&lt;Fixture&gt;</name>');
    expect(xml).toContain('<description>One &amp; two</description>');
    expect(xml).toContain('?variant=1&amp;color=2</product_url>');
    expect(xml).toContain('<net_price>1000</net_price>');
    expect(xml).toContain('<stock>0</stock>');
    expect(xml).toContain(
      '<delivery_time>Rendelésre (3-5 munkanap)</delivery_time>',
    );
    expect(xml).not.toContain('<ean_code>');
  });

  it('emits an empty valid feed envelope for a shop without products', () => {
    const xml = adapter.serialize('Empty shop', []);
    expect(xml).toContain('count="0"');
    expect(xml).not.toContain('<product>');
    expect(xml.trimEnd()).toMatch(/<\/products>$/);
  });
});
