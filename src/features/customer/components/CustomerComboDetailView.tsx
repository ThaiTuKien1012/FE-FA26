import { useCallback } from 'react';
import { ArrowLeft, ArrowRight, PackageOpen, ShoppingBag } from 'lucide-react';
import type { CustomerNavigation } from './CustomerStorefrontView';
import { customerApi } from '../customer.api';
import { formatCustomerMoney } from '../customerMoney';
import { useCustomerCart } from '../hooks/useCustomerCart';
import { useCustomerResource } from '../hooks/useCustomerResource';
import { CustomerHeader } from './CustomerHeader';
import { CustomerHomeBundles } from './CustomerHomeBundles';
import { StoreImage } from './CustomerMedia';
import { containerClass } from './CustomerCommerce';
import { CUSTOMER_COPY } from '../data/customerLocale';
import '../customer-shopping.css';
import '../customer-combo.css';

type Props = CustomerNavigation & { storeSlug: string; blockNo: number; onProduct: (id: number) => void; onBundle: (blockNo: number) => void };

export function CustomerComboDetailView({ storeSlug, blockNo, onProduct, onBundle, onStore, user, onLogin, onHome, onProfile, onLogout, onCart }: Props) {
  const home = useCustomerResource(useCallback(signal => customerApi.home(storeSlug, signal), [storeSlug]));
  const cart = useCustomerCart(storeSlug, user);
  const placement = home.data?.zones.find(zone => zone.name === 'BUNDLE')?.placements.find(item => item.blockNo === blockNo);
  const otherBundles = home.data?.zones.flatMap(zone => zone.name === 'BUNDLE' ? zone.placements.filter(item => item.blockNo !== blockNo && item.products.length >= 2) : []) ?? [];
  const products = placement?.products ?? [];
  const available = products.filter(product => product.availability === 'AVAILABLE').length;
  const total = products.reduce((sum, product) => sum + product.sellingPrice, 0);
  const title = products.slice(0, 2).map(product => product.name).join(' + ') + (products.length > 2 ? CUSTOMER_COPY.moreItems(products.length - 2) : '');
  const addCombo = () => {
    if (!user) { onLogin(); return; }
    if (placement?.bundleKey) void cart.mutate({ kind: 'bundle', bundleKey: placement.bundleKey }).then(error => {
      if (error?.code === 'BUNDLE_UNAVAILABLE') home.reload();
    });
  };

  return <div className="customer-shopping customer-combo-detail" lang="vi">
    <a className="customer-skip" href="#combo-main">Bỏ qua đến combo</a>
    <CustomerHeader query="" savedCount={0} savedOnly={false} cartCount={cart.count} openCart={onCart} onLogin={onLogin} onHome={onHome}
      showSignInLabel user={user} onProfile={onProfile} onLogout={onLogout} />
    <main id="combo-main" className={`${containerClass} customer-combo-main`}>
      <button className="customer-combo-back" onClick={() => onStore(storeSlug)}><ArrowLeft size={17} /> Quay lại {home.data?.store.name ?? 'cửa hàng'}</button>
      {home.loading && <p role="status" className="customer-loading">Đang tải combo…</p>}
      {home.error && <div className="customer-notice" role="alert">Chưa tải được combo này. <button onClick={home.reload}>{CUSTOMER_COPY.tryAgain}</button></div>}
      {!home.loading && !home.error && (!placement || products.length < 2) && <div className="customer-combo-unavailable"><PackageOpen size={35} /><h1>Combo này không còn được bán</h1><p>Cửa hàng có thể đã thay đổi lựa chọn.</p><button onClick={() => onStore(storeSlug)}>Khám phá cửa hàng <ArrowRight size={17} /></button></div>}
      {placement && products.length >= 2 && <>
        <div className="customer-combo-heading"><span>MUA CÙNG NHAU · {home.data?.store.name}</span><h1>{title}</h1><p>{products.length} sản phẩm được chọn để dùng cùng nhau.</p></div>
        <div className="customer-combo-layout">
          <div className="customer-combo-gallery">{products.map(product => <button key={product.productId} className="customer-combo-gallery-item" onClick={() => onProduct(product.productId)} aria-label={CUSTOMER_COPY.viewProduct(product.name)}>
            <span className="customer-combo-gallery-photo"><StoreImage src={product.imageUrl} alt="" className="size-full object-contain" fallback={<PackageOpen size={34} aria-hidden="true" />} /></span>
            <strong>{product.name}</strong>
          </button>)}</div>
          <div className="customer-combo-info">
            <span className="customer-combo-store">TỪ {home.data?.store.name}</span>
            <h2>Sản phẩm trong combo</h2>
            <ul>{products.map(product => <li key={product.productId}><button onClick={() => onProduct(product.productId)}>{product.name}</button><span>{formatCustomerMoney(product.sellingPrice)}</span>{product.availability !== 'AVAILABLE' && <small>{CUSTOMER_COPY.outOfStock}</small>}</li>)}</ul>
            <div className="customer-combo-total"><span>{CUSTOMER_COPY.combinedPrice}</span><strong>{formatCustomerMoney(total)}</strong></div>
            <p className="customer-combo-stock">{available === products.length ? CUSTOMER_COPY.allItemsAvailable : CUSTOMER_COPY.itemsAvailable(available, products.length)}</p>
            {cart.message && <p className="customer-combo-message" role="status">{cart.message}</p>}
            {cart.components && <ul className="customer-combo-message" aria-label="Kết quả thêm combo">{cart.components.map(item => <li key={item.productId}>{item.added > 0 ? 'Đã thêm' : 'Chưa thêm'}: {products.find(product => product.productId === item.productId)?.name ?? 'Sản phẩm trong combo'} {item.added}/{item.requested}</li>)}</ul>}
            <button className="customer-combo-add" disabled={!placement.bundleKey || available === 0 || cart.blocked} onClick={addCombo}><ShoppingBag size={18} />{!placement.bundleKey ? 'Combo chưa khả dụng' : available === 0 ? 'Combo tạm hết hàng' : user ? 'Thêm cả combo' : 'Đăng nhập để thêm combo'}</button>
            <button className="customer-combo-store-button" onClick={() => onStore(storeSlug)}>Đến {home.data?.store.name} <ArrowRight size={17} /></button>
          </div>
        </div>
        {home.data && otherBundles.length > 0 && <section className="customer-combo-more" aria-labelledby="customer-combo-more-title">
          <div className="customer-combo-more-heading"><div><span>KHÁM PHÁ THÊM</span><h2 id="customer-combo-more-title">Combo khác của cửa hàng</h2></div><button onClick={() => onStore(storeSlug)}>Khám phá cửa hàng <ArrowRight size={17} /></button></div>
          <CustomerHomeBundles bundles={[{ store: home.data.store, home: { ...home.data, zones: [{ name: 'BUNDLE', placements: otherBundles }] } }]}
            onBundle={(_, nextBlockNo) => onBundle(nextBlockNo)} onProduct={(_, productId) => onProduct(productId)} />
        </section>}
      </>}
    </main>
  </div>;
}
