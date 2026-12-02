import type { StoreHome } from './customer.types';
import type { StoreProduct } from './customer.types';

/** Cart suggestions come from CROSS_SELL blocks containing a cart product. */
export function cartCrossSellCompanions(home: StoreHome | undefined, cartProductIds: readonly number[]): StoreProduct[] {
  if (!home || !cartProductIds.length) return [];
  const inCart = new Set(cartProductIds);
  const seen = new Set<number>();
  const suggestions: StoreProduct[] = [];
  for (const zone of home.zones) {
    if (zone.name !== 'CROSS_SELL') continue;
    for (const block of zone.placements) {
      if (!block.products.some(product => inCart.has(product.productId))) continue;
      for (const product of block.products) {
        if (inCart.has(product.productId) || seen.has(product.productId) || product.availability !== 'AVAILABLE') continue;
        seen.add(product.productId);
        suggestions.push(product);
      }
    }
  }
  return suggestions.slice(0, 4);
}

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
