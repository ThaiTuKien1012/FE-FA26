import { authService } from '../../services/authService';

export const CAPACITY_SECTIONS = [
  ['EXPIRY', 'Expiry Priority'],
  ['SEASONAL', 'Seasonal Priority'],
  ['STOCK', 'Stock Priority'],
  ['BANNER', 'Banner'],
  ['BUNDLE', 'Bundle'],
  ['CROSS_SELL', 'Cross-sell'],
  ['FBT', 'Frequently Bought Together'],
  ['PROMOTION', 'Promotion'],
] as const;

export type CapacitySection = (typeof CAPACITY_SECTIONS)[number][0];
type SectionLimit<T extends number | string> = { maxBlocks: T; maxPlacements: T };
type CapacityValues<T extends number | string> = {
  totalPlacements: T;
  sections: Record<CapacitySection, SectionLimit<T>>;
};

export type CapacityDraft = CapacityValues<string>;
export type CapacityUpdate = CapacityValues<number> & { expectedVersion: number };
export type LayoutCapacityPolicy = CapacityValues<number> & {
  version: number;
  updatedBy: number | null;
  updatedAt: string;
};

function sectionRecord<T>(make: (zone: CapacitySection, label: string) => T): Record<CapacitySection, T> {
  return Object.fromEntries(CAPACITY_SECTIONS.map(([zone, label]) => [zone, make(zone, label)])) as Record<CapacitySection, T>;
}

function positiveInt(input: string, label: string): number {
  const value = Number(input);
  if (!/^\d+$/.test(input) || value < 1 || value > 2147483647) {
    throw new Error(`${label} must be a positive whole number of at most 2147483647.`);
  }
  return value;
}

export function buildCapacityUpdate(version: number, draft: CapacityDraft): CapacityUpdate {
  return {
    expectedVersion: version,
    totalPlacements: positiveInt(draft.totalPlacements, 'Total placements'),
    sections: sectionRecord((zone, label) => ({
      maxBlocks: positiveInt(draft.sections[zone].maxBlocks, `${label} block limit`),
      maxPlacements: positiveInt(draft.sections[zone].maxPlacements, `${label} placement limit`),
    })),
  };
}

export function capacityDraft(policy: LayoutCapacityPolicy): CapacityDraft {
  return {
    totalPlacements: String(policy.totalPlacements),
    sections: sectionRecord(zone => ({
      maxBlocks: String(policy.sections[zone].maxBlocks),
      maxPlacements: String(policy.sections[zone].maxPlacements),
    })),
  };
}

export function capacityUsage(rows: ReadonlyArray<{ zone: string; blockNo: number }>) {
  const counts = sectionRecord(() => ({ blocks: new Set<number>(), placements: 0 }));
  for (const row of rows) {
    if (!Object.prototype.hasOwnProperty.call(counts, row.zone)) continue;
    const section = counts[row.zone as CapacitySection];
    section.blocks.add(row.blockNo);
    section.placements++;
  }
  return {
    totalPlacements: rows.length,
    sections: sectionRecord(zone => ({ blocks: counts[zone].blocks.size, placements: counts[zone].placements })),
  };
}

class CapacityRequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export const isCapacityVersionConflict = (error: unknown) => error instanceof CapacityRequestError && error.status === 409;

function positiveSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function isCapacityPolicy(value: unknown): value is LayoutCapacityPolicy {
  if (!value || typeof value !== 'object') return false;
  const policy = value as Partial<LayoutCapacityPolicy>;
  return positiveSafeInteger(policy.version) && positiveSafeInteger(policy.totalPlacements)
    && typeof policy.updatedAt === 'string'
    && (policy.updatedBy == null || positiveSafeInteger(policy.updatedBy))
    && CAPACITY_SECTIONS.every(([zone]) => {
      const limit = policy.sections?.[zone];
      return positiveSafeInteger(limit?.maxBlocks) && positiveSafeInteger(limit?.maxPlacements);
    });
}

async function requestPolicy(options: RequestInit): Promise<LayoutCapacityPolicy> {
  const response = await authService.request('/api/system/layouts/capacity-policy', options);
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = data && typeof data === 'object' && 'error' in data ? data.error : undefined;
    throw new CapacityRequestError(response.status,
      typeof detail === 'string' ? detail : `Layout capacity request failed (HTTP ${response.status}).`);
  }
  if (!isCapacityPolicy(data)) throw new Error('The server returned an invalid layout capacity policy.');
  return data;
}

export const getLayoutCapacityPolicy = (signal?: AbortSignal) => requestPolicy({ signal });

export const updateLayoutCapacityPolicy = (update: CapacityUpdate, signal?: AbortSignal) => requestPolicy({
  method: 'PUT',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(update),
  signal,
});
