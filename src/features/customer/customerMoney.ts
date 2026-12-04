import type { Placement, StoreProduct } from './customer.types';
import { formatWholeVnd } from '../../utils/money';

export function formatCustomerMoney(value: number | null | undefined): string {
  return value == null ? 'Price unavailable' : formatWholeVnd(value);
}

export function customerProductPrice(product: StoreProduct): number {
  return product.promotion?.promotionalPrice ?? product.sellingPrice;
}

export function customerBundlePrice(placement: Placement): number | null {
  if (!placement.products.length) return null;
  if (placement.promotion && placement.products.every(product => product.availability === 'AVAILABLE')) {
    return placement.promotion.promotionalPrice;
  }
  return placement.products.reduce((sum, product) => sum + product.sellingPrice, 0);
}
