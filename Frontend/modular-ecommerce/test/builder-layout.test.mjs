import assert from 'node:assert/strict';
import test from 'node:test';
import { builderImagePresentation, blockPlacement, builderGuide, builderPixels, layerOf, managedBlockStyle, managedCanvasHeight, productGridLayout, reorderLayers } from '../src/lib/builder-layout.ts';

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
  assert.equal(managedCanvasHeight([free]), 192);
  assert.equal(managedCanvasHeight([free], 'desktop', true), 172);
});

test('product-grid headings and markers use a centered default and container-width breakpoints', () => {
  assert.deepEqual(productGridLayout(undefined), productGridLayout('center'));
  assert.match(productGridLayout('right').marker, /ml-auto/);
  assert.match(productGridLayout('center').cards, /30rem/);
});

test('hidden free layers occupy no canvas height and can still be reordered within their parent', () => {
  const hidden = { ...block({ layoutMode: 'free', hidden: true, top: '800px', zIndex: -1 }), id: 'hidden' };
  const visible = { ...block({ layoutMode: 'free', top: '50px', height: '50px', zIndex: 1 }), id: 'visible' };
  const flow = { ...block({ layoutMode: 'flow' }), id: 'flow' };
  assert.deepEqual(managedBlockStyle(hidden), { display: 'none' });
  assert.equal(managedCanvasHeight([hidden, visible, flow]), 150);
  const ordered = reorderLayers([hidden, visible, flow], hidden.id, 'up');
  assert.ok(layerOf(ordered[0]) > layerOf(ordered[1]));
  assert.equal(ordered[2], flow);
  assert.equal(layerOf(reorderLayers([visible], visible.id, 'back')[0]), -1);
});


test('image fitting caps small originals and admits only known fit and crop positions', () => {
  const image = { ...block({ imageFit: 'contain' }), content: { intrinsicWidth: 48, intrinsicHeight: 48 } };
  assert.deepEqual(builderImagePresentation(image), { objectFit: 'contain', objectPosition: 'center', maxWidth: 'min(100%, 48px)' });
  assert.deepEqual(builderImagePresentation({ ...image, styles: { imageFit: 'cover', imagePosition: 'left' } }),
    { objectFit: 'cover', objectPosition: 'left', maxWidth: '100%' });
  assert.equal(builderImagePresentation({ ...image, styles: { imageFit: 'invalid' } }).objectFit, 'contain');
});

test('free placement honors the configured maximum width while clamping to the canvas', () => {
  const block = { id: 'limited', type: 'TEXT', content: {}, styles: {
    layoutMode: 'free', width: '420px', left: '100px', design: { minWidth: 75, maxWidth: 180 },
  } };
  const style = managedBlockStyle(block);
  assert.equal(style.left, 'min(100px, max(0px, calc(100% - 180px)))');
  assert.equal(style.maxWidth, `min(180px, 100% - ${style.left})`);
});

test('alignment chooses the nearest edge or center within six pixels', () => {
  assert.deepEqual(builderGuide(48, 30, [14, 50, 60]), { line: 50, position: 50 });
  assert.deepEqual(builderGuide(48, 30, [64, 82]), { line: 64, position: 49 });
  assert.deepEqual(builderGuide(48, 30, [84]), { line: 84, position: 54 });
  assert.equal(builderGuide(48, 30, [85, 100]), undefined);
});

test('the same pointer is free on a wide canvas and guided in a narrow box', () => {
  assert.deepEqual(builderGuide(63, 161, [0,110,220]), {line:220, position:59});
  assert.equal(builderGuide(63, 161, [0,130,260]), undefined);
  assert.deepEqual(builderGuide(53, 161, [220]), {line:220, position:59});
  assert.equal(builderGuide(52, 161, [220]), undefined);
  assert.deepEqual(builderGuide(30, 160, [0,110,220]), {line:110, position:30});
  assert.deepEqual(builderGuide(4, 100, [0,5]), {line:5, position:5});
});
