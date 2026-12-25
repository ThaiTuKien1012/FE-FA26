import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { amountsWithDiscount } from '../../src/utils/money';
import type { CartLine, CartView } from '../../src/features/customer/customer.types';
import { CustomerAmountRows } from '../../src/features/customer/components/CustomerAmountRows';
import { CustomerCartsSummary } from '../../src/features/customer/components/CustomerCartsSummary';
import { STOREFRONT_STORE } from '../storefront.fixtures';

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
const line: CartLine = { itemId: '1', productId: 1, name: 'Tea', imageUrl: null, unit: 'BOX', quantity: 2, unitPrice: 50000, discountAmount: 20000, lineTotal: 80000, state: 'AVAILABLE' };
const cart = (extra: Partial<CartView>): CartView => ({ cartId: '1', store: STOREFRONT_STORE, version: '1', currency: 'VND', updatedAt: null, items: [line], subtotal: 80000, savings: 20000, ...extra });

describe('totals add up', () => {
  it('adds the discount back, because the API subtotal is already reduced', () => {
    expect(amountsWithDiscount(80000, 20000)).toEqual({ before: 100000, discount: 20000, toPay: 80000 });
    expect(amountsWithDiscount(80000, 0)).toEqual({ before: 80000, discount: 0, toPay: 80000 });
    expect(amountsWithDiscount(80000)).toEqual({ before: 80000, discount: 0, toPay: 80000 });
    expect(amountsWithDiscount(null, 5)).toBeNull();
  });

  it('adds up in the whole đồng that people see', () => {
    for (const [toPay, savings] of [[100.25, 0.25], [44650.5, 2350.5], [99.5, 0.5]]) {
      const shown = amountsWithDiscount(toPay, savings)!;
      expect(Number.isInteger(shown.toPay) && Number.isInteger(shown.discount)).toBe(true);
      expect(shown.before - shown.discount).toBe(shown.toPay);
    }
  });

  it('shows the amount before discount and the discount only when there is one', () => {
    const rows = (subtotal: number | null, savings?: number) => text(renderToStaticMarkup(createElement(CustomerAmountRows, { subtotal, savings })));
    expect(rows(80000, 20000)).toBe('Before discount 100.000 ₫ Discount −20.000 ₫');
    expect(rows(80000, 0)).toBe('');
    expect(rows(80000)).toBe('');
    expect(rows(null, 20000)).toBe('');
  });

  it('shows all three amounts in the summary of each Store cart', () => {
    const summary = (view: CartView) => text(renderToStaticMarkup(createElement(CustomerCartsSummary, { carts: [view], onOpenCart: () => undefined })));
    expect(summary(cart({}))).toContain('Before discount 100.000 ₫ Discount −20.000 ₫ Amount to pay 80.000 ₫');
    expect(summary(cart({ savings: 0 }))).not.toContain('Discount');
    expect(summary(cart({ savings: undefined }))).toContain('Amount to pay 80.000 ₫');
  });
});
