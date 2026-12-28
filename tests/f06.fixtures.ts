import type { EligibilityV2, RecEligibility, RecExpiryPage, RecGenerationResult, RecPolicy, RecPolicyRequest, RecAnalysis, RecRunSummary, RecView } from '../src/features/f06/f06.types';

// Test-only wire fixtures. No runtime service imports these values.
export const policy: RecPolicy = {
  version: 1, maxBundleSize: 4, minSupportCount: 2, minSupportRatio: 0.05,
  minConfidence: 0.5, minimumSellableQuantity: 1, ruleVersion: 'F06_RULES_V1_1'
};
export const policyRequest: RecPolicyRequest = {
  expectedVersion: 1, maxBundleSize: 4, minSupportCount: 2, minSupportRatio: 0.05,
  minConfidence: 0.5, minimumSellableQuantity: 1
};
export function legacyEligibility(status: RecEligibility['status'] = 'ELIGIBLE'): RecEligibility {
  return {
    status, products: [31, 32].map(productId => ({ productId, productStatus: 'ACTIVE',
      sellableQuantity: 10, status, expiryPriorityScore: null, expiryStatus: 'MISSING_METADATA',
      expiryPushDays: 7, warnings: ['Missing expiry metadata'] })),
    checkedAt: '2026-11-06T17:00:01Z', asOfDate: '2026-11-07', timeZone: 'Asia/Ho_Chi_Minh',
    warnings: ['Missing expiry metadata'], fingerprint: 'fixture-fingerprint'
  };
}
export function eligibility(status: EligibilityV2['status'] = 'ELIGIBLE'): EligibilityV2 {
  const legacy = legacyEligibility(status);
  return { ...legacy, scoringVersion: 'W2_EXPIRY_SEASON_V1', products: legacy.products.map(({ expiryPushDays: _days, ...product }) => product) };
}
export function recommendation(overrides: Partial<RecView> = {}): RecView {
  return {
    recommendationId: 62, storeId: 1, snapshotId: 2, type: 'BUNDLE', productIds: [31, 32],
    anchorProductId: null, utility: 40.123456, reviewStatus: 'PENDING_REVIEW', version: 1,
    ruleVersion: policy.ruleVersion, policy: { ...policy },
    evidence: { totalTransactions: 6, supportCount: 2, supportRatio: 0.333333,
      anchorSupportCount: null, confidence: null, status: 'AVAILABLE' },
    generationEligibility: eligibility(), currentEligibility: eligibility(), inventoryChanged: false,
    seasonEnded: false, endedSeasons: [],
    readyForConsumption: false, sources: [{ runId: 42, patternId: 82, requestId: 17, snapshotId: 2,
      algorithm: 'HUI_MINER', libraryVersion: 'SPMF_2.67a', conversionVersion: 'F03_SCALE6_GCD_INT32_DENSE_V1',
      inputHash: 'input', sourceHash: 'source', matrixHash: 'matrix', minUtilMode: 'ABSOLUTE',
      minUtilValue: 1, minUtilSpmf: 1, effectiveMinUtility: 10, patternUtility: 40.123456, analysisDate: '2026-10-20' }],
    explanation: ['Frozen utility, independent live eligibility'], reviewHistory: [],
    reviewedBy: null, reviewedAt: null, reviewReason: null, createdAt: '2026-10-20T14:19:53Z', rank: null,
    ...overrides
  };
}
export const generation: RecGenerationResult = {
  miningRunId: 42, snapshotId: 2, policyVersion: 1, ruleVersion: policy.ruleVersion,
  createdCount: 1, reusedCount: 0, recommendationIds: [62],
  skipped: [{ patternId: 83, type: 'BUNDLE', anchorProductId: null, reason: 'PATTERN_REQUIRES_AT_LEAST_TWO_PRODUCTS' }]
};
export function expiryPage(): RecExpiryPage {
  return {
    items: [{ productId: 31, batchId: 31, pushDay: '2026-11-05', expiryDate: '2026-11-12', daysToPush: -2,
      remainingQuantity: 10, pushRequired: true,
      checkedAt: '2026-11-06T17:00:01Z', warnings: [] }],
    page: 0, pageSize: 20, totalElements: 1, asOfDate: '2026-11-07',
    timeZone: 'Asia/Ho_Chi_Minh', checkedAt: '2026-11-06T17:00:01Z', warnings: ['Product 32: missing required expiry metadata']
  };
}
export const runSummary = (): RecRunSummary => ({
  miningRunId: 42, snapshotId: 2, minedGroups: 9, usedGroups: 4, generationState: 'UP_TO_DATE',
  lastGeneration: { generatedAt: '2026-12-28T02:00:00Z', policyVersion: 1, ruleVersion: 'F06_RULES_V2' },
  types: [
    { type: 'BUNDLE', created: 4, reused: 0, skippedGroups: 5, skippedChecks: 5, skipReasons: [
      { reason: 'PATTERN_REQUIRES_AT_LEAST_TWO_PRODUCTS', groups: 3, checks: 3 }, { reason: 'SUPPORT_POLICY_NOT_MET', groups: 2, checks: 2 }],
      approved: 2, rejected: 1, pending: 1, hiddenPending: 0, approvalRate: 0.6667 },
    { type: 'CROSS_SELL', created: 3, reused: 1, skippedGroups: 2, skippedChecks: 5, skipReasons: [{ reason: 'LIFT_NOT_ABOVE_ONE', groups: 2, checks: 5 }],
      approved: 0, rejected: 0, pending: 4, hiddenPending: 1, approvalRate: null },
    { type: 'FBT', created: 0, reused: 0, skippedGroups: 9, skippedChecks: 9, skipReasons: [{ reason: 'SUPPORT_POLICY_NOT_MET', groups: 9, checks: 9 }],
      approved: 0, rejected: 0, pending: 0, hiddenPending: 0, approvalRate: null },
    { type: 'BANNER', created: 9, reused: 0, skippedGroups: 0, skippedChecks: 0, skipReasons: [],
      approved: 0, rejected: 2, pending: 7, hiddenPending: 0, approvalRate: 0 }
  ]
});
export const analysis = (): RecAnalysis => ({
  label: 'HYBRID',
  metrics: { totalTransactions: 6, supportCount: 2, supportRatio: 0.333333, anchorSupportCount: null, restSupportCount: null, anySupportCount: 5,
    confidence: null, lift: null, bond: 0.4, lowestPairLift: { productA: 31, productB: 32, togetherCount: 2, lift: 1.5 },
    coPurchaseEvidence: true, priority: true, priorityProductIds: [31], utilityRank: 1, runGroupCount: 9 },
  summary: ['These 2 products were bought together in 2 of 6 baskets (33.3%).', '1 of 2 products is a priority product: Milk (season Tet 2027).'],
  warning: 'Only 2 baskets. Check before you approve.',
  products: [
    { productId: 31, name: 'Milk', weight: 1.14, prioritySource: 'EXPIRY', priorityValue: 0, seasonWeight: 0.7, seasonName: 'Tet 2027', reasons: ['SEASON'] },
    { productId: 32, name: 'Cookies', weight: 1, prioritySource: 'STOCK', priorityValue: 0, seasonWeight: 0, seasonName: null, reasons: [] }
  ]
});
