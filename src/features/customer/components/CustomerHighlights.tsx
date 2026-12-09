import { Fragment, type ReactNode } from 'react';
import type { HighlightKey, StoreProduct } from '../customer.types';
import { containerClass, SectionHeading } from './CustomerCommerce';

/** Cold-start sections above the catalogue. The caller supplies the product card, so cart and navigation stay as they are. */
export function CustomerHighlights<T extends StoreProduct>({ id, sections, card }: {
  id: string;
  sections: { key: HighlightKey; title: string; products: T[] }[];
  card: (product: T) => ReactNode;
}) {
  if (!sections.length) return null;
  return <section id={id} className={`${containerClass} customer-highlights py-6`} aria-label="Picks for today">
    {sections.map(section => <div key={section.key} data-highlight={section.key} className="mb-8 last:mb-0">
      <SectionHeading id={`${id}-${section.key}`} title={section.title} />
      <div className="customer-product-grid">{section.products.map(product => <Fragment key={`${(product as { storeSlug?: string }).storeSlug ?? ''}/${product.productId}`}>{card(product)}</Fragment>)}</div>
    </div>)}
  </section>;
}
