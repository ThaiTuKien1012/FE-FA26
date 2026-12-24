import { useEffect, useRef, useState } from 'react';
import { authService } from '../../services/authService';
import { f05Api, F05ApiError } from './f05.api';
import type { PatternView } from './f05.types';

export function patternReadScope() {
  const user = authService.getCurrentUser();
  return JSON.stringify([authService.getSessionId() || authService.getToken(), user?.id, user?.storeId, user?.role]);
}

const PRODUCT_LABEL_CONCURRENCY = 4;
type ProductLabels = ReadonlyMap<number, string>;
const emptyLabels: ProductLabels = new Map();

export async function loadPatternLabels(
  patterns: readonly PatternView[],
  cache: Map<number, string>,
  controller: AbortController,
  scope: string,
): Promise<ProductLabels> {
  const ids = new Set(patterns.flatMap(pattern => pattern.productIds));
  const labels = new Map<number, string>();
  const missing: number[] = [];
  for (const id of ids) {
    const name = cache.get(id);
    if (name === undefined) missing.push(id);
    else labels.set(id, name);
  }

  const isCurrent = () => !controller.signal.aborted && patternReadScope() === scope;
  const remaining = missing.values();
  const worker = async () => {
    while (isCurrent()) {
      const next = remaining.next();
      if (next.done) return;
      try {
        const name = await f05Api.getProductLabel(next.value, controller.signal);
        if (isCurrent()) {
          cache.set(next.value, name);
          labels.set(next.value, name);
        }
      } catch (error) {
        // A missing label falls back to its ID. An authorization failure stops all reads.
        if (error instanceof F05ApiError && (error.status === 401 || error.status === 403)) controller.abort();
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(PRODUCT_LABEL_CONCURRENCY, missing.length) }, worker));
  return labels;
}

export function usePatternLabels(patterns: readonly PatternView[] | undefined, labelKey: string, cacheKey: string, scope: string): ProductLabels {
  const cache = useRef({ key: '', labels: new Map<number, string>() });
  const [result, setResult] = useState<{ key: string; labels: ProductLabels }>();

  useEffect(() => {
    if (!patterns) return;
    if (cache.current.key !== cacheKey) cache.current = { key: cacheKey, labels: new Map() };
    const controller = new AbortController();
    void loadPatternLabels(patterns, cache.current.labels, controller, scope).then(labels => {
      if (!controller.signal.aborted && patternReadScope() === scope) setResult({ key: labelKey, labels });
    });
    return () => controller.abort();
  }, [patterns, labelKey, cacheKey, scope]);

  return result?.key === labelKey ? result.labels : emptyLabels;
}
