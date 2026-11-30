import assert from 'node:assert/strict';
import test from 'node:test';
import { blockToComponentPayload, componentToBlock, isBuilderBlockType, syncBlockDimensions } from '../src/lib/builder-blocks.ts';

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
  for (const type of ['VIDEO', 'REVIEWS', 'custom', '__proto__']) {
    const config = { content: { title: 'Saved' }, styles: { width: '25px', height: '50px' } };
    assert.equal(isBuilderBlockType(type), false);
    const block = componentToBlock({ id: 'a', type, config });
    assert.deepEqual(blockToComponentPayload(block, 0, 'page').config.content, config.content);
    assert.equal(block.type, type);
  }
  assert.equal(isBuilderBlockType('TEXT'), true);
});

test('synchronizing nested dimensions preserves stored values missing in the canvas', () => {
  const leaf = componentToBlock({ id: 'leaf', type: 'TEXT', config: { styles: { width: '30px', height: '9px' } } });
  const box = componentToBlock({ id: 'box', type: 'EMPTY_BOX', config: { children: [leaf] } });
  const [updated] = syncBlockDimensions([box], id => id === 'leaf' ? { width: '', height: '12px' } : undefined);
  assert.deepEqual(updated.children[0].styles, { width: '30px', height: '12px' });
  assert.equal(leaf.styles.height, '9px');
});
