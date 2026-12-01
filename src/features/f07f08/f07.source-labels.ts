import type { RecommendationOption } from './f07f08.api';

export function sourceOverlaps(productId: number, baselineIds: readonly number[], recommendations: readonly RecommendationOption[]) {
  return {
    inBaseline: baselineIds.includes(productId),
    recommendationIds: recommendations.filter(item => item.productIds.includes(productId)).map(item => item.recommendationId),
  };
}
