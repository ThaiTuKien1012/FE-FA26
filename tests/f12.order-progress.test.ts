import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PaymentMethod } from '../src/features/customer/customer.types';
import { orderProgress } from '../src/features/f12/orderProgress.model';

const flows: { method: PaymentMethod; stages: [string, string, string][] }[] = [
  {
    method: 'PAY_AT_PICKUP',
    stages: [
      ['PENDING_PAYMENT', 'UNPAID', 'Order placed'],
      ['PREPARING', 'UNPAID', 'Preparing'],
      ['READY', 'UNPAID', 'Ready'],
      ['COMPLETED', 'PAID', 'Completed'],
    ],
  },
  {
    method: 'SEPAY_TRANSFER',
    stages: [
      ['PENDING_PAYMENT', 'UNPAID', 'Order placed'],
      ['CONFIRMED', 'PAID', 'Confirmed'],
      ['PREPARING', 'PAID', 'Preparing'],
      ['READY', 'PAID', 'Ready'],
      ['COMPLETED', 'PAID', 'Completed'],
    ],
  },
];

for (const { method, stages } of flows) {
  for (const [index, [fulfillmentStatus, paymentStatus]] of stages.entries()) {
    test(`${method} at ${fulfillmentStatus} identifies only preceding steps as completed`, () => {
      const result = orderProgress({ paymentMethod: method, fulfillmentStatus, paymentStatus });
      assert.equal(result.kind, 'steps');
      assert.deepEqual(result.steps.map(step => step.label), stages.map(stage => stage[2]));
      const states = result.steps.map(step => step.state);
      assert.deepEqual(states.slice(0, index), Array(index).fill('completed'));
      assert.equal(states[index], 'current');
      assert.deepEqual(states.slice(index + 1), Array(stages.length - index - 1).fill('future'));
    });
  }

  test(`${method} terminal states show only the reported outcome`, () => {
    assert.deepEqual(orderProgress({ paymentMethod: method, fulfillmentStatus: 'CANCELLED' }),
      { kind: 'cancelled', label: 'Order cancelled' });
    assert.deepEqual(orderProgress({ paymentMethod: method, fulfillmentStatus: 'EXPIRED' }),
      { kind: 'expired', label: 'Reservation expired' });
  });
}

test('missing or inconsistent data cannot create a payment history', () => {
  assert.deepEqual(orderProgress({}), { kind: 'status', label: 'Progress unavailable' });
  assert.deepEqual(orderProgress({ fulfillmentStatus: 'UNKNOWN' }), { kind: 'status', label: 'Progress unavailable' });
  assert.deepEqual(orderProgress({ fulfillmentStatus: 'READY', paymentStatus: 'PAID' }), { kind: 'status', label: 'Ready' });
  assert.deepEqual(orderProgress({ fulfillmentStatus: 'CONFIRMED', paymentMethod: 'PAY_AT_PICKUP' }),
    { kind: 'status', label: 'Confirmed' });
  for (const paymentStatus of [undefined, 'REVIEW_REQUIRED', 'UNPAID']) {
    assert.deepEqual(orderProgress({ fulfillmentStatus: 'PREPARING', paymentMethod: 'SEPAY_TRANSFER', paymentStatus }),
      { kind: 'status', label: 'Preparing' });
  }
});

test('payment alone never advances fulfillment, including a refunded transfer', () => {
  for (const paymentStatus of ['PAID', 'PARTIALLY_REFUNDED', 'REFUNDED']) {
    const result = orderProgress({ fulfillmentStatus: 'PENDING_PAYMENT', paymentMethod: 'SEPAY_TRANSFER', paymentStatus });
    assert.equal(result.kind, 'steps');
    assert.deepEqual(result.steps.map(step => step.state), ['current', 'future', 'future', 'future', 'future']);
  }
});
