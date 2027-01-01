import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Placement, PromotionOffer, StoreProduct } from '../../src/features/customer/customer.types';
import { homePrioritySections } from '../../src/features/customer/customerHomeModel';
import { customerComboPrice, customerOfferLabel } from '../../src/features/customer/customerMoney';
import { ProductCard } from '../../src/features/customer/components/CustomerCommerce';
import { CustomerOfferDetails } from '../../src/features/customer/components/CustomerOfferDetails';
import { CustomerComboCard, CustomerSuggestionItem } from '../../src/features/customer/components/CustomerPlacementModules';
import { STOREFRONT_PRODUCT, STOREFRONT_STORE } from '../storefront.fixtures';

const offer: PromotionOffer = { referencePrice: 31000, discountAmount: 6200, promotionalPrice: 24800, startsAt: '2026-12-24T17:00:00Z', endsAt: '2026-12-31T16:59:00Z' };
const product = (productId: number, extra: Partial<StoreProduct> = {}): StoreProduct =>
  ({ ...STOREFRONT_PRODUCT, productId, name: `Product ${productId}`, sellingPrice: 31000, availability: 'AVAILABLE', ...extra });
const bundle = (products: StoreProduct[], promotion?: PromotionOffer): Placement =>
  ({ type: 'BUNDLE', blockNo: 1, startPosition: 1, products, bundleKey: 'key', promotion });
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ');
const nothing = () => undefined;

// Cards (PO decision 29/12/2026): new price, old price struck through, a short label and the warm card.
// The discount amount and the offer period stay on the product and combo pages.
function expectOffer(html: string) {
  const visible = text(html);
  expect(visible).toContain('24.800 ₫');
  expect(html.replace(/\u00a0/g, ' ')).toContain('<s>31.000 ₫</s>');
  expect(visible).toContain('-20%');
  expect(visible).not.toMatch(/Offer period|Vietnam time/);
}
function expectStandardOnly(html: string) {
  const visible = text(html);
  expect(visible).toContain('31.000 ₫');
  expect(html).not.toMatch(/<s>|customer-card-tag|is-offer|data-offer/);
  expect(visible).not.toMatch(/-\d+%|Offer period|Vietnam time/);
}

describe('customer offers (FR-09.6)', () => {
  it('shows the standard price, discount, promotional price and period on the product page', () => {
    const visible = text(renderToStaticMarkup(createElement(CustomerOfferDetails, { offer })));
    expect(visible).toMatch(/Standard price 31\.000 ₫/);
    expect(visible).toMatch(/Discount −6\.200 ₫/);
    // Vietnam time, whatever the browser time zone is.
    expect(visible).toContain('25/12/2026 00:00 – 31/12/2026 23:59 (Vietnam time)');
  });

  it('labels an offer with a whole percentage, or with the amount when that rounds to 0%', () => {
    expect(customerOfferLabel(offer)).toBe('-20%');
    expect(customerOfferLabel({ ...offer, referencePrice: 300000, promotionalPrice: 255000, discountAmount: 45000 })).toBe('-15%');
    expect(customerOfferLabel({ ...offer, referencePrice: 1000000, promotionalPrice: 996000, discountAmount: 4000 }).replace(/\u00a0/g, ' ')).toBe('-4.000 ₫');
  });

  for (const kind of ['product', 'combo']) {
    it(`reserves -100% for a free ${kind}`, () => {
      const render = (promotionalPrice: number) => {
        const promotion = { ...offer, promotionalPrice, discountAmount: 31000 - promotionalPrice };
        return text(renderToStaticMarkup(kind === 'product'
          ? createElement(ProductCard, { product: product(1, { promotion }), quantity: 0, onOpen: nothing })
          : createElement(CustomerComboCard, { storeSlug: 's', blocked: false, onAdd: nothing, onOpen: nothing,
            onProduct: nothing, placement: bundle([product(1, { sellingPrice: 15000 }), product(2, { sellingPrice: 16000 })], promotion) })));
      };
      expect(render(0)).toContain('-100%');
      expect(render(150)).toContain('-30.850 ₫');
      expect(render(150)).not.toContain('-100%');
    });
  }

  it('shows the new price, the old price and the label on product cards with an offer', () => {
    const card = (item: StoreProduct) => renderToStaticMarkup(createElement(ProductCard, { product: item, quantity: 0, onOpen: nothing }));
    const suggestion = (item: StoreProduct) => renderToStaticMarkup(createElement(CustomerSuggestionItem, { storeSlug: 's', product: item,
      placement: { ...bundle([item]), type: 'CROSS_SELL' }, blocked: false, onAdd: nothing, onProduct: nothing }));
    for (const render of [card, suggestion]) {
      expectOffer(render(product(1, { promotion: offer })));
      expect(render(product(1, { promotion: offer }))).toContain('is-offer');
      expectStandardOnly(render(product(1)));
    }
  });

  it('shows a bundle offer on the combo card, which stays white', () => {
    const items = [product(1, { sellingPrice: 15000 }), product(2, { sellingPrice: 16000 })];
    const card = (placement: Placement) => renderToStaticMarkup(createElement(CustomerComboCard, { storeSlug: 's', placement, blocked: false, onAdd: nothing, onOpen: nothing, onProduct: nothing }));
    expectOffer(card(bundle(items, offer)));
    expect(card(bundle(items, offer))).not.toContain('is-offer');
    expectStandardOnly(card(bundle(items)));
  });

  it('names every product of a combo and writes 1 × only for products the add puts in the cart', () => {
    const visible = text(renderToStaticMarkup(createElement(CustomerComboCard, { storeSlug: 's', blocked: false, onAdd: nothing, onOpen: nothing, onProduct: nothing,
      placement: bundle([product(1), product(2), product(3, { availability: 'OUT_OF_STOCK' })]) })));
    expect(visible).toContain('Product 1 + Product 2 + Product 3');
    expect(visible).not.toContain('more');
    expect(visible).toContain('1 × Product 1');
    expect(visible).toContain('1 × Product 2');
    expect(visible).not.toContain('1 × Product 3');
  });

  // One combo put into an empty cart, as CartService adds it: see DEC-20270101-02.
  describe('the price of a combo', () => {
    const prices = { referencePrice: 62000, discountAmount: 12000, promotionalPrice: 50000, startsAt: offer.startsAt, endsAt: offer.endsAt };
    const promoted = product(1, { promotion: { ...prices, referencePrice: 31000, discountAmount: 6000, promotionalPrice: 25000 } });
    const gone = product(2, { availability: 'OUT_OF_STOCK' });

    it('is the combo offer when every product can be added, whatever the product promotions', () => {
      const placement = bundle([promoted, product(2)], prices);
      expect(customerComboPrice(placement)).toEqual({ kind: 'complete', total: 50000, before: 62000, offer: prices });
    });
    it('without a combo offer is the sum of the prices the cart uses, product promotions included', () => {
      expect(customerComboPrice(bundle([product(1), product(2)]))).toEqual({ kind: 'complete', total: 62000, before: null });
      expect(customerComboPrice(bundle([promoted, product(2)]))).toEqual({ kind: 'complete', total: 56000, before: 62000 });
    });
    it('with a sold-out product counts only what can be added, and gives no combo discount', () => {
      expect(customerComboPrice(bundle([product(1), gone], prices))).toEqual({ kind: 'available', total: 31000, before: null });
      expect(customerComboPrice(bundle([promoted, gone], prices))).toEqual({ kind: 'available', total: 25000, before: 31000 });
    });
    it('has no total when nothing can be added', () => {
      expect(customerComboPrice(bundle([gone], prices))).toEqual({ kind: 'none' });
      expect(customerComboPrice(bundle([]))).toEqual({ kind: 'none' });
      // A combo has two products or more, so a single one is what is left of it.
      expect(customerComboPrice(bundle([product(1)]))).toEqual({ kind: 'available', total: 31000, before: null });
    });
    it('a combo offer above the normal price is still what the cart takes, without a price before', () => {
      const dear = { ...prices, referencePrice: 62000, discountAmount: -3000, promotionalPrice: 65000 };
      expect(customerComboPrice(bundle([product(1), product(2)], dear))).toEqual({ kind: 'complete', total: 65000, before: null, offer: dear });
    });
    it('gives no number when the offer was made for other products or prices than the Store shows', () => {
      // A product of the combo that is no longer sold is left out of the answer, and the cart then gives no combo discount.
      expect(customerComboPrice(bundle([product(1), product(2)], { ...prices, referencePrice: 93000 }))).toEqual({ kind: 'unknown' });
    });

    const views = (placement: Placement) => text(renderToStaticMarkup(createElement(CustomerComboCard, { storeSlug: 's', placement, blocked: false, onAdd: nothing, onOpen: nothing, onProduct: nothing })));
    it('the card says what the price stands for', () => {
      expect(views(bundle([product(1), gone], prices))).toContain('Price of available products 31.000 ₫');
      expect(views(bundle([product(1), gone], prices))).not.toContain('50.000');
      expect(views(bundle([product(1), product(2)], prices))).toContain('Combo total 50.000 ₫');
      expect(views(bundle([promoted, product(2)]))).toMatch(/62\.000 ₫.*Combo total 56\.000 ₫/);
      const none = views(bundle([gone], prices));
      expect(none).toContain('Combo out of stock');
      expect(none).not.toMatch(/Combo total|Price of/);
      expect(views(bundle([product(1), product(2)], { ...prices, referencePrice: 93000 }))).toContain('See the price in your cart');
    });
  });

  it('renders nothing without an active offer (absent, or null from the API)', () => {
    expect(renderToStaticMarkup(createElement(CustomerOfferDetails, {}))).toBe('');
    expect(renderToStaticMarkup(createElement(CustomerOfferDetails, { offer: null }))).toBe('');
  });

  it('gives Customer Home a Product Promotions section next to the priority sections', () => {
    const zone = (type: Placement['type'], id: number) => ({ name: type, placements: [{ ...bundle([product(id, { promotion: offer })]), type }] });
    const store = { store: STOREFRONT_STORE, home: { store: STOREFRONT_STORE, campaignName: 'C', fallbackType: null, catalog: [],
      zones: [zone('PROMOTION', 4), zone('EXPIRY', 1),
        // @ts-expect-error Simulate a legacy response without allowing new STOCK placements.
        zone('STOCK', 5),
        zone('SEASONAL', 2), zone('BANNER', 3)] } };
    expect(homePrioritySections(store).map(section => [section.type, section.title, section.products.map(item => item.productId)])).toEqual([
      ['EXPIRY', 'Enjoy soon', [1]], ['SEASONAL', 'In season', [2]], ['PROMOTION', 'Product Promotions', [4]],
    ]);
    expect(homePrioritySections(store)[2].products[0]).toMatchObject({ storeSlug: STOREFRONT_STORE.storeSlug, promotion: offer });
    expect(homePrioritySections(undefined)).toEqual([]);
  });
});
