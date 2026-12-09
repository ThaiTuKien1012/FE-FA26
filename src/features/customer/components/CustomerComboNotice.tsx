import { ArrowRight, Check, CircleAlert, ShoppingBag, X } from 'lucide-react';
import type { BundleComponent, StoreProduct } from '../customer.types';
import { StoreImage } from './CustomerMedia';
import '../customer-combo-notice.css';

export function CustomerComboNotice({ components, error, products, storeName, onDismiss, onCart }: {
  components?: BundleComponent[];
  error?: string;
  products: StoreProduct[];
  storeName: string;
  onDismiss: () => void;
  onCart: () => void;
}) {
  const added = components?.reduce((total, item) => total + item.added, 0) ?? 0;
  const requested = components?.reduce((total, item) => total + item.requested, 0) ?? 0;
  const partial = !error && added < requested;
  const addedIds = new Set(components?.filter(item => item.added > 0).map(item => item.productId) ?? []);
  const images = products.filter(product => addedIds.has(product.productId));
  const missing = components?.filter(item => item.added < item.requested)
    .map(item => products.find(product => product.productId === item.productId)?.name ?? 'An item in this combo') ?? [];

  return <aside className={`customer-combo-notice ${error ? 'is-error' : partial ? 'is-partial' : ''}`} role={error || partial ? 'alert' : 'status'} aria-label="Combo cart update">
    <div className="customer-combo-notice-heading">
      <span className="customer-combo-notice-icon">{error || partial ? <CircleAlert size={20} aria-hidden="true" /> : <Check size={20} aria-hidden="true" />}</span>
      <div><strong>{error ? 'Couldn’t add this combo' : partial ? 'Some items couldn’t be added' : 'Combo added to your cart'}</strong>
        <p>{error ?? (partial ? `${added} of ${requested} items added to your cart.` : `${added} ${added === 1 ? 'item' : 'items'} added from ${storeName}.`)}</p></div>
      <button type="button" className="customer-combo-notice-close" aria-label="Dismiss notification" onClick={onDismiss}><X size={19} /></button>
    </div>
    {!error && images.length > 0 && <div className="customer-combo-notice-products" aria-label="Items added to your cart">
      <div className="customer-combo-notice-images">{images.map(product => <span key={product.productId} title={product.name}><StoreImage src={product.imageUrl} alt={product.name} className="size-full object-contain" fallback={<ShoppingBag size={20} aria-hidden="true" />} /></span>)}</div>
    </div>}
    {partial && missing.length > 0 && <p className="customer-combo-notice-missing"><strong>Not added:</strong> {missing.join(', ')}</p>}
    <div className="customer-combo-notice-actions"><button type="button" onClick={onDismiss}>Continue shopping</button><button type="button" onClick={onCart}><ShoppingBag size={17} aria-hidden="true" /> View cart <ArrowRight size={16} aria-hidden="true" /></button></div>
  </aside>;
}
