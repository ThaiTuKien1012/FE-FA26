import test from 'node:test';
import assert from 'node:assert/strict';
import { promotionPayload, promotionTargets } from '../src/features/f07f08/f08.promotions';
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
