import test from 'node:test';
import assert from 'node:assert/strict';
import { promotionPayload, promotionTargets, promotionTimeInput, previewPromotionPrice } from '../src/features/f07f08/f08.promotions';
import type { Placement } from '../src/features/f07f08/f07f08.api';

function placement(productId: number, zone: string, blockNo: number, valid = true): Placement {
  return { productId, zone, blockNo, valid, recommendationId: null, sourceRecommendationId: null,
    recommendationType: null, sku: 'SKU-' + productId, productName: 'Product ' + productId,
    position: productId, snapshotWeightedUtility: 0, validationErrors: [] };
}

test('Layout A offers target only sellable saved PROMOTION placements; Layout B also accepts eligible bundles', () => {
  const placements = [placement(1, 'PROMOTION', 1), placement(2, 'PROMOTION', 1, false),
    placement(3, 'EXPIRY', 1), placement(1, 'BUNDLE', 2), placement(3, 'BUNDLE', 2),
    placement(4, 'BUNDLE', 3)];
  assert.deepEqual(promotionTargets({ role: 'A', placements }).map(target => target.key), ['product:1:1']);
  assert.deepEqual(promotionTargets({ role: 'B', placements }).map(target => target.key), ['product:1:1', 'bundle:2']);
});

test('promotion payload uses exact layout and UTC offer instants', () => {
  const target = promotionTargets({ role: 'A', placements: [placement(4, 'PROMOTION', 3)] })[0];
  assert.deepEqual(promotionPayload(7, target, {
    discountType: 'FIXED_AMOUNT', discountValue: '1200', startsAt: '2026-12-04T01:00', endsAt: '2026-12-05T01:00',
    allowBelowCost: true, belowCostReason: '  short-dated clearance  ',
  }), {
    layoutId: 7, type: 'PRODUCT', productId: 4, blockNo: 3, discountType: 'FIXED_AMOUNT',
    discountValue: 1200, startsAt: '2026-12-04T01:00:00.000Z', endsAt: '2026-12-05T01:00:00.000Z',
    allowBelowCost: true, belowCostReason: 'short-dated clearance',
  });
});

test('client rejects invalid target types, windows, percentages and unreasoned below-cost requests', () => {
  const target = promotionTargets({ role: 'B', placements: [placement(1, 'BUNDLE', 5), placement(3, 'BUNDLE', 5)] })[0];
  const valid = {
    discountType: 'PERCENT' as const, discountValue: '12.50',
    startsAt: '2026-12-04T01:00', endsAt: '2026-12-05T01:00',
    allowBelowCost: false, belowCostReason: '',
  };
  assert.equal(promotionPayload(7, target, valid).productId, null);
  assert.throws(() => promotionPayload(7, target, { ...valid, discountType: 'FIXED_AMOUNT' }), /not available/);
  assert.throws(() => promotionPayload(7, target, { ...valid, discountValue: '100.01' }), /100/);
  assert.throws(() => promotionPayload(7, target, { ...valid, startsAt: valid.endsAt }), /after/);
  assert.throws(() => promotionPayload(7, target, { ...valid, startsAt: '2026-02-31T01:00' }), /valid UTC/);
  assert.throws(() => promotionPayload(7, target, { ...valid, allowBelowCost: true, belowCostReason: '  ' }), /reason/);
});

test('preview uses the bundle components once, rounds as the Backend does, and flags below-cost estimates', () => {
  const target = promotionTargets({ role: 'B', placements: [placement(1, 'BUNDLE', 5), placement(3, 'BUNDLE', 5)] })[0];
  assert.deepEqual(target.componentIds, [1, 3]);
  const prices = [
    { sellingPrice: 20.12, costPrice: 18.00 },
    { sellingPrice: 0.01, costPrice: 0.01 },
  ];
  assert.deepEqual(previewPromotionPrice(target, prices, { discountType: 'PERCENT', discountValue: '50' }), {
    standardPrice: 20.13, estimatedPrice: 10.07, belowCost: true,
  });
  assert.deepEqual(previewPromotionPrice(target, prices, { discountType: 'FIXED_PRICE', discountValue: '18.01' }), {
    standardPrice: 20.13, estimatedPrice: 18.01, belowCost: false,
  });
  assert.throws(() => previewPromotionPrice(target, prices, { discountType: 'FIXED_PRICE', discountValue: '21' }), /exceed/);
});

test('a missing component price does not produce a misleading partial bundle estimate', () => {
  const target = promotionTargets({ role: 'B', placements: [placement(1, 'BUNDLE', 5), placement(3, 'BUNDLE', 5)] })[0];
  assert.equal(previewPromotionPrice(target, [{ sellingPrice: 20, costPrice: 10 }], {
    discountType: 'PERCENT', discountValue: '10',
  }), null);
});

test('editing price or discount preserves untouched UTC offer boundaries including original precision', () => {
  const target = promotionTargets({ role: 'A', placements: [placement(1, 'PROMOTION', 1)] })[0];
  const saved = { startsAt: '2026-12-04T01:00:26.123456Z', endsAt: '2026-12-05T01:00:00Z' };
  const draft = {
    discountType: 'PERCENT' as const, discountValue: '25',
    startsAt: promotionTimeInput(saved.startsAt), endsAt: promotionTimeInput(saved.endsAt),
    allowBelowCost: false, belowCostReason: '',
  };
  const body = promotionPayload(7, target, draft, saved);
  assert.equal(body.startsAt, saved.startsAt);
  assert.equal(body.endsAt, saved.endsAt);
  assert.equal(promotionPayload(7, target, { ...draft, startsAt: '2026-12-04T02:03:01' }, saved).startsAt, '2026-12-04T02:03:01.000Z');
});
