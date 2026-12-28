import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { setImmediate as flush } from 'node:timers/promises';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { authService } from '../src/services/authService';
import { f05Api } from '../src/features/f05/f05.api';
import { f06Api } from '../src/features/f06/f06.api';
import { f07f08Api } from '../src/features/f07f08/f07f08.api';
import { RecommendationBrowser } from '../src/features/f06/f06.browse';
import type { RecListParams, RecView } from '../src/features/f06/f06.types';
import { F06DashboardContent } from '../src/features/f06/components/F06DashboardView';
import { F06RecommendationCards } from '../src/features/f06/components/F06RecommendationCards';
import { F06RecommendationDetailContent } from '../src/features/f06/components/F06RecommendationDetails';
import { analysis, recommendation, runSummary } from './f06.fixtures';
import { user, requestFixture, runFixture } from './f05.fixtures';

const text = (html: string) => html.replace(/<!-- -->/g, '');
const names = { 31: 'Milk', 32: 'Cookies' };
const card = (item: RecView) => text(renderToStaticMarkup(createElement(F06RecommendationCards, { data: { items: [item], page: 0, pageSize: 20, totalElements: 1, ordering: 'RANKED_WITHIN_SOURCE_RUN' }, names, onOpen: () => {} })));
const details = (item: RecView) => text(renderToStaticMarkup(createElement(F06RecommendationDetailContent, { item, names })));

function setup(t: TestContext) {
  t.mock.method(authService, 'getCurrentUser', () => ({ ...user, role: 'Merchandiser', storeId: 1 }));
  t.mock.method(authService, 'getToken', () => 'fixture-access'); t.mock.method(authService, 'getSessionId', () => 'fixture-session');
  t.mock.method(authService, 'subscribe', () => () => {});
  t.mock.method(authService, 'request', async (input: RequestInfo | URL) => Response.json({ id: Number(String(input).split('/').at(-1)), name: 'Product' }));
  t.mock.method(f07f08Api, 'recommendationProbe', async () => { throw new Error('outside this fixture'); });
  t.mock.method(f05Api, 'getRun', async () => runFixture('COMPLETED')); t.mock.method(f05Api, 'getRequest', async () => requestFixture('FAILED'));
  t.mock.method(f06Api, 'summary', async () => runSummary());
  const list = t.mock.method(f06Api, 'list', async (params: RecListParams = {}) => ({ items: [recommendation({ type: params.type ?? 'BUNDLE', reviewStatus: params.reviewStatus ?? 'PENDING_REVIEW', analysis: analysis() })],
    page: 0, pageSize: params.pageSize ?? 20, totalElements: params.visibility === 'HIDDEN' ? 3 : 5, ordering: 'RANKED_WITHIN_SOURCE_RUN' as const, hiddenCount: 3 }));
  const workflow = new RecommendationBrowser(); t.after(workflow.stop);
  return { workflow, list };
}

test('a card shows the label in words and the first plain sentence', () => {
  const html = card(recommendation({ analysis: analysis() }));
  assert.match(html, /Bought together, with priority/);
  assert.match(html, /These 2 products were bought together in 2 of 6 baskets/);
  assert.doesNotMatch(html, /HYBRID/);
  for (const [label, words] of [['BEHAVIOR', 'Bought together'], ['BUSINESS', 'Priority only'], ['VALUE_ONLY', 'High value only, check carefully']] as const)
    assert.ok(card(recommendation({ analysis: { ...analysis(), label } })).includes(words));
});
test('details show support, lowest pair lift and bond, and confidence only for a cross-sell', () => {
  const html = details(recommendation({ analysis: analysis() }));
  for (const value of ['Lowest pair lift', '1.5 times', 'Milk and Cookies', 'Bond', '40%', 'No product has a priority weight above 1.']) assert.ok(html.includes(value), value);
  assert.doesNotMatch(html, /Add-on purchase rate/);
  const cross = details(recommendation({ type: 'CROSS_SELL', anchorProductId: 31, evidence: { totalTransactions: 6, supportCount: 2, supportRatio: 0.333333, anchorSupportCount: 3, confidence: 0.666667, status: 'AVAILABLE' },
    analysis: { ...analysis(), metrics: { ...analysis().metrics, anchorSupportCount: 3, restSupportCount: 3, confidence: 0.666667, lift: 1.333333 } } }));
  assert.ok(cross.includes('Add-on purchase rate')); assert.ok(cross.includes('1.33 times')); assert.doesNotMatch(cross, /Lowest pair lift/);
});
test('a one-product banner has no pair and says so', () => {
  const html = details(recommendation({ type: 'BANNER', productIds: [31], analysis: { ...analysis(), label: 'VALUE_ONLY', metrics: { ...analysis().metrics, lowestPairLift: null, bond: 1 } } }));
  assert.match(html, /Lowest pair lift<\/dt><dd[^>]*>Not applicable/);
});
test('without an analysis both screens read Not available and still open', () => {
  for (const missing of [undefined, null]) {
    const item = recommendation({ analysis: missing });
    assert.match(details(item), /Label and lift: Not available/); assert.match(card(item), /Label: Not available/);
  }
});
test('older rules, the unmet rule and a decision on another copy are explained', () => {
  const item = recommendation({ analysis: analysis(), ruleCheck: { createdUnderOlderRules: true, unmetReason: 'SUPPORT_POLICY_NOT_MET', decidedBy: { recommendationId: 7, reviewStatus: 'REJECTED', reviewedAt: '2026-12-27T02:00:00Z' }, hiddenByDefault: true } });
  assert.match(card(item), /Created under older rules/);
  const html = details(item);
  assert.match(html, /Does not meet the present rules: These products were not bought together often enough/);
  assert.match(html, /The same group was already rejected/);
  assert.doesNotMatch(card(recommendation({ analysis: analysis() })), /Created under older rules/);
});
test('the review list hides what the present rules refuse, shows the count and can open it', async t => {
  const f = setup(t); f.workflow.start(); void f.workflow.selectSource(42); await flush(); await flush();
  const typed = () => f.list.mock.calls.map(call => call.arguments[0]!).filter(params => params.type && params.pageSize === 20);
  assert.equal(typed().at(-1)!.visibility, 'DEFAULT');
  assert.equal(f.workflow.getSnapshot().hiddenTotal, 3);
  const html = text(renderToStaticMarkup(createElement(F06DashboardContent, { state: f.workflow.getSnapshot(), workflow: f.workflow })));
  assert.match(html, /3 pending recommendations are hidden/); assert.match(html, /Show Hidden<\/button>/);
  await f.workflow.setVisibility('HIDDEN');
  assert.equal(typed().at(-1)!.visibility, 'HIDDEN'); assert.equal(f.workflow.getSnapshot().list!.totalElements, 3);
  await f.workflow.setVisibility('DEFAULT'); assert.equal(typed().at(-1)!.visibility, 'DEFAULT');
});
