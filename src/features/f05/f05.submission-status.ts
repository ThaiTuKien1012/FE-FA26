import { storeToday } from '../f03/f03.presentation';
import { f05Api } from './f05.api';
import type { MiningSubmission } from './f05.submission';
import type { RequestView } from './f05.types';

// DEC-20261209-01 defines a fixed per-user cap. Store history can prove the
// cap has been reached, but cannot establish a balance across all Stores.
export const DAILY_ANALYSIS_LIMIT = 3;
const PAGE_SIZE = 20;

export async function readSubmissionStatus(
  userId: string,
  storeId: number,
  day: string,
  pending: MiningSubmission | null,
  signal: AbortSignal,
): Promise<{ limitReached: boolean; accepted: RequestView | null }> {
  // The authenticated account mapper exposes IDs in this format.
  const actor = /^usr-([1-9]\d*)$/.exec(userId);
  if (!actor) return { limitReached: false, accepted: null };
  const requestedBy = Number(actor[1]);
  const todayIds = new Set<number>();
  const pendingKey = pending?.requestKey.toLowerCase();
  let accepted: RequestView | null = null;
  for (let page = 0; ; page++) {
    const history = await f05Api.listRequests(page, PAGE_SIZE, signal);
    signal.throwIfAborted();
    let olderPage = history.items.length > 0;
    for (const request of history.items) {
      const timestamp = new Date(request.createdAt);
      const requestDay = Number.isFinite(timestamp.getTime()) ? storeToday(timestamp) : null;
      if (!requestDay || requestDay >= day) olderPage = false;
      if (request.storeId !== storeId || request.requestedBy !== requestedBy) continue;
      if (requestDay === day) todayIds.add(request.requestId);
      if (pending && request.requestKey.toLowerCase() === pendingKey && request.snapshotId === pending.snapshotId &&
          request.algorithms.length === 1 && request.algorithms[0] === 'EFIM' && request.comparisonStatus === 'NOT_REQUESTED') {
        accepted = request;
      }
    }
    const limitReached = todayIds.size >= DAILY_ANALYSIS_LIMIT;
    const quotaChecked = limitReached || olderPage;
    if (!history.items.length || (page + 1) * history.pageSize >= history.totalElements ||
        (quotaChecked && (!pending || accepted))) {
      return { limitReached, accepted };
    }
  }
}

function quotaKey(userId: string, storeId: number) {
  return `paspm:f05:daily-limit:${encodeURIComponent(userId)}:store:${storeId}`;
}

export function readLimitDay(userId: string, storeId: number | null) {
  if (storeId === null) return null;
  try { return sessionStorage.getItem(quotaKey(userId, storeId)); }
  catch { return null; }
}

export function recordLimitDay(userId: string, storeId: number, day: string) {
  try { sessionStorage.setItem(quotaKey(userId, storeId), day); }
  catch { /* The confirmed limit remains available in memory. */ }
}
