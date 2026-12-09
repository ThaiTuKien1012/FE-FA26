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
