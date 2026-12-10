import assert from 'node:assert/strict';
import test from 'node:test';
import { blockPlacement, builderPixels, layerOf, managedBlockStyle, managedCanvasHeight, productGridLayout } from '../src/lib/builder-layout.ts';

function block(styles) { return { id: 'a', type: 'TEXT', content: {}, styles }; }

test('legacy relative blocks and absolute children preserve their placement', () => {
  const legacy = block({ position: 'absolute', top: '48px', height: '100px' });
  assert.equal(blockPlacement(legacy), 'flow');
  assert.equal(blockPlacement(legacy, true), 'free');
  assert.deepEqual(managedBlockStyle(legacy), {});
  assert.equal(managedCanvasHeight([legacy]), undefined);
});

test('explicit free placement retains pixel coordinates and clamps the horizontal position inside narrow canvases', () => {
  const free = block({ layoutMode: 'free', left: '67px', top: '92px', width: '350px', height: '80px', zIndex: -1 });
  assert.equal(builderPixels(free.styles.left), 67);
  assert.equal(layerOf(free), -1);
  assert.deepEqual(managedBlockStyle(free), {
    position: 'absolute', left: 'min(67px, max(0px, calc(100% - 350px)))', top: 92,
    margin: 0, zIndex: -1, maxWidth: 'calc(100% - min(67px, max(0px, calc(100% - 350px))))',
  });
  assert.equal(managedCanvasHeight([free]), 172);
});

test('product-grid headings and markers use a centered default and container-width breakpoints', () => {
  assert.deepEqual(productGridLayout(undefined), productGridLayout('center'));
  assert.match(productGridLayout('right').marker, /ml-auto/);
  assert.match(productGridLayout('center').cards, /30rem/);
});
