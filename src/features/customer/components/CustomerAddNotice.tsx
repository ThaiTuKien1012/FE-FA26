import { useTranslate } from '../../../i18n/LanguageProvider';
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
  const t = useTranslate();
  return <aside className={`freshora-add-notice ${error ? 'is-error' : ''}`} role={error ? 'alert' : 'status'} aria-label={t(error ? 'notice.notAdded' : 'notice.added')}>
    <div className="freshora-add-notice-heading"><span className="freshora-add-notice-check">{error ? <X size={19} aria-hidden="true" /> : <Check size={19} aria-hidden="true" />}</span><strong>{t(error ? 'notice.notAddedTitle' : 'notice.addedTitle')}</strong><button type="button" className="freshora-add-notice-close" aria-label={t('common.dismissNotification')} onClick={onDismiss}><X size={19} /></button></div>
    <div className="freshora-add-notice-product"><div className="freshora-add-notice-image"><ProductImage src={imageUrl} name={name} /></div><div><strong>{name}</strong><span>{error ? t('notice.checkCart') : t('notice.addedCount', { count: quantity, store: storeName })}</span></div></div>
    <div className="freshora-add-notice-actions"><button type="button" onClick={onDismiss}>{t(error ? 'notice.keepShopping' : 'common.continueShopping')}</button><button type="button" onClick={onCart}><ShoppingBag size={17} aria-hidden="true" /> {t('common.viewCart')} <ArrowRight size={16} aria-hidden="true" /></button></div>
  </aside>;
}
