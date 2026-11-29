import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StorefrontTitle } from '../src/components/StorefrontTitle.ts';

test('builder and storefront titles render literal text and preserve line breaks', () => {
  const output = renderToStaticMarkup(createElement(StorefrontTitle, {
    title: 'Első sor\n<strong>Második sor</strong>',
    className: 'heading',
  }));
  assert.equal(output, '<h1 class="heading" style="white-space:pre-line">Első sor\n&lt;strong&gt;Második sor&lt;/strong&gt;</h1>');
});
