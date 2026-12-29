import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { authService } from '../../src/services/authService';
import { f11Api } from '../../src/features/f11/f11.api';
import { CampaignAnalyticsDetails } from '../../src/features/f11/CampaignAnalyticsDetails';
import type { CampaignAnalytics } from '../../src/features/f11/f11.types';

const analytics: CampaignAnalytics = {
  campaignId: 42,
  name: 'Holiday promotion',
  status: 'ACTIVE',
  selectedLayoutId: 17,
  timeZone: 'Asia/Ho_Chi_Minh',
  intervals: [
    { startAt: '2026-12-01T17:00:00Z', endAt: '2026-12-02T17:00:00Z', layoutId: 13 },
    { startAt: '2026-12-03T17:00:00Z', endAt: null, layoutId: 17 },
  ],
  historyCoverage: 'COMPLETE',
  revenueCoverage: 'COMPLETE',
  interactionCoverage: 'PARTIAL',
  storeRevenue: 345000,
  completedPaidOrders: 1,
  totalClicks: 5,
  totalAddToCartClicks: 0,
  dailyRevenue: [{ date: '2026-12-02', revenue: 345000 }, { date: '2026-12-04', revenue: 0 }],
  interactionBreakdown: [
    { blockType: 'BANNER', clicks: 1, addToCartClicks: 0 },
    { blockType: 'BUNDLE', clicks: 3, addToCartClicks: 0 },
    { blockType: 'CROSS_SELL', clicks: 0, addToCartClicks: 0 },
    { blockType: 'FBT', clicks: 1, addToCartClicks: 0 },
  ],
};

afterEach(() => vi.restoreAllMocks());

describe('campaign analytics API', () => {
  it('uses the selected campaign and shared session transport without a Store override', async () => {
    vi.spyOn(authService, 'getCurrentUser').mockReturnValue({ id: 1, storeId: 2, role: 'Store Admin' } as never);
    const request = vi.spyOn(authService, 'request').mockResolvedValue(new Response(JSON.stringify(analytics)));
    const { signal } = new AbortController();
    await expect(f11Api.campaignAnalytics(42, signal)).resolves.toEqual(analytics);
    expect(request).toHaveBeenCalledWith('/api/dashboard/campaigns/42/analytics', { signal });
    await expect(f11Api.campaignAnalytics(0)).rejects.toMatchObject({ status: 400 });
    expect(request).toHaveBeenCalledTimes(1);
  });
});

describe('campaign analytics display', () => {
  it('uses Store time, shows reactivation, and labels partial interaction coverage', () => {
    const html = renderToStaticMarkup(createElement(CampaignAnalyticsDetails, { data: analytics }));
    for (const value of [
      '2026-12-02 00:00:00', '2026-12-04 00:00:00', 'Ongoing', 'Layout #13', 'Layout #17',
      'Store Revenue', '345.000', 'Completed Paid Orders', 'Add-to-Cart Clicks', 'attempts',
      'Partial', 'BANNER', 'BUNDLE', 'CROSS_SELL', 'FBT', 'Asia/Ho_Chi_Minh',
    ]) expect(html).toContain(value);
    expect(html).toContain('>0</dd>');
    expect(html).toContain('role="img"');
    expect(html).toContain('<table');
  });

  it('shows unavailable historical metrics without substituting zero or plotting empty charts', () => {
    const data: CampaignAnalytics = {
      ...analytics, intervals: [], historyCoverage: 'UNAVAILABLE', revenueCoverage: 'UNAVAILABLE',
      interactionCoverage: 'UNAVAILABLE', storeRevenue: null, completedPaidOrders: null,
      totalClicks: null, totalAddToCartClicks: null, dailyRevenue: [], interactionBreakdown: [],
    };
    const html = renderToStaticMarkup(createElement(CampaignAnalyticsDetails, { data }));
    expect(html.match(/Unavailable<\/dd>/g)).toHaveLength(4);
    expect(html).toContain('Activation history is unavailable');
    expect(html).toContain('Daily Store revenue is unavailable');
    expect(html).toContain('Recommendation interactions are unavailable');
    expect(html).not.toContain('role="img"');
    expect(html).not.toContain('>0</dd>');
  });

  it('shows verified zeros when metrics are complete and there is no activity', () => {
    const data: CampaignAnalytics = {
      ...analytics, revenueCoverage: 'COMPLETE', interactionCoverage: 'COMPLETE', storeRevenue: 0,
      completedPaidOrders: 0, totalClicks: 0, totalAddToCartClicks: 0, dailyRevenue: [],
      interactionBreakdown: analytics.interactionBreakdown.map(row => ({ ...row, clicks: 0 })),
    };
    const html = renderToStaticMarkup(createElement(CampaignAnalyticsDetails, { data }));
    expect(html.match(/>0<\/dd>/g)).toHaveLength(3);
    expect(html).toMatch(/>0\s*₫<\/dd>/);
    expect(html).not.toContain('Unavailable');
  });
});

it('reports the two suggestion sections outside recommendation totals only when enabled', () => {
  const suggestionBreakdown = [
    { section: 'FOR_YOU' as const, clicks: 19, addToCartClicks: 6 },
    { section: 'BUY_AGAIN' as const, clicks: 2, addToCartClicks: 1 },
  ];
  const html = renderToStaticMarkup(createElement(CampaignAnalyticsDetails, { data: { ...analytics, suggestionBreakdown } }));
  expect(html).toContain('For you');
  expect(html).toContain('Buy again');
  expect(html).toContain('>19<');
  expect(renderToStaticMarkup(createElement(CampaignAnalyticsDetails, { data: analytics }))).not.toContain('Buy again');
});
