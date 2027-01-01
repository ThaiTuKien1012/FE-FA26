import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useTranslate } from '../../../i18n/LanguageProvider';
import { pageItems } from '../customerHomeModel';

/** Pages of the product list. CSS shows the numbers on wide screens and "Page 5 of 130" on phones. */
export function CustomerPagination({ page, total, onPage }: { page: number; total: number; onPage: (page: number) => void }) {
  const t = useTranslate();
  if (total < 2) return null;
  return <nav className="customer-home-pagination" aria-label={t('home.productPages')}>
    <button disabled={page === 1} onClick={() => onPage(page - 1)} aria-label={t('common.previousPage')}><ArrowLeft size={17} aria-hidden="true" /> {t('common.previous')}</button>
    <span className="customer-page-numbers">
      {pageItems(page, total).map((number, index) => number === null ? <span key={`gap-${index}`} aria-hidden="true">…</span>
        : <button key={number} type="button" aria-label={t('common.page', { page: number })} aria-current={number === page ? 'page' : undefined}
          onClick={() => onPage(number)}>{number}</button>)}
    </span>
    <span className="customer-page-of" aria-live="polite">{t('common.pageOf', { page, total })}</span>
    <button disabled={page === total} onClick={() => onPage(page + 1)} aria-label={t('common.nextPage')}>{t('common.next')} <ArrowRight size={17} aria-hidden="true" /></button>
  </nav>;
}
