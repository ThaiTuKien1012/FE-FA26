import { expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { InventoryPriorities, priorityBatchCount } from '../../src/features/f11/InventoryPriorities';

it.each([
  [5, 12, '5 of 12 priority batches'], [5, 5, '5 priority batches'],
  [2, 7, '2 of 7 priority batches'], [1, 1, '1 priority batch'],
  [3, 3, '3 priority batches'], [2, NaN, 'Priority batch count unavailable'],
] as const)('describes %s displayed of %s batches', (shown, total, expected) => {
  expect(priorityBatchCount(shown, total)).toBe(expected);
});

it('keeps the first five batches in response order while product names load', () => {
  const items = Array.from({ length: 6 }, (_, i) => ({
    batchId: i + 1, productId: 1, daysToPush: 0, remainingQuantity: i === 0 ? 0 : 1000000,
    pushDay: '2024-02-29', expiryDate: [null, '2024-02-30', '2024-12-31', '2027-01-01', '2027-02-01', '2028-01-01'][i],
  }));
  const push = { settled: true, loading: false, retry: () => {}, data: {
    page: 0, pageSize: 5, totalElements: 12, asOfDate: '2024-02-29', timeZone: 'Asia/Ho_Chi_Minh', warnings: [], items,
  }};
  const html = renderToStaticMarkup(createElement(InventoryPriorities, { push }));
  expect(html.match(/Loading name…/g)).toHaveLength(5);
  expect(html.match(/29-02-2024/g)).toHaveLength(5);
  expect(html.split('>—</td>').slice(1)).toHaveLength(2);
  for (const value of ['>0</td>', '1.000.000', '31-12-2024', '01-01-2027', '01-02-2027']) expect(html).toContain(value);
  expect(html).not.toContain('01-01-2028');
});
