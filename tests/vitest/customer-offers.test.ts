import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Placement, PromotionOffer, StoreProduct } from '../../src/features/customer/customer.types';
import { homePrioritySections } from '../../src/features/customer/customerHomeModel';
import { customerBundleOffer, customerBundlePrice } from '../../src/features/customer/customerMoney';
import { CustomerHomeBundleCards } from '../../src/features/customer/components/CustomerHomeBundleCards';
import { ProductCard } from '../../src/features/customer/components/CustomerCommerce';
import { CustomerOfferDetails } from '../../src/features/customer/components/CustomerOfferDetails';
import { CustomerComboCard, CustomerFeaturedBanners, CustomerSuggestionItem } from '../../src/features/customer/components/CustomerPlacementModules';
import { STOREFRONT_PRODUCT, STOREFRONT_STORE } from '../storefront.fixtures';

const offer: PromotionOffer = { referencePrice: 31000, discountAmount: 6200, promotionalPrice: 24800, startsAt: '2026-12-24T17:00:00Z', endsAt: '2026-12-31T16:59:00Z' };
const product = (productId: number, extra: Partial<StoreProduct> = {}): StoreProduct =>
  ({ ...STOREFRONT_PRODUCT, productId, name: `Product ${productId}`, sellingPrice: 31000, availability: 'AVAILABLE', ...extra });
const bundle = (products: StoreProduct[], promotion?: PromotionOffer): Placement =>
  ({ type: 'BUNDLE', blockNo: 1, startPosition: 1, products, bundleKey: 'key', promotion });
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ');
const nothing = () => undefined;

function expectOffer(html: string) {
  const visible = text(html);
  expect(visible).toContain('24.800 ₫');
  expect(visible).toMatch(/Standard price 31\.000 ₫/);
  expect(visible).toMatch(/Discount −6\.200 ₫/);
  // Vietnam time, whatever the browser time zone is.
  expect(visible).toContain('25/12/2026 00:00 – 31/12/2026 23:59 (Vietnam time)');
}
function expectStandardOnly(html: string) {
  const visible = text(html);
  expect(visible).toContain('31.000 ₫');
  expect(visible).not.toMatch(/Standard price|Discount|Vietnam time/);
}

describe('customer offers (FR-09.6)', () => {
  it('shows the standard price, discount, promotional price and period of a product offer', () => {
    const card = (item: StoreProduct) => renderToStaticMarkup(createElement(ProductCard, { product: item, quantity: 0, onOpen: nothing }));
    const banner = (item: StoreProduct) => renderToStaticMarkup(createElement(CustomerFeaturedBanners, { storeSlug: 's', onProduct: nothing,
      products: [{ product: item, placement: { ...bundle([item]), type: 'BANNER' } }] }));
    const suggestion = (item: StoreProduct) => renderToStaticMarkup(createElement(CustomerSuggestionItem, { storeSlug: 's', product: item,
      placement: { ...bundle([item]), type: 'CROSS_SELL' }, blocked: false, onAdd: nothing, onProduct: nothing }));
    for (const render of [card, banner, suggestion]) {
      expectOffer(render(product(1, { promotion: offer })));
      expectStandardOnly(render(product(1)));
    }
  });

  it('shows the same values for a bundle offer, on Home and on the bundle card', () => {
    const items = [product(1, { sellingPrice: 15000 }), product(2, { sellingPrice: 16000 })];
    const home = (placement: Placement) => renderToStaticMarkup(createElement(CustomerHomeBundleCards, { user: null, onBundle: nothing, onProduct: nothing,
      bundles: [{ store: STOREFRONT_STORE, home: { store: STOREFRONT_STORE, campaignName: null, fallbackType: null, catalog: [], zones: [{ name: 'BUNDLE', placements: [placement] }] } }] }));
    const card = (placement: Placement) => renderToStaticMarkup(createElement(CustomerComboCard, { storeSlug: 's', placement, blocked: false, onAdd: nothing, onOpen: nothing, onProduct: nothing }));
    for (const render of [home, card]) {
      expectOffer(render(bundle(items, offer)));
      expectStandardOnly(render(bundle(items)));
    }
  });

  it('does not promise a bundle offer that cannot apply because an item is out of stock', () => {
    const placement = bundle([product(1), product(2, { availability: 'OUT_OF_STOCK' })], offer);
    expect(customerBundleOffer(placement)).toBeUndefined();
    expect(customerBundlePrice(placement)).toBe(62000);
    expect(customerBundleOffer(bundle([product(1), product(2)], offer))).toBe(offer);
  });

  it('renders nothing without an active offer (absent, or null from the API)', () => {
    expect(renderToStaticMarkup(createElement(CustomerOfferDetails, {}))).toBe('');
    expect(renderToStaticMarkup(createElement(CustomerOfferDetails, { offer: null }))).toBe('');
  });

  it('gives Customer Home a Product Promotions section next to the priority sections', () => {
    const zone = (type: Placement['type'], id: number) => ({ name: type, placements: [{ ...bundle([product(id, { promotion: offer })]), type }] });
    const store = { store: STOREFRONT_STORE, home: { store: STOREFRONT_STORE, campaignName: 'C', fallbackType: null, catalog: [],
      zones: [zone('PROMOTION', 4), zone('EXPIRY', 1), zone('STOCK', 5), zone('SEASONAL', 2), zone('BANNER', 3)] } };
    expect(homePrioritySections(store).map(section => [section.type, section.title, section.products.map(item => item.productId)])).toEqual([
      ['EXPIRY', 'Enjoy soon', [1]], ['SEASONAL', 'In season', [2]], ['STOCK', 'Store picks', [5]], ['PROMOTION', 'Product Promotions', [4]],
    ]);
    expect(homePrioritySections(store)[3].products[0]).toMatchObject({ storeSlug: STOREFRONT_STORE.storeSlug, promotion: offer });
    expect(homePrioritySections(undefined)).toEqual([]);
  });
});
