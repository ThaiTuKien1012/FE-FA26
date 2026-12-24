import { Fragment, type ReactNode } from 'react';
import type { HighlightKey, StoreProduct } from '../customer.types';
import { containerClass, SectionHeading } from './CustomerCommerce';

/** Cold-start sections above the catalogue. The caller supplies the product card, so cart and navigation stay as they are. */
export function CustomerHighlights<T extends StoreProduct>({ id, sections, card, homepage = false }: {
  id: string;
  sections: { key: HighlightKey; title: string; products: T[] }[];
  card: (product: T) => ReactNode;
  homepage?: boolean;
}) {
  if (!sections.length) return null;
  return <section id={id} className={homepage ? 'customer-highlights freshora-highlights' : `${containerClass} customer-highlights py-6`} aria-label="Picks for today">
    {sections.map(section => <div key={section.key} data-highlight={section.key} className={homepage ? `${containerClass} freshora-shell freshora-products` : 'mb-8 last:mb-0'}>
      {homepage ? <div className="freshora-section-heading"><h2 id={`${id}-${section.key}`}>{section.title}</h2></div> : <SectionHeading id={`${id}-${section.key}`} title={section.title} />}
      <div className={homepage ? 'fm-products-grid customer-product-grid freshora-products-grid' : 'customer-product-grid'}>{section.products.map(product => <Fragment key={`${(product as { storeSlug?: string }).storeSlug ?? ''}/${product.productId}`}>{card(product)}</Fragment>)}</div>
    </div>)}
  </section>;
}
