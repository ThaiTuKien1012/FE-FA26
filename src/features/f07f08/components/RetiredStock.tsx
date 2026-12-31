import { useLayoutEffect, useRef } from 'react';
import { placementIdentity, ZONE_LABELS, type DraftPlacement } from '../f07.designer';

export function RetiredStock({ placements, edit, status, onChange, onEmpty }: {
  placements: DraftPlacement[]; edit: boolean; status: string; onChange: (rows: DraftPlacement[]) => void; onEmpty: () => void;
}) {
  const rows = placements.filter(row => row.zone === 'STOCK');
  const section = useRef<HTMLElement>(null);
  const removedIndex = useRef<number | null>(null);
  useLayoutEffect(() => {
    const index = removedIndex.current;
    if (index === null) return;
    removedIndex.current = null;
    const buttons = section.current?.querySelectorAll('button');
    if (buttons?.length) buttons[Math.min(index, buttons.length - 1)].focus();
    else onEmpty();
  }, [placements, onEmpty]);
  if (!rows.length) return null;
  return <section ref={section} className="f07-readonly" aria-label={ZONE_LABELS.STOCK}>
    <div>
      <h3>{ZONE_LABELS.STOCK}</h3>
      {rows.map((row, index) => <div className="f07-retired-row" key={placementIdentity(row)}>
        <span>{row.productName}</span>
        {edit && status === 'DRAFT' && <button type="button" className="f07-button"
          aria-label={`Remove ${row.productName}`} onClick={() => {
            removedIndex.current = index;
            onChange(placements.filter(placement => placement !== row));
          }}>Remove</button>}
      </div>)}
    </div>
  </section>;
}
