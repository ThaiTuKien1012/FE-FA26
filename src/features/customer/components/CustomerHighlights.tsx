import { useTranslate } from '../../../i18n/LanguageProvider';
import { Fragment, type ReactNode } from 'react';
import type { HighlightKey, StoreProduct } from '../customer.types';
import { containerClass } from './CustomerCommerce';
import { CustomerProductRow } from './CustomerProductRow';

/** Cold-start sections above the catalogue. The caller supplies the product card, so cart and navigation stay as they are. */
export function CustomerHighlights<T extends StoreProduct>({ id, sections, card, children }: {
  children?: ReactNode;
  id: string;
  sections: { key: HighlightKey; title: string; products: T[] }[];
  card: (product: T) => ReactNode;
}) {
  const t = useTranslate();
  if (!sections.length) return children ?? null;
  const render = (section: typeof sections[number]) => <div key={section.key} data-highlight={section.key} className={`${containerClass} freshora-shell freshora-products`}>
      <CustomerProductRow key={(section.products[0] as { storeSlug?: string } | undefined)?.storeSlug ?? ''} title={section.title}
        heading={<h2 id={`${id}-${section.key}`}>{section.title}</h2>} count={section.products.length}>
        {section.products.map(product => <Fragment key={`${(product as { storeSlug?: string }).storeSlug ?? ''}/${product.productId}`}>{card(product)}</Fragment>)}
      </CustomerProductRow>
    </div>;
  return <section id={id} className="customer-highlights freshora-highlights" aria-label={t('home.picks')}>
    {sections.filter(section => section.key !== 'NEW_ARRIVALS').map(render)}
    {children}
    {sections.filter(section => section.key === 'NEW_ARRIVALS').map(render)}
  </section>;
}
