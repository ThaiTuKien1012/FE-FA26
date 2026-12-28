import type { RecExpiryPage, RecGenerationResult, RecPage, RecPolicy, RecRunSummary, RecView } from './f06.types';
import { INT32_MAX, REC_TYPES, REVIEW_STATUSES } from './f06.validation';
import { ExactRecommendationNumber } from './f06.numbers';

// Shape/number checks only. Business evidence, eligibility and ranking belong to
// the backend; never derive or repair any returned field here.
type Check = (value: unknown) => boolean;
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const shape = (fields: Record<string, Check>): Check => value => object(value) && Object.entries(fields).every(([key, check]) => check(value[key]));
const array = (check: Check): Check => value => Array.isArray(value) && value.every(check);
const nullable = (check: Check): Check => value => value === null || check(value);
// Additive fields: an earlier server does not send them.
const optional = (check: Check): Check => value => value === undefined || check(value);
const text: Check = value => typeof value === 'string';
const bool: Check = value => typeof value === 'boolean';
const integer = (min: number, max = Number.MAX_SAFE_INTEGER): Check => value => typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
const id = integer(1);
const int32Id = integer(1, INT32_MAX);
const count = integer(0);
const int32Count = integer(0, INT32_MAX);
const decimal: Check = value => typeof value === 'number' && Number.isFinite(value) || value instanceof ExactRecommendationNumber;
const oneOf = (values: readonly string[]): Check => value => typeof value === 'string' && values.includes(value);
const strings = array(text);
const recType = oneOf(REC_TYPES);
const reviewStatus = oneOf(REVIEW_STATUSES);
const eligibilityStatus = oneOf(['ELIGIBLE', 'NEEDS_RECHECK', 'INELIGIBLE']);
const policy = shape({
  version: id, maxBundleSize: integer(2, 256), minSupportCount: int32Id,
  minSupportRatio: decimal, minConfidence: decimal, minimumSellableQuantity: int32Id, ruleVersion: text,
  bannerTopN: optional(nullable(int32Id))
});
const productEligibility = {
  productId: int32Id, productStatus: text, sellableQuantity: count,
  status: eligibilityStatus, expiryPriorityScore: nullable(decimal), expiryStatus: text, warnings: strings,
  prioritySource: optional(nullable(oneOf(['EXPIRY', 'STOCK']))), priorityValue: optional(nullable(decimal))
};
const eligibilityFields = {
  status: eligibilityStatus, checkedAt: text, asOfDate: text, timeZone: text, warnings: strings, fingerprint: text,
};
const legacyEligibility = shape({ ...eligibilityFields, products: array(shape({ ...productEligibility, expiryPushDays: int32Count })) });
const eligibilityV2 = shape({ ...eligibilityFields, scoringVersion: oneOf(['W2_EXPIRY_SEASON_V1', 'W2_EXPIRY_STOCK_SEASON_V1']), products: array(shape(productEligibility)) });
// Match the backend's stored-evidence dispatcher. Unknown versions must never
// fall back to V1, even if a payload happens to contain the legacy fields.
const eligibility: Check = value => object(value) && (value.scoringVersion == null ? legacyEligibility(value) : eligibilityV2(value));
const evidence = shape({
  totalTransactions: int32Count, supportCount: nullable(int32Count), supportRatio: nullable(decimal),
  anchorSupportCount: nullable(int32Count), confidence: nullable(decimal), status: text
});
const source = shape({
  runId: id, patternId: id, requestId: id, snapshotId: int32Id, algorithm: text, libraryVersion: text,
  conversionVersion: text, inputHash: text, sourceHash: text, matrixHash: text, minUtilMode: text,
  minUtilValue: decimal, minUtilSpmf: int32Id, effectiveMinUtility: decimal, patternUtility: decimal, analysisDate: text
});
const review = shape({
  oldStatus: reviewStatus, newStatus: reviewStatus, reviewedBy: int32Id, reviewedAt: text,
  reason: nullable(text), resultingVersion: id, eligibilityCheck: eligibility
});
const analysis = shape({ label: oneOf(['BEHAVIOR', 'BUSINESS', 'HYBRID', 'VALUE_ONLY']), summary: strings, warning: optional(nullable(text)),
  products: optional(array(shape({ productId: int32Id, name: nullable(text), weight: nullable(decimal), prioritySource: nullable(oneOf(['EXPIRY', 'STOCK'])),
    priorityValue: nullable(decimal), seasonWeight: nullable(decimal), seasonName: nullable(text), reasons: nullable(array(oneOf(['EXPIRY', 'STOCK', 'SEASON']))) }))),
  metrics: shape({
  totalTransactions: int32Count, supportCount: int32Count, supportRatio: decimal, anchorSupportCount: nullable(int32Count), restSupportCount: nullable(int32Count),
  anySupportCount: int32Count, confidence: nullable(decimal), lift: nullable(decimal), bond: decimal,
  lowestPairLift: nullable(shape({ productA: int32Id, productB: int32Id, togetherCount: int32Count, lift: decimal })),
  coPurchaseEvidence: bool, priority: bool, priorityProductIds: array(int32Id), utilityRank: int32Id, runGroupCount: int32Id }) });
const ruleCheck = shape({ createdUnderOlderRules: bool, unmetReason: nullable(text), hiddenByDefault: bool,
  decidedBy: nullable(shape({ recommendationId: id, reviewStatus, reviewedAt: text })) });
const view = shape({
  analysis: optional(nullable(analysis)), ruleCheck: optional(ruleCheck),
  recommendationId: id, storeId: int32Id, snapshotId: int32Id, type: recType, productIds: array(int32Id),
  anchorProductId: nullable(int32Id), utility: decimal, reviewStatus, version: id, ruleVersion: text,
  policy, evidence, generationEligibility: eligibility, currentEligibility: eligibilityV2,
  seasonEnded: bool, endedSeasons: array(shape({ seasonId: int32Id, name: text, endDate: text })),
  inventoryChanged: bool, readyForConsumption: bool, sources: array(source), explanation: strings,
  reviewHistory: array(review), reviewedBy: nullable(int32Id), reviewedAt: nullable(text),
  reviewReason: nullable(text), createdAt: text, rank: nullable(int32Id)
});
const generation = shape({
  miningRunId: id, snapshotId: int32Id, policyVersion: id, ruleVersion: text,
  createdCount: int32Count, reusedCount: int32Count, recommendationIds: array(id),
  skipped: array(shape({ patternId: id, type: recType, anchorProductId: nullable(int32Id), reason: text }))
});
const page = shape({ page: int32Count, pageSize: integer(1, 100), totalElements: count });
const recPage = shape({ items: array(view), hiddenCount: optional(nullable(int32Count)), ordering: oneOf(['CREATED_DESC', 'RANKED_WITHIN_SOURCE_RUN']) });
const runSummary = shape({
  miningRunId: id, snapshotId: int32Id, minedGroups: int32Count, usedGroups: int32Count,
  generationState: oneOf(['NOT_GENERATED', 'UP_TO_DATE', 'RULES_CHANGED']),
  lastGeneration: nullable(shape({ generatedAt: text, policyVersion: id, ruleVersion: text })),
  types: array(shape({ type: recType, created: nullable(int32Count), reused: nullable(int32Count),
    skippedGroups: nullable(int32Count), skippedChecks: nullable(int32Count),
    skipReasons: nullable(array(shape({ reason: text, groups: int32Count, checks: int32Count }))),
    approved: int32Count, rejected: int32Count, pending: int32Count, hiddenPending: int32Count, approvalRate: nullable(decimal) }))
});
const expiryPage = shape({
  asOfDate: text, timeZone: text, checkedAt: text, warnings: strings,
  items: array(shape({ productId: int32Id, batchId: int32Id, pushDay: text, expiryDate: nullable(text),
    daysToPush: integer(Number.MIN_SAFE_INTEGER), remainingQuantity: count, pushRequired: bool, checkedAt: text, warnings: strings }))
});
export const isRecPolicy = (value: unknown): value is RecPolicy => policy(value);
export const isRecView = (value: unknown): value is RecView => view(value);
export const isRecGenerationResult = (value: unknown): value is RecGenerationResult => generation(value);
export const isRecRunSummary = (value: unknown): value is RecRunSummary => runSummary(value);
export const isRecPage = (value: unknown): value is RecPage => page(value) && recPage(value);
export const isRecExpiryPage = (value: unknown): value is RecExpiryPage => page(value) && expiryPage(value);
