import { useTranslate } from '../../../i18n/LanguageProvider';
import type { PlainKey } from '../../../i18n/translate';
import { ArrowRight, Check, CircleAlert, ShoppingBag, X } from 'lucide-react';
import type { BundleComponent, StoreProduct } from '../customer.types';
import { StoreImage } from './CustomerMedia';
import '../customer-combo-notice.css';

export function CustomerComboNotice({ components, error, products, storeName, onDismiss, onCart }: {
  components?: BundleComponent[];
  error?: PlainKey;
  products: StoreProduct[];
  storeName: string;
  onDismiss: () => void;
  onCart: () => void;
}) {
  const t = useTranslate();
  const added = components?.reduce((total, item) => total + item.added, 0) ?? 0;
  const requested = components?.reduce((total, item) => total + item.requested, 0) ?? 0;
  const partial = !error && added < requested;
  const addedIds = new Set(components?.filter(item => item.added > 0).map(item => item.productId) ?? []);
  const images = products.filter(product => addedIds.has(product.productId));
  const missing = components?.filter(item => item.added < item.requested)
    .map(item => products.find(product => product.productId === item.productId)?.name ?? t('combo.someItem')) ?? [];

  return <aside className={`customer-combo-notice ${error ? 'is-error' : partial ? 'is-partial' : ''}`} role={error || partial ? 'alert' : 'status'} aria-label={t('combo.update')}>
    <div className="customer-combo-notice-heading">
      <span className="customer-combo-notice-icon">{error || partial ? <CircleAlert size={20} aria-hidden="true" /> : <Check size={20} aria-hidden="true" />}</span>
      <div><strong>{t(error ? 'combo.notAddedTitle' : partial ? 'combo.partialTitle' : 'combo.addedTitle')}</strong>
        <p>{error ? t(error) : partial ? t('combo.partial', { added, requested }) : t('combo.addedFrom', { count: added, store: storeName })}</p></div>
      <button type="button" className="customer-combo-notice-close" aria-label={t('common.dismissNotification')} onClick={onDismiss}><X size={19} /></button>
    </div>
    {!error && images.length > 0 && <div className="customer-combo-notice-products" aria-label={t('combo.addedItems')}>
      <div className="customer-combo-notice-images">{images.map(product => <span key={product.productId} title={product.name}><StoreImage src={product.imageUrl} alt={product.name} className="size-full object-contain" fallback={<ShoppingBag size={20} aria-hidden="true" />} /></span>)}</div>
    </div>}
    {partial && missing.length > 0 && <p className="customer-combo-notice-missing"><strong>{t('combo.notAdded')}</strong> {missing.join(', ')}</p>}
    <div className="customer-combo-notice-actions"><button type="button" onClick={onDismiss}>{t('common.continueShopping')}</button><button type="button" onClick={onCart}><ShoppingBag size={17} aria-hidden="true" /> {t('common.viewCart')} <ArrowRight size={16} aria-hidden="true" /></button></div>
  </aside>;
}
