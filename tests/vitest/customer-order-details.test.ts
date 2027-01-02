import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { ItemPicture } from '../../src/features/customer/components/CustomerMedia';
import { cancellationOf } from '../../src/features/customer/customerCheckout';
import type { OrderEvent } from '../../src/features/customer/customer.types';
import { translators } from '../../src/i18n/translate';

const placed: OrderEvent = { status: 'PENDING_PAYMENT', actor: 'CUSTOMER', time: '2027-01-02T01:00:00Z' };
const cancelled: OrderEvent = { status: 'CANCELLED', actor: 'STORE', time: '2027-01-02T01:05:00Z', reason: 'OUT_OF_STOCK' };

it('reads why the store cancelled, with the note apart', () => {
  expect(cancellationOf([placed, { ...cancelled, note: ' Sold this morning ' }])).toEqual({ reason: 'OUT_OF_STOCK', note: 'Sold this morning' });
  expect(cancellationOf([placed, { ...cancelled, note: ' ' }])).toEqual({ reason: 'OUT_OF_STOCK', note: null });
});
it('has no reason for an old order or an order the customer cancelled', () => {
  expect(cancellationOf(undefined)).toBeNull();
  expect(cancellationOf([placed])).toBeNull();
  expect(cancellationOf([placed, { ...cancelled, reason: null }])).toBeNull();
});
it('shows a placeholder for a product without a picture', () => {
  expect(renderToStaticMarkup(createElement(ItemPicture, { src: null }))).toContain('<svg');
  expect(renderToStaticMarkup(createElement(ItemPicture, { src: '/a.png' }))).toContain('<img src="/a.png" alt=""');
});
it('uses one Vietnamese word for a completed order', () => {
  const t = translators.vi;
  expect(t('filter.COMPLETED')).toBe(t('status.COMPLETED'));
  expect(t('order.reason', { reason: t('reason.OUT_OF_STOCK') })).toBe('Lý do: Hết hàng');
});
