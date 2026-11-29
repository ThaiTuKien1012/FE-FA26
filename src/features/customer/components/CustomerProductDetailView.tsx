import { useCallback, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Heart, Minus, Plus, ShoppingCart, Store } from 'lucide-react';
import { CustomerApiError, customerApi, isStoreSlug } from '../customer.api';
import { formatCustomerMoney as money } from '../customerMoney';
import { unitLabel } from '../data/customerLocale';
import { useCustomerCart } from '../hooks/useCustomerCart';
import { useCustomerResource } from '../hooks/useCustomerResource';
import { useSavedCustomerProducts } from '../hooks/useSavedCustomerProducts';
import { CustomerCartDialog } from './CustomerCartDialog';
import { CustomerHeader } from './CustomerHeader';
import { CustomerRefreshButton } from './CustomerRefreshButton';
import { CustomerRecommendations } from './CustomerRecommendations';
import { ProductImage } from './CustomerMedia';
import { containerClass, ProductCard } from './CustomerCommerce';
import { type CustomerNavigation, StoreMessage } from './CustomerStorefrontView';

interface Props extends CustomerNavigation {
  storeSlug: string | null;
  productId: string | null;
  onProduct: (id: number) => void;
}

export function CustomerProductDetailView({ storeSlug, productId, user, onBack, onHome, onStore,
  onLogin, onProfile, onLogout, onCart, onProduct }: Props & { onBack: () => void }) {
  const id = /^\d+$/.test(productId ?? '') ? Number(productId) : 0;
  const valid = isStoreSlug(storeSlug) && id > 0 && id <= 2147483647;
  const loadProduct = useCallback((signal: AbortSignal) => valid && storeSlug
    ? customerApi.product(storeSlug, id, signal) : Promise.reject(new CustomerApiError(404)), [valid, storeSlug, id]);
  const stores = useCustomerResource(customerApi.stores);
  const result = useCustomerResource(loadProduct);
  const product = result.data;
  const loadHome = useCallback((signal: AbortSignal) => product && storeSlug ? customerApi.home(storeSlug, signal) : Promise.resolve(undefined), [Boolean(product), storeSlug]);
  const home = useCustomerResource(loadHome);
  const cart = useCustomerCart(product && storeSlug ? storeSlug : '', user);
  const storeName = stores.data?.find(store => store.storeSlug === storeSlug)?.name ?? cart.cart?.store.name ?? 'Cửa hàng';
  const { saved, toggle } = useSavedCustomerProducts();
  const savedKey = `${storeSlug}/${id}`;
  const [quantity, setQuantity] = useState(1);
  const dialog = useRef<HTMLDialogElement>(null);
  const openCart = () => { if (!user) onLogin(); else { void cart.load(); dialog.current?.showModal(); } };
  return <div className="customer-shopping customer-product-detail bg-[#f7f9f7]" lang="vi">
    <CustomerHeader query="" savedCount={saved.length} savedOnly={false} cartCount={cart.count} openCart={product ? openCart : onCart}
      onHome={onHome} onLogin={onLogin} user={user} onProfile={onProfile} onLogout={onLogout} showSignInLabel />
    <main className={`${containerClass} py-6 pb-16`}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <button onClick={onBack} className="customer-text-button"><ArrowLeft size={15} />Quay lại</button>
        <CustomerRefreshButton loading={result.loading || home.loading || stores.loading}
          onRefresh={() => { result.reload(); home.reload(); stores.reload(); }} />
      </div>
      {result.loading && <p role="status">Đang tải sản phẩm…</p>}
      {result.error && <StoreMessage
        text={result.error.status === 404 ? 'Không tìm thấy sản phẩm tại cửa hàng này.' : result.error.message}
        retry={result.error.status === 404 ? undefined : result.reload} />}
      {product && <>
        <nav aria-label="Đường dẫn" className="mb-5 flex flex-wrap items-center gap-2 text-xs text-[#718378]">
          <button onClick={() => onStore(storeSlug)} className="hover:text-[#088178]">{storeName}</button><span>/</span><span>{product.name}</span>
        </nav>
        <div className="customer-detail-title mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>{product.category?.name && <p className="text-xs font-medium text-[#088178]">{product.category.name}</p>}
            <h1 className="mt-1 text-3xl font-semibold tracking-tight max-[580px]:text-2xl">{product.name}</h1></div>
          <button onClick={() => toggle(savedKey)} aria-pressed={saved.includes(savedKey)} className="flex items-center gap-2 rounded-full border border-[#e2ebe5] bg-white px-4 py-2 text-xs text-[#657a6b]">
            <Heart size={16} fill={saved.includes(savedKey) ? 'currentColor' : 'none'} />{saved.includes(savedKey) ? 'Đã lưu' : 'Lưu sản phẩm'}
          </button>
        </div>
        <div className="grid grid-cols-[minmax(0,1.05fr)_minmax(330px,.95fr)] gap-5 max-[900px]:grid-cols-1">
          <section className="rounded-2xl border border-[#e8eeea] bg-white p-5 max-[580px]:p-3" aria-label="Ảnh sản phẩm">
            <div className="grid min-h-[465px] place-items-center rounded-xl bg-[#f6f8f6] p-10 max-[580px]:min-h-[320px] max-[580px]:p-6">
              <ProductImage src={product.imageUrl} name={product.name} className="max-h-[410px] w-full object-contain max-[580px]:max-h-[290px]" />
            </div>
          </section>
          <section className="customer-detail-info space-y-4" aria-label="Thông tin mua hàng">
            <div className="rounded-2xl border border-[#e8eeea] bg-white p-6 max-[580px]:p-5">
              <div className="rounded-xl bg-[#fff3f0] p-5">
                <strong className="text-4xl font-bold tracking-tight text-[#dd5947] max-[580px]:text-3xl">{money(product.sellingPrice)}</strong>
                <p className="mt-2 text-xs text-[#9b746c]">Giá theo {unitLabel(product.unit)}</p>
              </div>
              <p className="mt-5 rounded-xl border border-[#e2ebe5] p-4 text-sm text-[#146b52]">{product.availability === 'AVAILABLE' ? 'Còn hàng' : 'Hết hàng'}</p>
              <div className="mt-6 flex flex-wrap items-center gap-3"><span className="text-sm font-medium">Số lượng</span>
                <div className="flex items-center overflow-hidden rounded-lg border border-[#dce6df]">
                  <button onClick={() => setQuantity(quantity - 1)} disabled={quantity <= 1} className="p-3 disabled:opacity-40" aria-label="Giảm số lượng"><Minus size={16} /></button>
                  <span className="min-w-10 text-center text-sm font-semibold">{quantity}</span>
                  <button onClick={() => setQuantity(quantity + 1)} disabled={quantity >= 99 || product.availability !== 'AVAILABLE'} className="p-3 disabled:opacity-40" aria-label="Tăng số lượng"><Plus size={16} /></button>
                </div>
              </div>
              <div className="mt-6 grid grid-cols-[1fr_auto] gap-3 max-[580px]:grid-cols-1">
                <button onClick={() => user ? void cart.mutate({ kind: 'add', productId: id, quantity }) : onLogin()}
                  disabled={product.availability !== 'AVAILABLE' || cart.blocked || result.loading}
                  className="flex min-h-13 items-center justify-center gap-2 rounded-xl bg-[#088178] px-6 text-sm font-semibold text-white hover:bg-[#066c66] disabled:opacity-50"><ShoppingCart size={18} />Thêm vào giỏ</button>
                <button onClick={openCart} className="flex min-h-13 items-center justify-center gap-2 rounded-xl border border-[#088178] px-5 text-sm font-semibold text-[#088178] hover:bg-[#f1faf6]">Xem giỏ <ArrowRight size={16} /></button>
              </div>
              {cart.message && <p className="mt-3 text-xs text-[#167c63]" role="status">{cart.message}</p>}
            </div>
            <button onClick={() => onStore(storeSlug)} className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#d6e7dd] py-3 text-sm font-medium text-[#088178] hover:bg-[#f2faf5]"><Store size={16} />Đến {storeName} <ArrowRight size={15} /></button>
          </section>
        </div>
        {product.description && <section className="mt-8 rounded-2xl border border-[#e8eeea] bg-white p-6 max-[580px]:p-5" aria-labelledby="product-details-title">
          <h2 id="product-details-title" className="text-xl font-semibold">Thông tin sản phẩm</h2>
          <p className="mt-4 whitespace-pre-line text-sm leading-6 text-[#65796d]">{product.description}</p>
        </section>}
        {home.error && <div className="mt-8"><StoreMessage text="Chưa tải được đề xuất từ cửa hàng." retry={home.reload} /></div>}
        {home.data?.fallbackType === null && <section className="mt-10" aria-label="Đề xuất đang hiển thị tại cửa hàng">
          <div className="customer-section-heading"><div><span className="customer-eyebrow">TIẾP TỤC KHÁM PHÁ</span><h2>Đề xuất từ {storeName}</h2></div></div>
          <CustomerRecommendations home={home.data} onProduct={onProduct}
            onStore={() => onStore(storeSlug)} card={item => <ProductCard key={item.productId} product={item} quantity={0}
              saved={saved.includes(`${storeSlug}/${item.productId}`)} onSave={() => toggle(`${storeSlug}/${item.productId}`)}
              onOpen={() => onProduct(item.productId)} />} />
        </section>}
        <CustomerCartDialog dialogRef={dialog} storeName={cart.cart?.store.name ?? storeName} state={cart} onLogin={onLogin} onFullCart={onCart} />
      </>}
    </main>
  </div>;
}
