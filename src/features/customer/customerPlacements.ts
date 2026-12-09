import type { PlacedProduct, Placement, StoreHome } from './customer.types';

export function placementProducts(home: StoreHome | undefined, type: Placement['type'], containingProductId?: number): PlacedProduct[] {
  const seen = new Set<number>();
  if (containingProductId !== undefined) seen.add(containingProductId);
  const products: PlacedProduct[] = [];

  for (const zone of home?.zones ?? []) {
    for (const placement of zone.placements) {
      if (placement.type !== type) continue;
      if (containingProductId !== undefined && !placement.products.some(product => product.productId === containingProductId)) continue;

      for (const product of placement.products) {
        if (seen.has(product.productId)) continue;
        seen.add(product.productId);
        products.push({ product, placement });
      }
    }
  }

  return products;
}
