import { useCallback, useEffect, useMemo, useState } from 'react';
import { customerApi } from '../customer.api';
import { isStoreSlug } from '../customer.api';
import { clearSearch, peekSearch } from '../customerSearchHandoff';
import { buildHomeModel, filterHomeProducts, firstPageIsFinal, homeCategories, loadStoreData, type HomeFilter, type StoreLoad } from '../customerHomeModel';
import { useCustomerResource } from './useCustomerResource';

export const HOME_PAGE_SIZE = 12;
const NO_FILTER: HomeFilter = { query: '', category: null, storeSlug: null };

/** Data and filters of the customer home. Every Store, product, price and bundle comes from the F09 API. */
export function useCustomerHome(initialStoreSlug: string | null = null) {
  const [filter, setFilter] = useState<HomeFilter>(() => ({ ...NO_FILTER, query: peekSearch(), storeSlug: isStoreSlug(initialStoreSlug) ? initialStoreSlug : null }));
  useEffect(clearSearch, []);
  useEffect(() => {
    const storeSlug = isStoreSlug(initialStoreSlug) ? initialStoreSlug : null;
    setFilter(current => current.storeSlug === storeSlug ? current : { ...current, storeSlug, category: null });
  }, [initialStoreSlug]);
  const [requestedPage, setRequestedPage] = useState(1);
  const selectedStoreSlug = filter.storeSlug;
  const list = useCustomerResource(customerApi.stores, false);
  const selected = list.data?.find(store => store.storeSlug === selectedStoreSlug);
  // Only the chosen Store is read. A new Store ends the read of the one before it.
  const slug = selected?.storeSlug;
  const load = useCallback(async (signal: AbortSignal, publish: (part: StoreLoad) => void): Promise<StoreLoad | undefined> =>
    slug ? loadStoreData(customerApi, slug, signal, publish) : undefined, [slug]);
  const store = useCustomerResource<StoreLoad | undefined>(load);
  const data = store.data;
  // The Store closed after the list was read: read the list again, so the page can say so.
  const closed = data?.closed;
  const { reload: reloadList } = list;
  useEffect(() => { if (closed) reloadList(); }, [closed, reloadList]);
  const model = useMemo(() => list.data && buildHomeModel(list.data, selected && data ? [{ store: selected, home: data.home, page: data.page }] : []),
    [list.data, selected, data]);
  const homePending = data?.homePending ?? true;
  const cataloguePending = data?.cataloguePending ?? true;
  const products = useMemo(() => model?.products ?? [], [model]);
  const filtered = useMemo(() => filterHomeProducts(products, { ...filter, storeSlug: selectedStoreSlug }),
  [products, filter, selectedStoreSlug]);
  // Half a catalogue has half of the categories, so they wait for the last page.
  const categories = useMemo(() => cataloguePending ? [] : homeCategories(products), [products, cataloguePending]);
  const listPending = cataloguePending && !firstPageIsFinal(filtered, filter, HOME_PAGE_SIZE);
  const totalPages = Math.max(1, Math.ceil(filtered.length / HOME_PAGE_SIZE));
  const page = cataloguePending ? 1 : Math.min(requestedPage, totalPages);
  const change = (patch: Partial<HomeFilter>) => { setFilter(current => ({ ...current, ...patch })); setRequestedPage(1); };
  return {
    error: list.error, model, homePending, cataloguePending, listPending,
    /** A repeated read, which keeps the present page on the screen until it is complete. */
    refreshing: store.loading && !cataloguePending,
    loading: list.loading || store.loading,
    reload: list.error ? list.reload : store.reload,
    products, filtered, categories, filter, selectedStoreSlug,
    visible: listPending ? [] : filtered.slice((page - 1) * HOME_PAGE_SIZE, page * HOME_PAGE_SIZE), page, totalPages,
    setPage: (nextPage: number) => setRequestedPage(Math.max(1, Math.min(nextPage, totalPages))),
    hasFilters: filter.query.trim() !== '' || filter.category !== null || Boolean(filter.inStockOnly) || (filter.priceRange ?? 'all') !== 'all' || (filter.sort ?? 'default') !== 'default',
    setQuery: (query: string) => change({ query }),
    setStore: (storeSlug: string | null) => change({ storeSlug, category: null }),
    setCategory: (category: string | null) => change({ category }),
    setFilters: (filters: Partial<HomeFilter>) => change(filters),
    setPriceRange: (priceRange: HomeFilter['priceRange']) => change({ priceRange }),
    toggleInStockOnly: () => change({ inStockOnly: !filter.inStockOnly }),
    setSort: (sort: HomeFilter['sort']) => change({ sort }),
    reset: () => change({ ...NO_FILTER, priceRange: 'all', inStockOnly: false, sort: 'default', storeSlug: selectedStoreSlug }),
  };
}
