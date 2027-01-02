import assert from 'node:assert/strict';
import { test } from 'node:test';
import { orderDiscount, orderMoney, paymentStatusLabel } from '../src/features/f12/orderAmounts.format';

test('F12 displays recorded whole VND and distinguishes zero from absent amounts', () => {
  assert.equal(orderMoney(150000), '150.000 VND');
  assert.equal(orderMoney(0), '0 VND');
  assert.equal(orderMoney(null), '—');
  assert.equal(orderMoney(undefined), '—');
});

test('F12 displays savings as a deduction, with no minus sign for zero', () => {
  assert.equal(orderDiscount(12500), '-12.500 VND');
  assert.equal(orderDiscount(0), '0 VND');
  assert.equal(orderDiscount(undefined), '—');
});

test('F12 preserves payment, review and refund states independently of amounts', () => {
  assert.equal(paymentStatusLabel('UNPAID'), 'Unpaid');
  assert.equal(paymentStatusLabel('PAID'), 'Paid');
  assert.equal(paymentStatusLabel('REVIEW_REQUIRED'), 'Review required');
  assert.equal(paymentStatusLabel('PARTIALLY_REFUNDED'), 'Partially refunded');
  assert.equal(paymentStatusLabel('REFUNDED'), 'Refunded');
  assert.equal(paymentStatusLabel(undefined), '—');
});
