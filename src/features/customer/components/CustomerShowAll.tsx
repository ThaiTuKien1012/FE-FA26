import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslate } from '../../../i18n/LanguageProvider';

/** A long home section: the first `limit` items, and the whole section in place after "View all". */
export function useShowAll(count: number, limit = count) {
  const [chosen, setChosen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const top = useRef<number | null>(null);
  const long = count > limit;
  const open = long && chosen;
  const toggle = () => {
    top.current = button.current?.getBoundingClientRect().top ?? null;
    setChosen(!open);
  };
  // The button stays where the customer pressed it, whatever the browser does when the section grows or shrinks.
  useLayoutEffect(() => {
    if (top.current === null || !button.current) return;
    const moved = button.current.getBoundingClientRect().top - top.current;
    top.current = null;
    if (moved) window.scrollBy({ top: moved, behavior: 'instant' });
  }, [open]);
  return { open, shown: open || !long ? count : limit, button: long ? { ref: button, open, count, toggle } : null };
}

export function ShowAllButton({ button, title, controls }: {
  button: ReturnType<typeof useShowAll>['button']; title: string; controls: string;
}) {
  const t = useTranslate();
  if (!button) return null;
  const { ref, open, count, toggle } = button;
  return <button ref={ref} type="button" className="customer-show-all" aria-expanded={open} aria-controls={controls} onClick={toggle}
    aria-label={open ? t('row.showLessOf', { title }) : t('row.showAllOf', { count, title })}>
    {open ? t('row.showLess') : t('row.showAll', { count })}</button>;
}
