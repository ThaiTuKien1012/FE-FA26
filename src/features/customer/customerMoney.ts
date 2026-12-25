import type { Placement, PromotionOffer, StoreProduct } from './customer.types';
import { formatWholeVnd } from '../../utils/money';

export function formatCustomerMoney(value: number | null | undefined): string {
  return value == null ? 'Price unavailable' : formatWholeVnd(value);
}

export function customerProductPrice(product: StoreProduct): number {
  return product.promotion?.promotionalPrice ?? product.sellingPrice;
}

/** The bundle offer, only when it can apply: the cart gives it to complete bundles alone. */
export function customerBundleOffer(placement: Placement): PromotionOffer | undefined {
  return placement.promotion && placement.products.every(product => product.availability === 'AVAILABLE') ? placement.promotion : undefined;
}

export function customerBundlePrice(placement: Placement): number | null {
  if (!placement.products.length) return null;
  return customerBundleOffer(placement)?.promotionalPrice ?? placement.products.reduce((sum, product) => sum + product.sellingPrice, 0);
}
