import { customerApi, type createCustomerApi } from './customer.api';
import type { CartView, StoreSummary } from './customer.types';

export type CustomerCartsOverview = {
  carts: CartView[];
  stores: StoreSummary[];
  failedStores: StoreSummary[];
};

type CartReader = Pick<ReturnType<typeof createCustomerApi>, 'stores' | 'getCart'>;

export async function loadCustomerCartsOverview(signal: AbortSignal, reader: CartReader = customerApi): Promise<CustomerCartsOverview> {
  const stores = await reader.stores(signal);
  const responses = await Promise.allSettled(stores.map(store => reader.getCart(store.storeSlug, signal)));
  const carts: CartView[] = [];
  const failedStores: StoreSummary[] = [];
  responses.forEach((result, index) => {
    if (result.status === 'fulfilled') carts.push(result.value);
    else if (!signal.aborted) failedStores.push(stores[index]);
  });
  return { carts, stores, failedStores };
}

export const nonEmptyCustomerCarts = (overview: CustomerCartsOverview | undefined) =>
  overview?.carts.filter(cart => cart.items.length > 0) ?? [];

export const customerCartsItemCount = (carts: CartView[]) =>
  carts.reduce((total, cart) => total + cart.items.reduce((count, line) => count + line.quantity, 0), 0);
