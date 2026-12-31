import { expect, it } from 'vitest';
import { bundleSummary } from '../../src/features/f11/BundleActivityOverview';
import type { BundleAdditions } from '../../src/features/f11/f11.types';

const input = (MINED: number, MANUAL: number, total = MINED + MANUAL) => Object.freeze({
  campaignId: null, totalAddActions: total, addActionsByOrigin: Object.freeze({ MINED, MANUAL }), totalAddedProductUnits: 652,
}) as BundleAdditions;

it.each([[156,84,65],[100,0,100],[0,100,0],[1,2,33.3],[2,1,66.7],[1,Number.MAX_SAFE_INTEGER-1,0]])(
  'maps %s recommended and %s manual', (mined, manual, percent) => {
    const result = bundleSummary(input(mined,manual))!;
    expect(result.recommendedPercent).toBe(percent);
    expect(result.manualPercent + percent).toBeCloseTo(100);
    expect(result.share).toBe(mined / (mined + manual));
  });
it('accepts zero and rejects incomplete or inconsistent counts', () => {
  expect(bundleSummary(input(0,0))).toMatchObject({ total:0, share:0 });
  for (const data of [undefined, input(1,2,4),input(-1,2),input(1.5,2),input(Infinity,0),
    {...input(1,2),totalAddedProductUnits:null}, {...input(1,2), addActionsByOrigin:null}]) {
    expect(bundleSummary(data as BundleAdditions)).toBeNull();
  }
});
