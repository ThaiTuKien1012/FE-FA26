import { useTranslate } from '../../../i18n/LanguageProvider';
import { compactRow } from '../customerDesign';
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';

/**
 * One home section. Every product stays, in the order given: short rows use horizontal cards, and
 * more than fit in one row scroll sideways with arrow buttons and the keyboard. Styles: customer-freshora.css.
 */
export function CustomerProductRow({ title, heading, count, children }: { title: string; heading: ReactNode; count: number; children: ReactNode }) {
  const t = useTranslate();
  const row = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ back: false, forward: false });

  useEffect(() => {
    const element = row.current;
    if (!element) return;
    const read = () => {
      const back = element.scrollLeft > 1;
      const forward = element.scrollLeft + element.clientWidth < element.scrollWidth - 1;
      setEdge(previous => previous.back === back && previous.forward === forward ? previous : { back, forward });
    };
    read();
    element.addEventListener('scroll', read, { passive: true });
    const sizes = new ResizeObserver(read);
    sizes.observe(element);
    return () => { element.removeEventListener('scroll', read); sizes.disconnect(); };
  }, [count]);

  const scrolls = edge.back || edge.forward;
  const move = (distance: number) => row.current?.scrollBy({
    left: distance, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
  });
  const page = (direction: 1 | -1) => move(direction * (row.current?.clientWidth ?? 0));
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
    event.preventDefault();
    move((event.key === 'ArrowRight' ? 1 : -1) * (event.currentTarget.firstElementChild?.getBoundingClientRect().width ?? 0));
  };

  return <>
    <div className="freshora-section-heading">{heading}
      {scrolls && <div className="customer-row-arrows">
        <button type="button" aria-label={t('row.back', { title })} disabled={!edge.back} onClick={() => page(-1)}><ArrowLeft size={18} aria-hidden="true" /></button>
        <button type="button" aria-label={t('row.forward', { title })} disabled={!edge.forward} onClick={() => page(1)}><ArrowRight size={18} aria-hidden="true" /></button>
      </div>}
    </div>
    <div ref={row} className={`fm-products-grid customer-product-grid freshora-products-grid customer-row${compactRow(count) ? ' is-compact' : ''}${count === 1 ? ' is-single' : ''}`}
      role="group" aria-label={title} tabIndex={scrolls ? 0 : undefined} onKeyDown={onKeyDown}>{children}</div>
  </>;
}
