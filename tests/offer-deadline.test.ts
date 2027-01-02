import test from 'node:test';
import assert from 'node:assert/strict';
import { firstOfferEnd } from '../src/features/customer/customerCheckout';

test('combo prices refresh at the earliest component or bundle deadline', () => {
  const first = '2027-01-01T12:00:00Z';
  assert.equal(firstOfferEnd([{ endsAt: '2027-01-02T12:00:00Z' },null,{ endsAt: first }]), Date.parse(first));
  assert.equal(firstOfferEnd([undefined,null]), Infinity);
});
