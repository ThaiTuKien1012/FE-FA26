import { Fragment, type ReactNode } from 'react';
import type { HighlightKey, StoreProduct } from '../customer.types';
import { containerClass, SectionHeading } from './CustomerCommerce';
import { CustomerProductRow } from './CustomerProductRow';

/** Cold-start sections above the catalogue. The caller supplies the product card, so cart and navigation stay as they are. */
export function CustomerHighlights<T extends StoreProduct>({ id, sections, card, homepage = false }: {
  id: string;
  sections: { key: HighlightKey; title: string; products: T[] }[];
  card: (product: T) => ReactNode;
  homepage?: boolean;
}) {
  if (!sections.length) return null;
  return <section id={id} className={homepage ? 'customer-highlights freshora-highlights' : `${containerClass} customer-highlights py-6`} aria-label="Picks for today">
    {sections.map(section => {
      const cards = section.products.map(product => <Fragment key={`${(product as { storeSlug?: string }).storeSlug ?? ''}/${product.productId}`}>{card(product)}</Fragment>);
      const headingId = `${id}-${section.key}`;
      return <div key={section.key} data-highlight={section.key} className={homepage ? `${containerClass} freshora-shell freshora-products` : 'mb-8 last:mb-0'}>
        {homepage ? <CustomerProductRow key={(section.products[0] as { storeSlug?: string } | undefined)?.storeSlug ?? ''} title={section.title} heading={<h2 id={headingId}>{section.title}</h2>} count={section.products.length}>{cards}</CustomerProductRow>
          : <><SectionHeading id={headingId} title={section.title} /><div className="customer-product-grid">{cards}</div></>}
      </div>;
    })}
  </section>;
}
