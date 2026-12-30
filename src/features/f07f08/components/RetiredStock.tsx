import { placementIdentity, ZONE_LABELS, type DraftPlacement } from '../f07.designer';

export function RetiredStock({ placements, edit, status, onChange }: {
  placements: DraftPlacement[]; edit: boolean; status: string; onChange: (rows: DraftPlacement[]) => void;
}) {
  const rows = placements.filter(row => row.zone === 'STOCK');
  if (!rows.length) return null;
  return <section className="f07-readonly" aria-label={ZONE_LABELS.STOCK}>
    <div>
      <h3>{ZONE_LABELS.STOCK}</h3>
      {rows.map(row => <div key={placementIdentity(row)}>
        <span>{row.productName}</span>
        {edit && status === 'DRAFT' && <button type="button" className="f07-button"
          aria-label={`Remove ${row.productName}`} onClick={() => onChange(placements.filter(item => item !== row))}>Remove</button>}
      </div>)}
    </div>
  </section>;
}
