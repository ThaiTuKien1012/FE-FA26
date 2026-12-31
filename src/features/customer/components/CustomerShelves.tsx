import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { customerApi } from '../customer.api';
import type { CategoryShelf, StoreProduct } from '../customer.types';
import { customerHomePath, customerPath } from '../customerRoutes';
import { shelfMode } from '../customerShelves';
import { CustomerProductRow } from './CustomerProductRow';
import { ProductCard } from './CustomerCommerce';
import '../customer-shelves.css';

// Optional reads have their own deadlines. A failure never changes the main page's loading/error state.
async function optional<T>(parent: AbortSignal, load: (signal: AbortSignal) => Promise<T[]>): Promise<T[]> {
  const request = new AbortController();
  const abort = () => request.abort();
  parent.addEventListener('abort', abort);
  const timer = window.setTimeout(abort, 1500);
  try {
    const data = await load(request.signal);
    return Array.isArray(data) && !request.signal.aborted ? data : [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
    parent.removeEventListener('abort', abort);
  }
}

function Row({ title, action, products, card, className = '' }: {
  title: string; action?: ReactNode; products: StoreProduct[]; card: (p: StoreProduct) => ReactNode; className?: string;
}) {
  if (!products.length) return null;
  return <section className={`customer-shelf ${className}`} data-category-shelf="" aria-label={title}>
    <CustomerProductRow title={title} count={products.length} heading={<><h2 tabIndex={-1}>{title}</h2>{action}</>}>
      {products.map(card)}
    </CustomerProductRow>
  </section>;
}

export function useHomeShelves(slug: string | null) {
  const [data, setData] = useState<{ slug: string; rows: CategoryShelf[] }>();
  useEffect(() => {
    if (!slug) return;
    const request = new AbortController();
    void optional(request.signal, signal => customerApi.categoryShelves(slug, signal)).then(result => {
      const list = document.getElementById('fm-products');
      // Never insert several rows above a customer who already reached the catalogue.
      if (!request.signal.aborted && !(window.scrollY > 0 && list && list.getBoundingClientRect().top < innerHeight)) setData({ slug, rows: result });
    });
    return () => request.abort();
  }, [slug]);
  return data?.slug === slug ? data.rows : [];
}

export function HomeShelves({ rows, className, card, onView }: {
  rows: CategoryShelf[]; className: string; card: (p: StoreProduct) => ReactNode; onView: (name: string) => void;
}) {
  return rows.map(row => <Row key={row.categoryId} className={className} title={row.title} products={row.products}
    card={card} action={<button className="shelf-all" onClick={() => onView(row.title)} aria-label={`View all ${row.title}`}>View all</button>} />);
}

type Props = {
  slug: string; page: number | 'cart'; signedIn: boolean; version?: string; blocked: boolean;
  loading: boolean; loaded: boolean; active: boolean; placed: number[]; items: { productId: number; quantity: number }[];
  onProduct: (id: number) => void; onAdd: (p: StoreProduct) => void;
};

export function OtherShelves({ slug, page, signedIn, version, blocked, loading, loaded, active, placed, items, onProduct, onAdd }: Props) {
  const mode = shelfMode(loaded, active, placed.length);
  const waiting = loading && !loaded;
  const [related, setRelated] = useState<StoreProduct[]>([]);
  const [category, setCategory] = useState<CategoryShelf>();
  const container = useRef<HTMLDivElement>(null);
  const lastAdd = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    const request = new AbortController();
    const run = async () => {
      const extra = mode === 'fallback'
        ? await optional(request.signal, signal => customerApi.relatedProducts(slug, page, signedIn, signal)) : [];
      if (request.signal.aborted) return;
      setRelated(extra);
      const rows = await optional(request.signal, signal => customerApi.categoryShelf(slug, page,
        extra.map(p => p.productId), mode === 'standalone', signal));
      if (!request.signal.aborted) setCategory(rows[0]);
    };
    // Wait briefly for placement information. A stalled home must not suppress a category row.
    const timer = waiting ? window.setTimeout(run, 500) : undefined;
    if (!waiting) void run();
    return () => {
      clearTimeout(timer);
      request.abort();
    };
  }, [slug, page, signedIn, version, mode, waiting]);

  useLayoutEffect(() => {
    const previous = lastAdd.current;
    if (!previous || previous.isConnected) return;
    lastAdd.current = null;
    if (document.activeElement === document.body) container.current?.querySelector('h2')?.focus({ preventScroll: true });
  });

  const cart = page === 'cart';
  const excluded = new Set(placed);
  if (cart) items.forEach(item => excluded.add(item.productId));
  else excluded.add(page);
  const extra = mode === 'fallback' ? related.filter(p => !excluded.has(p.productId) && !items.some(i => i.productId === p.productId)) : [];
  extra.forEach(p => excluded.add(p.productId));
  const card = (product: StoreProduct) => <div key={product.productId} className="freshora-catalog-product">
    <ProductCard product={product} english iconOnlyAdd showQuantityBadge={false} blocked={blocked}
      quantity={items.find(item => item.productId === product.productId)?.quantity ?? 0}
      productHref={customerPath(slug, String(product.productId))} onOpen={() => onProduct(product.productId)}
      onAdd={() => {
        if (document.activeElement instanceof HTMLButtonElement) lastAdd.current = document.activeElement;
        onAdd(product);
      }} />
  </div>;
  return <div className="freshora-home customer-other-shelves" ref={container}>
    <Row title={cart ? 'You May Also Need' : 'You May Also Like'} products={extra} card={card} />
    {category && <Row title={category.title} card={card} products={category.products.filter(p => !excluded.has(p.productId))}
      action={!cart && category.categoryId && <a className="shelf-all" href={customerHomePath(slug) + '&categoryId=' + category.categoryId}
        aria-label={`View all ${category.name}`}>View all</a>} />}
  </div>;
}
