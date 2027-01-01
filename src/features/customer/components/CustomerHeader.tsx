import { useTranslate } from '../../../i18n/LanguageProvider';
import { LanguageSwitch } from '../../../i18n/LanguageSwitch';
import { useState } from 'react';
import { ArrowRight, ChevronDown, Menu, Search, SearchX, ShoppingCart, Store as StoreIcon, X } from 'lucide-react';
import { APP_BRAND } from '../../../app/branding';
import { AppWordmark } from '../../../components/common/AppLogo';
import { NotificationBell } from '../../notifications/NotificationBell';
import { AvatarDropdown } from '../../../components/common/AvatarDropdown';
import type { AuthUser } from '../../../services/authService';
import { customerApi } from '../customer.api';
import { handOffSearch } from '../customerSearchHandoff';
import { useCustomerResource } from '../hooks/useCustomerResource';
import { containerClass } from './CustomerCommerce';
import { ProductImage } from './CustomerMedia';
import '../customer-header.css';

export interface CustomerSearchSuggestion {
  key: string;
  label: string;
  detail?: string;
  imageUrl?: string | null;
}

interface HeaderStore { storeSlug: string; name: string }

interface CustomerHeaderProps {
  /** The home filters as you type. Other pages leave these out and search on the home. */
  query?: string;
  setQuery?: (value: string) => void;
  onSearch?: () => void;
  /** The Store of this page, or null on pages without one Store. */
  storeSlug: string | null;
  /** Pages that already read the Store list pass it, so it is read once. */
  stores?: HeaderStore[];
  onStore: (storeSlug: string) => void;
  cartCount: number | null;
  openCart?: () => void;
  onLogin: () => void;
  onHome?: () => void;
  user?: AuthUser | null;
  onProfile?: () => void;
  onLogout?: () => void;
  /** What the Store picker opens, when it is not that Store's home. */
  onPickStore?: (storeSlug: string) => void;
  menuOpen?: boolean;
  onToggleMenu?: () => void;
  /** The Store directory: the search box filters Store names, with no product suggestions. */
  storeSearch?: boolean;
  searchSuggestions?: CustomerSearchSuggestion[];
  /** More products are still loading, so "no matches" would be too early. */
  suggestionsPending?: boolean;
  onSuggestionSelect?: (suggestion: CustomerSearchSuggestion) => void;
}

function StorePicker({ storeSlug, stores, onStore }: { storeSlug: string | null; stores: HeaderStore[]; onStore: (storeSlug: string) => void }) {
  const t = useTranslate();
  const known = stores.some(store => store.storeSlug === storeSlug);
  return <label className="customer-header-store">
    <StoreIcon size={18} aria-hidden="true" />
    <select aria-label={t('header.currentStore')} value={storeSlug ?? ''} onChange={event => { if (event.target.value) onStore(event.target.value); }}>
      {!known && <option value={storeSlug ?? ''} disabled={!storeSlug}>{t(storeSlug ? 'common.thisStoreTitle' : 'header.chooseStore')}</option>}
      {stores.map(store => <option key={store.storeSlug} value={store.storeSlug}>{store.name}</option>)}
    </select>
    <ChevronDown size={16} aria-hidden="true" />
  </label>;
}

function LoadedStorePicker(props: Omit<Parameters<typeof StorePicker>[0], 'stores'>) {
  const stores = useCustomerResource(customerApi.stores);
  return <StorePicker {...props} stores={stores.data ?? []} />;
}

export function CustomerHeader({ query = '', setQuery, onSearch, storeSlug, stores, onStore, cartCount, openCart, onLogin, onHome, user, onProfile, onLogout, menuOpen = false, onToggleMenu, searchSuggestions = [], suggestionsPending = false, onSuggestionSelect, onPickStore, storeSearch = false }: CustomerHeaderProps) {
  const t = useTranslate();
  const [searchFocused, setSearchFocused] = useState(false);
  const [draft, setDraft] = useState('');
  const value = setQuery ? query : draft;
  const submit = () => {
    setSearchFocused(false);
    if (setQuery) { onSearch?.(); return; }
    if (!draft.trim()) return;
    handOffSearch(draft.trim());
    if (storeSlug) onStore(storeSlug); else onHome?.();
  };
  // Only the home has the product list that suggestions come from.
  const suggests = Boolean(setQuery) && !storeSearch;
  const suggesting = suggests && searchFocused && value.trim() !== '';
  const searchLabel = t(storeSearch ? 'header.searchStores' : 'header.searchProducts');
  const picker = { storeSlug, onStore: onPickStore ?? onStore };

  return (<>
    {searchFocused && suggests && <button type="button" tabIndex={-1} className="customer-search-backdrop" aria-label={t('header.closeSuggestions')} onClick={() => { setSearchFocused(false); if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); }} />}
    <div className={`customer-header-bar ${searchFocused && suggests ? 'customer-search-header-layer' : ''}`}>
      <header className={`fm-header customer-header ${containerClass}`}>
        <a href="/customer-home" onClick={event => { if (onHome) { event.preventDefault(); onHome(); } }} className="fm-logo" aria-label={t('header.homeLink', { brand: APP_BRAND.name })}>
          <AppWordmark variant="customer" />
        </a>
        {stores ? <StorePicker {...picker} stores={stores} /> : <LoadedStorePicker {...picker} />}
        <form className="fm-search" role="search" onFocus={() => setSearchFocused(true)} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setSearchFocused(false); }} onKeyDown={event => { if (event.key === 'Escape') { setSearchFocused(false); (event.currentTarget.querySelector('input') as HTMLInputElement | null)?.blur(); } }} onSubmit={event => { event.preventDefault(); submit(); }}>
          <Search size={18} aria-hidden="true" />
          <input type="search" autoComplete="off" aria-label={searchLabel} aria-autocomplete={suggests ? 'list' : undefined} aria-controls={suggesting ? 'customer-search-suggestions' : undefined} placeholder={searchLabel} value={value} onChange={event => (setQuery ?? setDraft)(event.target.value)} />
          <button type="submit"><span>{t('header.search')}</span><ArrowRight size={16} aria-hidden="true" /></button>
          {suggesting && searchSuggestions.length > 0 && <div id="customer-search-suggestions" role="listbox" className="customer-search-results">
            {searchSuggestions.map(suggestion => <button key={suggestion.key} type="button" role="option" onClick={() => onSuggestionSelect?.(suggestion)}>
              <span className="customer-search-picture"><ProductImage src={suggestion.imageUrl ?? null} name={suggestion.label} /></span>
              <span><strong>{suggestion.label}</strong>{suggestion.detail && <small>{suggestion.detail}</small>}</span>
            </button>)}
          </div>}
          {suggesting && searchSuggestions.length === 0 && <div id="customer-search-suggestions" role="status" className="customer-search-results customer-search-none">
            {suggestionsPending ? <small>{t('home.productsLoading')}</small> : <>
              <SearchX size={27} aria-hidden="true" />
              <strong>{t('header.noMatches')}</strong>
              <small>{t('header.noMatchesHint')}</small>
            </>}
          </div>}
        </form>
        <div className="fm-header-actions">
          <LanguageSwitch />
          {openCart && <button type="button" className="customer-header-action fm-cart-trigger" aria-label={cartCount === null ? t('header.chooseStoreForCart') : t('header.openCart', { quantity: cartCount })} onClick={openCart}>
            <ShoppingCart size={22} aria-hidden="true" />{cartCount !== null && cartCount > 0 && <span className="customer-header-count">{cartCount}</span>}
          </button>}
          {user && <NotificationBell />}
          <div className="customer-header-account">{user ? <AvatarDropdown user={user} onProfile={onProfile || onLogin} onLogout={onLogout} /> : <button type="button" onClick={onLogin} className="customer-sign-in">{t('common.signIn')}</button>}</div>
          {onToggleMenu && <button type="button" className="customer-header-menu" aria-label={t(menuOpen ? 'header.closeMenu' : 'header.openMenu')} aria-expanded={menuOpen} onClick={() => onToggleMenu()}>{menuOpen ? <X size={22} /> : <Menu size={22} />}</button>}
        </div>
      </header>
    </div>
  </>);
}
