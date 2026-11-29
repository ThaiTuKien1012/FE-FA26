import type { StoreHome } from './customer.types';

/** Only other products in the same public layout block are companions.
 * This is a Store-curated grouping, not a new related-products endpoint. */
export function customerCompanions(home: StoreHome, productId: number): StoreHome {
  return { ...home, zones: home.zones
    .filter(zone => zone.name === 'CROSS_SELL' || zone.name === 'FBT')
    .map(zone => ({ ...zone, placements: zone.placements
      .filter(block => block.products.some(product => product.productId === productId))
      .map(block => ({ ...block, products: block.products.filter(product => product.productId !== productId) }))
      .filter(block => block.products.length > 0) }))
    .filter(zone => zone.placements.length > 0), catalog: [] };
}
