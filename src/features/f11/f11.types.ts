export interface SnapshotUtility {
  snapshotId: number;
  rangeStart: string;
  rangeEnd: string;
  analysisDate: string;
  createdAt: string;
  totalWeightedUtility: number;
}
export interface Period { from: string; to: string }
export interface AdditionFilter { from?: string; to?: string; campaignId?: number }
export interface BundleAdditions extends Period {
  timeZone: string;
  campaignId: number | null;
  totalAddActions: number;
  addActionsByOrigin: Record<'MINED' | 'MANUAL', number>;
  totalAddedProductUnits: number;
  days: Array<{ date: string; addActionsByOrigin: Record<'MINED' | 'MANUAL', number>; addedProductUnits: number }>;
}

export type AnalyticsCoverage = 'COMPLETE' | 'PARTIAL' | 'UNAVAILABLE';

export interface CampaignAnalytics {
  campaignId: number;
  name: string;
  status: string;
  selectedLayoutId: number | null;
  timeZone: string;
  intervals: Array<{ startAt: string; endAt: string | null; layoutId: number | null }>;
  historyCoverage: AnalyticsCoverage;
  revenueCoverage: AnalyticsCoverage;
  interactionCoverage: AnalyticsCoverage;
  storeRevenue: number | null;
  completedPaidOrders: number | null;
  totalClicks: number | null;
  totalAddToCartClicks: number | null;
  dailyRevenue: Array<{ date: string; revenue: number }>;
  suggestionBreakdown?: Array<{ section: "FOR_YOU" | "BUY_AGAIN"; clicks: number; addToCartClicks: number }>;
  interactionBreakdown: Array<{
    blockType: 'BANNER' | 'BUNDLE' | 'CROSS_SELL' | 'FBT';
    clicks: number;
    addToCartClicks: number;
  }>;
}
