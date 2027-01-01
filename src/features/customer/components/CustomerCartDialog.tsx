import { useTranslate } from '../../../i18n/LanguageProvider';
import { CustomerAmountRows } from './CustomerAmountRows';
import { useEffect, useState, type RefObject } from 'react';
import { ArrowRight, X } from 'lucide-react';
import type { AuthUser } from '../../../services/authService';
import type { useCustomerCart } from '../hooks/useCustomerCart';
import { useCustomerCartsOverview } from '../hooks/useCustomerCartsOverview';
import { customerCartPath } from '../customerRoutes';
import { customerCartsItemCount, nonEmptyCustomerCarts } from '../customerCartOverview';
import { useCustomerMoney } from '../customerMoney';
import { CustomerCartContents } from './CustomerCartContents';
import { CustomerCartsSummary } from './CustomerCartsSummary';
import '../customer-cart-dialog.css';

export function CustomerCartDialog({ dialogRef, storeName, state, user, onLogin, onFullCart, onNavigateCart }: {
  dialogRef: RefObject<HTMLDialogElement | null>;
  storeName: string;
  state: ReturnType<typeof useCustomerCart>;
  user?: AuthUser | null;
  onLogin: () => void;
  onFullCart?: () => void;
  onNavigateCart?: (storeSlug: string | null) => void;
}) {
  const t = useTranslate();
  const money = useCustomerMoney();
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const sync = () => setOpened(dialog.open);
    const observer = new MutationObserver(sync);
    observer.observe(dialog, { attributes: true, attributeFilter: ['open'] });
    sync();
    return () => observer.disconnect();
  }, [dialogRef]);
  const shopperId = user?.role === 'End-Customer' ? user.id : null;
  const overview = useCustomerCartsOverview(opened && shopperId !== null, shopperId);
  const carts = nonEmptyCustomerCarts(overview.data);
  const currentStoreSlug = state.cart?.store.storeSlug;
  const showOverview = carts.length > 1 || (carts.length === 1 && carts[0].store.storeSlug !== currentStoreSlug);
  // Lines that are already on screen stay there while the other Stores' carts are being read.
  const checking = opened && shopperId !== null && overview.loading && !state.cart?.items.length;
  const close = () => dialogRef.current?.close();
  const navigateCart = (storeSlug: string | null) => {
    close();
    if (onNavigateCart) onNavigateCart(storeSlug);
    else window.location.assign(customerCartPath(storeSlug));
  };
  const combinedSubtotal = overview.data?.failedStores.length === 0 && carts.every(cart => cart.subtotal !== null)
    ? carts.reduce((total, cart) => total + (cart.subtotal ?? 0), 0)
    : null;
  const combinedSavings = carts.reduce((total, cart) => total + (cart.savings ?? 0), 0);
  return <dialog ref={dialogRef} aria-labelledby="customer-cart-title"
    className={`fm-dialog fm-cart-dialog${showOverview ? ' is-multi-store' : ''}`}
    onClick={event => { if (event.target === event.currentTarget) close(); }}>
    <div className="fm-cart-dialog-header">
      <div><h2 id="customer-cart-title">{t('cart.yourCart')} {!showOverview && !state.signInRequired && <span>{state.count}</span>}</h2><p>{showOverview ? `${t('common.itemCount', { count: customerCartsItemCount(carts) })} · ${t('common.storeCount', { count: carts.length })}` : storeName}</p></div>
      <button type="button" autoFocus onClick={close} aria-label={t('cart.close')} className="fm-cart-dialog-close"><X size={21} /></button>
    </div>
    <div className="fm-cart-dialog-body">
      {checking ? <p role="status" className="customer-carts-loading">{t('cart.checking')}</p> : showOverview
        ? <CustomerCartsSummary carts={carts} onOpenCart={navigateCart} compact />
        : <CustomerCartContents user={user} state={state} onLogin={onLogin} showSubtotal={false} compact />}
      {overview.error && <p role="alert" className="customer-carts-load-error">{t('cart.checkFailed')} <button type="button" onClick={overview.reload}>{t('common.tryAgain')}</button></p>}
      {!!overview.data?.failedStores.length && <p role="alert" className="customer-carts-load-error">{t('cart.failedSome')} <button type="button" onClick={overview.reload}>{t('common.tryAgain')}</button></p>}
    </div>
    <div className="fm-cart-dialog-footer">
      {showOverview ? <div className="customer-carts-overview-footer">
        <CustomerAmountRows subtotal={combinedSubtotal} savings={combinedSavings} className="fm-cart-dialog-amount" />
        <div className="customer-carts-overview-total"><span>{t('common.amountToPay')}</span><strong>{combinedSubtotal === null ? t('common.unavailable') : money(combinedSubtotal)}</strong></div>
        <p className="customer-carts-checkout-note">{t('cart.separate')}</p>
      </div>
        : !state.signInRequired && state.cart && <><CustomerAmountRows subtotal={state.cart.subtotal} savings={state.cart.savings} className="fm-cart-dialog-amount" />
          <div className="fm-cart-dialog-subtotal"><span>{t('common.amountToPay')}</span><strong>{state.cart.subtotal === null ? t('common.unavailable') : money(state.cart.subtotal)}</strong></div></>}
      {!showOverview && onFullCart && <button type="button" onClick={() => { close(); onFullCart(); }} className="fm-cart-dialog-full-cart">{t('cart.viewFull')}<ArrowRight size={18} /></button>}
    </div>
  </dialog>;
}
