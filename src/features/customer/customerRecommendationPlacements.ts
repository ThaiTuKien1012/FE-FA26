import type { PlacedProduct, Placement, StoreHome, StoreProduct } from './customer.types';

/**
 * Which active-layout placements (GET /api/storefront/{slug}/home) each customer surface shows.
 * F09 decides visibility and order; these helpers only select, dedupe and cap. Nothing is ranked,
 * invented or rebuilt from the catalogue.
 *
 * `anchorProductId` comes from BE DEC-20261130-05 (not on every backend yet). An absent and a null
 * anchor are treated the same: the block then falls back to "the block contains the product".
 */

/** Source caps from the owner-approved placement rules. */
export const RECOMMENDATION_CAPS = { BANNER: 3, BUNDLE_BLOCKS: 4, CROSS_SELL: 8, FBT: 8 } as const;

const placementsOf = (home: StoreHome | undefined, type: Placement['type']) =>
  (home?.zones ?? []).flatMap(zone => zone.placements.filter(placement => placement.type === type));

export const anchorOf = (placement: Placement): number | null =>
  typeof placement.anchorProductId === 'number' ? placement.anchorProductId : null;

const contains = (placement: Placement, productIds: ReadonlySet<number>) =>
  placement.products.some(product => productIds.has(product.productId));

/** A CROSS_SELL block belongs to these products when its anchor is one of them, or, without an anchor, when it contains one. */
export function crossSellMatches(placement: Placement, productIds: ReadonlySet<number>): boolean {
  const anchor = anchorOf(placement);
  return anchor !== null ? productIds.has(anchor) : contains(placement, productIds);
}

/** Products of the given blocks in response order, without the excluded ids, without repeats, capped. */
function collect(blocks: Placement[], exclude: ReadonlySet<number>, cap: number, keep: (product: StoreProduct) => boolean = () => true) {
  const seen = new Set(exclude);
  const products: PlacedProduct[] = [];
  for (const block of blocks) for (const product of block.products) {
    if (seen.has(product.productId) || !keep(product)) continue;
    seen.add(product.productId);
    products.push({ product, placement: block });
    if (products.length === cap) return products;
  }
  return products;
}

/** Store page: featured products of the BANNER blocks (at most 3). */
export function featuredBannerProducts(home: StoreHome | undefined): PlacedProduct[] {
  return collect(placementsOf(home, 'BANNER'), new Set(), RECOMMENDATION_CAPS.BANNER);
}

/** An issued key identifies a valid block even if F09 hides some or all of its products. */
export const isCombo = (placement: Placement) => placement.type === 'BUNDLE' && (placement.products.length >= 2 || Boolean(placement.bundleKey));

/** Store page: BUNDLE blocks shown as combos, including valid blocks with one public member (at most 4). */
export function storeCombos(home: StoreHome | undefined): Placement[] {
  return placementsOf(home, 'BUNDLE').filter(isCombo).slice(0, RECOMMENDATION_CAPS.BUNDLE_BLOCKS);
}

/** Some public layouts expose a bought-together selection as separate one-product blocks. */
function fbtGroups(home: StoreHome | undefined): Placement[][] {
  const blocks = placementsOf(home, 'FBT');
  if (blocks.length > 1 && blocks.every(block => block.products.length === 1)) {
    return [blocks];
  }
  return blocks.map(block => [block]);
}

/** Product detail "Frequently Bought Together": other products of the FBT blocks that contain this product. */
export function productFbt(home: StoreHome | undefined, productId: number): PlacedProduct[] {
  const self = new Set([productId]);
  const groups = fbtGroups(home).filter(blocks => blocks.some(block => contains(block, self)));
  return collect(groups.flat(), self, RECOMMENDATION_CAPS.FBT);
}

/** Product detail "You May Also Like": CROSS_SELL blocks whose anchor is this product (fallback: containing it). */
export function productCrossSell(home: StoreHome | undefined, productId: number): PlacedProduct[] {
  const self = new Set([productId]);
  return collect(placementsOf(home, 'CROSS_SELL').filter(block => crossSellMatches(block, self)), self, RECOMMENDATION_CAPS.CROSS_SELL);
}

/** Product detail: show only combinations with another visible item; a one-item block repeats the product being viewed. */
export function productCombos(home: StoreHome | undefined, productId: number): Placement[] {
  const self = new Set([productId]);
  return placementsOf(home, 'BUNDLE').filter(block => isCombo(block) && contains(block, self)
    && block.products.some(product => product.productId !== productId)).slice(0, RECOMMENDATION_CAPS.BUNDLE_BLOCKS);
}

/** Cart "You May Also Need": CROSS_SELL anchored on (fallback: containing) a cart product; never a cart product; sellable only. */
export function cartCrossSell(home: StoreHome | undefined, cartProductIds: Iterable<number>): PlacedProduct[] {
  const inCart = new Set(cartProductIds);
  if (!inCart.size) return [];
  return collect(placementsOf(home, 'CROSS_SELL').filter(block => crossSellMatches(block, inCart)), inCart,
    RECOMMENDATION_CAPS.CROSS_SELL, product => product.availability === 'AVAILABLE');
}

export type CartFbtSuggestion = PlacedProduct & { trigger: StoreProduct };

/**
 * Cart: one compact FBT suggestion. The first FBT block (response order) that contains a cart product
 * gives its first sellable product that is not in the cart and not already suggested.
 */
export function cartFbtSuggestion(home: StoreHome | undefined, cartProductIds: Iterable<number>, alreadySuggested: Iterable<number> = []): CartFbtSuggestion | null {
  const inCart = new Set(cartProductIds);
  const skip = new Set([...inCart, ...alreadySuggested]);
  for (const blocks of fbtGroups(home)) {
    const trigger = blocks.flatMap(block => block.products).find(product => inCart.has(product.productId));
    if (!trigger) continue;
    for (const block of blocks) {
      const product = block.products.find(item => !skip.has(item.productId) && item.availability === 'AVAILABLE');
      if (product) return { trigger, product, placement: block };
    }
  }
  return null;
}
