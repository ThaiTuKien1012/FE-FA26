import { english, type Translate } from '../../i18n/translate';
import { industries, type Industry } from '../storeManagement/storeManagement.api';
import { normalizeSearch } from './customerHomeModel';
import type { StoreProductPage, StoreSummary } from './customer.types';

export const DIRECTORY_COUNT_CONCURRENCY = 3;

/** One tab per industry that has a Store, in the fixed industry order. One industry needs no tabs. */
export function directoryIndustries(stores: StoreSummary[], t: Translate = english): { industry: Industry; label: string }[] {
  const present = (Object.keys(industries) as Industry[]).filter(industry => stores.some(store => store.industry === industry));
  return present.length < 2 ? [] : present.map(industry => ({ industry, label: t(`industry.${industry}`) }));
}

export function filterDirectoryStores(stores: StoreSummary[], query: string, industry: Industry | null): StoreSummary[] {
  const wanted = normalizeSearch(query);
  return stores.filter(store => (industry === null || store.industry === industry)
    && (!wanted || normalizeSearch(store.name).includes(wanted)));
}

type CountApi = { products: (slug: string, filters: { page: number; pageSize: number }, signal?: AbortSignal) => Promise<StoreProductPage> };

/**
 * The public Store list carries no product count, so each count is the total of a one-item catalogue page.
 * A count that cannot be read is simply not reported.
 */
export async function loadStoreCounts(api: CountApi, slugs: string[], onCount: (slug: string, count: number) => void, signal?: AbortSignal): Promise<void> {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(DIRECTORY_COUNT_CONCURRENCY, slugs.length) }, async () => {
    while (next < slugs.length && !signal?.aborted) {
      const slug = slugs[next++];
      try {
        const { totalElements } = await api.products(slug, { page: 0, pageSize: 1 }, signal);
        if (!signal?.aborted) onCount(slug, totalElements);
      } catch {
        // Only this Store's count is left out.
      }
    }
  }));
}
