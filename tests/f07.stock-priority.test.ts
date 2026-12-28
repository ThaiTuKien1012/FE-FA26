import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StockPriorityList } from '../src/features/f07f08/components/StockPriorityList';

const rows = [
  { productId: 7, productName: 'Desk Lamp', position: 1, stockPriority: 0.9, sellableQuantity: 40 },
  { productId: 3, productName: 'USB Hub', position: 2, stockPriority: 0.4, sellableQuantity: 1 },
];
const render = (shown?: typeof rows, total?: number) => renderToStaticMarkup(createElement(StockPriorityList, {
  rows: shown ?? rows, total: total ?? 2, loaded: true,
  card: (row, summary) => createElement('article', { key: row.productId }, row.productName, createElement('small', null, summary),
    createElement('button', null, `Add ${row.productName}`)),
}));

test('the stock list shows rank, priority and sellable units in the order of the server', () => {
  const html = render();
  assert.match(html, /aria-label="Stock Priority"/);
  assert.ok(html.indexOf('Desk Lamp') < html.indexOf('USB Hub'));
  for (const text of ['2 products', 'Rank #1 · Stock priority 0.9 · 40 sellable units', 'Rank #2 · Stock priority 0.4 · 1 sellable unit<'])
    assert.ok(html.includes(text), text);
});

test('every stock product can be added and no text calls the list a reference', () => {
  const html = render();
  for (const name of ['Desk Lamp', 'USB Hub']) assert.ok(html.includes(`Add ${name}`), name);
  assert.doesNotMatch(html, /reference only|no section/i);
});

test('the stock list says when nothing matches, as the other two sections do', () => {
  const none = render([], 0);
  assert.ok(none.includes('0 products')); assert.ok(none.includes('No matching eligible products.'));
  assert.ok(render([]).includes('No matching eligible products.'));
});
