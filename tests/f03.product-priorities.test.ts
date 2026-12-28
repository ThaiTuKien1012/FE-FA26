import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ProductPriorityContent } from '../src/features/f03/components/MerchantProductScores';
import { scores } from './f03.fixtures';

test('priority Details retains backend values, selected season and full evidence without editable weights', () => {
  const value = structuredClone(scores), before = JSON.stringify(value);
  const html = renderToStaticMarkup(createElement(ProductPriorityContent, { scores: value, onManageSeasons: () => {} }));
  for (const label of ['Expiry Risk', 'Seasonal Priority', 'Priority Multiplier', 'Selected Season', 'Readiness', 'Analysis Date', 'Holiday', 'Sales and stock', 'How these priorities were selected', '0.25', '1.14', '05/11/2026']) assert.ok(html.includes(label), label);
  assert.doesNotMatch(html, /<pre|Technical Details|Scoring Version|Configuration Version/);
  assert.ok(html.includes('Eligible Stock'));
  assert.ok(html.includes('Units Sold'));
  assert.equal(/<input|<select|<textarea/.test(html), false);
  assert.equal(JSON.stringify(value), before);
});

test('unavailable priorities and missing season remain backend results rather than client recomputation', () => {
  const value = { ...structuredClone(scores), seasonId: null, seasonWeight: 0, activeSeasons: [], ready: false, lambdaValid: false, weightValue: null, warnings: ['MISSING_PUSH_DAY', 'Custom saved warning'] };
  const html = renderToStaticMarkup(createElement(ProductPriorityContent, { scores: value, onManageSeasons: () => {} }));
  for (const label of ['No active season', 'Unavailable', 'Priority Strength exceeds', 'no Push Day', 'Custom saved warning']) assert.ok(html.includes(label), label);
  assert.equal(html.includes('1.14'), false);
});

test('Stock priority keeps the saved value separate from hints and effective U', async () => {
  const { StockPriorityEditor, parsePriority } = await import('../src/features/f03/components/StockPriorityEditor');
  for (const [text, value] of [['', 0], ['0', 0], ['1', 1], ['0.123456', 0.123456], ['-1', null], ['1.01', null], ['0.0000001', null]] as const)
    assert.equal(parsePriority(text), value);
  const data = { ...scores, prioritySource: 'STOCK' as const, stockPriority: '0.7', priorityValue: 0, stockPriorityVersion: 3,
    sellableStock: 0, estimatedDaysToSellOut: 0, lambda: '0', expiryEvidence: {...scores.expiryEvidence, unitsSold: 0, dailySalesRate: 0} };
  const html = renderToStaticMarkup(createElement(StockPriorityEditor, { scores: data, onSaved: () => {} }));
  for (const text of ['value="0.7"', 'Out of stock: priority is not applied', 'No sales in the last', 'priorities do not change W', 'Save priority'])
    assert.ok(html.includes(text), text);
  const readOnly = renderToStaticMarkup(createElement(StockPriorityEditor, { scores: data }));
  assert.doesNotMatch(readOnly, /<input|Save priority/);
});

test('an inactive product shows its real stock, never as sellable, and its own reason', async () => {
  const { StockPriorityEditor } = await import('../src/features/f03/components/StockPriorityEditor');
  const data = { ...scores, prioritySource: 'STOCK' as const, stockPriority: '0.7', priorityValue: 0, stockPriorityVersion: 3,
    sellableStock: 0, stockOnHand: 17, productStatus: 'INACTIVE' as const, estimatedDaysToSellOut: null, lambda: '0.3' };
  const html = renderToStaticMarkup(createElement(StockPriorityEditor, { scores: data, onSaved: () => {} }));
  assert.ok(html.includes('Product is inactive: priority is not applied'));
  assert.match(html, /Units on hand \(not for sale\)<\/dt><dd[^>]*>17</);
  assert.doesNotMatch(html, /Sellable units|Out of stock/);
  const active = renderToStaticMarkup(createElement(StockPriorityEditor, { scores: { ...data, productStatus: 'ACTIVE', sellableStock: 12 } }));
  assert.match(active, /Sellable units on hand<\/dt><dd[^>]*>12</);
  assert.doesNotMatch(active, /inactive|Out of stock/);
});

test('only an active product says that the stock priority is applied while stock is available', () => {
  const html = (productStatus: 'ACTIVE' | 'INACTIVE') => renderToStaticMarkup(createElement(ProductPriorityContent, {
    scores: { ...structuredClone(scores), prioritySource: 'STOCK', priorityValue: 0, productStatus } }));
  assert.ok(html('ACTIVE').includes('Applied while sellable stock is available.'));
  const inactive = html('INACTIVE');
  assert.ok(inactive.includes('Stock Priority · STOCK'));
  assert.equal(inactive.includes('Applied while'), false);
});

test('a stock-priority product shows no expiry figures under Sales and stock', () => {
  const stock = renderToStaticMarkup(createElement(ProductPriorityContent, { scores: { ...structuredClone(scores), prioritySource: 'STOCK', priorityValue: 0.7 } }));
  for (const label of ['Expiry Status', 'Stock at Risk', 'Eligible Stock']) assert.equal(stock.includes(label), false, label);
  for (const label of ['Sales Window (days)', 'Units Sold', 'Daily Sales Rate']) assert.ok(stock.includes(label), label);
  const expiry = renderToStaticMarkup(createElement(ProductPriorityContent, { scores: { ...structuredClone(scores), prioritySource: 'EXPIRY' } }));
  for (const label of ['Expiry Status', 'Stock at Risk', 'Eligible Stock']) assert.ok(expiry.includes(label), label);
});

test('the product list shows the saved stock priority and the days to sell out as the server gives them', async () => {
  const { catalogStockPriority, catalogDaysToSellOut } = await import('../src/features/f03/components/MerchantProductCatalog');
  const product = { requiresExpiry: false, status: 'ACTIVE' as const };
  assert.equal(catalogStockPriority({ ...product, stockPriority: 0.7 }), '0.7'); assert.equal(catalogStockPriority({ ...product, stockPriority: 0 }), '0');
  assert.equal(catalogStockPriority({ ...product, requiresExpiry: true }), 'Not used'); assert.equal(catalogStockPriority(product), 'Not available');
  assert.equal(catalogDaysToSellOut({ ...product, estimatedDaysToSellOut: 12.5 }), '12.5'); assert.equal(catalogDaysToSellOut({ ...product, estimatedDaysToSellOut: 0 }), '0');
  assert.equal(catalogDaysToSellOut(product), 'No recent sales'); assert.equal(catalogDaysToSellOut({ ...product, status: 'INACTIVE' }), 'N/A');
});
test('the product list asks the server for the priority values and sorts there', async t => {
  const { storeApi } = await import('../src/features/store/store.api');
  const { authService } = await import('../src/services/authService');
  t.mock.method(authService, 'getCurrentUser', () => ({ role: 'Merchandiser', storeId: 1 })); t.mock.method(authService, 'getToken', () => 'fixture-access');
  const paths: string[] = [];
  t.mock.method(authService, 'request', async (input: RequestInfo | URL) => { paths.push(String(input)); return Response.json({ content: [], page: 0, pageSize: 10, totalElements: 0, totalPages: 0 }); });
  await storeApi.listProducts({ sortBy: 'estimatedDaysToSellOut', sortDirection: 'desc', includePriority: 'true' });
  assert.deepEqual(paths, ['/api/products?sortBy=estimatedDaysToSellOut&sortDirection=desc&includePriority=true']);
});
