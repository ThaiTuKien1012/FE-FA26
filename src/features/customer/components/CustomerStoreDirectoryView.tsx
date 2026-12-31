import { CustomerSurface } from './CustomerSurface';
import { useEffect, useState, type MouseEvent } from 'react';
import { LayoutGrid, Shirt, ShoppingBag, Smartphone } from 'lucide-react';
import { APP_BRAND } from '../../../app/branding';
import { industries, type Industry } from '../../storeManagement/storeManagement.api';
import { customerApi } from '../customer.api';
import { directoryIndustries, filterDirectoryStores, loadStoreCounts } from '../customerDirectory';
import { customerHomePath } from '../customerRoutes';
import { clearSearch, handOffSearch, peekSearch } from '../customerSearchHandoff';
import { WELCOME_BANNER } from '../data/customerBanners';
import { useCustomerResource } from '../hooks/useCustomerResource';
import { containerClass } from './CustomerCommerce';
import { CustomerHeader } from './CustomerHeader';
import { StoreImage } from './CustomerMedia';
import { themeFor, customerStyle } from '../customerDesign';
import type { CustomerNavigation } from './CustomerStorefrontView';
import '../customer-shopping.css';
import '../customer-freshora.css';
import '../customer-directory.css';

export function CustomerStoreDirectoryView({ user, onHome, onLogin, onProfile, onLogout, onStore, onCart }: CustomerNavigation) {
  const stores = useCustomerResource(customerApi.stores);
  const list = stores.data ?? [];
  const [counts, setCounts] = useState<Record<string, number>>({});
  useEffect(() => {
    if (!stores.data) return;
    const abort = new AbortController();
    void loadStoreCounts(customerApi, stores.data.map(store => store.storeSlug),
      (slug, count) => setCounts(current => ({ ...current, [slug]: count })), abort.signal);
    return () => abort.abort();
  }, [stores.data]);
  const [query, setQuery] = useState('');
  const [chosen, setIndustry] = useState<Industry | null>(null);
  const tabs = directoryIndustries(list);
  const industry = tabs.some(tab => tab.industry === chosen) ? chosen : null;
  const shown = filterDirectoryStores(list, query, industry);
  // A product search typed on a page without a Store waits here until a Store is chosen.
  const [wanted, setWanted] = useState(() => peekSearch());
  useEffect(clearSearch, []);
  useEffect(() => { const previous = document.title; document.title = APP_BRAND.customerTitle; return () => { document.title = previous; }; }, []);
  const open = (storeSlug: string) => {
    if (wanted) handOffSearch(wanted);
    onStore(storeSlug);
  };
  const follow = (event: MouseEvent<HTMLAnchorElement>, storeSlug: string) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    open(storeSlug);
  };

  return <CustomerSurface className="customer-shopping freshora-home customer-directory">
    <a className="customer-skip" href="#directory-main">Skip to main content</a>
    <CustomerHeader query={query} setQuery={setQuery} storeSearch storeSlug={null} stores={list} onStore={open} cartCount={null}
      openCart={onCart} onLogin={onLogin} onHome={onHome} user={user} onProfile={onProfile} onLogout={onLogout} english />
    <main id="directory-main" className={`${containerClass} customer-directory-main`}>
      <section className="customer-directory-banner" aria-label="Welcome">
        <div><p>{WELCOME_BANNER.headline[0]}<br />{WELCOME_BANNER.headline[1]}</p>
          Choose a store, order online, and collect at the store.</div>
        <div className="directory-art" aria-hidden="true"><ShoppingBag /><Shirt /><Smartphone /></div>
      </section>
      <h1 id="directory-title">All stores</h1>
      {wanted && <p className="customer-directory-search" role="status">Choose a store to search it for “{wanted}”.
        <button type="button" onClick={() => setWanted('')}>Dismiss</button></p>}
      {tabs.length > 0 && <div className="customer-directory-tabs" role="group" aria-label="Filter by industry">
        <button type="button" aria-pressed={industry === null} onClick={() => setIndustry(null)}><LayoutGrid size={18} aria-hidden="true" />All stores</button>
        {tabs.map(tab => {
          const Icon = themeFor(tab.industry).icon;
          return <button key={tab.industry} type="button" aria-pressed={industry === tab.industry} onClick={() => setIndustry(tab.industry)}>
            <Icon size={18} aria-hidden="true" />{tab.label}</button>;
        })}
      </div>}
      {stores.loading && !stores.data && <p role="status" className="customer-directory-state">Loading stores…</p>}
      {stores.error && <div role="alert" className="customer-directory-state">We could not load the stores right now.
        <button type="button" onClick={stores.reload}>Try again</button></div>}
      {stores.data && !list.length && <p className="customer-directory-state">No stores are open right now.</p>}
      {list.length > 0 && <>
        <p className="customer-directory-count" aria-live="polite">{shown.length} {shown.length === 1 ? 'store' : 'stores'}</p>
        {shown.length ? <ul className="customer-directory-grid">{shown.map(store => {
          const count = counts[store.storeSlug];
          const Icon = themeFor(store.industry).icon;
          return <li style={customerStyle(store.industry)} key={store.storeSlug}>
            <a className="customer-directory-card" href={customerHomePath(store.storeSlug)} onClick={event => follow(event, store.storeSlug)}>
              <span className="customer-directory-logo" aria-hidden="true"><StoreImage src={store.iconUrl} alt={`Logo for ${store.name}`} className="size-20"
                fallback={<Icon aria-hidden="true" size={60} strokeWidth={1.4} />} /></span>
              <span className="customer-directory-copy">
                <strong>{store.name}</strong>
                {store.industry && <span>{industries[store.industry]}</span>}
                {count !== undefined && <span>{count} {count === 1 ? 'product' : 'products'}</span>}
              </span>
            </a>
          </li>;
        })}</ul>
          : <div className="customer-directory-state">No store matches{query.trim() ? ` “${query.trim()}”` : ' this choice'}.
            <button type="button" onClick={() => { setQuery(''); setIndustry(null); }}>Show all stores</button></div>}
      </>}
    </main>
    <footer className="customer-footer"><div className={containerClass}><strong>{APP_BRAND.name}</strong><p>Discover more from the stores you love.</p></div></footer>
  </CustomerSurface>;
}
