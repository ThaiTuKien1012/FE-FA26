import type { ExactRecommendationNumber } from './f06.numbers';
/** Wire numbers remain JSON numbers. Decimal fields preserve their exact digits
 * when number cannot round-trip them; IDs/counts still require safe integers.
 * Dates are ISO dates; timestamps are ISO-8601 instants supplied by the server.
 */
export type Int32 = number;
export type Int64 = number;
export type Decimal = number | ExactRecommendationNumber;
export type RecType = 'BUNDLE' | 'CROSS_SELL' | 'FBT' | 'BANNER';
export type ReviewStatus = 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED';
export type EligibilityStatus = 'ELIGIBLE' | 'NEEDS_RECHECK' | 'INELIGIBLE';

export interface RecGenerateRequest { miningRunId: Int64; types: RecType[]; }
export interface RecReviewRequest { expectedVersion: Int64; }
export interface RecPolicyRequest {
  expectedVersion: Int64;
  maxBundleSize: Int32;
  minSupportCount: Int32;
  minSupportRatio: Decimal;
  minConfidence: Decimal;
  minimumSellableQuantity: Int32;
  /** Absent or null in policies stored before F06_RULES_V2. */
  bannerTopN?: Int32 | null;
}
export interface RecPolicy extends Omit<RecPolicyRequest, 'expectedVersion'> {
  version: Int64;
  ruleVersion: string;
}
export interface RecTransactionEvidence {
  totalTransactions: Int32;
  supportCount: Int32 | null;
  supportRatio: Decimal | null;
  anchorSupportCount: Int32 | null;
  confidence: Decimal | null;
  status: string;
}
export interface RecProductEligibility {
  productId: Int32;
  productStatus: string;
  sellableQuantity: Int64;
  status: EligibilityStatus;
  expiryPriorityScore: Decimal | null;
  expiryStatus: string;
  expiryPushDays: Int32;
  warnings: string[];
}
export interface RecEligibility {
  /** Absent/null only for immutable, pre-W2 evidence. */
  scoringVersion?: null;
  status: EligibilityStatus;
  products: RecProductEligibility[];
  checkedAt: string;
  asOfDate: string;
  timeZone: string;
  warnings: string[];
  fingerprint: string;
}
/** The priority fields are absent in evidence saved before W2_EXPIRY_STOCK_SEASON_V1 and for an unavailable product. */
export type ProductEligibilityV2 = Omit<RecProductEligibility, 'expiryPushDays'> & {
  prioritySource?: 'EXPIRY' | 'STOCK' | null;
  priorityValue?: Decimal | null;
};
export interface EligibilityV2 extends Omit<RecEligibility, 'products' | 'scoringVersion'> {
  scoringVersion: 'W2_EXPIRY_SEASON_V1' | 'W2_EXPIRY_STOCK_SEASON_V1';
  products: ProductEligibilityV2[];
}
export type EligibilityEvidence = RecEligibility | EligibilityV2;
export interface EndedSeason { seasonId: Int32; name: string; endDate: string; }
export interface RecSource {
  runId: Int64;
  patternId: Int64;
  requestId: Int64;
  snapshotId: Int32;
  algorithm: string;
  libraryVersion: string;
  conversionVersion: string;
  inputHash: string;
  sourceHash: string;
  matrixHash: string;
  minUtilMode: string;
  minUtilValue: Decimal;
  minUtilSpmf: Int32;
  effectiveMinUtility: Decimal;
  patternUtility: Decimal;
  analysisDate: string;
}
export interface RecSkipped {
  patternId: Int64;
  type: RecType;
  anchorProductId: Int32 | null;
  reason: string;
}
export interface RecGenerationResult {
  miningRunId: Int64;
  snapshotId: Int32;
  policyVersion: Int64;
  ruleVersion: string;
  createdCount: Int32;
  reusedCount: Int32;
  recommendationIds: Int64[];
  skipped: RecSkipped[];
}
export type RecLabel = 'BEHAVIOR' | 'BUSINESS' | 'HYBRID' | 'VALUE_ONLY';
/** Exact counts of the recommendation's own frozen baskets. */
export interface RecMetrics {
  totalTransactions: Int32;
  supportCount: Int32;
  supportRatio: Decimal;
  anchorSupportCount: Int32 | null;
  restSupportCount: Int32 | null;
  anySupportCount: Int32;
  confidence: Decimal | null;
  lift: Decimal | null;
  bond: Decimal;
  lowestPairLift: { productA: Int32; productB: Int32; togetherCount: Int32; lift: Decimal } | null;
  coPurchaseEvidence: boolean;
  priority: boolean;
  priorityProductIds: Int32[];
  utilityRank: Int32;
  runGroupCount: Int32;
}
/** One product as the snapshot froze it. Null means that the snapshot does not tell: Not available. */
export interface RecProductPriority {
  productId: Int32;
  name: string | null;
  weight: Decimal | null;
  prioritySource: 'EXPIRY' | 'STOCK' | null;
  priorityValue: Decimal | null;
  seasonWeight: Decimal | null;
  seasonName: string | null;
  reasons: ('EXPIRY' | 'STOCK' | 'SEASON')[] | null;
}
/** The server words the summary and the warning at every read; an earlier server does not send the last two fields. */
export interface RecAnalysis { label: RecLabel; metrics: RecMetrics; summary: string[]; warning?: string | null; products?: RecProductPriority[]; }
export interface RecRuleCheck {
  createdUnderOlderRules: boolean;
  unmetReason: string | null;
  /** Another copy of the same group whose later review counts. */
  decidedBy: { recommendationId: Int64; reviewStatus: ReviewStatus; reviewedAt: string } | null;
  hiddenByDefault: boolean;
}
export type RecVisibility = 'DEFAULT' | 'ALL' | 'HIDDEN';
export type RecGenerationState = 'NOT_GENERATED' | 'UP_TO_DATE' | 'RULES_CHANGED';
/** Groups with this reason, then checks: a cross-sell checks one group once per main product. */
export interface RecSkipReason { reason: string; groups: Int32; checks: Int32; }
export interface RecTypeSummary {
  type: RecType;
  /** The five fields of the last generation are null when it was never recorded. */
  created: Int32 | null;
  reused: Int32 | null;
  skippedGroups: Int32 | null;
  skippedChecks: Int32 | null;
  skipReasons: RecSkipReason[] | null;
  approved: Int32;
  rejected: Int32;
  pending: Int32;
  hiddenPending: Int32;
  /** Approved out of all reviewed groups; null before the first review. */
  approvalRate: Decimal | null;
}
export interface RecRunSummary {
  miningRunId: Int64;
  snapshotId: Int32;
  minedGroups: Int32;
  /** Groups with at least one recommendation other than BANNER, each counted once. */
  usedGroups: Int32;
  generationState: RecGenerationState;
  lastGeneration: { generatedAt: string; policyVersion: Int64; ruleVersion: string } | null;
  types: RecTypeSummary[];
}
export interface RecReview {
  oldStatus: ReviewStatus;
  newStatus: ReviewStatus;
  reviewedBy: Int32;
  reviewedAt: string;
  reason: string | null;
  resultingVersion: Int64;
  eligibilityCheck: EligibilityEvidence;
}
export interface RecView {
  recommendationId: Int64;
  storeId: Int32;
  snapshotId: Int32;
  type: RecType;
  productIds: Int32[];
  anchorProductId: Int32 | null;
  utility: Decimal;
  reviewStatus: ReviewStatus;
  version: Int64;
  ruleVersion: string;
  policy: RecPolicy;
  evidence: RecTransactionEvidence;
  generationEligibility: EligibilityEvidence;
  currentEligibility: EligibilityV2;
  seasonEnded: boolean;
  endedSeasons: EndedSeason[];
  inventoryChanged: boolean;
  readyForConsumption: boolean;
  sources: RecSource[];
  explanation: string[];
  reviewHistory: RecReview[];
  reviewedBy: Int32 | null;
  reviewedAt: string | null;
  reviewReason: string | null;
  createdAt: string;
  /** Null or absent: "Not available". Never derived in the browser. */
  analysis?: RecAnalysis | null;
  ruleCheck?: RecRuleCheck;
  /** Server rank before pagination; null for history, detail and decisions. */
  rank: Int32 | null;
}
export interface RecPage {
  items: RecView[];
  page: Int32;
  pageSize: Int32;
  totalElements: Int64;
  ordering: 'CREATED_DESC' | 'RANKED_WITHIN_SOURCE_RUN';
  /** Pending recommendations left out of the default list, for the same type and status. */
  hiddenCount?: Int32 | null;
}
export interface RecExpiryBatch {
  productId: Int32;
  batchId: Int32;
  pushDay: string;
  expiryDate: string | null;
  daysToPush: Int64;
  remainingQuantity: Int64;
  pushRequired: boolean;
  checkedAt: string;
  warnings: string[];
}
export interface RecExpiryPage {
  items: RecExpiryBatch[];
  page: Int32;
  pageSize: Int32;
  totalElements: Int64;
  asOfDate: string;
  timeZone: string;
  checkedAt: string;
  warnings: string[];
}
export interface RecListParams {
  miningRunId?: Int64;
  snapshotId?: Int32;
  type?: RecType;
  reviewStatus?: ReviewStatus;
  /** Needs miningRunId. The server default is ALL. */
  visibility?: RecVisibility;
  /** Zero-based, defaults to 0. */
  page?: Int32;
  /** 1..100, defaults to 20. */
  pageSize?: Int32;
}
export interface RecExpiryParams { productId?: Int32; page?: Int32; pageSize?: Int32; }
