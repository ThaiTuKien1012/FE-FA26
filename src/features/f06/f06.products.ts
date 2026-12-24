import { authService } from '../../services/authService';

/** Only consume an image location actually advertised by the authorized Product
 * response. Never synthesize an image route or attach tokens to external URLs. */
export function recommendationProductImage(value: unknown): string | null {
  if(typeof value!=='string'||!value.trim())return null;
  const text=value.trim();
  if(text.startsWith('/')&&!text.startsWith('//'))return text;
  try { const url=new URL(text);return /^https?:$/.test(url.protocol)&&!url.username&&!url.password?url.href:null; }
  catch { return null; }
}

/** Uploaded Product images are served anonymously at /api/public/products/{id}/images/{file}. Only that exact
 * route, for the same Product, may be displayed directly; any other /api/ path still goes through the session. */
export function isPublicProductImagePath(pathname: string, id: number): boolean {
  return new RegExp(`^/api/public/products/${id}/images/[A-Za-z0-9._-]+$`).test(pathname);
}

/** Existing own-Store F02 GET, used for optional names in details and the Store Admin list. Its current
 * storeApi wrapper has no AbortSignal, so use the same authenticated transport
 * with cancellation here. Unresolved names have an honest presentation fallback.
 */
export async function readRecommendationProductNames(ids: number[], signal: AbortSignal, cache?: Map<number, string | null>, images?: Map<number,string>): Promise<Record<number, string>> {
  const names: Record<number, string> = {};
  const unique = [...new Set(ids)];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(4, unique.length) }, async () => {
    while (next < unique.length && !signal.aborted) {
      const id = unique[next++];
      if (cache?.has(id)) { const name = cache.get(id); if (name) names[id] = name; continue; }
      try {
        const response = await authService.request(`/api/products/${id}`, { signal, headers: { Accept: 'application/json' } });
        const product: unknown = response.ok ? await response.json() : null;
        signal.throwIfAborted();
        if (product && typeof product === 'object' && 'id' in product && product.id === id &&
            'name' in product && typeof product.name === 'string' && product.name.trim()) {
          const image=recommendationProductImage('imageUrl' in product?product.imageUrl:undefined);
          if(image)images?.set(id,image);else images?.delete(id);
          names[id] = product.name;
          cache?.set(id, product.name);
        } else if (response.status === 404) cache?.set(id, null);
        // Bound this mounted, Store/session-scoped presentation cache.
        if (cache && cache.size > 500) { const oldest=cache.keys().next().value!;cache.delete(oldest);images?.delete(oldest); }
      } catch { signal.throwIfAborted(); }
    }
  }));
  signal.throwIfAborted();
  return names;
}
