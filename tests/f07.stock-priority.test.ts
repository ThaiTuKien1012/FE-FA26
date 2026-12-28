import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StockPriorityList } from '../src/features/f07f08/components/StockPriorityList';

const rows = [
  { productId: 7, productName: 'Desk Lamp', position: 1, stockPriority: 0.9, sellableQuantity: 40 },
  { productId: 3, productName: 'USB Hub', position: 2, stockPriority: 0.4, sellableQuantity: 1 },
];
const render = (shown = rows, total = 2) =>
  renderToStaticMarkup(createElement(StockPriorityList, { rows: shown, total, details: { 7: { sku: 'SKU-LAMP' } as never } }));

test('the stock list shows rank, priority and sellable units in the order of the server', () => {
  const html = render();
  assert.match(html, /aria-label="Stock Priority"/);
  assert.ok(html.indexOf('Desk Lamp') < html.indexOf('USB Hub'));
  for (const text of ['2 products', 'Rank #1 · Stock priority 0.9 · 40 sellable units', 'Rank #2 · Stock priority 0.4 · 1 sellable unit<', 'SKU-LAMP'])
    assert.ok(html.includes(text), text);
});

test('the stock list is for reading only until a layout section exists', () => {
  const html = render();
  assert.ok(html.includes('For reference only. Layout A has no section for these products yet.'));
  assert.doesNotMatch(html, /<button|draggable="true"/);
});

test('the stock list is hidden without products and tells when the search finds none', () => {
  assert.equal(render([], 0), '');
  const none = render([]);
  assert.ok(none.includes('2 products')); assert.ok(none.includes('No matching products.'));
});
