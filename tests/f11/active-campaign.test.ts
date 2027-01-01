import { expect, it, vi } from 'vitest';
import type { ActiveLayout } from '../../src/features/f07f08/f07f08.api';
import type { CampaignAnalytics } from '../../src/features/f11/f11.types';
import { activeCampaign, campaignMetrics, loadActiveAnalytics } from '../../src/features/f11/useActiveCampaignAnalytics';
import { f11Api } from '../../src/features/f11/f11.api';

it.each([undefined, 0, -1, 1.5, NaN, '42'])('rejects invalid campaign id %s', campaignId => {
  expect(activeCampaign({ campaign: { campaignId, status: 'ACTIVE' } } as ActiveLayout)).toBeNull();
});

it('requires ACTIVE and accepts a valid id', () => {
  for (const status of ['ENDED', 'ACTIVE']) {
    const layout = { campaign: { status, campaignId: 1 } } as ActiveLayout;
    expect(activeCampaign(layout)).toBe(status === 'ACTIVE' ? layout.campaign : null);
  }
});

it('preserves independent financial and interaction coverage', () => {
  const data = { revenueCoverage: 'COMPLETE', storeRevenue: 90000000000, completedPaidOrders: 0,
    interactionCoverage: 'PARTIAL', totalClicks: 4 } as CampaignAnalytics;
  expect(campaignMetrics(data)).toEqual({ revenue: data.storeRevenue, orders: 0, clicks: 4, addToCartClicks: null, interactionCoverage: 'PARTIAL' });
  expect(campaignMetrics({ ...data, revenueCoverage: 'PARTIAL', interactionCoverage: 'COMPLETE' })).toMatchObject({ revenue: null, orders: null, clicks: 4 });
  expect(campaignMetrics({ ...data, storeRevenue: 0, interactionCoverage: 'UNAVAILABLE' })).toMatchObject({ revenue: 0, clicks: null });
});

it.each([null, -1, 0.5, Number.MAX_SAFE_INTEGER + 1])('keeps invalid counts (%s) unavailable independently', count => {
  const data = { revenueCoverage: 'COMPLETE', interactionCoverage: 'COMPLETE',
    storeRevenue: 0, completedPaidOrders: 0, totalClicks: 0, totalAddToCartClicks: 0 } as CampaignAnalytics;
  expect(campaignMetrics({ ...data, completedPaidOrders: count })).toMatchObject({ orders: null, clicks: 0, revenue: 0 });
  expect(campaignMetrics({ ...data, totalClicks: count })).toMatchObject({ orders: 0, clicks: null, addToCartClicks: 0 });
});

it('rejects a different campaign or an ended campaign', async () => {
  const mock = vi.spyOn(f11Api, 'campaignAnalytics');
  try {
    for (const response of [{ campaignId: 9, status: 'ACTIVE' }, { campaignId: 1, status: 'ENDED' }]) {
      mock.mockResolvedValue(response as CampaignAnalytics);
      await expect(loadActiveAnalytics(1, new AbortController().signal)).rejects.toThrow();
    }
  } finally { mock.mockRestore(); }
});

it.each(['COMPLETE', 'PARTIAL'] as const)('validates add-to-cart clicks independently for %s interactions', interactionCoverage => {
  const data = { interactionCoverage, revenueCoverage: 'UNAVAILABLE', totalClicks: 8 } as CampaignAnalytics;
  for (const count of [0, 3]) {
    expect(campaignMetrics({ ...data, totalAddToCartClicks: count }).addToCartClicks).toBe(count);
  }
  for (const count of [null, NaN, -1, 1.5, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    expect(campaignMetrics({ ...data, totalAddToCartClicks: count }).addToCartClicks).toBeNull();
  }
  expect(campaignMetrics({ ...data, interactionCoverage: 'UNAVAILABLE', totalAddToCartClicks: 3 }).addToCartClicks).toBeNull();
});
