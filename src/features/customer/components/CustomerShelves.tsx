import { useTranslate } from '../../../i18n/LanguageProvider';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { customerApi } from '../customer.api';
import type { CategoryShelf, StoreProduct } from '../customer.types';
import { customerHomePath, customerPath } from '../customerRoutes';
import { shelfMode, shelfTitle } from '../customerShelves';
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

/** How long the product list waits for the category rows above it, so that they do not push it down. */
const SHELVES_DEADLINE = 1500;

type Cards = {
  slug: string;
  items: { productId: number; quantity: number }[];
  blocked: boolean;
  onProduct: (id: number) => void;
  onAdd: (product: StoreProduct) => Promise<boolean>;
};

function Row({ title, action, products, className = '', cards }: {
  title: string; action?: ReactNode; products: StoreProduct[]; className?: string; cards: Cards;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  if (!products.length) return null;
  const add = async (product: StoreProduct) => {
    const group = heading.current?.closest('.customer-other-shelves');
    const button = document.activeElement;
    if (!await cards.onAdd(product)) return;
    // The cart publishes its new snapshot synchronously before onAdd resolves.
    // Restore focus now so the next keyboard event cannot land on the document.
    if (document.activeElement !== button && document.activeElement !== document.body) return;
    if (button instanceof HTMLButtonElement && button.isConnected) {
      button.focus({ preventScroll: true });
      return;
    }
    const target = heading.current ?? group?.querySelector('h2');
    target?.focus({ preventScroll: true });
  };
  return <section className={`customer-shelf ${className}`} data-category-shelf="" aria-label={title}>
    <CustomerProductRow title={title} count={products.length} heading={<><h2 ref={heading} tabIndex={-1}>{title}</h2>{action}</>}>
      {products.map(product => <div key={product.productId} className="freshora-catalog-product">
        <ProductCard product={product} iconOnlyAdd keepFocusable showQuantityBadge={false} blocked={cards.blocked}
          quantity={cards.items.find(item => item.productId === product.productId)?.quantity ?? 0}
          productHref={customerPath(cards.slug, String(product.productId))} onOpen={() => cards.onProduct(product.productId)}
          onAdd={() => void add(product)} />
      </div>)}
    </CustomerProductRow>
  </section>;
}

/** `settled` says that the rows are there, or that the rest of the page no longer waits for them. */
export function useHomeShelves(slug: string | null) {
  const [data, setData] = useState<{ slug: string; rows: CategoryShelf[] }>();
  const [settled, setSettled] = useState<string>();
  useEffect(() => {
    setData(undefined);
    setSettled(undefined);
    if (!slug) return;
    const request = new AbortController();
    const { signal } = request;
    const settle = () => { if (!signal.aborted) setSettled(slug); };
    const deadline = window.setTimeout(settle, SHELVES_DEADLINE);
    void customerApi.categoryShelves(slug, signal).then(rows => {
      if (signal.aborted || !Array.isArray(rows) || !rows.length) return;
      // Keep late rows off screen until inserting them cannot displace the catalogue being read.
      const reveal = () => {
        const list = document.querySelector('[data-highlight="NEW_ARRIVALS"]') ?? document.getElementById('fm-products');
        if (scrollY > 0 && list && list.getBoundingClientRect().top < innerHeight) return;
        window.removeEventListener('scroll', reveal);
        setData({ slug, rows });
      };
      window.addEventListener('scroll', reveal, { passive: true, signal });
      reveal();
    }).catch(() => { /* Optional content. The catalogue remains available. */ }).finally(settle);
    return () => { clearTimeout(deadline); request.abort(); };
  }, [slug]);
  return { rows: data?.slug === slug ? data.rows : [], settled: settled === slug };
}

export function HomeShelves({ rows, className, onView, ...cards }: Cards & {
  rows: CategoryShelf[]; className: string; onView: (name: string) => void;
}) {
  const t = useTranslate();
  return rows.map(row => {
    const name = row.name;
    return name && <Row key={row.categoryId} className={className} title={shelfTitle(row, t)} products={row.products}
      cards={cards} action={<button className="shelf-all" onClick={() => onView(name)} aria-label={t('row.viewAllOf', { name })}>{t('row.viewAll')}</button>} />;
  });
}

type Props = Cards & {
  page: number | 'cart'; signedIn: boolean; version?: string;
  loading: boolean; loaded: boolean; active: boolean; placed: number[]; comboMembers?: number[];
};

export function OtherShelves(props: Props) {
  const t = useTranslate();
  const { slug, page, signedIn, version, loading, loaded, active, placed, comboMembers = [], items } = props;
  const mode = shelfMode(loaded, active, placed.length);
  const waiting = loading && !loaded;
  const [related, setRelated] = useState<StoreProduct[]>([]);
  const [category, setCategory] = useState<CategoryShelf>();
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

  const cart = page === 'cart';
  const excluded = new Set([...placed, ...comboMembers]);
  if (cart) items.forEach(item => excluded.add(item.productId));
  else excluded.add(page);
  const extra = mode === 'fallback' ? related.filter(p => !excluded.has(p.productId) && !items.some(i => i.productId === p.productId)) : [];
  extra.forEach(p => excluded.add(p.productId));
  return <div className="freshora-home customer-other-shelves">
    <Row title={t(cart ? 'row.alsoNeed' : 'row.alsoLike')} products={extra} cards={props} />
    {category && <Row title={shelfTitle(category, t)} cards={props} products={category.products.filter(p => !excluded.has(p.productId))}
      action={!cart && category.categoryId && <a className="shelf-all" href={customerHomePath(slug) + '&categoryId=' + category.categoryId}
        aria-label={t('row.viewAllOf', { name: category.name ?? '' })}>{t('row.viewAll')}</a>} />}
  </div>;
}
