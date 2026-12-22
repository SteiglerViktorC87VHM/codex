import assert from 'node:assert/strict';
import test from 'node:test';
import { blockToComponentPayload, componentToBlock, builderImageUrl, builderVideoUrl, isBuilderBlockType, syncBlockDimensions } from '../src/lib/builder-blocks.ts';

test('legacy navigation links have distinct IDs and leave the received payload intact', () => {
  const config = { content: { link1: 'Kezdőlap', link3: 'Kapcsolat' } };
  const component = id => componentToBlock({ id, type: 'NAV', config });
  const links = component('a').content.links;
  assert.equal(links.length, 2);
  assert.notEqual(links[0].id, component('b').content.links[0].id);
  assert.equal(config.content.links, undefined);
  assert.deepEqual(links.map(link => link.text), ['Kezdőlap', 'Kapcsolat']);
});

test('unavailable types round-trip as persisted data and cannot be created from the palette', () => {
  for (const type of ['custom', '__proto__']) {
    const config = { content: { title: 'Saved' }, styles: { width: '25px', height: '50px' } };
    assert.equal(isBuilderBlockType(type), false);
    const block = componentToBlock({ id: 'a', type, config });
    assert.deepEqual(blockToComponentPayload(block, 0, 'page').config.content, config.content);
    assert.equal(block.type, type);
  }
  for (const type of ['TEXT', 'REVIEWS', 'VIDEO']) assert.equal(isBuilderBlockType(type), true);
});

test('synchronizing nested dimensions preserves stored values missing in the canvas', () => {
  const leaf = componentToBlock({ id: 'leaf', type: 'TEXT', config: { styles: { width: '30px', height: '9px' } } });
  const box = componentToBlock({ id: 'box', type: 'EMPTY_BOX', config: { children: [leaf] } });
  const [updated] = syncBlockDimensions([box], id => id === 'leaf' ? { width: '', height: '12px' } : undefined);
  assert.deepEqual(updated.children[0].styles, { width: '30px', height: '12px' });
  assert.equal(leaf.styles.height, '9px');
});

test('Builder ignores malformed text and navigation records, including nested content', () => {
  const block = componentToBlock({ id: 'root', type: 'EMPTY_BOX', config: {
    children: [null, { id: 'nav', type: 'NAV', content: { links: [null, { text: 'Kezdőlap', targetPageId: 'home' }] } },
      { id: 'text', type: 'TEXT', content: { text: { unexpected: true } } }],
  } });
  assert.equal(block.children.length, 2);
  assert.deepEqual(block.children[0].content.links, [{ id: 'nav-link-1', text: 'Kezdőlap', targetPageId: 'home' }]);
  assert.equal(block.children[1].content.text, undefined);
});

test('resizing a nested block only replaces that block and its ancestors', () => {
  const tree = [{ id: 'box', type: 'EMPTY_BOX', content: {}, styles: {}, children: [
    { id: 'edited', type: 'TEXT', content: { text: 'Editable' }, styles: { height: '50px' } },
    { id: 'sibling', type: 'TEXT', content: { text: 'Keep' }, styles: {} },
  ] }, { id: 'outside', type: 'HERO', content: { title: 'Keep' }, styles: {} }];
  assert.equal(syncBlockDimensions(tree, () => undefined), tree);
  const resized = syncBlockDimensions(tree, id => id === 'edited' ? { height: '75px', width: '90px' } : undefined);
  assert.equal(resized[0].children[1], tree[0].children[1]);
  assert.equal(resized[1], tree[1]);
  assert.deepEqual(blockToComponentPayload(resized[0], 0, 'page').config.children[0].styles,
    { height: '75px', width: '90px' });
  assert.deepEqual(tree[0].children[0].styles, { height: '50px' });
});

test('Builder images accept relative URLs, HTTPS and uploaded images', () => {
  for (const url of ['/media/logo.png', 'https://example.invalid/picture.png', 'data:image/png;base64,AAAA']) {
    assert.equal(builderImageUrl(url), url);
  }
  for (const url of ['mailto:fixture@example.invalid', 'data:text/plain,fixture', 'https://user@example.invalid/file', {}]) {
    assert.equal(builderImageUrl(url), undefined);
  }
});

test('video accepts direct HTTPS media, not credentialed URLs, insecure HTTP or arbitrary embeds', () => {
  assert.equal(builderVideoUrl('https://cdn.example.test/demo.webm?token=sample'), 'https://cdn.example.test/demo.webm?token=sample');
  for (const url of ['http://example.test/a.mp4', 'https://u@example.test/a.mp4', 'https://example.test/embed', 'javascript:alert(1)'])
    assert.equal(builderVideoUrl(url), undefined);
});

test('malformed review filters cannot break rendering of neighbouring blocks', () => {
  for (const invalid of [null, 4, 'broken', {}]) {
    const config = { content: { productIds: invalid, reviewIds: invalid } };
    const blocks = [
      { id:'before',type:'TEXT',config:{content:{text:'A'}} },
      { id:'reviews',type:'REVIEWS',config },
      { id:'after',type:'TEXT',config:{content:{text:'B'}} },
    ].map(componentToBlock);
    assert.deepEqual(blocks.map(b => b.content.text), ['A',undefined,'B']);
    assert.equal(blocks[1].content.productIds,undefined);
    assert.equal(blocks[1].content.reviewIds,undefined);
    assert.equal(config.content.productIds,invalid);
  }
  const config = { content: { productIds: [null,'product'], reviewIds: ['review',1] } };
  const clean = componentToBlock({id:'r',type:'REVIEWS',config});
  assert.deepEqual(clean.content.productIds,['product']);
  assert.deepEqual(clean.content.reviewIds,['review']);
});
