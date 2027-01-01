import { useTranslate } from '../../../i18n/LanguageProvider';
import { useRef, useState } from 'react';
import { SlidersHorizontal, X } from 'lucide-react';
import type { HomeFilter } from '../customerHomeModel';

type Filters = Pick<HomeFilter, 'category' | 'priceRange' | 'inStockOnly'>;
const empty: Filters = { category: null, priceRange: 'all', inStockOnly: false };
const PRICE_RANGES = ['under50', '50to100', '100to200', 'over200'] as const;

export function CustomerProductFilters({ filter, categories, onApply }: {
  filter: HomeFilter; categories: { name: string }[]; onApply: (filters: Filters) => void;
}) {
  const t = useTranslate();
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<Filters>(empty);
  const count = Number(Boolean(filter.category)) + Number((filter.priceRange ?? 'all') !== 'all') + Number(Boolean(filter.inStockOnly));
  const close = () => dialog.current?.close();
  return <>
    <button type="button" className={`catalog-filter-trigger${count ? ' is-active' : ''}`} onClick={() => {
      setDraft({ category: filter.category, priceRange: filter.priceRange ?? 'all', inStockOnly: filter.inStockOnly ?? false });
      dialog.current?.showModal();
    }}><SlidersHorizontal size={17} aria-hidden="true" /> {t('filter.title')}{count > 0 && <span>{count}</span>}</button>
    <dialog ref={dialog} className="catalog-filter-dialog" aria-labelledby="catalog-filter-title">
      <form onSubmit={event => { event.preventDefault(); onApply(draft); close(); }}>
        <header><h2 id="catalog-filter-title">{t('filter.title')}</h2><button type="button" aria-label={t('filter.close')} onClick={close}><X size={20} /></button></header>
        <div className="catalog-filter-fields">
          <label>{t('filter.category')}<select aria-label={t('filter.byCategory')} value={draft.category ?? ''} onChange={e => setDraft(value => ({ ...value, category: e.target.value || null }))}><option value="">{t('filter.allCategories')}</option>{categories.map(category => <option key={category.name} value={category.name}>{category.name}</option>)}</select></label>
          <label>{t('filter.price')}<select aria-label={t('filter.byPrice')} value={draft.priceRange} onChange={e => setDraft(value => ({ ...value, priceRange: e.target.value as Filters['priceRange'] }))}><option value="all">{t('filter.anyPrice')}</option>{PRICE_RANGES.map(range => <option key={range} value={range}>{t(`filter.${range}`)}</option>)}</select></label>
          <label className="catalog-filter-check"><span>{t('filter.inStockOnly')}</span><input type="checkbox" checked={draft.inStockOnly} onChange={e => setDraft(value => ({ ...value, inStockOnly: e.target.checked }))} /></label>
        </div>
        <footer><button type="button" onClick={() => setDraft(empty)}>{t('filter.reset')}</button><button type="submit">{t('filter.apply')}</button></footer>
      </form>
    </dialog>
  </>;
}
