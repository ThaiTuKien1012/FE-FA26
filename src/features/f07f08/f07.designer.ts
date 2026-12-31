import type { CampaignReport, LayoutPolicy, LayoutView, Placement, PlacementRequest, PriorityMode, RecommendationOption, RecommendationType, SnapshotProductOption } from './f07f08.api';

export const ZONES: RecommendationType[] = ['BANNER', 'BUNDLE', 'CROSS_SELL', 'FBT'];
export const OPERATIONAL_ZONES = ['EXPIRY', 'SEASONAL', 'PROMOTION'] as const;
export type OperationalZone = typeof OPERATIONAL_ZONES[number];
export type PlacementZone = RecommendationType | OperationalZone;

export function isOperationalZone(zone: string): zone is OperationalZone {
  return OPERATIONAL_ZONES.some(value => value === zone);
}

type PriorityZone = Exclude<OperationalZone, 'PROMOTION'>;
const PRIORITY_ZONES: Record<PriorityMode, PriorityZone[]> = {
  COMBINED: ['EXPIRY', 'SEASONAL'], EXPIRY_ONLY: ['EXPIRY'], SEASONAL_ONLY: ['SEASONAL'], STOCK_ONLY: [],
};

/** The campaign mode limits Layout A only; Layout B always offers every section. */
export function priorityZones(role: 'A' | 'B', mode: PriorityMode): PriorityZone[] {
  return PRIORITY_ZONES[role === 'A' ? mode : 'COMBINED'];
}

export function isPriorityZone(zone: string): zone is PriorityZone {
  return PRIORITY_ZONES.COMBINED.some(value => value === zone);
}

export function layoutEditorPolicy(policy: LayoutPolicy, priority: boolean, role: 'A' | 'B', mode: PriorityMode = 'COMBINED'): LayoutPolicy {
  if (!priority) return { ...policy, phase3Capacity: undefined };
  const zones: PlacementZone[] = [...priorityZones(role, mode), ...(role === 'B' ? ZONES : []), 'PROMOTION'];
  return { ...policy, zones: zones.map(zone => ({
    zone, recommendationType: editableZone(zone) ? zone : null,
    maxBlocks: policy.phase3Capacity?.sections[zone]?.maxBlocks ?? null,
    maxProducts: policy.phase3Capacity?.sections[zone]?.maxPlacements ?? null,
  })) };
}

export function draftValidationPolicy(policy: LayoutPolicy, priority: boolean): LayoutPolicy {
  return priority ? { ...policy, phase3Capacity: undefined,
    zones: policy.zones.map(zone => ({ ...zone, maxBlocks: null, maxProducts: null })) } : policy;
}

export const ZONE_LABELS: Record<string, string> = { EXPIRY: 'Expiry Priority', SEASONAL: 'Seasonal Priority', STOCK: 'Stock Priority (no longer used)', PROMOTION: 'Product Promotions', BASELINE: 'Baseline products', BANNER: 'Featured products', BUNDLE: 'Product bundles', CROSS_SELL: 'Cross-sell', FBT: 'Frequently bought together' };
export type DraftPlacement = Omit<Placement, 'snapshotWeightedUtility'> & { snapshotWeightedUtility: number | null; draftPlacementId?: number };

export function canvasBlocks(layout: Pick<LayoutView, 'sections'>, rows: DraftPlacement[], zone: string, dirty: boolean) {
  const saved = !dirty && layout.sections?.find(section => section.zone === zone);
  return saved ? saved.blocks.map(block => ({ blockNo: block.blockNo, products: [...block.products] }))
    : groupedPlacements(rows, zone);
}

export function placementIdentity(row: DraftPlacement): number {
  return row.placementId ?? row.draftPlacementId ?? row.productId;
}

export function editableZone(zone: string): zone is RecommendationType {
  return ZONES.some(value => value === zone);
}

export function placementRequest(row: DraftPlacement): PlacementRequest {
  if (!editableZone(row.zone) && !isOperationalZone(row.zone)) throw new Error('Select an editable layout section.');
  const { productId, zone, blockNo, position, sourceRecommendationId, placementId } = row;
  return { productId, zone, blockNo, position, sourceRecommendationId, ...(placementId === undefined ? {} : { placementId }) };
}

export function samePlacements(a: DraftPlacement[], b: DraftPlacement[]): boolean {
  const previous = new Map(b.map(row => [placementIdentity(row), row]));
  return a.length === b.length && a.every(row => {
    const old = previous.get(placementIdentity(row));
    return old && row.productId === old.productId && row.zone === old.zone && row.blockNo === old.blockNo && row.position === old.position
      && row.sourceRecommendationId === old.sourceRecommendationId;
  });
}

function positiveInteger(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

/** Same rule and wording as the server's READY check: the message names the block and how to fix it. */
export function bundleValidationErrors(rows: DraftPlacement[]): string[] {
  return (['BUNDLE', 'FBT', 'CROSS_SELL'] as const).flatMap(zone => groupedPlacements(rows, zone)
    .filter(block => new Set(block.products.map(product => product.productId)).size < 2)
    .map(block => `${zone} block ${block.blockNo}: A ${zone === 'BUNDLE' ? 'bundle' : 'group'} must contain at least two different products. Add another product to this block or remove the block.`));
}

const comparableZones = ['BUNDLE', 'FBT', 'CROSS_SELL'] as const;
type ComparableZone = typeof comparableZones[number];
type GroupProduct = { productId: number; anchorProductId?: number | null; recommendationType: string | null };

export function effectiveCrossSellAnchor(products: readonly GroupProduct[]): number | null {
  const anchor = products[0]?.anchorProductId;
  return anchor != null && products.every(row => row.recommendationType === 'CROSS_SELL' && row.anchorProductId === anchor)
    ? anchor : null;
}

function groupKey(zone: ComparableZone, products: GroupProduct[]) {
  const distinct = [...new Set(products.map(row => row.productId))].sort((a, b) => a - b);
  if (!distinct.length || (zone !== 'CROSS_SELL' && distinct.length < 2)) return null;
  const anchor = zone === 'CROSS_SELL' ? effectiveCrossSellAnchor(products) : null;
  const targets = distinct.filter(id => id !== anchor);
  return targets.length ? { anchor, key: JSON.stringify([zone, anchor, targets]) } : null;
}

export function duplicateGroups(rows: DraftPlacement[]) {
  const errors: Array<{ zone: ComparableZone; blockNo: number; firstBlockNo: number; message: string; serverMessage: string }> = [];
  for (const zone of comparableZones) {
    const firstByKey = new Map<string, number>();
    const label = { BUNDLE: 'Bundle', FBT: 'FBT', CROSS_SELL: 'Cross-sell' }[zone];
    for (const block of groupedPlacements(rows, zone)) {
      const group = groupKey(zone, block.products);
      if (!group) continue;
      const first = firstByKey.get(group.key);
      if (first === undefined) firstByKey.set(group.key, block.blockNo);
      else {
        const reason = zone !== 'CROSS_SELL' ? 'Both groups contain the same products.'
          : group.anchor === null ? 'Both groups are unanchored and contain the same products.'
          : 'Both groups have the same anchor and recommended products.';
        errors.push({ zone, blockNo: block.blockNo, firstBlockNo: first,
          message: `${label} Block ${block.blockNo} duplicates ${label} Block ${first}. ${reason}`,
          serverMessage: `${label} Block ${block.blockNo}: A ${zone === 'BUNDLE' ? 'bundle' : 'group'} with the same products already exists in ${label} Block ${first}.` });
      }
    }
  }
  return errors;
}

export function duplicateGroupErrors(rows: DraftPlacement[]): string[] {
  return duplicateGroups(rows).map(conflict => conflict.message);
}

export function draftErrors(rows: DraftPlacement[], policy: LayoutPolicy, checkEligibility = true): string[] {
  const errors = new Set<string>();
  const blockProducts = new Set<string>();
  const positions = new Set<string>();
  for (const row of rows) {
    const { productId, zone, blockNo, position, sourceRecommendationId } = row;
    if (zone === 'STOCK') {
      errors.add('Remove the Stock Priority products from the draft. Use Promotion for discounted products.');
      continue;
    }
    if ((!editableZone(zone) && !isOperationalZone(zone)) || !policy.zones.some(item => item.zone === zone)) errors.add(`No editable zone is configured for ${zone}.`);
    if (!positiveInteger(productId) || !positiveInteger(blockNo) || !positiveInteger(position)
      || blockNo > 2147483647 || position > 2147483647 || productId > 2147483647
      || (sourceRecommendationId !== null && !positiveInteger(sourceRecommendationId))) {
      errors.add(`Product #${productId} needs valid positive IDs, a block number and a position.`);
    }
    const blockProduct = `${zone}:${blockNo}:${productId}`;
    if (blockProducts.has(blockProduct)) errors.add(`Product #${productId} can appear only once in a block.`);
    blockProducts.add(blockProduct);
    const slot = `${zone}:${position}`;
    if (positions.has(slot)) errors.add(`Position ${position} is already in use in ${zone}.`);
    positions.add(slot);
    if (checkEligibility && !row.valid) {
      errors.add(`Product #${productId}: ${row.validationErrors.join(' ') || 'This placement is not eligible.'}`);
    }
  }
  for (const zone of policy.zones.filter(item => editableZone(item.zone) || isOperationalZone(item.zone))) {
    const items = rows.filter(row => row.zone === zone.zone);
    const blocks = new Set(items.map(row => row.blockNo)).size;
    if (zone.maxBlocks !== null && blocks > zone.maxBlocks) errors.add(`${ZONE_LABELS[zone.zone]}: maximum ${zone.maxBlocks} blocks.`);
    if (zone.maxProducts !== null && items.length > zone.maxProducts) errors.add(`${ZONE_LABELS[zone.zone]}: maximum ${zone.maxProducts} products.`);
  }
  if (policy.phase3Capacity && rows.length > policy.phase3Capacity.totalPlacements) {
    errors.add(`Maximum ${policy.phase3Capacity.totalPlacements} placements across this layout.`);
  }
  return [...errors];
}

export function totalCapacityMessage(used: number, limit: number): string {
  const excess = used - limit;
  return `This layout uses ${used} of ${limit} allowed placements. Remove ${excess} ${excess === 1 ? 'placement' : 'placements'} to continue.`;
}

export function capacityFeedback(rows: DraftPlacement[], policy: LayoutPolicy): { zone: string; message: string } | null {
  for (const limit of policy.zones.filter(item => editableZone(item.zone) || isOperationalZone(item.zone))) {
    const items = rows.filter(row => row.zone === limit.zone);
    const label = ZONE_LABELS[limit.zone];
    if (limit.maxProducts !== null && items.length > limit.maxProducts) {
      return { zone: limit.zone, message: `${label} allows up to ${limit.maxProducts} placements. This change would create ${items.length}; remove a placement first.` };
    }
    const blocks = new Set(items.map(row => row.blockNo)).size;
    if (limit.maxBlocks !== null && blocks > limit.maxBlocks) {
      return { zone: limit.zone, message: `${label} allows up to ${limit.maxBlocks} blocks. Use an existing block or remove a block first.` };
    }
  }
  if (policy.phase3Capacity && rows.length > policy.phase3Capacity.totalPlacements) {
    return { zone: '', message: totalCapacityMessage(rows.length, policy.phase3Capacity.totalPlacements) };
  }
  return null;
}

/** Pick whole approved F06 groups for an empty Layout B, within its limits. No product set is used twice.
 * Groups that add a product come first; the remaining places go to the other groups, both in rank order.
 * When that would fill fewer places than rank order alone, rank order wins. */
export function initialRecommendationIds(options: RecommendationOption[], policy: LayoutPolicy): number[] {
  const ranked = [...options].sort((a, b) => b.utility - a.utility || a.recommendationId - b.recommendationId);
  const byRank = fillLayout(ranked, policy, false), varied = fillLayout(ranked, policy, true);
  const selected = varied.placements < byRank.placements ? byRank.ids : varied.ids;
  return ranked.map(option => option.recommendationId).filter(id => selected.has(id));
}

function fillLayout(ranked: RecommendationOption[], policy: LayoutPolicy, newProductsFirst: boolean) {
  const ids = new Set<number>(), productSets = new Set<string>(), products = new Set<number>();
  const zoneCounts = new Map<string, { blocks: number; products: number }>();
  let placements = 0;
  for (const onlyNew of newProductsFirst ? [true, false] : [false]) for (const option of ranked) {
    const zone = policy.zones.find(item => item.zone === option.type);
    const count = zoneCounts.get(option.type) ?? { blocks: 0, products: 0 };
    const unique = new Set(option.productIds);
    // One product set takes one block of the whole layout, whatever its zone, type or main product.
    const key = [...unique].sort((a, b) => a - b).join();
    if (!zone || unique.size !== option.productIds.length || !unique.size || productSets.has(key)
      || (onlyNew && option.productIds.every(id => products.has(id)))
      || (policy.phase3Capacity && placements + unique.size > policy.phase3Capacity.totalPlacements)
      || (zone.maxBlocks !== null && count.blocks + 1 > zone.maxBlocks)
      || (zone.maxProducts !== null && count.products + unique.size > zone.maxProducts)) continue;
    ids.add(option.recommendationId);
    productSets.add(key);
    unique.forEach(id => products.add(id));
    placements += unique.size;
    zoneCounts.set(option.type, { blocks: count.blocks + 1, products: count.products + unique.size });
  }
  return { ids, placements };
}

export function groupedPlacements(rows: DraftPlacement[], zone: string) {
  const groups = new Map<number, DraftPlacement[]>();
  const ordered = rows.filter(row => row.zone === zone).sort((a, b) => a.blockNo - b.blockNo || a.position - b.position);
  for (const row of ordered) {
    if (!groups.has(row.blockNo)) groups.set(row.blockNo, []);
    groups.get(row.blockNo)!.push(row);
  }
  return [...groups].map(([blockNo, products]) => ({ blockNo, products }));
}

function afterLast(rows: DraftPlacement[], zone: string, field: 'blockNo' | 'position'): number {
  return rows.reduce((last, row) => row.zone === zone ? Math.max(last, row[field]) : last, 0) + 1;
}

export function movePlacement(rows: DraftPlacement[], id: number, zone: PlacementZone, blockNo?: number): DraftPlacement[] {
  return rows.map(row => {
    if (placementIdentity(row) !== id || (row.zone === zone && blockNo === undefined)) return row;
    return { ...row, zone, blockNo: blockNo ?? afterLast(rows, zone, 'blockNo'),
      position: row.zone === zone ? row.position : afterLast(rows, zone, 'position') };
  });
}

export function reorderPlacement(rows: DraftPlacement[], id: number, targetId: number, side: 'before' | 'after'): DraftPlacement[] {
  const row = rows.find(item => placementIdentity(item) === id);
  if (!row || id === targetId) return rows;

  const peers = rows.filter(item => item.zone === row.zone && item.blockNo === row.blockNo)
    .sort((a, b) => a.position - b.position);
  const ordered = peers.filter(item => item !== row);
  const targetIndex = ordered.findIndex(item => placementIdentity(item) === targetId);
  if (targetIndex < 0) return rows;
  ordered.splice(targetIndex + (side === 'after' ? 1 : 0), 0, row);

  const positions = new Map(ordered.map((item, index) => [item, peers[index].position]));
  return rows.map(item => {
    const position = positions.get(item);
    return position === undefined || position === item.position ? item : { ...item, position };
  });
}

export function shiftPlacement(rows: DraftPlacement[], id: number, direction: -1 | 1): DraftPlacement[] {
  const row = rows.find(item => placementIdentity(item) === id);
  if (!row) return rows;
  const peers = rows.filter(item => item.zone === row.zone && item.blockNo === row.blockNo).sort((a, b) => a.position - b.position);
  const other = peers[peers.indexOf(row) + direction];
  if (!other) return rows;
  return rows.map(item => item === row ? { ...item, position: other.position }
    : item === other ? { ...item, position: row.position } : item);
}

export function addPlacements(rows: DraftPlacement[], zone: PlacementZone, productIds: readonly number[],
  products: ReadonlyMap<number, SnapshotProductOption>, source: RecommendationOption | null, targetBlockNo?: number): DraftPlacement[] {
  const blockNo = targetBlockNo ?? (isPriorityZone(zone) ? 1 : afterLast(rows, zone, 'blockNo'));
  const existing = new Set(rows.filter(row => row.zone === zone && row.blockNo === blockNo).map(row => row.productId));
  let position = afterLast(rows, zone, 'position');
  let nextDraftPlacementId = Math.min(0, ...rows.map(row => row.draftPlacementId ?? 0)) - 1;
  const additions: DraftPlacement[] = [];
  for (const productId of new Set(productIds)) {
    const product = products.get(productId);
    if (existing.has(productId) || (source && !source.productIds.includes(productId))
      || (!source && !product?.eligible) || product?.eligible === false) continue;
    additions.push({
      productId, draftPlacementId: nextDraftPlacementId--, zone, blockNo, position: position++, sourceRecommendationId: source?.recommendationId ?? null,
      recommendationId: source?.recommendationId ?? null, recommendationType: source?.type ?? null,
      anchorProductId: source?.anchorProductId ?? null,
      sku: product?.sku ?? '', productName: product?.productName ?? `Product #${productId}`,
      snapshotWeightedUtility: product?.snapshotWeightedUtility ?? null, valid: true, validationErrors: [],
    });
  }
  return [...rows, ...additions];
}

export function matchingReport(report: CampaignReport | null, a: LayoutView, b: LayoutView): boolean {
  return !!report && report.layouts.some(row => row.layoutId === a.layoutId && row.layoutVersion === a.version)
    && report.layouts.some(row => row.layoutId === b.layoutId && row.layoutVersion === b.version);
}

export const formatUtility = (value: number | null | undefined) => value == null ? 'N/A' : new Intl.NumberFormat('en-GB', { maximumFractionDigits: 6 }).format(value);
