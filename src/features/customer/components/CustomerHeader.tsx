import { useState } from 'react';
import { ArrowRight, Heart, Menu, Search, SearchX, ShoppingCart, UserRound, X } from 'lucide-react';
import { APP_BRAND } from '../../../app/branding';
import { AppLogo } from '../../../components/common/AppLogo';
import { AvatarDropdown } from '../../../components/common/AvatarDropdown';
import type { AuthUser } from '../../../services/authService';
import { containerClass } from './CustomerCommerce';
import { ProductImage } from './CustomerMedia';
import '../customer-header-actions.css';

export interface CustomerSearchSuggestion {
  key: string;
  label: string;
  detail?: string;
  imageUrl?: string | null;
}

interface CustomerHeaderProps {
  query: string;
  setQuery?: (value: string) => void;
  onSearch?: () => void;
  savedCount: number;
  savedOnly: boolean;
  toggleSavedOnly?: () => void;
  cartCount: number | null;
  openCart?: () => void;
  onLogin: () => void;
  showSignInLabel?: boolean;
  onHome?: () => void;
  user?: AuthUser | null;
  onProfile?: () => void;
  onLogout?: () => void;
  menuOpen?: boolean;
  onToggleMenu?: () => void;
  english?: boolean;
  searchSuggestions?: CustomerSearchSuggestion[];
  onSuggestionSelect?: (suggestion: CustomerSearchSuggestion) => void;
}

export function CustomerHeader({ query, setQuery, onSearch, savedCount, savedOnly, toggleSavedOnly, cartCount, openCart, onLogin, showSignInLabel, onHome, user, onProfile, onLogout, menuOpen = false, onToggleMenu, english = true, searchSuggestions = [], onSuggestionSelect }: CustomerHeaderProps) {
  const [searchFocused, setSearchFocused] = useState(false);
  return (<>
      {searchFocused && <button type="button" tabIndex={-1} className="customer-search-backdrop" aria-label={english ? 'Close search suggestions' : 'Đóng gợi ý tìm kiếm'} onClick={() => { setSearchFocused(false); if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); }} />}
      <div className={`fm-topbar bg-[#088178] text-[10px] text-[#def3ed] max-[580px]:text-[8px] ${searchFocused ? 'customer-search-layer' : ''}`}>
        <div className={`${containerClass} flex min-h-8 items-center justify-between gap-5 max-[580px]:min-h-[30px] max-[580px]:gap-2`}>
          <span>{english ? 'Find something good, every day.' : 'Nhiều cửa hàng.'} <strong className="font-medium text-[#e4f0a2]">{english ? 'From stores you love.' : 'Mua sắm trong cùng một nơi.'}</strong></span>
          <span className="flex items-center gap-[13px] max-[580px]:text-[0px]">{english ? 'Discover more' : 'Khám phá sản phẩm'} <span className="rounded-full border border-white/30 px-[9px] py-px text-[8px] max-[580px]:text-[7px]">{english ? 'Shop now' : 'Cửa hàng'}</span></span>
        </div>
      </div>

      <div className={searchFocused ? 'customer-search-header-layer' : ''}>
      <header className={`fm-header ${setQuery ? '' : 'customer-header-compact'} ${containerClass} flex min-h-[88px] items-center gap-9 max-[1100px]:min-h-[82px] max-[1100px]:gap-6 max-[800px]:gap-[18px] max-[580px]:min-h-[122px] max-[580px]:flex-wrap max-[580px]:justify-between max-[580px]:gap-0 max-[580px]:py-4`}>
        <a href="/customer-home" onClick={event => { if (onHome) { event.preventDefault(); onHome(); } }} className="fm-logo inline-flex items-center gap-[9px] whitespace-nowrap text-[25px] tracking-[-1.2px] text-[#088178] max-[1100px]:gap-[7px] max-[1100px]:text-[23px] max-[800px]:text-[21px] max-[580px]:text-2xl max-[360px]:text-[21px]" aria-label={`${APP_BRAND.name} — ${english ? 'Home' : 'Trang chủ'}`}>
          <AppLogo className="fm-brand-symbol size-8 shrink-0 max-[800px]:size-7 max-[580px]:size-[29px]" /><strong className="font-[750]">{APP_BRAND.name}</strong>
        </a>
        {setQuery && <form className="fm-search relative flex h-11 min-w-0 flex-1 items-center gap-[11px] rounded-full border border-[#eceeee] bg-[#fafafa] p-[5px] pl-[18px] max-[800px]:gap-[7px] max-[800px]:pl-3 max-[580px]:order-3 max-[580px]:mt-[14px] max-[580px]:h-[38px] max-[580px]:basis-full" role="search" onFocus={() => setSearchFocused(true)} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setSearchFocused(false); }} onKeyDown={event => { if (event.key === 'Escape') { setSearchFocused(false); (event.currentTarget.querySelector('input') as HTMLInputElement | null)?.blur(); } }} onSubmit={event => { event.preventDefault(); onSearch?.(); setSearchFocused(false); }}>
          <Search size={18} className="shrink-0 text-[#929a9a] max-[580px]:size-[15px]" />
          <input className="w-full min-w-0 border-0 bg-transparent text-[11px] outline-none placeholder:text-[#9ba3a3] max-[800px]:text-[10px]" type="search" autoComplete="off" aria-label={english ? 'Search products' : 'Tìm sản phẩm'} aria-autocomplete="list" aria-controls="customer-search-suggestions" placeholder={english ? 'Search products and stores...' : 'Tìm sản phẩm...'} value={query} onChange={event => setQuery(event.target.value)} />
          <button className="flex items-center gap-3 rounded-full border-0 bg-[#088178] px-4 py-2 text-[10px] whitespace-nowrap text-white hover:bg-[#06685f] max-[800px]:gap-0 max-[800px]:p-2 max-[800px]:text-[0px] max-[580px]:gap-2 max-[580px]:px-[11px] max-[580px]:py-[6px] max-[580px]:text-[9px]" type="submit">{english ? 'Search' : 'Tìm kiếm'} <ArrowRight size={15} /></button>
          {searchFocused && query.trim() && searchSuggestions.length > 0 && <div id="customer-search-suggestions" role="listbox" className="absolute top-[calc(100%+8px)] right-0 left-0 z-50 overflow-hidden rounded-2xl border border-[#dfe8e3] bg-white py-2 shadow-[0_16px_40px_rgba(31,67,54,.16)]">
            {searchSuggestions.map(suggestion => <button key={suggestion.key} type="button" role="option" className="group flex w-full cursor-pointer items-center gap-3 border-0 bg-white px-4 py-2.5 text-left transition-colors hover:bg-[#eaf5ef] focus:bg-[#eaf5ef] focus:outline-none" onClick={() => onSuggestionSelect?.(suggestion)}>
              <span className="size-10 shrink-0 overflow-hidden rounded-lg border border-[#e5ebe7] bg-[#f7f9f7]"><ProductImage src={suggestion.imageUrl ?? null} name={suggestion.label} /></span>
              <span className="min-w-0"><strong className="block truncate text-xs text-[#24483b] group-hover:text-[#087568] group-focus:text-[#087568]">{suggestion.label}</strong>{suggestion.detail && <small className="mt-0.5 block truncate text-[10px] text-[#849087]">{suggestion.detail}</small>}</span>
            </button>)}
          </div>}
          {searchFocused && query.trim() && searchSuggestions.length === 0 && <div id="customer-search-suggestions" role="status" className="absolute top-[calc(100%+8px)] right-0 left-0 z-50 flex min-h-40 flex-col items-center justify-center rounded-2xl border border-[#dfe8e3] bg-white px-6 py-8 text-center shadow-[0_16px_40px_rgba(31,67,54,.16)]">
            <span className="grid size-14 place-items-center rounded-full bg-[#edf6f1] text-[#088178]"><SearchX size={27} aria-hidden="true" /></span>
            <strong className="mt-4 text-sm text-[#24483b]">{english ? 'No matching products' : 'Không tìm thấy sản phẩm phù hợp'}</strong>
            <small className="mt-1.5 text-[11px] text-[#7d8e86]">{english ? 'Try another product name or keyword.' : 'Hãy thử tìm bằng tên sản phẩm hoặc từ khóa khác.'}</small>
          </div>}
        </form>}
        <div className={`fm-header-actions flex items-center gap-4 max-[1100px]:gap-3 max-[800px]:gap-2 ${setQuery ? "" : "ml-auto"}`}>
          {(toggleSavedOnly || openCart) && <div className="customer-header-utilities" role="group" aria-label={english ? 'Shopping actions' : 'Thao tác mua sắm'}>
            {toggleSavedOnly && <button type="button" className={`customer-header-action fm-saved-trigger ${savedOnly ? 'is-active' : ''}`} aria-label={`${english ? 'Saved products' : 'Sản phẩm đã lưu'} (${savedCount})`} aria-pressed={savedOnly} onClick={toggleSavedOnly}>
              <Heart size={22} fill={savedOnly ? 'currentColor' : 'none'} />{savedCount > 0 && <span className="customer-header-count">{savedCount}</span>}
            </button>}
            {openCart && <button type="button" className="customer-header-action fm-cart-trigger" aria-label={cartCount === null ? (english ? 'Choose a store to view your cart' : 'Chọn cửa hàng để xem giỏ hàng') : `${english ? 'Open cart' : 'Mở giỏ hàng'} (${cartCount})`} onClick={openCart}>
              <ShoppingCart size={23} />{cartCount !== null && cartCount > 0 && <span className="customer-header-count">{cartCount}</span>}
            </button>}
          </div>}
          <div className="customer-header-account">{user ? <AvatarDropdown user={user} onProfile={onProfile || onLogin} onLogout={onLogout} /> : showSignInLabel ? <button type="button" aria-label={english ? 'Sign in' : 'Đăng nhập'} onClick={onLogin} className="customer-sign-in min-h-9 shrink-0 whitespace-nowrap rounded-full bg-[#088178] px-3 text-xs font-semibold text-white hover:bg-[#06685f]">{english ? 'Sign in' : 'Đăng nhập'}</button> : <button className="grid size-8 place-items-center rounded-full border border-[#d3e9df] bg-[#e3f0e6] text-[#088178] max-[580px]:size-7" onClick={onLogin} aria-label={english ? 'Sign in' : 'Đăng nhập'}><UserRound size={18} /></button>}</div>
          {onToggleMenu && <button className="customer-header-menu hidden items-center justify-center border-0 bg-transparent p-[5px] max-[580px]:flex" aria-label={english ? (menuOpen ? 'Close menu' : 'Open menu') : (menuOpen ? 'Đóng menu' : 'Mở menu')} aria-expanded={menuOpen} onClick={() => onToggleMenu?.()}>{menuOpen ? <X size={22} /> : <Menu size={22} />}</button>}
        </div>
      </header>
      </div>

  </>);
}
