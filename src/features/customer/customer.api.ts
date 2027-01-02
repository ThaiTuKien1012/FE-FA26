import { english, type PlainKey } from '../../i18n/translate';
import { authService } from '../../services/authService';
import { noteServerTime } from './offerClock';
import type { CategoryShelf, BundleAddResult, BundleComponent, CartView, CheckoutQuote, InteractionRequest, OrderDetail, OrderSummary, PaymentMethod, PaymentView, PickupContact, ProductQuery, StoreHome, StoreProduct,
  StoreProductPage, StoreSummary } from './customer.types';

type Transport = (url: string, init?: RequestInit) => Promise<Response>;

export class CustomerApiError extends Error {
  /** What to tell the customer; the screen writes it in its own language. */
  readonly text: PlainKey;
  constructor(readonly status: number | null, readonly code?: string, readonly components?: BundleComponent[],
    /** The server's own English words about single fields. */
    readonly fieldErrors?: Partial<Record<keyof PickupContact, string>>) {
    const text = customerErrorText({ status, code });
    super(english(text));
    this.text = text;
  }
}

const contactFields = ['fullName', 'phone', 'email', 'note'];

/**
 * The pickup contact answers {phone: text}; DTO validation answers [{field, message}] (VALIDATION_ERROR).
 * Undefined when no field of the contact form is named, so the customer reads the general message.
 */
function contactFieldErrors(answer: unknown): CustomerApiError['fieldErrors'] {
  const pairs: unknown[][] = Array.isArray(answer)
    ? answer.map(error => [String(error?.field).replace(/^contact\./, ''), error?.message])
    : Object.entries(answer ?? {});
  const named = pairs.filter(([field, message]) => contactFields.includes(String(field)) && typeof message === 'string');
  return named.length ? Object.fromEntries(named) : undefined;
}

export function customerErrorText({ status, code }: { status: number | null; code?: string }): PlainKey {
  if (status === 503 && code === 'SEPAY_DISABLED') return 'error.transferUnavailable';
  if (status === 409) {
    switch (code) {
      case 'CHECKOUT_QUOTE_STALE': return 'error.quoteStale';
      case 'ZERO_TOTAL_NOT_PAYABLE': return 'error.noTotal';
      case 'ORDER_VERSION_CONFLICT': return 'error.orderChanged';
      case 'ORDER_NOT_CANCELLABLE': return 'error.notCancellable';
      case 'CART_VERSION_CONFLICT': return 'error.cartChanged';
      case 'CART_QUANTITY_LIMIT': return 'error.quantityLimit';
      case 'INSUFFICIENT_SELLABLE_STOCK': return 'error.stock';
      case 'BUNDLE_ADD_REJECTED': return 'error.comboRejected';
      case 'BUNDLE_UNAVAILABLE': return 'error.comboChanged';
    }
  }
  switch (status) {
    case 400: return 'error.invalid';
    case 401: return 'error.signIn';
    case 403: return 'error.forbidden';
    case 404: return 'error.notFound';
    case null: return 'error.network';
    default: return 'error.server';
  }
}

const longFields = new Set(['cartId', 'itemId', 'orderId', 'version', 'quoteId', 'cartVersion', 'refundId', 'eventId']);

export function readInt64Json(body: string, fields: ReadonlySet<string> = longFields): unknown {
  const parse = JSON.parse as (source: string, reviver: (key: string, value: unknown,
    context?: { source?: string }) => unknown) => unknown;
  return parse(body, (key, value, context) => {
    if (!fields.has(key) || value === null) return value;
    const source = context?.source ?? (Number.isSafeInteger(value) ? String(value) : '');
    if (typeof value !== 'number' || !/^\d{1,19}$/.test(source) || BigInt(source) > 9223372036854775807n) {
      throw new Error('Response int64 cannot be represented safely');
    }
    return source;
  });
}

function componentsOf(value: unknown): BundleComponent[] | undefined {
  if (!Array.isArray(value) || value.some(item => !item || !Number.isSafeInteger(item.productId)
    || !Number.isSafeInteger(item.requested) || !Number.isSafeInteger(item.added)
    || item.productId < 1 || item.requested < 1 || item.added < 0 || item.added > item.requested)) return undefined;
  return value;
}

async function read<T>(transport: Transport, path: string, init?: RequestInit, preserveLongs = false): Promise<T> {
  let response: Response;
  try {
    response = await transport(path, init);
  } catch (error) {
    if (init?.signal?.aborted) throw error;
    throw new CustomerApiError(null);
  }
  noteServerTime(response.headers?.get('date'));
  let payload: unknown;
  try {
    const body = await response.text();
    payload = preserveLongs && response.ok ? readInt64Json(body) : JSON.parse(body);
  } catch {
    // Keep HTTP status even if an error response has no JSON body.
    if (response.ok) throw new CustomerApiError(502);
  }
  if (!response.ok) {
    const details = payload as { code?: unknown; components?: unknown; fieldErrors?: unknown } | null;
    throw new CustomerApiError(response.status,
      typeof details?.code === 'string' ? details.code : undefined, componentsOf(details?.components),
      response.status === 400 ? contactFieldErrors(details?.fieldErrors) : undefined);
  }
  return payload as T;
}

export function isStoreSlug(slug: string | null): slug is string {
  return slug !== null && slug.length <= 50 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug);
}

const root = '/api/storefront';
const storePath = (slug: string) => `${root}/${encodeURIComponent(slug)}`;

type PublicStore = Omit<StoreSummary, 'iconUrl' | 'bannerUrl'> & Partial<Pick<StoreSummary, 'iconUrl' | 'bannerUrl'>>;

type CartResponse = Omit<CartView, 'store'> & { store: PublicStore };

// Relative media paths use the same origin and /api proxy as the storefront requests.
function storeImageUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value;
  return `/${value.replace(/^\/+/, '')}`;
}

function normalizeStore(store: PublicStore): StoreSummary {
  return { ...store, iconUrl: storeImageUrl(store.iconUrl), bannerUrl: storeImageUrl(store.bannerUrl) };
}

function normalizeCart(cart: CartResponse): CartView {
  return { ...cart, store: normalizeStore(cart.store) };
}

export function createCustomerApi(publicRequest: Transport, cartRequest: Transport) {
  function write<T>(slug: string, suffix: string, method: 'POST' | 'PATCH' | 'DELETE', version: string,
      body: object | undefined, signal?: AbortSignal) {
    const headers: Record<string, string> = { 'If-Match': `"${version}"` };
    if (body) headers['Content-Type'] = 'application/json';
    return read<T>(cartRequest, `${storePath(slug)}/cart${suffix}`,
      { method, headers, body: body ? JSON.stringify(body) : undefined, signal }, true);
  }
  async function writeCart(slug: string, suffix: string, method: 'POST' | 'PATCH' | 'DELETE',
      version: string, body: object | undefined, signal?: AbortSignal) {
    return normalizeCart(await write<CartResponse>(slug, suffix, method, version, body, signal));
  }
  return {
    async stores(signal?: AbortSignal) {
      const stores = await read<PublicStore[]>(publicRequest, `${root}/stores`, { signal });
      return stores.map(normalizeStore);
    },
    async home(slug: string, signal?: AbortSignal): Promise<StoreHome> {
      const home = await read<Omit<StoreHome, 'store'> & { store: PublicStore }>(
        publicRequest, `${storePath(slug)}/home`, { signal });
      return { ...home, store: normalizeStore(home.store) };
    },
    categoryShelves: (slug: string, signal: AbortSignal) =>
      read<CategoryShelf[]>(publicRequest, `${storePath(slug)}/category-shelves`, { signal }),
    categoryShelf(slug: string, page: number | 'cart', exclude: number[], standalone: boolean, signal: AbortSignal) {
      const scope = page === 'cart' ? page : 'products/' + page;
      const query = standalone ? '?standalone=true' : exclude.length ? '?exclude=' + exclude.join(',') : '';
      return read<CategoryShelf[]>(page === 'cart' ? cartRequest : publicRequest,
        `${storePath(slug)}/${scope}/category-shelf${query}`, { signal });
    },
    relatedProducts(slug: string, page: number | 'cart', signedIn: boolean, signal: AbortSignal) {
      const scope = page === 'cart' ? page : 'products/' + page;
      return read<StoreProduct[]>(page === 'cart' || signedIn ? cartRequest : publicRequest,
        `${storePath(slug)}/${scope}/related-products`, { signal });
    },
    async suggestions(slug: string, viewedProductIds: number[], signedIn: boolean, signal: AbortSignal) {
      return read<import('./customer.types').Suggestions>(signedIn ? cartRequest : publicRequest,
        `${storePath(slug)}/suggestions`, { method: 'POST', signal,
          headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ viewedProductIds }) }, signedIn);
    },
    async recordInteraction(slug: string, event: InteractionRequest, authenticated: boolean): Promise<void> {
      const request = authenticated ? cartRequest : publicRequest;
      const path = `${storePath(slug)}/interactions`;
      const body = JSON.stringify(event);
      // Reuse the exact request body if delivery is uncertain or the server fails.
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const response = await request(path, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true,
            signal: AbortSignal.timeout(5000),
          });
          if (response.status < 500) return;
        } catch {
          // A network failure does not establish whether the server accepted the event.
        }
      }
    },
    products(slug: string, filters: ProductQuery, signal?: AbortSignal) {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(filters)) if (value !== undefined && value !== '') params.set(key, String(value));
      const query = params.size ? `?${params}` : '';
      return read<StoreProductPage>(publicRequest, `${storePath(slug)}/products${query}`, { signal });
    },
    product: (slug: string, id: number, signal?: AbortSignal) =>
      read<StoreProduct>(publicRequest, `${storePath(slug)}/products/${id}`, { signal }),
    async paymentMethods(slug: string, signal?: AbortSignal): Promise<PaymentMethod[]> {
      const values = await read<unknown>(cartRequest, `${storePath(slug)}/checkout/payment-methods`, { signal });
      if (!Array.isArray(values)) throw new CustomerApiError(502);
      return [...new Set(values.filter((method): method is PaymentMethod => method === 'PAY_AT_PICKUP' || method === 'SEPAY_TRANSFER'))];
    },
    quote: (slug: string, destination?: import('./delivery').Destination) =>
      read<CheckoutQuote>(cartRequest, `${storePath(slug)}/checkout/quotes`, {
        method: 'POST', ...(destination && {headers: {'Content-Type':'application/json'}, body:JSON.stringify(destination)}),
      }, true),
    async confirmOrder(slug: string, quoteId: string, key: string, contact: PickupContact, method?: PaymentMethod) {
      if (!/^[1-9]\d{0,18}$/.test(quoteId) || BigInt(quoteId) > 9223372036854775807n) throw new CustomerApiError(400);
      return read<OrderDetail>(cartRequest, `${storePath(slug)}/checkout/orders`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
        body: `{"quoteId":${quoteId}${method ? `,"paymentMethod":${JSON.stringify(method)}` : ''},"contact":${JSON.stringify(contact)}}`,
      }, true);
    },
    cancelOrder: (slug: string, orderId: string, key: string) =>
      read<OrderDetail>(cartRequest, `${storePath(slug)}/checkout/orders/${encodeURIComponent(orderId)}/cancel`,
        { method: 'POST', headers: { 'Idempotency-Key': key } }, true),
    async orders(slug: string, page = 0, pageSize = 20, signal?: AbortSignal, filter = "ALL"): Promise<OrderSummary[]> {
      const rows = await read<OrderSummary[]>(cartRequest, `${storePath(slug)}/checkout/orders?${new URLSearchParams({
        page: String(page), pageSize: String(pageSize), ...(filter === "ALL" ? {} : { filter }),
      })}`, { signal }, true);
      if (!Array.isArray(rows)) throw new CustomerApiError(502);
      return rows;
    },
    order: (slug: string, orderId: string, signal?: AbortSignal) =>
      read<OrderDetail>(cartRequest, `${storePath(slug)}/checkout/orders/${encodeURIComponent(orderId)}`, { signal }, true),
    payment: (slug: string, orderId: string, signal?: AbortSignal) =>
      read<PaymentView>(cartRequest, `${storePath(slug)}/checkout/orders/${encodeURIComponent(orderId)}/payment`, { signal }, true),
    createPaymentAttempt: (slug: string, orderId: string, key: string, signal?: AbortSignal) =>
      read<PaymentView>(cartRequest, `${storePath(slug)}/checkout/orders/${encodeURIComponent(orderId)}/payment-attempts`,
        { method: 'POST', headers: { 'Idempotency-Key': key }, signal }, true),
    async getCart(slug: string, signal?: AbortSignal) {
      return normalizeCart(await read<CartResponse>(cartRequest, `${storePath(slug)}/cart`, { signal }, true));
    },
    addItem: (slug: string, version: string, productId: number, quantity: number, signal?: AbortSignal) =>
      writeCart(slug, '/items', 'POST', version, { productId, quantity }, signal),
    changeQuantity: (slug: string, version: string, itemId: string, quantity: number, signal?: AbortSignal) =>
      writeCart(slug, `/items/${encodeURIComponent(itemId)}`, 'PATCH', version, { quantity }, signal),
    removeItem: (slug: string, version: string, itemId: string, signal?: AbortSignal) =>
      writeCart(slug, `/items/${encodeURIComponent(itemId)}`, 'DELETE', version, undefined, signal),
    clearCart: (slug: string, version: string, signal?: AbortSignal) =>
      writeCart(slug, '', 'DELETE', version, undefined, signal),
    async addBundle(slug: string, version: string, bundleKey: string, signal?: AbortSignal): Promise<BundleAddResult> {
      const result = await write<Omit<BundleAddResult, 'cart'> & { cart: CartResponse }>(slug, '/bundles', 'POST', version, { bundleKey }, signal);
      if (!componentsOf(result?.components)) throw new CustomerApiError(502);
      return { ...result, cart: normalizeCart(result.cart) };
    },
  };
}

export const customerApi = createCustomerApi(
  (path, init) => fetch(path, { ...init, credentials: 'omit' }),
  (path, init) => authService.request(path, init),
);
