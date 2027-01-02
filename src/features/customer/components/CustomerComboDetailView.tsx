import { useTranslate } from '../../../i18n/LanguageProvider';
import type { PlainKey } from '../../../i18n/translate';
import { CustomerSurface } from './CustomerSurface';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, CircleAlert, PackageOpen, ShoppingBag } from 'lucide-react';
import { CustomerComboTotal, CustomerComboWas } from './CustomerCardPrice';
import { CustomerOfferDetails } from './CustomerOfferDetails';
import type { CustomerNavigation } from '../customerNavigation';
import { placementInteractionSource, recordCustomerInteraction, type InteractionSource, type OpenCustomerBundle, type OpenCustomerProduct } from '../customerInteractions';
import { customerApi } from '../customer.api';
import { customerComboPrice, useCustomerMoney } from '../customerMoney';
import { isCombo } from '../customerRecommendationPlacements';
import { useCustomerCart } from '../hooks/useCustomerCart';
import { useCustomerResource } from '../hooks/useCustomerResource';
import { CustomerHeader } from './CustomerHeader';
import { CustomerCartDialog } from './CustomerCartDialog';
import { CustomerComboNotice } from './CustomerComboNotice';
import { CustomerHomeBundles } from './CustomerHomeBundles';
import { StoreImage, IndustryIcon } from './CustomerMedia';
import { comboTitle } from './CustomerPlacementModules';
import { containerClass } from './CustomerCommerce';
import '../customer-shopping.css';
import '../customer-combo.css';
import { offerEnds, offerReadDelay, serverNow } from '../offerClock';

type Props = CustomerNavigation & { storeSlug: string; blockNo: number; interactionSource?: InteractionSource; onProduct: OpenCustomerProduct; onBundle: OpenCustomerBundle };

export function CustomerComboDetailView({ storeSlug, blockNo, interactionSource, onProduct, onBundle, onStore, user, onLogin, onHome, onProfile, onLogout, onCart, onCartForStore }: Props) {
  const t = useTranslate();
  const money = useCustomerMoney();
  const home = useCustomerResource(useCallback(signal => customerApi.home(storeSlug, signal), [storeSlug]));
  const cart = useCustomerCart(storeSlug, user);
  const cartDialog = useRef<HTMLDialogElement>(null);
  const [notice, setNotice] = useState<{ components?: NonNullable<typeof cart.components>; error?: PlainKey } | null>(null);
  useEffect(() => {
    if (cart.notice === 'cart.updated' && cart.components) setNotice({ components: cart.components });
  }, [cart.notice, cart.components]);
  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(null), 9000);
    return () => window.clearTimeout(timeout);
  }, [notice]);
  const openQuickCart = () => {
    if (user?.role !== 'End-Customer') { (onCart ?? onLogin)(); return; }
    void cart.load();
    if (!cartDialog.current?.open) cartDialog.current?.showModal();
  };
  // A refresh that fails or is under way never takes away the combo that the customer is looking at.
  const view = home.data ?? home.last;
  const combos = view?.zones.flatMap(zone => zone.name === 'BUNDLE' ? zone.placements.filter(isCombo) : []) ?? [];
  const placement = combos.find(item => item.blockNo === blockNo);
  const otherBundles = combos.filter(item => item.blockNo !== blockNo);
  const reload = home.reload;
  const offerReads = useRef({ last: -Infinity, byEnd: new Map<number, number>() });
  // Without this combo the page shows no price at all.
  const ends = (placement ? offerEnds(combos) : []).join();
  useEffect(() => {
    if (home.loading || !ends) return;
    const reads = offerReads.current, times = ends.split(',').map(Number);
    const delay = offerReadDelay(times, serverNow(), performance.now() - reads.last, reads.byEnd);
    if (delay === undefined) return;
    const due = performance.now() + delay;
    let timer: number;
    const wait = () => {
      const remaining = due - performance.now();
      if (remaining > 0) { timer = window.setTimeout(wait, Math.min(remaining, 2147483647)); return; }
      reads.last = performance.now();
      for (const end of times) if (end <= serverNow()) reads.byEnd.set(end, (reads.byEnd.get(end) ?? 0) + 1);
      reload();
    };
    wait();
    return () => window.clearTimeout(timer);
  }, [ends, reload, home.loading]);
  const products = placement?.products ?? [];
  const available = products.filter(product => product.availability === 'AVAILABLE').length;
  const price = placement && customerComboPrice(placement);
  const title = comboTitle(products, t);
  const addCombo = () => {
    if (!user) { onLogin(); return; }
    setNotice(null);
    if (placement?.bundleKey) void cart.mutate({ kind: 'bundle', bundleKey: placement.bundleKey }).then(error => {
      if (error?.code === 'BUNDLE_UNAVAILABLE') home.reload();
      if (error) setNotice({ error: error.code === 'BUNDLE_UNAVAILABLE' ? 'combo.errorChanged'
        : error.code === 'BUNDLE_ADD_REJECTED' ? 'combo.errorStock'
        : error.code === 'CART_VERSION_CONFLICT' ? 'combo.errorCart'
        : 'combo.error' });
    });
  };
  const displayedSource = placementInteractionSource(storeSlug, placement);
  // A refresh may resolve the same block number from a different revision.
  const source = interactionSource && interactionSource.interactionKey !== displayedSource?.interactionKey ? undefined : displayedSource;
  const openProduct = (productId: number) => {
    const productSource = source && placementInteractionSource(storeSlug, placement, productId);
    recordCustomerInteraction(user, 'CLICK', productSource);
    onProduct(productId, productSource);
  };

  return <CustomerSurface industry={view?.store.industry} className="customer-shopping customer-combo-detail">
    {notice && <CustomerComboNotice components={notice.components} error={notice.error} products={products} storeName={view?.store.name ?? t('common.thisStore')} onDismiss={() => setNotice(null)} onCart={() => { setNotice(null); (onCart ?? openQuickCart)(); }} />}
    <a className="customer-skip" href="#combo-main">{t('combo.skip')}</a>
    <CustomerHeader storeSlug={storeSlug} onStore={onStore} cartCount={cart.count} openCart={openQuickCart} onLogin={onLogin} onHome={onHome}
      user={user} onProfile={onProfile} onLogout={onLogout} />
    <main id="combo-main" className={`${containerClass} customer-combo-main`}>
      <button className="customer-combo-back" onClick={() => onStore(storeSlug)}><ArrowLeft size={17} /> {t('combo.backTo', { store: view?.store.name ?? t('common.store') })}</button>
      {home.loading && !view && <p role="status" className="customer-loading">{t('combo.loading')}</p>}
      {home.error && <div className="customer-notice" role="alert">{t(view ? 'combo.refreshFailed' : 'combo.failed')} <button onClick={home.reload}>{t('common.tryAgain')}</button></div>}
      {view && !placement && <div className="customer-combo-unavailable"><PackageOpen size={35} /><h1>{t('combo.gone')}</h1><p>{t('combo.goneHint')}</p><button onClick={() => onStore(storeSlug)}>{t('combo.exploreStore')} <ArrowRight size={17} /></button></div>}
      {placement && <>
        <div className="customer-combo-heading"><span>{t('combo.eyebrow', { store: view?.store.name ?? '' })}</span><h1>{title}</h1><p>{t('combo.picked', { amount: products.length })}</p></div>
        <div className="customer-combo-layout">
          <div className="customer-combo-gallery">{products.map(product => <button key={product.productId} className="customer-combo-gallery-item" onClick={() => openProduct(product.productId)} aria-label={t('product.view', { name: product.name })}>
            <span className="customer-combo-gallery-photo"><StoreImage src={product.imageUrl} alt="" className="size-full object-contain" fallback={<IndustryIcon size={48} />} /></span>
            <strong>{product.name}</strong>
          </button>)}</div>
          <div className="customer-combo-info">
            <span className="customer-combo-store">{t('combo.from', { store: view?.store.name ?? '' })}</span>
            <h2>{t('combo.contents')}</h2>
            <ul>{products.map(product => <li key={product.productId}><button onClick={() => openProduct(product.productId)}>{product.availability === 'AVAILABLE' && '1 × '}{product.name}</button><span>{money(product.sellingPrice)}</span>{product.availability !== 'AVAILABLE' && <small>{t('common.outOfStock')}</small>}</li>)}</ul>
            {price && <>
              <CustomerComboTotal price={price} className="customer-combo-total" label="combo.price" />
              {/* A combo offer also has a period; product promotions have their own on each product. */}
              {'offer' in price && price.before !== null ? <CustomerOfferDetails offer={price.offer} /> : <CustomerComboWas price={price} />}
            </>}
            <p className="customer-combo-stock">{available === products.length ? t('combo.allAvailable') : t('combo.someAvailable', { available, total: products.length })}</p>
            {cart.needsReload && <div className="customer-combo-cart-reload" role="alert"><CircleAlert size={18} aria-hidden="true" /><span>{t(cart.signInRequired ? 'combo.signInToContinue' : 'combo.refreshFirst')}</span><button type="button" onClick={cart.signInRequired ? onLogin : () => void cart.load()}>{t(cart.signInRequired ? 'common.signIn' : 'combo.refreshCart')}</button></div>}
            <button className="customer-combo-add" disabled={!placement.bundleKey || available === 0 || cart.blocked} onClick={() => { recordCustomerInteraction(user, 'ADD_TO_CART_CLICK', source); addCombo(); }}><ShoppingBag size={18} />{t(!placement.bundleKey ? 'combo.unavailable' : available === 0 ? 'common.outOfStock' : user ? 'combo.add' : 'combo.signInToAdd')}</button>
            <button className="customer-combo-store-button" onClick={() => onStore(storeSlug)}>{t('combo.exploreNamed', { store: view?.store.name ?? '' })} <ArrowRight size={17} /></button>
          </div>
        </div>
        {view && otherBundles.length > 0 && <section className="customer-combo-more" aria-labelledby="customer-combo-more-title">
          <div className="customer-combo-more-heading"><div><span>{t('combo.keepExploring')}</span><h2 id="customer-combo-more-title">{t('combo.more')}</h2></div><button onClick={() => onStore(storeSlug)}>{t('combo.exploreStore')} <ArrowRight size={17} /></button></div>
          <CustomerHomeBundles storeCart={cart} user={user} loading={home.loading} onLogin={onLogin} onReload={home.reload} bundles={[{ store: view.store, home: { ...view, zones: [{ name: 'BUNDLE', placements: otherBundles }] } }]}
            onBundle={(_, nextBlockNo, source) => onBundle(nextBlockNo, source)} onProduct={(_, productId, source) => onProduct(productId, source)} />
        </section>}
      </>}
    </main>
    <CustomerCartDialog user={user} dialogRef={cartDialog} storeName={view?.store.name ?? cart.cart?.store.name ?? t('common.yourStore')} state={cart} onLogin={onLogin} onFullCart={onCart} onNavigateCart={onCartForStore} />
  </CustomerSurface>;
}
