import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { authService } from '../src/services/authService';
import { f07f08Api, type LayoutPolicy, type LayoutView, type PriorityMode, type RecommendationOption, type SnapshotProductOption } from '../src/features/f07f08/f07f08.api';
import { addPlacements, bundleValidationErrors, canvasBlocks, capacityFeedback, draftErrors, draftValidationPolicy, duplicateGroupErrors, duplicateGroups, effectiveCrossSellAnchor, groupedPlacements, initialRecommendationIds, layoutEditorPolicy, matchingReport, movePlacement, placementRequest, samePlacements, shiftPlacement, type DraftPlacement } from '../src/features/f07f08/f07.designer';

const option = (id: number, products: number[], type: RecommendationOption['type'] = 'BUNDLE'): RecommendationOption => ({ recommendationId: id, productIds: products, type, snapshotId: 1, utility: 25, version: 1 });
const empty = { layoutId: 2, campaignId: 1, snapshotId: 1, role: 'B', status: 'DRAFT', version: 1, placements: [], valid: false, validationErrors: [], weightedUtilityScore: 0, equalSizeBaselineScore: 0, equalSizeProductCount: 0 } as unknown as LayoutView;
const policy: LayoutPolicy = { utilityScoreLabel: '', utilityScoreDefinition: '', capacityPolicy: '', zones: [{ zone: 'BUNDLE', recommendationType: 'BUNDLE', maxBlocks: 2, maxProducts: 4 }, { zone: 'BANNER', recommendationType: 'BANNER', maxBlocks: null, maxProducts: null }] };
const recommendations = [option(1, [1, 2]), option(2, [3, 4]), option(3, [1, 5]), option(4, [6, 7]), option(5, [8], 'BANNER')];

test('new campaign auto-fills whole F06 groups within capacity, including overlaps across blocks', () => {
  const ranked = recommendations.map((item, index) => ({ ...item, utility: [50, 40, 60, 30, 20][index] }));
  assert.deepEqual(initialRecommendationIds(ranked, policy), [3, 1, 5]);
  assert.deepEqual(initialRecommendationIds([], policy), []);
  assert.deepEqual(initialRecommendationIds([option(6, [1, 1])], policy), []);
  assert.deepEqual(initialRecommendationIds([option(1, [1, 2]), option(2, [2, 1])], policy), [1]);
});

test('auto-fill never repeats one product set in several zones, whatever its order, type or main product', () => {
  const wide: LayoutPolicy = { ...policy, zones: ['BANNER', 'BUNDLE', 'CROSS_SELL', 'FBT'].map(zone => ({ zone, recommendationType: zone as RecommendationOption['type'], maxBlocks: null, maxProducts: null })) };
  const same = [option(1, [1, 2]), option(2, [2, 1], 'FBT'), { ...option(3, [1, 2], 'CROSS_SELL'), anchorProductId: 1 }, { ...option(4, [1, 2], 'CROSS_SELL'), anchorProductId: 2 }, option(5, [1, 2], 'BANNER')];
  assert.deepEqual(initialRecommendationIds(same, wide), [1]);
  // A smaller or larger group with a shared product is another set.
  assert.deepEqual(initialRecommendationIds([...same, option(6, [1], 'BANNER'), option(7, [1, 2, 3], 'FBT')], wide), [1, 6, 7]);
});
test('a set that does not fit in its first zone can still be used by another zone', () => {
  const tight: LayoutPolicy = { ...policy, zones: [{ zone: 'BUNDLE', recommendationType: 'BUNDLE', maxBlocks: 0, maxProducts: 0 }, { zone: 'FBT', recommendationType: 'FBT', maxBlocks: null, maxProducts: null }] };
  assert.deepEqual(initialRecommendationIds([option(1, [1, 2]), option(2, [1, 2], 'FBT')], tight), [2]);
});

test('auto-fill first takes groups that add a product, then fills the rest in rank order', () => {
  const zones = (maxBlocks: number, maxProducts: number): LayoutPolicy => ({ ...policy, zones: [{ zone: 'BUNDLE', recommendationType: 'BUNDLE', maxBlocks, maxProducts }] });
  const ranked = [option(1, [1, 2, 3]), option(2, [1, 2]), option(3, [2, 3]), option(4, [4, 5])].map((item, index) => ({ ...item, utility: 90 - index }));
  assert.deepEqual(initialRecommendationIds(ranked, zones(2, 9)), [1, 4]);
  assert.deepEqual(initialRecommendationIds(ranked, zones(3, 9)), [1, 2, 4], 'the remaining place goes to the best other group, listed in rank order');
});
test('auto-fill never fills fewer places than rank order alone', () => {
  const zones: LayoutPolicy = { ...policy, zones: [{ zone: 'BUNDLE', recommendationType: 'BUNDLE', maxBlocks: 2, maxProducts: 9 }] };
  const ranked = [option(1, [1, 2, 3, 4]), option(2, [1, 2, 3]), option(3, [5, 6])].map((item, index) => ({ ...item, utility: 90 - index }));
  assert.deepEqual(initialRecommendationIds(ranked, zones), [1, 2]);
});

const manual: DraftPlacement = {
  productId: 7, zone: 'BUNDLE', blockNo: 4, position: 3, sourceRecommendationId: null,
  recommendationId: null, recommendationType: null, sku: 'SKU-7', productName: 'Seven',
  snapshotWeightedUtility: 14, valid: true, validationErrors: [],
};
const sourced = { ...manual, productId: 8, blockNo: 4, position: 5, recommendationId: 88, sourceRecommendationId: 88 };

test('saved layout uses the backend section grouping, while an unsaved draft shows its current placements', () => {
  const layout = { sections: [{ zone: 'FBT', blocks: [] }, { zone: 'BUNDLE', blocks: [
    { blockNo: 4, products: [sourced, manual] },
  ] }] };
  assert.deepEqual(canvasBlocks(layout, [manual], 'BUNDLE', false).map(block => block.products.map(row => row.productId)), [[8, 7]]);
  assert.deepEqual(canvasBlocks(layout, [manual], 'BUNDLE', true).map(block => block.products.map(row => row.productId)), [[7]]);
  assert.deepEqual(canvasBlocks(layout, [], 'FBT', false), []);
});

test('F07 validates capacity by actual zone/block and rejects duplicate products or positions', () => {
  assert.deepEqual(draftErrors([manual, sourced], policy), []);
  assert.match(draftErrors([manual, { ...sourced, position: 3 }], policy).join(' '), /Position 3/);
  assert.match(draftErrors([manual, { ...sourced, productId: 7 }], policy).join(' '), /only once/);
  assert.match(draftErrors([manual, { ...sourced, blockNo: 5 }, { ...sourced, productId: 9, blockNo: 6, position: 8 }], policy).join(' '), /maximum 2 blocks/);
  assert.match(draftErrors([manual, sourced], { ...policy, zones: [{ ...policy.zones[0], maxProducts: 1 }] }).join(' '), /maximum 1 products/);
  assert.match(draftErrors([{ ...manual, blockNo: 0, position: -1 }], policy).join(' '), /positive/);
  assert.match(draftErrors([{ ...manual, zone: 'BASELINE' }], policy).join(' '), /No editable zone/);
  assert.deepEqual(draftErrors([{ ...manual, zone: 'BANNER', blockNo: 50 }], policy), []);
});

test('moving or removing one placement preserves unrelated rows and exact provenance', () => {
  const rows = [manual, sourced];
  assert.deepEqual(groupedPlacements(rows, 'BUNDLE').map(group => group.blockNo), [4]);
  const shifted = shiftPlacement(rows, 8, -1);
  assert.equal(shifted[1].position, 3);
  assert.equal(shifted[0].position, 5);
  assert.equal(samePlacements(rows, shifted), false);
  assert.equal(samePlacements(rows, [sourced, manual]), true);
  const moved = movePlacement(rows, 8, 'BANNER');
  assert.equal(moved[0], manual);
  assert.deepEqual(placementRequest(moved[1]), { productId: 8, zone: 'BANNER', blockNo: 1, position: 1, sourceRecommendationId: 88 });
  assert.equal(placementRequest(rows.filter(row => row.productId !== 8)[0]).sourceRecommendationId, null);
  assert.deepEqual(draftErrors(rows, policy), [], 'an existing source need not still appear in the ready recommendation picker');
});

test('reuses one product in two BUNDLE blocks and BANNER with independent placement identity', () => {
  const a = { ...manual, placementId: 101 };
  const b = { ...manual, placementId: 102, blockNo: 5, position: 4 };
  const c = { ...manual, placementId: 103, zone: 'BANNER', blockNo: 1, position: 1 };
  assert.deepEqual(draftErrors([a, b, c], policy), []);
  const moved = movePlacement([a, b, c], 102, 'BUNDLE', 6);
  assert.deepEqual(moved.map(row => row.blockNo), [4, 6, 1]);
  assert.equal(placementRequest(moved[1]).placementId, 102);
  assert.equal(samePlacements(moved.filter(row => row.placementId !== 102), [a, c]), true);
});
test('equivalent groups ignore placement order and provenance but preserve zone and CROSS_SELL anchor', () => {
  const block = (zone: string, blockNo: number, ids: number[], anchorProductId?: number) =>
    ids.map((productId, i) => ({ ...manual, zone, blockNo, position: blockNo * 10 + i, productId,
      anchorProductId, sourceRecommendationId: blockNo, recommendationType: zone as RecommendationOption['type'] }));
  const first = block('BUNDLE', 1, [1, 2]);
  assert.deepEqual(duplicateGroupErrors([...first, ...block('BUNDLE', 2, [1, 3]), ...block('FBT', 1, [2, 1])]), []);
  assert.match(duplicateGroupErrors([...first, ...block('BUNDLE', 2, [2, 1])]).join(' '), /Bundle Block 2.*Bundle Block 1/);
  assert.match(duplicateGroupErrors([...block('FBT', 1, [1, 2]), ...block('FBT', 2, [2, 1])]).join(' '), /FBT Block 2.*FBT Block 1/);
  const cross = block('CROSS_SELL', 1, [1, 2], 1);
  assert.deepEqual(duplicateGroupErrors([...cross, ...block('CROSS_SELL', 2, [2, 1], 2)]), []);
  assert.match(duplicateGroupErrors([...cross, ...block('CROSS_SELL', 2, [2], 1)]).join(' '), /Cross-sell Block 2.*Cross-sell Block 1/);
  assert.deepEqual(duplicateGroupErrors([...block('PROMOTION', 1, [1, 2]), ...block('PROMOTION', 2, [2, 1])]), []);
});

test('adds one recommendation product independently and will not recreate absent members on save', () => {
  const rows = addPlacements([manual], 'BUNDLE', [1], new Map(), recommendations[0]);
  assert.deepEqual(rows.map(placementRequest), [placementRequest(manual),
    { productId: 1, zone: 'BUNDLE', blockNo: 5, position: 4, sourceRecommendationId: 1 }]);
  assert.equal(addPlacements(rows, 'BUNDLE', [1, 2], new Map(), recommendations[0]).filter(row => row.productId === 1).length, 2);
  assert.equal(addPlacements(rows, 'BUNDLE', [99], new Map(), null).length, rows.length, 'manual product needs eligible snapshot data');
});

test('CROSS_SELL presentation shares authoritative anchor consensus and identifies both conflict blocks', () => {
  const group = (blockNo: number, anchorProductId: number, ids: number[], sourceRecommendationId: number) =>
    ids.map((productId, index) => ({
      placementId: blockNo * 10 + index, productId, blockNo, position: index + 1,
      zone: 'CROSS_SELL', anchorProductId, sourceRecommendationId, recommendationType: 'CROSS_SELL',
    } as DraftPlacement));
  const left = group(3, 4, [3, 4, 6], 13);
  const different = group(4, 6, [3, 4, 6], 14);
  const duplicate = group(4, 4, [6, 3], 15);
  assert.equal(effectiveCrossSellAnchor(left), 4);
  assert.equal(effectiveCrossSellAnchor(different), 6);
  assert.equal(effectiveCrossSellAnchor([left[0], different[0]]), null);
  const manual = { ...left[0], sourceRecommendationId: null, recommendationType: null };
  assert.equal(effectiveCrossSellAnchor([manual]), null);
  assert.deepEqual(duplicateGroups([...left, ...different]), []);
  assert.deepEqual(duplicateGroups([...left, ...duplicate]).map(group => [group.blockNo, group.firstBlockNo]),
    [[4, 3]]);
  assert.match(duplicateGroupErrors([...left, ...duplicate])[0], /same anchor and recommended products/);
});

test('dropping library products into an existing block keeps that block and avoids duplicates', () => {
  const recommended = addPlacements([manual], 'BUNDLE', [1, 2], new Map(), recommendations[0], 4);
  assert.deepEqual(recommended.map(row => row.blockNo), [4, 4, 4]);
  assert.deepEqual(recommended.map(row => row.position), [3, 4, 5]);
  assert.deepEqual(recommended.slice(1).map(row => row.sourceRecommendationId), [1, 1]);
  assert.deepEqual(draftErrors(recommended, policy), []);
  assert.equal(addPlacements(recommended, 'BUNDLE', [1], new Map(), recommendations[0], 4).length, recommended.length);
  const manualProduct = { productId: 9, eligible: true, productName: 'Nine', sku: 'SKU-9' } as any;
  const withManual = addPlacements(recommended, 'BUNDLE', [9], new Map([[9, manualProduct]]), null, 4);
  assert.equal(withManual.at(-1)?.blockNo, 4);
  assert.equal(withManual.at(-1)?.sourceRecommendationId, null);
  assert.deepEqual(draftErrors(withManual, policy), []);
});

test('capacity feedback explains both product and block limits before the layout changes', () => {
  const productLimit = { ...policy, zones: [{ ...policy.zones[0], maxProducts: 2 }] };
  const threeProducts = [manual, sourced, { ...manual, productId: 9, position: 6 }];
  assert.match(capacityFeedback(threeProducts, productLimit)?.message ?? '', /up to 2 placements.*create 3/);
  assert.equal(capacityFeedback(threeProducts, productLimit)?.zone, 'BUNDLE');
  const blockLimit = { ...policy, zones: [{ ...policy.zones[0], maxBlocks: 1 }] };
  assert.match(capacityFeedback([manual, { ...sourced, blockNo: 5 }], blockLimit)?.message ?? '', /up to 1 block/);
  assert.equal(capacityFeedback([manual, sourced], policy), null);
});

test('campaign decisions attach a report only for the exact current A/B versions', () => {
  const a = { ...empty, layoutId: 1, version: 3 };
  const report = { layouts: [{ layoutId: 1, layoutVersion: 3 }, { layoutId: 2, layoutVersion: 1 }] } as any;
  assert.equal(matchingReport(report, a, empty), true);
  assert.equal(matchingReport(report, a, { ...empty, version: 2 }), false);
  assert.equal(matchingReport(null, a, empty), false);
});

function transport(t: TestContext) {
  t.mock.method(authService, 'getCurrentUser', () => ({ id: 'fixture', storeId: 1, role: 'Merchandiser' }) as any);
  t.mock.method(authService, 'getSessionId', () => 'fixture-session');
  const calls: { path: string; init: RequestInit }[] = [];
  let response: (path: string, init: RequestInit) => Response = () => Response.json({});
  t.mock.method(authService, 'request', async (path: string, init: RequestInit) => { calls.push({ path, init }); return response(path, init); });
  return { calls, respond: (fn: typeof response) => { response = fn; } };
}

test('F07 reads all recommendation pages, preserves Store scope and submits only contract fields', async t => {
  const f = transport(t);
  f.respond(path => Response.json({ items: path.includes('page=0&') ? recommendations.slice(0, 2) : recommendations.slice(2), totalElements: 5, page: 0, pageSize: 2 }));
  const page = await f07f08Api.recommendations({ miningRunId: 1 });
  assert.equal(page.items.length, 5);
  assert.equal(f.calls.length, 2);
  assert.ok(f.calls.every(call => !call.path.includes('storeId')));
  assert.ok(f.calls.every(call => call.path.startsWith('/api/layouts/recommendations?miningRunId=1&')));
  f.respond(() => Response.json(empty));
  const placements = [
    { productId: 1, placementId: 31, zone: 'BUNDLE' as const, blockNo: 2, position: 1, sourceRecommendationId: 10, sku: 'display-only' },
    { productId: 2, zone: 'CROSS_SELL' as const, blockNo: 1, position: 1, sourceRecommendationId: null },
  ];
  await f07f08Api.savePlacements(2, 7, placements);
  assert.deepEqual(JSON.parse(String(f.calls.at(-1)!.init.body)), { expectedVersion: 7, placements: [
    { productId: 1, placementId: 31, zone: 'BUNDLE', blockNo: 2, position: 1, sourceRecommendationId: 10 },
    placements[1],
  ] });
  await f07f08Api.preview(2);
  assert.equal(f.calls.at(-1)!.path, '/api/layouts/2/preview');
});

test('campaign creation sends the selected Analysis and its F06 sources to Backend', async t => {
  const f = transport(t);
  f.respond(() => Response.json({ items: [{ miningRunId: 9, snapshotId: 4 }], totalElements: 1, page: 0, pageSize: 100 }));
  const analyses = await f07f08Api.analyses();
  assert.equal(analyses.items[0].miningRunId, 9);
  assert.equal(f.calls[0].path, '/api/layouts/analyses?page=0&pageSize=100');
  await f07f08Api.recommendations({ miningRunId: 9 });
  assert.match(f.calls[1].path, /miningRunId=9/);
  f.respond(() => Response.json({ campaignId: 12 }));
  await f07f08Api.createCampaign('Weekend essentials', 214, [101, 102]);
  assert.equal(f.calls[2].path, '/api/campaigns');
  assert.deepEqual(JSON.parse(String(f.calls[2].init.body)), {
    name: 'Weekend essentials', miningRunId: 214, recommendationIds: [101, 102],
  });
});

test('priority suggestions use the campaign mode saved by Backend', async t => {
  const f = transport(t);
  const suggestions = { expiry: [], seasonal: [] };
  f.respond(() => Response.json(suggestions));
  assert.deepEqual(await f07f08Api.prioritySuggestions(42), suggestions);
  assert.equal(f.calls[0].path, '/api/layouts/42/priority-suggestions');
  await f07f08Api.prioritySuggestions(43, undefined, 'COMBINED');
  assert.equal(f.calls[1].path, '/api/layouts/43/priority-suggestions?mode=COMBINED');
});

test('F07 preserves 409 errors and refuses writes by Store Admin', async t => {
  const f = transport(t);
  f.respond(() => Response.json({ error: 'Layout version is stale' }, { status: 409 }));
  await assert.rejects(f07f08Api.savePlacements(2, 1, [placementRequest(manual)]), (error: any) => error.status === 409 && /stale/.test(error.message));
  t.mock.method(authService, 'getCurrentUser', () => ({ id: 'fixture', storeId: 1, role: 'Store Admin' }) as any);
  await assert.rejects(f07f08Api.savePlacements(2, 1, [placementRequest(manual)]), /role/);
  assert.equal(f.calls.length, 1);
  f.respond(() => Response.json({ defaultLayout: true, campaign: null, layout: null }));
  assert.equal((await f07f08Api.rollback(1, 1)).defaultLayout, true);
});

test('layout requests discard responses across a changed Store session', async t => {
  transport(t).respond(() => { t.mock.method(authService, 'getSessionId', () => 'changed'); return Response.json(empty); });
  await assert.rejects(f07f08Api.layout(2), /session changed/);
});

test('cancelled layout reads cannot overwrite a newer campaign selection', async t => {
  const controller = new AbortController();
  transport(t).respond(() => { controller.abort(); return Response.json(empty); });
  await assert.rejects(f07f08Api.layout(2, controller.signal), (error: any) => error.name === 'AbortError');
});

test('F07 queries paginated snapshot products without inventing a Store input', async t => {
  const f = transport(t);
  const result = { items: [{ productId: 7, sku: 'SKU-7', productName: 'Tea', productStatus: 'ACTIVE', deleted: false,
    sellableQuantity: 4, snapshotWeightedUtility: 11, eligible: true, validationErrors: [] }], page: 2, pageSize: 20, totalElements: 41 };
  f.respond(() => Response.json(result));
  assert.deepEqual(await f07f08Api.snapshotProducts(5, 'tea & milk', 2, 20), result);
  const url = new URL(f.calls[0].path, 'http://localhost');
  assert.equal(url.pathname, '/api/layouts/products');
  assert.deepEqual(Object.fromEntries(url.searchParams), { snapshotId: '5', q: 'tea & milk', page: '2', pageSize: '20' });
});


test('reports the incomplete block without disallowing a draft save', () => {
  const first: DraftPlacement = { ...manual, zone: 'BUNDLE', blockNo: 8 };
  const error = 'BUNDLE block 8: A bundle must contain at least two different products. Add another product to this block or remove the block.';
  assert.deepEqual(draftErrors([first], policy), []);
  assert.deepEqual(bundleValidationErrors([{ ...first, zone: 'FBT' }, { ...first, zone: 'CROSS_SELL', blockNo: 2 }, { ...first, zone: 'BANNER' }]), [
    'FBT block 8: A group must contain at least two different products. Add another product to this block or remove the block.',
    'CROSS_SELL block 2: A group must contain at least two different products. Add another product to this block or remove the block.']);
  assert.deepEqual(bundleValidationErrors([first, { ...first, position: first.position + 1 }]), [error]);
  assert.deepEqual(bundleValidationErrors([first, { ...first, productId: first.productId + 1 }]), []);
});

test('F08 rejection uses the reviewed version and trimmed feedback and is limited to Store Admins', async t => {
  const f = transport(t);
  await assert.rejects(f07f08Api.reject(31, 7, 'Review shelf placement.'), /role/);
  assert.equal(f.calls.length, 0);

  t.mock.method(authService, 'getCurrentUser', () => ({ id: 'fixture', storeId: 1, role: 'Store Admin' }) as any);
  f.respond(() => Response.json({ campaignId: 31, status: 'DRAFT', version: 8 }));
  const draft = await f07f08Api.reject(31, 7, '\u001c  Review shelf placement.  \u00a0');
  assert.equal(draft.status, 'DRAFT');
  assert.equal(f.calls[0].path, '/api/campaigns/31/reject');
  assert.equal(f.calls[0].init.method, 'POST');
  assert.deepEqual(JSON.parse(String(f.calls[0].init.body)), { expectedVersion: 7, feedback: 'Review shelf placement.' });
  assert.equal(f.calls.length, 1);
});

test('F08 history preserves immutable rejection records for Store staff only', async t => {
  const f = transport(t);
  const history = [{
    historyId: 15, campaignId: 31, campaignVersion: 7, layoutId: 19, layoutVersion: 2,
    actorId: 8, actorRole: 'STORE_ADMIN', feedback: 'Review shelf placement.',
    previousStatus: 'PUBLISHED', newStatus: 'DRAFT', occurredAt: '2026-12-03T00:00:00Z',
  }];
  f.respond(() => Response.json(history));
  assert.deepEqual(await f07f08Api.rejections(31), history);

  t.mock.method(authService, 'getCurrentUser', () => ({ id: 'fixture', storeId: 1, role: 'Store Admin' }) as any);
  assert.deepEqual(await f07f08Api.rejections(31), history);
  assert.ok(f.calls.every(call => call.path === '/api/campaigns/31/rejections' && !call.init.method));

  t.mock.method(authService, 'getCurrentUser', () => ({ id: 'fixture', role: 'System Admin' }) as any);
  await assert.rejects(f07f08Api.rejections(31), /Store staff account/);
  assert.equal(f.calls.length, 2);
});


test('Phase 3 shares capacity across zones of one layout and retains separate A and B source sets', () => {
  const limit = { maxBlocks: 2, maxPlacements: 3 };
  const phase3: LayoutPolicy = { ...policy, phase3Capacity: { version: 1, totalPlacements: 2, updatedAt: "2026-12-04T00:00:00Z", updatedBy: null,
    sections: { EXPIRY: limit, SEASONAL: limit, STOCK: { maxBlocks: 1, maxPlacements: 8 }, PROMOTION: limit, BUNDLE: limit, BANNER: limit, FBT: limit, CROSS_SELL: limit } } };
  assert.deepEqual(layoutEditorPolicy(phase3, true, 'A').zones.map(row => row.zone), ['EXPIRY', 'SEASONAL', 'STOCK', 'PROMOTION']);
  const layoutB = layoutEditorPolicy(phase3, true, 'B');
  assert.deepEqual(layoutB.zones.map(row => row.zone), ['EXPIRY', 'SEASONAL', 'STOCK', 'BANNER', 'BUNDLE', 'CROSS_SELL', 'FBT', 'PROMOTION']);
  assert.equal(layoutB.zones.find(row => row.zone === 'EXPIRY')?.maxProducts, 3);
  assert.equal(layoutB.zones.find(row => row.zone === 'SEASONAL')?.maxBlocks, 2);
  const priorityRows = addPlacements(addPlacements([], 'EXPIRY', [1], new Map([[1, { productId: 1, eligible: true } as SnapshotProductOption]]), null),
    'SEASONAL', [2], new Map([[2, { productId: 2, eligible: true } as SnapshotProductOption]]), null);
  assert.deepEqual(draftErrors(priorityRows, layoutB, false), []);
  assert.deepEqual(draftErrors(priorityRows, draftValidationPolicy(layoutB, true), false), []);
  assert.equal(draftValidationPolicy(layoutB, true).phase3Capacity, undefined);
  assert.deepEqual(priorityRows.map(placementRequest).map(row => [row.zone, row.sourceRecommendationId]),
    [['EXPIRY', null], ['SEASONAL', null]]);
  assert.deepEqual(initialRecommendationIds([option(1, [1, 2]), option(2, [3], 'BANNER')], layoutB), [1]);
  assert.deepEqual(layoutEditorPolicy(phase3, false, 'A').zones, policy.zones);
});

test('Phase 3 priority placements share one block with independent reuse and stable original rank', () => {
  const product = { productId: 11, sku: 'sku11', productName: 'Rice', productStatus: 'ACTIVE', deleted: false,
    sellableQuantity: 2, snapshotWeightedUtility: null, eligible: true, validationErrors: [] };
  const lookup = new Map([[11, product], [22, { ...product, productId: 22 }]]);
  const first = addPlacements([], 'EXPIRY', [11], lookup, null);
  const reused = addPlacements(addPlacements(first, 'EXPIRY', [22, 11], lookup, null), 'SEASONAL', [11], lookup, null);
  assert.deepEqual(reused.map(row => [row.zone, row.blockNo, row.position]), [['EXPIRY', 1, 1], ['EXPIRY', 1, 2], ['SEASONAL', 1, 1]]);
  const frozen = { ...reused[0], placementId: 50, priorityEvidence: { source: 'EXPIRY', rankingPosition: 1, referenceDate: '2026-12-04', policyVersion: 'V1' } };
  const reordered = shiftPlacement([frozen, ...reused.slice(1)], 50, 1);
  assert.equal(reordered[0].position, 2);
  assert.deepEqual(reordered[0].priorityEvidence, frozen.priorityEvidence);
  assert.equal(placementRequest(reordered[0]).placementId, 50);
});

test('the campaign mode decides which priority sections Layout A offers', () => {
  const zones = (mode: PriorityMode) => layoutEditorPolicy(policy, true, 'A', mode).zones.map(row => row.zone);
  assert.deepEqual(zones('COMBINED'), ['EXPIRY', 'SEASONAL', 'STOCK', 'PROMOTION']);
  assert.deepEqual(zones('EXPIRY_ONLY'), ['EXPIRY', 'PROMOTION']);
  assert.deepEqual(zones('SEASONAL_ONLY'), ['SEASONAL', 'PROMOTION']);
  assert.deepEqual(zones('STOCK_ONLY'), ['STOCK', 'PROMOTION']);
  assert.equal(layoutEditorPolicy(policy, true, 'B', 'STOCK_ONLY').zones.length, 8);
});

test('Stock Priority products share one group, are saved without a recommendation and stop at the limit', () => {
  const limit = { maxBlocks: 9, maxPlacements: 99 };
  const limits: LayoutPolicy = { ...policy, phase3Capacity: { version: 1, totalPlacements: 77, updatedAt: '2026-12-28T00:00:00Z', updatedBy: null,
    sections: { EXPIRY: limit, SEASONAL: limit, STOCK: { maxBlocks: 1, maxPlacements: 8 }, PROMOTION: limit, BUNDLE: limit, BANNER: limit, FBT: limit, CROSS_SELL: limit } } };
  const ids = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  const known = new Map(ids.map(id => [id, { productId: id, eligible: true } as SnapshotProductOption]));
  const editor = layoutEditorPolicy(limits, true, 'A', 'STOCK_ONLY');
  let rows = ids.slice(0, 8).reduce((all, id) => addPlacements(all, 'STOCK', [id], known, null), [] as ReturnType<typeof addPlacements>);
  assert.deepEqual(rows.map(placementRequest).map(row => [row.zone, row.blockNo, row.position, row.sourceRecommendationId]),
    ids.slice(0, 8).map((_, index) => ['STOCK', 1, index + 1, null]));
  assert.deepEqual(draftErrors(rows, editor, false), []);
  rows = addPlacements(rows, 'STOCK', [9], known, null);
  assert.deepEqual(draftErrors(rows, editor, false), ['Stock Priority: maximum 8 products.']);
});
