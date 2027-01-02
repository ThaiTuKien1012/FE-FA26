import test from 'node:test';
import assert from 'node:assert/strict';
import { noteServerTime, OFFER_READ_GAP, offerEnds, offerReadDelay, serverNow } from '../src/features/customer/offerClock';
import type { Placement } from '../src/features/customer/customer.types';

const first = '2027-01-01T12:00:00Z', second = '2027-01-02T12:00:00Z';
const combo = (endsAt: string | null, ...products: (string | null)[]) => ({
  promotion: endsAt && { endsAt }, products: products.map(end => ({ promotion: end && { endsAt: end } })),
}) as unknown as Placement;

test('the offers of a combo and of its products count, each end once', () => {
  assert.deepEqual(offerEnds([combo(second, first, null), combo(null, first)]), [Date.parse(second), Date.parse(first)]);
  assert.deepEqual(offerEnds([combo(null, null)]), []);
});

test('the next read waits for the first end, and for 30 seconds after the last automatic read', () => {
  assert.equal(offerReadDelay([5_000, 9_000], 1_000, Infinity, new Map()), 4_000);
  assert.equal(offerReadDelay([5_000], 1_000, 10_000, new Map()), OFFER_READ_GAP - 10_000);
  assert.equal(offerReadDelay([], 1_000, Infinity, new Map()), undefined);
});

test('an end that has passed is read twice at most', () => {
  assert.equal(offerReadDelay([5_000], 6_000, 0, new Map([[5_000, 1]])), OFFER_READ_GAP);
  assert.equal(offerReadDelay([5_000], 6_000, 0, new Map([[5_000, 2]])), undefined);
  assert.equal(offerReadDelay([5_000, 90_000], 6_000, Infinity, new Map([[5_000, 2]])), 84_000);
});

test('the time of the server replaces a wrong clock, and an answer without it changes nothing', () => {
  const now = Date.now();
  noteServerTime(new Date(now - 600_000).toUTCString(), now);
  for (const missing of [null, undefined, 'no date']) noteServerTime(missing);
  assert(Math.abs(serverNow() - (now - 600_000)) < 2_000);
});
