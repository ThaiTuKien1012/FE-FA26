import { afterEach, expect, test, vi } from 'vitest';
import { authService } from '../../src/services/authService';
import { f05Api } from '../../src/features/f05/f05.api';
import { f06Api } from '../../src/features/f06/f06.api';
import { RecommendationBrowser } from '../../src/features/f06/f06.browse';
import { recommendation, eligibility } from '../f06.fixtures';
import { user, runFixture, requestFixture } from '../f05.fixtures';

afterEach(() => vi.restoreAllMocks());
test('approval applies the server version to the visible row without reloading the page', async () => {
  vi.spyOn(authService, 'getCurrentUser').mockReturnValue({ ...user, role: 'Merchandiser', storeId: 1 });
  vi.spyOn(authService, 'getSessionId').mockReturnValue('vitest-review');
  vi.spyOn(authService, 'getToken').mockReturnValue('fixture-token');
  vi.spyOn(authService, 'subscribe').mockReturnValue(() => {});
  vi.spyOn(authService, 'request').mockResolvedValue(Response.json({}));
  vi.spyOn(f05Api, 'getRun').mockResolvedValue(runFixture('COMPLETED'));
  vi.spyOn(f05Api, 'getRequest').mockResolvedValue(requestFixture());
  vi.spyOn(f05Api, 'listRequests').mockResolvedValue({ items: [], page: 0, pageSize: 20, totalElements: 0 });
  const list = vi.spyOn(f06Api, 'list').mockResolvedValue({ items: [recommendation({ rank: 21 })], page: 0, pageSize: 20, totalElements: 1, ordering: 'RANKED_WITHIN_SOURCE_RUN' });
  vi.spyOn(f06Api, 'get').mockResolvedValue(recommendation());
  const reason = 'Reviewed historical evidence and current availability.';
  vi.spyOn(f06Api, 'approve').mockResolvedValue(recommendation({ version: 2, reviewStatus: 'APPROVED', reviewedBy: 7, reviewedAt: '2026-11-10T00:00:00Z', reviewReason: reason, reviewHistory: [{ oldStatus: 'PENDING_REVIEW', newStatus: 'APPROVED', reviewedBy: 7, reviewedAt: '2026-11-10T00:00:00Z', reason, resultingVersion: 2, eligibilityCheck: eligibility() }] }));
  const browser = new RecommendationBrowser();
  try {
    browser.start(); await browser.selectSource(42); await browser.openDetail(62);
    const previousCalls = list.mock.calls.length;
    browser.prepareReview('approve', reason); await browser.confirmReview();
    expect(list).toHaveBeenCalledTimes(previousCalls);
    expect(browser.getSnapshot().list?.items[0]).toMatchObject({ reviewStatus: 'APPROVED', version: 2, rank: 21 });
  } finally { browser.stop(); }
});
