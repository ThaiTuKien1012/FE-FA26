import { useTranslate } from '../../../i18n/LanguageProvider';
import type { StoreSummary } from '../customer.types';
import { StoreImage, IndustryIcon } from './CustomerMedia';

/** The Store's own icon; a Store icon placeholder when it has none or the image does not load. */
export function CustomerStoreLogo({ store, className = '' }: { store: Pick<StoreSummary, 'iconUrl' | 'name' | 'industry'>; className?: string }) {
  const t = useTranslate();
  return <StoreImage key={store.iconUrl} src={store.iconUrl} alt={t('common.logoFor', { name: store.name })}
    className={`shrink-0 select-none object-contain ${className}`}
    fallback={<span aria-hidden="true" className={`grid shrink-0 place-items-center rounded-lg bg-[var(--shop-tint)] text-[var(--shop-deep)] ${className}`}><IndustryIcon industry={store.industry} size={22} /></span>} />;
}
