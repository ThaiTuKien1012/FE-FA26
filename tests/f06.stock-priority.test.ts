import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { F06AnalysisInformation } from '../src/features/f06/components/F06AnalysisInformation';
import { isRecView } from '../src/features/f06/f06.read-contracts';
import type { EligibilityV2, ProductEligibilityV2 } from '../src/features/f06/f06.types';
import { eligibility, recommendation } from './f06.fixtures';

const old = eligibility();
/** Product 31 uses the stock priority, product 32 the expiry risk. */
function mixed(stock: Partial<ProductEligibilityV2> = {}): EligibilityV2 {
  return { ...old, scoringVersion: 'W2_EXPIRY_STOCK_SEASON_V1', products: [
    { ...old.products[0], expiryPriorityScore: 0, prioritySource: 'STOCK', priorityValue: 0.8, ...stock },
    { ...old.products[1], expiryPriorityScore: 0.25, prioritySource: 'EXPIRY', priorityValue: 0.25 }] };
}
/** The text of one metric of one product. */
function metric(html: string, productId: number, name: string): string | null {
  const product = html.split('data-product-at-generation="').find(part => part.startsWith(productId + '"')) ?? '';
  const part = product.split('data-generation-metric="').find(item => item.startsWith(name + '"'));
  return part ? part.slice(part.indexOf('>') + 1).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim() : null;
}
const render = (generationEligibility: EligibilityV2, currentEligibility: EligibilityV2) =>
  renderToStaticMarkup(createElement(F06AnalysisInformation, { item: recommendation({ generationEligibility, currentEligibility }), names: { 31: 'Lamp', 32: 'Milk' } }));

test('a recommendation with the stock-priority version is accepted, old ones too', () => {
  assert.equal(isRecView(recommendation({ generationEligibility: mixed(), currentEligibility: mixed() })), true);
  assert.equal(isRecView(recommendation({ generationEligibility: old, currentEligibility: mixed() })), true);
  const unavailable = mixed();
  delete unavailable.products[0].prioritySource; delete unavailable.products[0].priorityValue;
  assert.equal(isRecView(recommendation({ currentEligibility: unavailable })), true, 'an unavailable product has no source');
  assert.equal(isRecView(recommendation({ currentEligibility: mixed({ prioritySource: 'OTHER' as never }) })), false);
  assert.equal(isRecView(recommendation({ currentEligibility: { ...mixed(), scoringVersion: 'W2_OTHER_V9' as never } })), false);
});

test('a mixed group names the priority that each product uses', () => {
  const html = render(mixed(), mixed({ priorityValue: 0.6 }));
  assert.match(metric(html, 31, 'Stock Priority') ?? '', /^Stock Priority 0\.8 → changed to 0\.6 /);
  assert.equal(metric(html, 31, 'Expiry Priority Score'), null);
  assert.match(metric(html, 32, 'Expiry Priority Score') ?? '', /^Expiry Priority Score 0\.25/);
  assert.equal(metric(html, 32, 'Stock Priority'), null);
});

test('an old recommendation keeps its expiry score and shows the current stock priority beside it', () => {
  const saved = { ...old, products: old.products.map(product => ({ ...product, expiryPriorityScore: 0 })) };
  const html = render(saved, mixed());
  assert.match(metric(html, 31, 'Expiry Priority Score') ?? '', /^Expiry Priority Score 0(?! →)/);
  assert.match(metric(html, 31, 'Stock Priority') ?? '', /^Stock Priority Not recorded → changed to 0\.8 /);
  const same = render(saved, saved);
  assert.equal(same.includes('Stock Priority'), false);
});
