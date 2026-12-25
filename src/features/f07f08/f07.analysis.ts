import { formatThreshold, miningDate } from '../f05/f05.display';
import { formatDateRange } from '../../utils/dateTime';
import type { AnalysisOption, AnalysisSummary, CampaignReport, CampaignView } from './f07f08.api';

/** Label for a campaign or report created before Analysis-based campaigns (BE DEC-20261130-04). */
export const LEGACY_SOURCE_LABEL = 'Legacy (no Analysis source)';

/**
 * The one place that turns the Analysis-based campaign error codes (BE DEC-20261130-04) into English messages.
 * Returns null for any other error, so callers fall back to their usual message.
 */
export const ANALYSIS_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  MINING_RUN_REQUIRED: 'Choose an Analysis before creating the campaign.',
  ANALYSIS_NOT_COMPLETED: 'This Analysis has not completed. The Analysis list was reloaded; choose a completed Analysis.',
  ANALYSIS_SNAPSHOT_NOT_READY: 'The snapshot of this Analysis is not ready. Choose another Analysis.',
  ANALYSIS_SNAPSHOT_MISMATCH: 'The selected snapshot does not belong to this Analysis. Choose the Analysis again.',
  RECOMMENDATION_NOT_FROM_ANALYSIS: "A recommendation does not come from this campaign's Analysis. The recommendation list was reloaded; remove it and try again.",
  ANALYSIS_OR_SNAPSHOT_REQUIRED: 'The recommendation list needs an Analysis. Refresh the page and try again.',
};
export const ANALYSIS_NOT_FOUND_MESSAGE = 'This Analysis is no longer available in your store. The Analysis list was reloaded.';

type ApiError = { status?: number; code?: string };
const details = (error: unknown): ApiError => (error && typeof error === 'object' ? error as ApiError : {});

export function analysisErrorMessage(error: unknown, { creating = false } = {}): string | null {
  const { status, code } = details(error);
  if (code && ANALYSIS_ERROR_MESSAGES[code]) return ANALYSIS_ERROR_MESSAGES[code];
  if (creating && status === 404) return ANALYSIS_NOT_FOUND_MESSAGE;
  return null;
}

/** Errors after which the Analysis picker must be reloaded (the Analysis may have changed or disappeared). */
export function shouldReloadAnalyses(error: unknown): boolean {
  const { status, code } = details(error);
  return status === 404 || code === 'ANALYSIS_NOT_COMPLETED' || code === 'ANALYSIS_SNAPSHOT_NOT_READY';
}

export const isAnalysisSelectable = (option: AnalysisOption) => option.approvedRecommendationCount > 0;

/** The Analysis requested by F06 (`?miningRunId=`) when it can be used, otherwise the newest selectable one. */
export function preselectedAnalysisId(options: readonly AnalysisOption[], requestedRunId: number | null): number | null {
  if (requestedRunId !== null) {
    const requested = options.find(item => item.miningRunId === requestedRunId);
    if (requested && isAnalysisSelectable(requested)) return requested.miningRunId;
  }
  return options.find(isAnalysisSelectable)?.miningRunId ?? null;
}

/** Why the F06 Analysis cannot be preselected, or null when it can (or none was requested). */
export function requestedAnalysisWarning(options: readonly AnalysisOption[], requestedRunId: number | null): string | null {
  if (requestedRunId === null) return null;
  const requested = options.find(item => item.miningRunId === requestedRunId);
  if (!requested) return `Analysis #${requestedRunId} from Recommendations cannot be used: it has not completed or its snapshot is not ready. Choose another Analysis.`;
  if (!isAnalysisSelectable(requested)) return `Analysis #${requestedRunId} has no approved recommendations yet. Approve them in Recommendations or choose another Analysis.`;
  return null;
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** One picker row: snapshot range, minUtil, completed time and approved recommendation count. */
export function analysisOptionLabel(option: AnalysisOption): string {
  return [
    `Analysis #${option.miningRunId}`,
    `Snapshot ${formatDateRange(option.snapshotRangeStart, option.snapshotRangeEnd)}`,
    `minUtil ${formatThreshold(option.minUtilValue, option.minUtilMode)}`,
    `completed ${miningDate(option.completedAt, false)}`,
    isAnalysisSelectable(option) ? plural(option.approvedRecommendationCount, 'approved recommendation') : 'no approved recommendations',
  ].join(' · ');
}

export function analysisSourceLabel(analysis: AnalysisSummary): string {
  return `Analysis #${analysis.miningRunId} · completed ${miningDate(analysis.completedAt, false)} · Snapshot ${formatDateRange(analysis.snapshotRangeStart, analysis.snapshotRangeEnd)}`;
}

/** Source shown for a campaign: its Analysis, or the legacy label when the campaign has none. */
export function campaignSourceLabel(campaign: Pick<CampaignView, 'miningRunId' | 'analysis' | 'source'>): string {
  if (campaign.source === 'OPERATIONAL') return 'Operational campaign';
  if (campaign.analysis) return analysisSourceLabel(campaign.analysis);
  if (campaign.miningRunId != null) return `Analysis #${campaign.miningRunId}`;
  return LEGACY_SOURCE_LABEL;
}

export function reportSourceLabel(report: Pick<CampaignReport, 'miningRunId'>): string {
  return report.miningRunId != null ? `Analysis #${report.miningRunId}` : LEGACY_SOURCE_LABEL;
}

/** Layout B options come from the campaign's Analysis; a legacy campaign keeps the snapshot-scoped listing. */
export type RecommendationScope = { miningRunId: number } | { snapshotId: number };
export function recommendationScope(campaign: Pick<CampaignView, 'miningRunId' | 'snapshotId'>): RecommendationScope {
  return campaign.miningRunId != null ? { miningRunId: campaign.miningRunId } : { snapshotId: campaign.snapshotId };
}
