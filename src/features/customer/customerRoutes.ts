import { isStoreSlug } from './customer.api';

export function customerPath(slug: string | null, productId: string | null = null): string {
  if (!productId) return customerHomePath(slug);
  const path = `/product/${encodeURIComponent(productId)}`;
  return slug ? path + '?' + new URLSearchParams({ store: slug }) : path;
}

/** The customer home without a valid Store is the Store directory; it never opens a Store by itself. */
export function isStoreDirectory(slug: string | null): boolean {
  return !isStoreSlug(slug);
}

export function customerHomePath(slug: string | null): string {
  return '/customer-home' + (isStoreSlug(slug) ? '?' + new URLSearchParams({ store: slug }) : '');
}

export function customerCartPath(slug: string | null): string {
  return '/cart' + (isStoreSlug(slug) ? '?' + new URLSearchParams({ store: slug }) : '');
}

export function customerComboPath(slug: string, bundleNo: number): string {
  return '/storefront?' + new URLSearchParams({ store: slug, bundle: String(bundleNo) });
}

export function customerLoginPath(slug: string | null, productId: string | null = null, cart = false, home = false, bundleNo: number | null = null): string {
  if (!isStoreSlug(slug)) return '/login';
  const query = new URLSearchParams({ returnStore: slug });
  if (productId) query.set('returnProduct', productId);
  if (cart) query.set('returnCart', '1');
  if (home) query.set('returnHome', '1');
  if (bundleNo) query.set('returnBundle', String(bundleNo));
  return '/login?' + query;
}

export function customerOrderId(value: string | null): string | null {
  return value && /^[1-9]\d{0,18}$/.test(value) && BigInt(value) <= 9223372036854775807n ? value : null;
}

export function customerOrdersPath(slug: string | null, orderId: string | null = null, page = 0, filter = "ALL"): string {
  if (!isStoreSlug(slug)) return '/orders';
  const params = new URLSearchParams({ store: slug });
  if (orderId) params.set('order', orderId);
  if (page > 0) params.set('page', String(page));
  if (filter !== 'ALL') params.set('filter', filter);
  return '/orders?' + params;
}

export function customerOrdersLoginPath(slug: string | null, orderId: string | null): string {
  const params = new URLSearchParams({ returnOrders: '1' });
  if (isStoreSlug(slug)) {
    params.set('returnStore', slug);
    if (orderId) params.set('returnOrder', orderId);
  }
  return '/login?' + params;
}

type CustomerLoginTarget = { slug: string | null; productId: string | null; cart?: true; home?: true; orders?: true; orderId?: string | null; bundleNo?: number };

export function customerLoginTarget(pathname: string, search: string): CustomerLoginTarget | null {
  if (pathname !== '/login') return null;
  const params = new URLSearchParams(search);
  const slug = params.get('returnStore');
  if (params.get('returnOrders') === '1') {
    return { slug: isStoreSlug(slug) ? slug : null, productId: null, orders: true,
      orderId: isStoreSlug(slug) ? customerOrderId(params.get('returnOrder')) : null };
  }
  const product = params.get('returnProduct');
  if (!isStoreSlug(slug)) return null;
  const productId = product && /^[1-9]\d{0,9}$/.test(product) && Number(product) <= 2147483647 ? product : null;
  const bundle = params.get('returnBundle');
  const bundleNo = bundle && /^[1-9]\d{0,9}$/.test(bundle) && Number(bundle) <= 2147483647 ? Number(bundle) : null;
  return { slug, productId, ...(bundleNo ? { bundleNo } : {}), ...(params.get('returnHome') === '1' ? { home: true as const } : {}), ...(params.get('returnCart') === '1' ? { cart: true as const } : {}) };
}
