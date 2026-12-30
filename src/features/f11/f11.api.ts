import type { F03PushPage } from '../f03/f03.api';
import { authService } from '../../services/authService';
import { parseSafeMiningJson } from '../f05/f05.numbers';
import type { CampaignReport, Page } from '../f07f08/f07f08.api';
import { periodError } from './f11.model';
import type { AdditionFilter, BundleAdditions, CampaignAnalytics, SnapshotUtility } from './f11.types';
export class DashboardApiError extends Error {
  constructor(public status: number, message: string, public code?: string) { super(message); }
}
const scope = () => { const user = authService.getCurrentUser(); return JSON.stringify([authService.getSessionId(), user?.id, user?.storeId, user?.role]); };
async function request<T>(path: string, signal?: AbortSignal): Promise<T> {
  const user = authService.getCurrentUser();
  if (!user) throw new DashboardApiError(401, 'Please sign in.');
  if (!['Merchandiser', 'Store Admin'].includes(user.role)) throw new DashboardApiError(403, 'Store staff access required.');
  const initialScope = scope();
  const response = await authService.request(path, { signal });
  const raw = await response.text();
  signal?.throwIfAborted();
  if (!response.ok) {
    let body: { error?: string; code?: string } = {};
    try { body = JSON.parse(raw); } catch { /* Gateways may return HTML. */ }
    throw new DashboardApiError(response.status, body.error || `Request failed (${response.status})`, body.code);
  }
  if (scope() !== initialScope) throw new DashboardApiError(401, 'The active session changed.');
  return parseSafeMiningJson(raw) as T;
}
function positiveId(value: number) { if (!Number.isSafeInteger(value) || value <= 0) throw new DashboardApiError(400, 'Invalid resource ID.'); }
export const f11Api = {
  async snapshots(page = 0, pageSize = 20, signal?: AbortSignal, snapshotId?: number): Promise<Page<SnapshotUtility>> {
    if (!Number.isSafeInteger(page) || page < 0 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) throw new DashboardApiError(400, 'Invalid pagination.');
    if (snapshotId !== undefined) positiveId(snapshotId);
    return request(`/api/dashboard/snapshot-utilities?page=${page}&pageSize=${pageSize}${snapshotId === undefined ? '' : `&snapshotId=${snapshotId}`}`, signal);
  },
  async additions(filter: AdditionFilter = {}, signal?: AbortSignal): Promise<BundleAdditions> {
    const query = new URLSearchParams();
    if (filter.from !== undefined || filter.to !== undefined) {
      const error = periodError(filter.from ?? '', filter.to ?? '');
      if (error) throw new DashboardApiError(400, error);
      query.set('from', filter.from!); query.set('to', filter.to!);
    }
    if (filter.campaignId !== undefined) { positiveId(filter.campaignId); query.set('campaignId', String(filter.campaignId)); }
    return request('/api/dashboard/bundle-additions' + (query.size ? `?${query}` : ''), signal);
  },
  dueBatches(signal?: AbortSignal): Promise<F03PushPage> {
    return request('/api/utility/expiry-push-batches?page=0&pageSize=5', signal);
  },
  async productNames(ids: readonly number[], signal: AbortSignal): Promise<Map<number, string>> {
    const initialScope = scope();
    const uniqueIds = [...new Set(ids)].slice(0, 5);
    const names = new Map<number, string>();
    await Promise.all(uniqueIds.map(async id => {
      try {
        positiveId(id);
        const product = await request<{ id: number; name: string }>(`/api/products/${id}`, signal);
        if (product.id === id && product.name?.trim()) names.set(id, product.name);
      } catch (error) {
        if (error instanceof DashboardApiError && [401, 403].includes(error.status)) throw error;
        // A missing product cannot hide a valid priority batch.
        signal.throwIfAborted();
      }
    }));
    signal.throwIfAborted();
    if (scope() !== initialScope) throw new DashboardApiError(401, 'The active session changed.');
    return names;
  },
  async report(id: number, signal?: AbortSignal): Promise<CampaignReport> {
    positiveId(id);
    return request(`/api/campaign-reports/${id}`, signal);
  },
  async campaignAnalytics(campaignId: number, signal?: AbortSignal): Promise<CampaignAnalytics> {
    positiveId(campaignId);
    return request(`/api/dashboard/campaigns/${campaignId}/analytics`, signal);
  },
};
