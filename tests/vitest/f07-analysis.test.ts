import { afterEach, describe, expect, it, vi } from 'vitest';
import { authService } from '../../src/services/authService';
import { f07f08Api, type AnalysisOption, type CampaignView } from '../../src/features/f07f08/f07f08.api';
import {
  ANALYSIS_ERROR_MESSAGES, ANALYSIS_NOT_FOUND_MESSAGE, LEGACY_SOURCE_LABEL, analysisErrorMessage, analysisOptionLabel,
  campaignSourceLabel, isAnalysisSelectable, preselectedAnalysisId, recommendationScope, reportSourceLabel,
  requestedAnalysisWarning, shouldReloadAnalyses,
} from '../../src/features/f07f08/f07.analysis';

// Fixture Analyses (GET /api/layouts/analyses), newest first like the Backend.
const analysis = (miningRunId: number, approvedRecommendationCount: number, extra: Partial<AnalysisOption> = {}): AnalysisOption => ({
  miningRunId, requestId: miningRunId - 100, snapshotId: 18, minUtilMode: 'PERCENTAGE', minUtilValue: 0.5,
  completedAt: '2026-11-30T03:14:07Z', snapshotRangeStart: '2026-01-01', snapshotRangeEnd: '2026-10-31',
  approvedRecommendationCount, ...extra,
});
const options = [analysis(216, 0), analysis(215, 3), analysis(214, 7)];
const apiError = (status: number, code?: string) => Object.assign(new Error('backend text'), { status, ...(code ? { code } : {}) });
const campaign = (miningRunId: number | null): Pick<CampaignView, 'miningRunId' | 'analysis' | 'snapshotId'> => ({
  snapshotId: 18, miningRunId,
  analysis: miningRunId === null ? null : { miningRunId, requestId: 120, snapshotId: 18, minUtilMode: 'PERCENTAGE', minUtilValue: 0.5,
    completedAt: '2026-11-30T03:14:07Z', snapshotRangeStart: '2026-01-01', snapshotRangeEnd: '2026-10-31' },
});

describe('Analysis picker', () => {
  it('labels each row with snapshot range, minUtil, completed time and approved recommendation count', () => {
    const label = analysisOptionLabel(options[2]);
    expect(label).toContain('Analysis #214');
    expect(label).toContain('Snapshot 01/01/2026 – 31/10/2026');
    expect(label).toContain('minUtil 0.5%');
    expect(label).toMatch(/completed 30\/11\/2026/);
    expect(label).toContain('7 approved recommendations');
    expect(analysisOptionLabel(analysis(1, 1))).toContain('1 approved recommendation');
    expect(analysisOptionLabel(analysis(2, 1, { minUtilMode: 'ABSOLUTE', minUtilValue: 1200 }))).toContain('minUtil 1,200 frozen utility units');
  });
  it('disables Analyses without approved recommendations', () => {
    expect(isAnalysisSelectable(options[0])).toBe(false);
    expect(analysisOptionLabel(options[0])).toContain('no approved recommendations');
    expect(isAnalysisSelectable(options[1])).toBe(true);
  });
  it('preselects the requested Analysis when usable, otherwise the newest selectable one', () => {
    expect(preselectedAnalysisId(options, 214)).toBe(214);
    expect(requestedAnalysisWarning(options, 214)).toBeNull();
    expect(preselectedAnalysisId(options, null)).toBe(215);
    expect(preselectedAnalysisId(options, 216)).toBe(215);
    expect(requestedAnalysisWarning(options, 216)).toMatch(/Analysis #216 has no approved recommendations/);
    expect(preselectedAnalysisId(options, 999)).toBe(215);
    expect(requestedAnalysisWarning(options, 999)).toMatch(/Analysis #999 from Recommendations cannot be used/);
    expect(preselectedAnalysisId([options[0]], null)).toBeNull();
  });
});

describe('Analysis error codes (one mapping)', () => {
  it.each([
    [400, 'MINING_RUN_REQUIRED', 'Choose an Analysis before creating the campaign.'],
    [409, 'ANALYSIS_NOT_COMPLETED', 'This Analysis has not completed. The Analysis list was reloaded; choose a completed Analysis.'],
    [409, 'ANALYSIS_SNAPSHOT_NOT_READY', 'The snapshot of this Analysis is not ready. Choose another Analysis.'],
    [400, 'ANALYSIS_SNAPSHOT_MISMATCH', 'The selected snapshot does not belong to this Analysis. Choose the Analysis again.'],
    [400, 'RECOMMENDATION_NOT_FROM_ANALYSIS', "A recommendation does not come from this campaign's Analysis. The recommendation list was reloaded; remove it and try again."],
  ])('%i %s has a clear English message', (status, code, text) => {
    expect(analysisErrorMessage(apiError(status, code))).toBe(text);
    expect(ANALYSIS_ERROR_MESSAGES[code]).toBe(text);
  });
  it('maps 404 only while creating; other errors fall back to the usual message', () => {
    expect(analysisErrorMessage(apiError(404), { creating: true })).toBe(ANALYSIS_NOT_FOUND_MESSAGE);
    expect(analysisErrorMessage(apiError(404))).toBeNull();
    expect(analysisErrorMessage(apiError(409))).toBeNull();
    expect(analysisErrorMessage(new Error('x'))).toBeNull();
    expect(analysisErrorMessage(null)).toBeNull();
  });
  it('reloads the picker after 404 and Analysis state conflicts only', () => {
    expect(shouldReloadAnalyses(apiError(404))).toBe(true);
    expect(shouldReloadAnalyses(apiError(409, 'ANALYSIS_NOT_COMPLETED'))).toBe(true);
    expect(shouldReloadAnalyses(apiError(409, 'ANALYSIS_SNAPSHOT_NOT_READY'))).toBe(true);
    expect(shouldReloadAnalyses(apiError(409))).toBe(false);
    expect(shouldReloadAnalyses(apiError(400, 'MINING_RUN_REQUIRED'))).toBe(false);
  });
});

describe('campaign source and Layout B editor scope', () => {
  it('shows the Analysis source, or the legacy label when the campaign has none', () => {
    expect(campaignSourceLabel(campaign(214))).toMatch(/^Analysis #214 · completed .+ · Snapshot 01\/01\/2026 – 31\/10\/2026$/);
    expect(campaignSourceLabel(campaign(null))).toBe('Legacy (no Analysis source)');
    expect(campaignSourceLabel({ miningRunId: 7, analysis: null })).toBe('Analysis #7');
    expect(reportSourceLabel({ miningRunId: 214 })).toBe('Analysis #214');
    expect(reportSourceLabel({ miningRunId: null })).toBe(LEGACY_SOURCE_LABEL);
  });
  it('loads editor options by the campaign Analysis, and by snapshot only for a legacy campaign', () => {
    expect(recommendationScope(campaign(214))).toEqual({ miningRunId: 214 });
    expect(recommendationScope(campaign(null))).toEqual({ snapshotId: 18 });
  });
});

describe('F07/F08 adapter', () => {
  afterEach(() => vi.restoreAllMocks());
  const transport = (respond: (path: string) => Response) => {
    vi.spyOn(authService, 'getCurrentUser').mockReturnValue({ id: 'fixture', storeId: 1, role: 'Merchandiser' } as never);
    vi.spyOn(authService, 'getSessionId').mockReturnValue('fixture-session');
    const calls: { path: string; init: RequestInit }[] = [];
    vi.spyOn(authService, 'request').mockImplementation(async (input, init = {}) => { const path = String(input); calls.push({ path, init }); return respond(path); });
    return calls;
  };
  it('reads every Analysis page and recommendation scopes without a Store input', async () => {
    const calls = transport(path => path.startsWith('/api/layouts/analyses')
      ? Response.json({ items: path.includes('page=0&') ? options.slice(0, 2) : options.slice(2), page: 0, pageSize: 2, totalElements: 3 })
      : Response.json({ items: [], page: 0, pageSize: 100, totalElements: 0 }));
    expect((await f07f08Api.analyses()).items.map(item => item.miningRunId)).toEqual([216, 215, 214]);
    await f07f08Api.recommendations({ miningRunId: 214 });
    await f07f08Api.recommendations({ snapshotId: 18 });
    expect(calls.map(call => call.path)).toEqual([
      '/api/layouts/analyses?page=0&pageSize=100', '/api/layouts/analyses?page=1&pageSize=100',
      '/api/layouts/recommendations?miningRunId=214&page=0&pageSize=100', '/api/layouts/recommendations?snapshotId=18&page=0&pageSize=100',
    ]);
  });
  it('sends miningRunId without snapshotId and keeps the error code', async () => {
    const calls = transport(() => Response.json({ error: 'Analysis 9 is not completed', code: 'ANALYSIS_NOT_COMPLETED' }, { status: 409 }));
    const error = await f07f08Api.createCampaign('Weekend', 9, [1]).catch(e => e);
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ name: 'Weekend', miningRunId: 9, recommendationIds: [1] });
    expect(error).toMatchObject({ status: 409, code: 'ANALYSIS_NOT_COMPLETED' });
    expect(analysisErrorMessage(error)).toBe(ANALYSIS_ERROR_MESSAGES.ANALYSIS_NOT_COMPLETED);
  });
});
