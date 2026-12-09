import { ArrowRight, Check, ShoppingBag, X } from 'lucide-react';
import { ProductImage } from './CustomerMedia';
import '../customer-add-notice.css';

export function CustomerAddNotice({ name, imageUrl, storeName, quantity, error = false, onDismiss, onCart }: {
  name: string;
  imageUrl: string | null;
  storeName: string;
  quantity: number;
  error?: boolean;
  onDismiss: () => void;
  onCart: () => void;
}) {
  return <aside className={`freshora-add-notice ${error ? 'is-error' : ''}`} role={error ? 'alert' : 'status'} aria-label={error ? 'Could not add item to cart' : 'Item added to cart'}>
    <div className="freshora-add-notice-heading"><span className="freshora-add-notice-check">{error ? <X size={19} aria-hidden="true" /> : <Check size={19} aria-hidden="true" />}</span><strong>{error ? 'Could not add to cart' : 'Added to your cart'}</strong><button type="button" className="freshora-add-notice-close" aria-label="Dismiss notification" onClick={onDismiss}><X size={19} /></button></div>
    <div className="freshora-add-notice-product"><div className="freshora-add-notice-image"><ProductImage src={imageUrl} name={name} english /></div><div><strong>{name}</strong><span>{error ? 'Please check your cart and try again.' : `${quantity} ${quantity === 1 ? 'item' : 'items'} added · ${storeName}`}</span></div></div>
    <div className="freshora-add-notice-actions"><button type="button" onClick={onDismiss}>{error ? 'Keep shopping' : 'Continue shopping'}</button><button type="button" onClick={onCart}><ShoppingBag size={17} aria-hidden="true" /> View cart <ArrowRight size={16} aria-hidden="true" /></button></div>
  </aside>;
}
