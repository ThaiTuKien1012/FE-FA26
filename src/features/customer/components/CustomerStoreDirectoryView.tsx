import { useTranslate } from '../../../i18n/LanguageProvider';
import { CustomerSurface } from './CustomerSurface';
import { useEffect, useState, type MouseEvent } from 'react';
import { LayoutGrid, Shirt, ShoppingBag, Smartphone } from 'lucide-react';
import { APP_BRAND } from '../../../app/branding';
import type { Industry } from '../../storeManagement/storeManagement.api';
import { customerApi } from '../customer.api';
import { directoryIndustries, filterDirectoryStores, loadStoreCounts } from '../customerDirectory';
import { customerHomePath } from '../customerRoutes';
import { clearSearch, handOffSearch, peekSearch } from '../customerSearchHandoff';
import { useCustomerResource } from '../hooks/useCustomerResource';
import { containerClass } from './CustomerCommerce';
import { CustomerHeader } from './CustomerHeader';
import { StoreImage } from './CustomerMedia';
import { themeFor, customerStyle } from '../customerDesign';
import type { CustomerNavigation } from '../customerNavigation';
import '../customer-shopping.css';
import '../customer-freshora.css';
import '../customer-directory.css';

export function CustomerStoreDirectoryView({ user, onHome, onLogin, onProfile, onLogout, onStore, onCart }: CustomerNavigation) {
  const t = useTranslate();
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
  const tabs = directoryIndustries(list, t);
  const industry = tabs.some(tab => tab.industry === chosen) ? chosen : null;
  const shown = filterDirectoryStores(list, query, industry);
  // A product search typed on a page without a Store waits here until a Store is chosen.
  const [wanted, setWanted] = useState(() => peekSearch());
  useEffect(clearSearch, []);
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
    <a className="customer-skip" href="#directory-main">{t('common.skipToMain')}</a>
    <CustomerHeader query={query} setQuery={setQuery} storeSearch storeSlug={null} stores={list} onStore={open} cartCount={null}
      openCart={onCart} onLogin={onLogin} onHome={onHome} user={user} onProfile={onProfile} onLogout={onLogout} />
    <main id="directory-main" className={`${containerClass} customer-directory-main`}>
      <section className="customer-directory-banner" aria-label={t('directory.welcome')}>
        <div><p>{t('directory.headline1')}<br />{t('directory.headline2')}</p>
          {t('directory.intro')}</div>
        <div className="directory-art" aria-hidden="true"><ShoppingBag /><Shirt /><Smartphone /></div>
      </section>
      <h1 id="directory-title">{t('directory.title')}</h1>
      {wanted && <p className="customer-directory-search" role="status">{t('directory.chooseToSearch', { query: wanted })}
        <button type="button" onClick={() => setWanted('')}>{t('directory.dismiss')}</button></p>}
      {tabs.length > 0 && <div className="customer-directory-tabs" role="group" aria-label={t('directory.filterByIndustry')}>
        <button type="button" aria-pressed={industry === null} onClick={() => setIndustry(null)}><LayoutGrid size={18} aria-hidden="true" />{t('directory.title')}</button>
        {tabs.map(tab => {
          const Icon = themeFor(tab.industry).icon;
          return <button key={tab.industry} type="button" aria-pressed={industry === tab.industry} onClick={() => setIndustry(tab.industry)}>
            <Icon size={18} aria-hidden="true" />{tab.label}</button>;
        })}
      </div>}
      {stores.loading && !stores.data && <p role="status" className="customer-directory-state">{t('directory.loading')}</p>}
      {stores.error && <div role="alert" className="customer-directory-state">{t('directory.failed')}
        <button type="button" onClick={stores.reload}>{t('common.tryAgain')}</button></div>}
      {stores.data && !list.length && <p className="customer-directory-state">{t('directory.none')}</p>}
      {list.length > 0 && <>
        <p className="customer-directory-count" aria-live="polite">{t('common.storeCount', { count: shown.length })}</p>
        {shown.length ? <ul className="customer-directory-grid">{shown.map(store => {
          const count = counts[store.storeSlug];
          const Icon = themeFor(store.industry).icon;
          return <li style={customerStyle(store.industry)} key={store.storeSlug}>
            <a className="customer-directory-card" href={customerHomePath(store.storeSlug)} onClick={event => follow(event, store.storeSlug)}>
              <span className="customer-directory-logo" aria-hidden="true"><StoreImage src={store.iconUrl} alt={t('common.logoFor', { name: store.name })} className="size-20"
                fallback={<Icon aria-hidden="true" size={60} strokeWidth={1.4} />} /></span>
              <span className="customer-directory-copy">
                <strong>{store.name}</strong>
                {store.industry && <span>{t(`industry.${store.industry}`)}</span>}
                {count !== undefined && <span>{t('common.productCount', { count })}</span>}
              </span>
            </a>
          </li>;
        })}</ul>
          : <div className="customer-directory-state">{query.trim() ? t('directory.noMatchFor', { query: query.trim() }) : t('directory.noMatch')}
            <button type="button" onClick={() => { setQuery(''); setIndustry(null); }}>{t('directory.showAll')}</button></div>}
      </>}
    </main>
    <footer className="customer-footer"><div className={containerClass}><strong>{APP_BRAND.name}</strong><p>{t('common.footer')}</p></div></footer>
  </CustomerSurface>;
}
