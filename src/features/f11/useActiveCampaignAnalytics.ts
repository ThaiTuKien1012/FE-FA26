import { useCallback } from 'react';
import type { ActiveLayout } from '../f07f08/f07f08.api';
import { useResource, type ActiveLayoutResource } from './dashboardResources';
import { f11Api } from './f11.api';
import { validCount } from './f11.model';
import type { CampaignAnalytics } from './f11.types';

export function activeCampaign(layout?: ActiveLayout) {
  const campaign = layout?.campaign;
  return campaign?.status === 'ACTIVE' && Number.isSafeInteger(campaign.campaignId) && campaign.campaignId > 0 ? campaign : null;
}

export function campaignMetrics(data: CampaignAnalytics) {
  const financial = data.revenueCoverage === 'COMPLETE';
  const clicksAvailable = data.interactionCoverage === 'COMPLETE' || data.interactionCoverage === 'PARTIAL';
  return {
    addToCartClicks: clicksAvailable ? validCount(data.totalAddToCartClicks) : null,
    revenue: financial && Number.isFinite(data.storeRevenue) ? data.storeRevenue : null,
    orders: financial ? validCount(data.completedPaidOrders) : null,
    clicks: clicksAvailable ? validCount(data.totalClicks) : null,
    interactionCoverage: data.interactionCoverage,
  };
}

export async function loadActiveAnalytics(id: number, signal: AbortSignal) {
  const data = await f11Api.campaignAnalytics(id, signal);
  if (data?.campaignId !== id || data.status !== 'ACTIVE') throw new Error('Active campaign changed. Refresh the dashboard.');
  return data;
}

export function useActiveCampaignAnalytics(layout: ActiveLayoutResource, visible: boolean) {
  const campaign = layout.settled ? activeCampaign(layout.data) : null;
  const campaignId = campaign?.campaignId;
  const analytics = useResource(useCallback((signal: AbortSignal) => {
    if (campaignId === undefined) throw new Error('No active campaign.');
    return loadActiveAnalytics(campaignId, signal);
  }, [campaignId]), visible && campaignId !== undefined);
  const data = analytics.settled ? analytics.data : undefined;
  const applied = layout.data?.layout;
  return {
    campaign, campaignId, appliedLayout: applied && campaign && applied.campaignId === campaign.campaignId ? applied : null,
    data, metrics: data && campaignMetrics(data), analytics, layout,
  };
}
