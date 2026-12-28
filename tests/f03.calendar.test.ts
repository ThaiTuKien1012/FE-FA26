import assert from 'node:assert/strict';
import { test } from 'node:test';
import { currentAnalysisDate, nextStoreMidnight, salesPeriod } from '../src/features/f03/f03.calendar';
import { ProductWeightExplanation } from '../src/features/f03/components/UtilityConfiguration';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

test('default sales period is the last 30 inclusive Store-local days', () => {
  assert.deepEqual(salesPeriod(undefined, new Date('2026-11-29T17:00:00Z')), {
    rangeStart: '2026-11-01', rangeEnd: '2026-11-30', asOfDate: '2026-11-30'
  });
  assert.deepEqual(salesPeriod('last7', new Date('2026-12-31T17:00:00Z')), {
    rangeStart: '2026-12-26', rangeEnd: '2027-01-01', asOfDate: '2027-01-01'
  });
});

test('last month uses the complete previous calendar month, including leap years and year boundaries', () => {
  for (const [now, rangeStart, rangeEnd] of [
    ['2026-11-30T00:00:00Z', '2026-10-01', '2026-10-31'],
    ['2028-03-01T00:00:00Z', '2028-02-01', '2028-02-29'],
    ['2027-03-01T00:00:00Z', '2027-02-01', '2027-02-28'],
    ['2027-01-01T00:00:00Z', '2026-12-01', '2026-12-31']
  ]) {
    const period = salesPeriod('lastMonth', new Date(now));
    assert.deepEqual([period.rangeStart, period.rangeEnd], [rangeStart, rangeEnd]);
  }
});

test('midnight refresh only changes Analysis Date and preserves the user-selected sales period', () => {
  const old = { rangeStart: '2020-01-01', rangeEnd: '2020-02-01', asOfDate: '2026-11-29' };
  assert.deepEqual(currentAnalysisDate(old, new Date('2026-11-29T17:00:00Z')), { ...old, asOfDate: '2026-11-30' });
  assert.equal(old.asOfDate, '2026-11-29');
  assert.equal(nextStoreMidnight(new Date('2026-11-29T16:59:59Z')), 1000);
  assert.equal(nextStoreMidnight(new Date('2026-11-29T17:00:00Z')), 86400000);
});

test('business formula explains all six variables without diagnostics or calculations', () => {
  const html = renderToStaticMarkup(createElement(ProductWeightExplanation));
  assert.ok(html.includes('W(i) = 1 + λ × [α × U(i) + β × M(i)]'));
  for (const label of ['How Product Weights Work', 'Product Weight', 'Priority Strength', 'Expiry or Stock Importance', 'Season Importance', 'Expiry Risk or Stock Priority', 'Season Priority', 'A higher product weight gives the product greater priority during sales analysis.']) assert.ok(html.includes(label), label);
  assert.doesNotMatch(html, /Technical Details|scoringVersion|rounding|policyVersion/);
});
