import { useCallback, useMemo, useState } from 'react';
import { customerApi } from '../customer.api';
import { filterHomeProducts, homeCategories, loadCustomerHome, type HomeFilter } from '../customerHomeModel';
import { useCustomerResource } from './useCustomerResource';
import { useSavedCustomerProducts } from './useSavedCustomerProducts';

export const HOME_PAGE_SIZE = 12;
const NO_FILTER: HomeFilter = { query: '', category: null, storeSlug: null, savedOnly: false };

/** Data and filters of the customer home. Every Store, product, price and bundle comes from the F09 API. */
export function useCustomerHome() {
  const load = useCallback((signal: AbortSignal) => loadCustomerHome(customerApi, signal), []);
  const resource = useCustomerResource(load);
  const { saved, toggle } = useSavedCustomerProducts();
  const [filter, setFilter] = useState<HomeFilter>(NO_FILTER);
  const [requestedPage, setRequestedPage] = useState(1);
  const model = resource.data;
  const products = useMemo(() => model?.products ?? [], [model]);
  const filtered = useMemo(() => filterHomeProducts(products, filter, saved)
    .sort((a, b) => Number(a.availability !== 'AVAILABLE') - Number(b.availability !== 'AVAILABLE')),
  [products, filter, saved]);
  const categories = useMemo(() => homeCategories(products), [products]);
  const totalPages = Math.max(1, Math.ceil(filtered.length / HOME_PAGE_SIZE));
  const page = Math.min(requestedPage, totalPages);
  const change = (patch: Partial<HomeFilter>) => { setFilter(current => ({ ...current, ...patch })); setRequestedPage(1); };
  return {
    ...resource, model, products, filtered, categories, filter, saved, toggleSaved: toggle,
    visible: filtered.slice((page - 1) * HOME_PAGE_SIZE, page * HOME_PAGE_SIZE), page, totalPages,
    setPage: (nextPage: number) => setRequestedPage(Math.max(1, Math.min(nextPage, totalPages))),
    hasFilters: filter.query.trim() !== '' || filter.storeSlug !== null || filter.category !== null || filter.savedOnly,
    setQuery: (query: string) => change({ query }),
    setStore: (storeSlug: string | null) => change({ storeSlug }),
    setCategory: (category: string | null) => change({ category }),
    toggleSavedOnly: () => change({ ...NO_FILTER, savedOnly: !filter.savedOnly }),
    reset: () => change(NO_FILTER),
  };
}
