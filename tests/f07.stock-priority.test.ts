import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RetiredStock } from '../src/features/f07f08/components/RetiredStock';
import type { DraftPlacement } from '../src/features/f07f08/f07.designer';

const rows = [{ productName: 'Lamp', productId: 7, placementId: 1, zone: 'STOCK' },
  { productName: 'Sale', productId: 4, placementId: 2, zone: 'PROMOTION' }] as DraftPlacement[];
const render = (status: string, edit: boolean, placements = rows) => renderToStaticMarkup(createElement(RetiredStock, {
  status, edit, placements, onChange() {}, onEmpty() {},
}));

test('legacy stock has no actions outside draft editing', () => {
  for (const status of ['DRAFT', 'PUBLISHED', 'ACTIVE', 'ENDED']) {
    const html = render(status, status !== 'DRAFT');
    assert.match(html, /Stock Priority \(no longer used\)/);
    assert.match(html, /Lamp/);
    assert.doesNotMatch(html, /Sale|button|draggable/);
  }
});

test('only removal is available to the draft editor', () => {
  const html = render('DRAFT', true);
  assert.equal(html.match(/<button/g)?.length, 1);
  assert.match(html, /Remove Lamp/);
});

test('a cleaned layout has no retired section', () => {
  assert.equal(render('DRAFT', true, rows.slice(1)), '');
});
