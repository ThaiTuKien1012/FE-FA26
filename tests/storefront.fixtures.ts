import type { Placement, StoreProduct, StoreSummary } from '../src/features/customer/customer.types';

// Shared public-storefront fixture for the browser tests (tests/*.browser.mjs).
//
// Every browser test intercepts all API traffic and fails on any request it does not know
// ("unexpected" must stay empty). The customer storefront (F09/F10, PR #12) calls the public
// /api/storefront/* routes as soon as a guest or customer screen is shown, so each fixture
// server asks this helper first:
//
//   const front = storefrontFixture(path, method);
//   if (front) { responseCode = front.status; body = front.body; } else { unexpected.push(path); ... }
//
// The helper answers only the one fixture Store below and only the routes the customer views
// call; every other path returns undefined so the stray-request assertion stays strict.
// Money is VND with 2 decimals, as on the wire.

export const STOREFRONT_SLUG = 'fixture-store';
export const STOREFRONT_STORE = { storeSlug: STOREFRONT_SLUG, name: 'Fixture Store', industry: 'FOOD_BEVERAGE' as const, iconUrl: null, bannerUrl: null };
const imagePrefix = '/api/public/stores/1/images';
export const STOREFRONT_WITH_IMAGES = {
  ...STOREFRONT_STORE, iconUrl: `${imagePrefix}/icon.png`, bannerUrl: `${imagePrefix}/banner.png`,
};
export const STOREFRONT_WITH_BROKEN_IMAGES = {
  ...STOREFRONT_STORE, iconUrl: `${imagePrefix}/missing-icon.png`, bannerUrl: `${imagePrefix}/missing-banner.png`,
};
export const STOREFRONT_PRODUCT_ID = 501;

export const STOREFRONT_PRODUCT = {
  productId: STOREFRONT_PRODUCT_ID,
  name: 'Fixture oat milk',
  description: null,
  imageUrl: null,
  unit: 'carton',
  sellingPrice: 32000.5,
  category: { categoryId: 7, name: 'Dairy' },
  availability: 'AVAILABLE',
};

export const FEATURED_PRODUCT_ID = 510;
export const RELATED_PRODUCT_ID = 511;
export const UNAVAILABLE_RELATED_PRODUCT_ID = 512;
export const CROSS_SELL_PRODUCT_ID = 513;

function placementProducts(origin: string): StoreProduct[] {
  return [
    { productId: FEATURED_PRODUCT_ID, name: 'Bánh mì nguyên cám', sellingPrice: 26000.5, unit: 'ổ', category: { categoryId: 8, name: 'Bánh mì' }, image: 'bread-loaf.png' },
    { productId: RELATED_PRODUCT_ID, name: 'Mật ong nguyên chất', sellingPrice: 39000, unit: 'hũ', category: { categoryId: 9, name: 'Thực phẩm khô' }, image: 'honey-jar.webp' },
    { productId: UNAVAILABLE_RELATED_PRODUCT_ID, name: 'Dâu tươi', sellingPrice: 42000, unit: 'hộp', category: { categoryId: 10, name: 'Trái cây' }, image: 'strawberry.webp' },
    { productId: CROSS_SELL_PRODUCT_ID, name: 'Cà phê rang xay', sellingPrice: 61000, unit: 'gói', category: { categoryId: 11, name: 'Đồ uống' }, image: 'nescafe-coffee.webp' },
  ].map(({ image, ...product }) => ({
    ...STOREFRONT_PRODUCT, ...product,
    imageUrl: new URL('/images/customer-home/fresh/' + image, origin).href,
    availability: product.productId === UNAVAILABLE_RELATED_PRODUCT_ID ? 'OUT_OF_STOCK' : 'AVAILABLE',
  }));
}

function placementZones(items: StoreProduct[]) {
  const [featured, related, unavailable, crossSell] = items;
  const block = (type: Placement['type'], blockNo: number, products: StoreProduct[]): Placement =>
    ({ type, blockNo, startPosition: blockNo, products });
  const current: StoreProduct = { ...STOREFRONT_PRODUCT, availability: 'AVAILABLE' };
  return [
    { name: 'BANNER', placements: [block('BANNER', 1, [featured])] },
    { name: 'FBT', placements: [
      block('FBT', 1, [current, related, unavailable]),
      block('FBT', 2, [current, related]),
      block('FBT', 3, [featured, crossSell]),
    ] },
    { name: 'CROSS_SELL', placements: [block('CROSS_SELL', 1, [crossSell, current])] },
  ];
}

export function storefrontCartFixture(store: StoreSummary, version = 0, quantity = 0) {
  return {
    cartId: version > 0 ? 60 : null, store, version, currency: 'VND', updatedAt: null,
    items: quantity ? [{ itemId: 1, productId: RELATED_PRODUCT_ID, name: 'Mật ong nguyên chất', imageUrl: null,
      unit: 'hũ', quantity, unitPrice: 39000, lineTotal: quantity * 39000, state: 'AVAILABLE' }] : [],
    subtotal: quantity * 39000,
  };
}

export type FixtureReply = { status: number; body: unknown };

/** Cold-start highlights of the default catalogue. Response order and repeats are deliberate: the page must reorder and deduplicate. */
export function coldStartHighlights(origin: string) {
  const [featured, related, unavailable, crossSell] = placementProducts(origin);
  return [
    { key: 'NEW_ARRIVALS', products: [related, featured, unavailable, crossSell] },
    { key: 'SEASONAL', products: [STOREFRONT_PRODUCT, related] },
    { key: 'PUSH_PRIORITY', products: [featured, STOREFRONT_PRODUCT] },
  ];
}

export function storefrontFixture(pathname: string, method = 'GET', store: StoreSummary = STOREFRONT_STORE, placementOrigin?: string, highlightsOrigin?: string): FixtureReply | undefined {
  if (method !== 'GET') return undefined;
  // Authenticated headers also fetch their shared inbox badge.
  if (pathname === '/api/notifications/unread-count') return { status: 200, body: { unreadCount: 0 } };
  if (pathname === '/api/storefront/stores') return { status: 200, body: [store] };
  const prefix = `/api/storefront/${STOREFRONT_SLUG}`;
  if (method === 'GET' && pathname.startsWith(prefix + '/') &&
    /^(category-shelves|(products\/\d+|cart)\/(related-products|category-shelf))$/.test(pathname.slice(prefix.length + 1))) {
    return { status: 200, body: [] };
  }
  if (pathname === `${prefix}/home`) {
    if (placementOrigin) return { status: 200, body: {
      store, campaignName: 'Gian hàng theo mùa', fallbackType: null, zones: placementZones(placementProducts(placementOrigin)), catalog: [],
    } };
    return { status: 200, body: {
      store, campaignName: null, fallbackType: 'DEFAULT_CATALOG', zones: [],
      catalog: [{ categoryId: 7, name: 'Dairy', products: [STOREFRONT_PRODUCT] }],
      ...(highlightsOrigin ? { highlights: coldStartHighlights(highlightsOrigin) } : {}),
    } };
  }
  if (pathname === `${prefix}/products`) {
    return { status: 200, body: { items: [STOREFRONT_PRODUCT], page: 0, pageSize: 20, totalElements: 1 } };
  }
  if (pathname === `${prefix}/products/${STOREFRONT_PRODUCT_ID}`) return { status: 200, body: STOREFRONT_PRODUCT };
  if ((placementOrigin || highlightsOrigin) && pathname.startsWith(`${prefix}/products/`)) {
    const product = placementProducts(placementOrigin ?? highlightsOrigin!).find(item => pathname === `${prefix}/products/${item.productId}`);
    if (product) return { status: 200, body: product };
  }
  if (pathname === `${prefix}/checkout/payment-methods`) {
    return { status: 200, body: ['PAY_AT_PICKUP'] };
  }
  // The cart exists only for a signed-in End-Customer: a never-created cart is virtual (F10).
  if (pathname === `${prefix}/cart`) {
    return { status: 200, body: storefrontCartFixture(store) };
  }
  return undefined;
}

// Owner-selected recommendation placements (tests/customer-placements.browser.mjs and the Vitest selection tests).
// One active Layout B with BANNER, BUNDLE, CROSS_SELL and FBT blocks around the main product 501.
// `anchors: false` models a backend without anchorProductId (field absent), so the page must fall back to containment.
export const RECO_PRODUCTS = {
  milk: 601, bread: 602, honey: 603, coffee: 604, eggs: 605, juice: 606, apple: 607, iceCream: 608, oil: 609, kiwi: 610,
} as const;
const RECO_ROWS: [number, string, number, string, string, string?][] = [
  [601, 'Sữa tươi', 21000.5, 'hộp', 'milk.webp'], [602, 'Bánh mì nguyên cám', 26000, 'ổ', 'bread-loaf.png'],
  [603, 'Mật ong nguyên chất', 39000, 'hũ', 'honey-jar.webp'], [604, 'Cà phê rang xay', 61000, 'gói', 'nescafe-coffee.webp'],
  [605, 'Trứng gà', 32000, 'vỉ', 'eggs.webp'], [606, 'Nước ép cam', 28000, 'chai', 'juice.webp', 'OUT_OF_STOCK'],
  [607, 'Táo đỏ', 45000, 'kg', 'apple.png'], [608, 'Kem vani', 35000, 'hộp', 'ice-cream.webp'],
  [609, 'Dầu ăn', 52000, 'chai', 'cooking-oil.webp'], [610, 'Kiwi xanh', 48000, 'kg', 'kiwi.webp'],
];
export function recoProducts(origin: string): StoreProduct[] {
  return RECO_ROWS.map(([productId, name, sellingPrice, unit, image, availability]) => ({
    ...STOREFRONT_PRODUCT, productId, name, sellingPrice, unit, description: null, category: { categoryId: 12, name: 'Thực phẩm' },
    imageUrl: new URL('/images/customer-home/fresh/' + image, origin).href, availability: (availability ?? 'AVAILABLE') as StoreProduct['availability'],
  }));
}
export function recoHome(origin: string, store: StoreSummary, anchors: boolean) {
  const byId = new Map(recoProducts(origin).map(item => [item.productId, item]));
  const block = (type: Placement['type'], blockNo: number, ids: number[], extra: Record<string, unknown> = {}) => {
    const placement: Record<string, unknown> = { type, blockNo, startPosition: blockNo, products: ids.map(id => byId.get(id)!), ...extra };
    if (anchors) placement.anchorProductId ??= null; else delete placement.anchorProductId;
    return placement;
  };
  return {
    store, campaignName: 'Chiến dịch gợi ý', fallbackType: null, catalog: [], highlights: [],
    zones: [
      { name: 'BANNER', placements: [block('BANNER', 1, [607, 608]), block('BANNER', 2, [609, 607]), block('BANNER', 3, [610])] },
      { name: 'BUNDLE', placements: [block('BUNDLE', 1, [601, 602], { bundleKey: 'reco-combo-1',
        // An effective bundle offer on the wire: the customer pages show its prices and period (FR-09.6).
        promotion: { referencePrice: 47000.5, discountAmount: 2350, promotionalPrice: 44650.5, startsAt: new Date(Date.now() - 86_400_000).toISOString(), endsAt: new Date(Date.now() + 86_400_000).toISOString() } }),
        block('BUNDLE', 2, [603, 604, 606], { bundleKey: 'reco-combo-2' }), block('BUNDLE', 3, [605])] },
      { name: 'CROSS_SELL', placements: [block('CROSS_SELL', 1, [601, 603, 605], { anchorProductId: 601 }),
        block('CROSS_SELL', 2, [604, 601, 607], { anchorProductId: 604 }), block('CROSS_SELL', 3, [608, 609])] },
      { name: 'FBT', placements: [block('FBT', 1, [601, 610, 606]), block('FBT', 2, [602, 605])] },
    ],
  };
}
/** Shared storefront answers for the placement test: the recommendation home and its product details, then the usual fixture. */
export function recoStorefrontFixture(pathname: string, method: string, origin: string, anchors: boolean, store: StoreSummary = STOREFRONT_STORE): FixtureReply | undefined {
  const prefix = `/api/storefront/${STOREFRONT_SLUG}`;
  if (method === 'GET' && pathname.startsWith(prefix + '/') &&
    /^(category-shelves|(products\/\d+|cart)\/(related-products|category-shelf))$/.test(pathname.slice(prefix.length + 1))) {
    return { status: 200, body: [] };
  }
  if (method === 'GET' && pathname === `${prefix}/home`) return { status: 200, body: recoHome(origin, store, anchors) };
  const product = method === 'GET' ? recoProducts(origin).find(item => pathname === `${prefix}/products/${item.productId}`) : undefined;
  if (product) return { status: 200, body: product };
  return storefrontFixture(pathname, method, store);
}
