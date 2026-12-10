import { useRef, useState } from 'react';
import { SlidersHorizontal, X } from 'lucide-react';
import type { HomeFilter } from '../customerHomeModel';

type Filters = Pick<HomeFilter, 'category' | 'priceRange' | 'inStockOnly' | 'savedOnly'>;
const empty: Filters = { category: null, priceRange: 'all', inStockOnly: false, savedOnly: false };
export function CustomerProductFilters({ filter, categories, onApply }: {
  filter: HomeFilter; categories: { name: string }[]; onApply: (filters: Filters) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<Filters>(empty);
  const count = Number(Boolean(filter.category)) + Number((filter.priceRange ?? 'all') !== 'all') + Number(Boolean(filter.inStockOnly)) + Number(filter.savedOnly);
  const close = () => dialog.current?.close();
  return <>
    <button type="button" className={`catalog-filter-trigger${count ? ' is-active' : ''}`} onClick={() => {
      setDraft({ category: filter.category, priceRange: filter.priceRange ?? 'all', inStockOnly: filter.inStockOnly ?? false, savedOnly: filter.savedOnly });
      dialog.current?.showModal();
    }}><SlidersHorizontal size={17} aria-hidden="true" /> Filters{count > 0 && <span>{count}</span>}</button>
    <dialog ref={dialog} className="catalog-filter-dialog" aria-labelledby="catalog-filter-title">
      <form onSubmit={event => { event.preventDefault(); onApply(draft); close(); }}>
        <header><h2 id="catalog-filter-title">Filters</h2><button type="button" aria-label="Close filters" onClick={close}><X size={20} /></button></header>
        <div className="catalog-filter-fields">
          <label>Category<select aria-label="Filter by category" value={draft.category ?? ''} onChange={e => setDraft(value => ({ ...value, category: e.target.value || null }))}><option value="">All categories</option>{categories.map(category => <option key={category.name} value={category.name}>{category.name}</option>)}</select></label>
          <label>Price<select aria-label="Filter by price" value={draft.priceRange} onChange={e => setDraft(value => ({ ...value, priceRange: e.target.value as Filters['priceRange'] }))}><option value="all">Any price</option><option value="under50">Under 50,000 ₫</option><option value="50to100">50,000 – 100,000 ₫</option><option value="100to200">100,000 – 200,000 ₫</option><option value="over200">200,000 ₫ and above</option></select></label>
          <label className="catalog-filter-check"><span>In stock only</span><input type="checkbox" checked={draft.inStockOnly} onChange={e => setDraft(value => ({ ...value, inStockOnly: e.target.checked }))} /></label>
          <label className="catalog-filter-check"><span>Saved only</span><input type="checkbox" checked={draft.savedOnly} onChange={e => setDraft(value => ({ ...value, savedOnly: e.target.checked }))} /></label>
        </div>
        <footer><button type="button" onClick={() => setDraft(empty)}>Reset</button><button type="submit">Show products</button></footer>
      </form>
    </dialog>
  </>;
}
