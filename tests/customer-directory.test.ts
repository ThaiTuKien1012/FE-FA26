import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  directoryIndustries, DIRECTORY_COUNT_CONCURRENCY, filterDirectoryStores, loadStoreCounts,
} from '../src/features/customer/customerDirectory.ts';
import { customerHomePath, isStoreDirectory } from '../src/features/customer/customerRoutes.ts';
import type { StoreSummary } from '../src/features/customer/customer.types.ts';

const store = (storeSlug: string, name: string, industry?: StoreSummary['industry']): StoreSummary =>
  ({ storeSlug, name, industry, iconUrl: null, bannerUrl: null });
const stores = [
  store('cafe', 'Cà phê Đông', 'FOOD_BEVERAGE'),
  store('glow', 'Glow Beauty', 'COSMETICS'),
  store('rice', 'Rice Corner', 'FOOD_BEVERAGE'),
  store('old', 'Old Backend Store'),
];

test('the customer home without a valid Store is the Store directory', () => {
  for (const slug of [null, '', 'Bad Slug', '-x']) assert.equal(isStoreDirectory(slug), true, String(slug));
  assert.equal(isStoreDirectory('demo-a'), false);
  assert.equal(customerHomePath(null), '/customer-home');
  assert.equal(customerHomePath('demo-a'), '/customer-home?store=demo-a');
});

test('tabs name only the industries that have a Store, with readable labels', () => {
  assert.deepEqual(directoryIndustries(stores), [
    { industry: 'FOOD_BEVERAGE', label: 'Food & beverage' },
    { industry: 'COSMETICS', label: 'Cosmetics' },
  ]);
});

test('there are no tabs when only one industry has Stores', () => {
  assert.deepEqual(directoryIndustries([stores[0], stores[2], stores[3]]), []);
  assert.deepEqual(directoryIndustries([]), []);
});

test('Stores are filtered by name, ignoring case and Vietnamese marks, and by industry', () => {
  const names = (query: string, industry: StoreSummary['industry'] | null = null) =>
    filterDirectoryStores(stores, query, industry ?? null).map(item => item.storeSlug);
  assert.deepEqual(names(''), ['cafe', 'glow', 'rice', 'old']);
  assert.deepEqual(names('ca phe dong'), ['cafe']);
  assert.deepEqual(names('  CORNER '), ['rice']);
  assert.deepEqual(names('', 'FOOD_BEVERAGE'), ['cafe', 'rice']);
  assert.deepEqual(names('glow', 'FOOD_BEVERAGE'), []);
});

test('each product count comes from the smallest catalogue request; a failed count is left out', async () => {
  const requests: [string, unknown][] = [];
  let running = 0, most = 0;
  const many = Array.from({ length: 8 }, (_, index) => store(`s${index}`, `Store ${index}`));
  const counts: Record<string, number> = {};
  await loadStoreCounts({ products: async (slug, filters) => {
    requests.push([slug, filters]);
    most = Math.max(most, ++running);
    await new Promise(resolve => setTimeout(resolve, 5));
    running--;
    if (slug === 's1') throw new Error('down');
    return { items: [], page: 0, pageSize: 1, totalElements: Number(slug.slice(1)) * 10 };
  } }, many.map(item => item.storeSlug), (slug, count) => { counts[slug] = count; });
  assert.deepEqual(requests.map(([slug]) => slug).sort(), many.map(item => item.storeSlug));
  for (const [, filters] of requests) assert.deepEqual(filters, { page: 0, pageSize: 1 });
  assert.equal(most, DIRECTORY_COUNT_CONCURRENCY);
  assert.deepEqual(counts, { s0: 0, s2: 20, s3: 30, s4: 40, s5: 50, s6: 60, s7: 70 });
});

test('counting stops when the page is left', async () => {
  const abort = new AbortController();
  let requests = 0;
  const seen: string[] = [];
  await loadStoreCounts({ products: async () => { requests++; abort.abort(); return { items: [], page: 0, pageSize: 1, totalElements: 1 }; } },
    ['a', 'b', 'c', 'd', 'e'], slug => seen.push(slug), abort.signal);
  assert.ok(requests <= DIRECTORY_COUNT_CONCURRENCY);
  assert.deepEqual(seen, []);
});
