import { Fragment, type ReactNode } from 'react';
import type { HighlightKey, StoreProduct } from '../customer.types';
import { HIGHLIGHT_TITLES_EN } from '../customerHighlights';
import { containerClass, SectionHeading } from './CustomerCommerce';

/** Cold-start sections above the catalogue. The caller supplies the product card, so cart and navigation stay as they are. */
export function CustomerHighlights<T extends StoreProduct>({ id, sections, card, english = false }: {
  id: string;
  english?: boolean;
  sections: { key: HighlightKey; title: string; products: T[] }[];
  card: (product: T) => ReactNode;
}) {
  if (!sections.length) return null;
  return <section id={id} className={`${containerClass} customer-highlights py-6`} aria-label={english ? 'Picks for today' : 'Gợi ý hôm nay'}>
    {sections.map(section => <div key={section.key} data-highlight={section.key} className="mb-8 last:mb-0">
      <SectionHeading id={`${id}-${section.key}`} title={english ? HIGHLIGHT_TITLES_EN[section.key] : section.title} />
      <div className="customer-product-grid">{section.products.map(product => <Fragment key={`${(product as { storeSlug?: string }).storeSlug ?? ''}/${product.productId}`}>{card(product)}</Fragment>)}</div>
    </div>)}
  </section>;
}
