import { authService } from '../../services/authService';
import { getPathForScreen } from '../../utils/navigationRouter';
import { f03Api, f03Scope } from '../f03/f03.api';
import { isSnapshotView } from './f05.read-contracts';
import type { SnapshotView } from './f05.types';
import { exactMiningValue } from './f05.precision';

const validId = (id: number) => Number.isSafeInteger(id) && id > 0 && id <= 2147483647;
function authorizedSnapshot(snapshot: unknown): SnapshotView | null {
  const user = authService.getCurrentUser();
  if (user?.role !== 'Merchandiser' || !validId(user.storeId ?? 0)) return null;
  // F03 preserves decimal tokens as strings; F05 uses its exact-number wrapper.
  // Adapt the utility without coercing it to a JavaScript Number.
  try {
    const candidate = snapshot && typeof snapshot === 'object' && 'totalWeightedUtility' in snapshot && typeof snapshot.totalWeightedUtility === 'string'
      ? { ...snapshot, totalWeightedUtility: exactMiningValue(snapshot.totalWeightedUtility) } : snapshot;
    return isSnapshotView(candidate) && candidate.storeId === user.storeId ? candidate : null;
  } catch { return null; }
}
export function eligibleAnalysisSnapshot(snapshot: unknown): boolean {
  return authorizedSnapshot(snapshot) !== null;
}
export function analysisSnapshotUrl(snapshotId: number): string {
  if (!validId(snapshotId)) throw new Error('Select a valid snapshot from Snapshots.');
  return `${getPathForScreen('f05-mining')}?view=setup&snapshotId=${snapshotId}`;
}
export function requestedAnalysisSnapshot(search: string): { id: number | null; error: string } {
  const value = new URLSearchParams(search).get('snapshotId');
  if (value === null) return { id: null, error: '' };
  if (!/^[1-9]\d*$/.test(value) || !validId(Number(value))) return { id: null, error: 'This snapshot link is invalid. Open Snapshots and select View Details or continue from a newly created snapshot.' };
  return { id: Number(value), error: '' };
}
export async function loadAnalysisSnapshot(snapshotId: number): Promise<SnapshotView> {
  const user = authService.getCurrentUser();
  if (!validId(snapshotId) || user?.role !== 'Merchandiser' || !validId(user.storeId ?? 0)) throw new Error('A Merchandiser with an assigned store is required to select this snapshot.');
  const scope = f03Scope();
  // This existing endpoint authorizes the exact snapshot against the caller's Store.
  const snapshot = await f03Api.getSnapshot(snapshotId);
  if (scope !== f03Scope()) throw new Error('Your session changed. Sign in again before selecting a snapshot.');
  const verified = authorizedSnapshot(snapshot);
  if (!verified || verified.snapshotId !== snapshotId) throw new Error('This snapshot is not available for analysis in your store. Return to Snapshots and review its status.');
  return verified;
}
