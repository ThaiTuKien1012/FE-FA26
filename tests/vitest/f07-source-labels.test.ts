import { expect, test } from 'vitest';
import type { RecommendationOption } from '../../src/features/f07f08/f07f08.api';
import { sourceOverlaps } from '../../src/features/f07f08/f07.source-labels';

test('overlapping products retain baseline and every recommendation source', () => {
  const sources: RecommendationOption[] = [
    { recommendationId: 11, snapshotId: 1, type: 'BUNDLE', utility: 1, version: 1, productIds: [3, 8] },
    { recommendationId: 12, snapshotId: 1, type: 'BUNDLE', utility: 1, version: 1, productIds: [3, 9] },
  ];
  expect(sourceOverlaps(3, [3, 7], sources)).toEqual({ inBaseline: true, recommendationIds: [11, 12] });
  expect(sourceOverlaps(8, [3, 7], sources)).toEqual({ inBaseline: false, recommendationIds: [11] });
});
