import { useCallback, useEffect, useMemo, useState } from 'react';
import { customerApi } from '../customer.api';
import { isStoreSlug } from '../customer.api';
import { filterHomeProducts, homeCategories, loadCustomerHome, type HomeFilter } from '../customerHomeModel';
import { useCustomerResource } from './useCustomerResource';
import { useSavedCustomerProducts } from './useSavedCustomerProducts';

export const HOME_PAGE_SIZE = 12;
const NO_FILTER: HomeFilter = { query: '', category: null, storeSlug: null, savedOnly: false };

/** Data and filters of the customer home. Every Store, product, price and bundle comes from the F09 API. */
export function useCustomerHome(initialStoreSlug: string | null = null) {
  const load = useCallback((signal: AbortSignal) => loadCustomerHome(customerApi, signal), []);
  const resource = useCustomerResource(load);
  const { saved, toggle } = useSavedCustomerProducts();
  const [filter, setFilter] = useState<HomeFilter>(() => ({ ...NO_FILTER, storeSlug: isStoreSlug(initialStoreSlug) ? initialStoreSlug : null }));
  useEffect(() => {
    const storeSlug = isStoreSlug(initialStoreSlug) ? initialStoreSlug : null;
    setFilter(current => current.storeSlug === storeSlug ? current : { ...current, storeSlug, category: null });
  }, [initialStoreSlug]);
  const [requestedPage, setRequestedPage] = useState(1);
  const model = resource.data;
  const products = useMemo(() => model?.products ?? [], [model]);
  const selectedStoreSlug = filter.storeSlug ?? model?.stores[0]?.storeSlug ?? null;
  const filtered = useMemo(() => filterHomeProducts(products, { ...filter, storeSlug: selectedStoreSlug }, saved),
  [products, filter, selectedStoreSlug, saved]);
  const categories = useMemo(() => homeCategories(products.filter(product => product.storeSlug === selectedStoreSlug)), [products, selectedStoreSlug]);
  const totalPages = Math.max(1, Math.ceil(filtered.length / HOME_PAGE_SIZE));
  const page = Math.min(requestedPage, totalPages);
  const change = (patch: Partial<HomeFilter>) => { setFilter(current => ({ ...current, ...patch })); setRequestedPage(1); };
  return {
    ...resource, model, products, filtered, categories, filter, selectedStoreSlug, saved, toggleSaved: toggle,
    visible: filtered.slice((page - 1) * HOME_PAGE_SIZE, page * HOME_PAGE_SIZE), page, totalPages,
    setPage: (nextPage: number) => setRequestedPage(Math.max(1, Math.min(nextPage, totalPages))),
    hasFilters: filter.query.trim() !== '' || filter.category !== null || filter.savedOnly || Boolean(filter.inStockOnly) || (filter.priceRange ?? 'all') !== 'all' || (filter.sort ?? 'default') !== 'default',
    setQuery: (query: string) => change({ query }),
    setStore: (storeSlug: string | null) => change({ storeSlug, category: null }),
    setCategory: (category: string | null) => change({ category }),
    toggleSavedOnly: () => change({ savedOnly: !filter.savedOnly }),
    setFilters: (filters: Partial<HomeFilter>) => change(filters),
    setPriceRange: (priceRange: HomeFilter['priceRange']) => change({ priceRange }),
    toggleInStockOnly: () => change({ inStockOnly: !filter.inStockOnly }),
    setSort: (sort: HomeFilter['sort']) => change({ sort }),
    reset: () => change({ ...NO_FILTER, priceRange: 'all', inStockOnly: false, sort: 'default', storeSlug: selectedStoreSlug }),
  };
}
