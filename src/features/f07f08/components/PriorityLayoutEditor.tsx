import { useEffect, useState } from 'react';
import { storeApi, type F02Product } from '../../store/store.api';
import { f07f08Api, type CampaignView, type LayoutPolicy, type LayoutView, type Placement, type PrioritySuggestions, type RecommendationOption } from '../f07f08.api';
import { CAPACITY_SECTIONS } from '../f07.capacity';
import { duplicateGroupErrors, type DraftPlacement } from '../f07.designer';
import { F07LayoutScores } from './F07LayoutScores';

interface Props {
  campaign: CampaignView; a: LayoutView; b: LayoutView; side: 'A' | 'B'; policy: LayoutPolicy;
  recommendations: RecommendationOption[]; rows: DraftPlacement[]; dirty: boolean; busy: boolean; editable: boolean;
  onEdit(rows: DraftPlacement[]): void; onSide(side: 'A' | 'B'): void; onSave(): void; onReady(): void;
}

export function PriorityLayoutEditor({ campaign, a, b, side, policy, recommendations, rows, dirty, busy, editable,
  onEdit, onSide, onSave, onReady }: Props) {
  const layout = side === 'B' ? b : a;
  const capacity = policy.phase3Capacity;
  const sections = CAPACITY_SECTIONS.filter(([zone]) => side === 'B' || ['EXPIRY', 'SEASONAL', 'PROMOTION'].includes(zone));
  const [suggestions, setSuggestions] = useState<PrioritySuggestions>();
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<F02Product[]>([]);
  const [error, setError] = useState('');
  const [selectedRecommendation, setSelectedRecommendation] = useState('');
  useEffect(() => {
    if (!editable) return;
    const controller = new AbortController();
    void f07f08Api.prioritySuggestions(layout.layoutId, controller.signal).then(setSuggestions)
      .catch(error => { if (!controller.signal.aborted) setError(String(error.message ?? error)); });
    return () => controller.abort();
  }, [editable, layout.layoutId, layout.version]);

  const sectionRows = (zone: string) => rows.filter(row => row.zone === zone);
  const overflow = capacity && (rows.length > capacity.totalPlacements || sections.some(([zone]) => {
    const members = sectionRows(zone);
    const limit = capacity.sections[zone];
    return members.length > limit.maxPlacements || new Set(members.map(row => row.blockNo)).size > limit.maxBlocks;
  }));
  const errors = [...new Set([...duplicateGroupErrors(rows), ...(!dirty ? layout.validationErrors : [])])];

  function add(zone: DraftPlacement['zone'], products: { productId: number; productName: string; sku?: string }[],
      recommendation?: RecommendationOption) {
    const current = sectionRows(zone);
    const nextBlock = zone === 'EXPIRY' || zone === 'SEASONAL' ? 1 : Math.max(0, ...current.map(p => p.blockNo)) + 1;
    const added = products.filter(p => !current.some(row => row.productId === p.productId && row.blockNo === nextBlock))
      .map((product, index): DraftPlacement => ({
        ...product, sku: product.sku ?? '', zone, blockNo: nextBlock,
        position: Math.max(0, ...current.map(row => row.position)) + index + 1,
        recommendationId: recommendation?.recommendationId ?? null,
        sourceRecommendationId: recommendation?.recommendationId ?? null,
        recommendationType: recommendation?.type ?? null, anchorProductId: recommendation?.anchorProductId,
        snapshotWeightedUtility: null, valid: true, validationErrors: [],
      }));
    if (added.length) onEdit([...rows, ...added]);
  }
  function move(row: Placement, shift: number) {
    const ordered = sectionRows(row.zone).filter(p => p.blockNo === row.blockNo).sort((x, y) => x.position - y.position);
    const index = ordered.indexOf(row);
    const other = ordered[index + shift];
    if (other) onEdit(rows.map(p => p === row ? { ...p, position: other.position } : p === other ? { ...p, position: row.position } : p));
  }
  const recommendation = recommendations.find(row => row.recommendationId === Number(selectedRecommendation));

  return <section className="f07-priority-editor" aria-label="Priority layout designer">
    <F07LayoutScores a={a} b={campaign.layoutBId === null ? null : b} dirtyB={side === 'B' && dirty} />
    <div className="f07-actions">
      {(['A', 'B'] as const).filter(key => key === 'A' || campaign.layoutBId !== null).map(key =>
        <button key={key} type="button" className="f07-button" aria-pressed={side === key} disabled={busy} onClick={() => onSide(key)}>Edit Layout {key}</button>)}
      <span className="f07-status">{layout.status}</span>
      {capacity && <span>Layout {side}: {rows.length}/{capacity.totalPlacements} placements</span>}
    </div>
    {error && <p role="alert" className="f07-alert">{error}</p>}
    {overflow && <p role="alert" className="f07-alert">Remove placements or blocks that exceed the capacity policy before saving.</p>}
    {!!errors.length && <ul className="f07-validation" aria-label="Layout validation">{errors.map(reason => <li key={reason}>{reason}</li>)}</ul>}
    {editable && <div className="f07-panel p-4">
      <h2>Priority-based</h2>
      {(['EXPIRY', 'SEASONAL'] as const).map(zone => {
        const label = zone === 'EXPIRY' ? 'Expiry Priority' : 'Seasonal Priority';
        const candidates = zone === 'EXPIRY' ? suggestions?.expiry : suggestions?.seasonal;
        return <section key={zone} aria-label={label}>
          <h3>{label}</h3>
          {candidates?.map(row => <button key={row.productId} type="button" className="f07-button"
            disabled={busy || sectionRows(zone).some(p => p.productId === row.productId)}
            onClick={() => add(zone, [row])}>Add {row.productName || `Product #${row.productId}`} to {label}</button>)}
          {candidates?.length === 0 && <p className="f07-muted">No eligible products.</p>}
          {!!sectionRows(zone).length && <button type="button" className="f07-button" disabled={busy}
            onClick={() => onEdit(rows.filter(row => row.zone !== zone))}>Remove {label} section</button>}
        </section>;
      })}
      {side === 'B' && <section>
        <h2>HUIM recommendations</h2>
        <label className="f07-field">Approved group<select value={selectedRecommendation} onChange={event => setSelectedRecommendation(event.target.value)}>
          <option value="">Choose a recommendation</option>
          {recommendations.map(row => <option key={row.recommendationId} value={row.recommendationId}>{row.type} #{row.recommendationId}: {row.productIds.join(', ')}</option>)}
        </select></label>
        <button type="button" className="f07-button" disabled={busy || !recommendation}
          onClick={() => recommendation && add(recommendation.type, recommendation.productIds.map(productId => ({
            productId, productName: rows.find(row => row.productId === productId)?.productName ?? `Product #${productId}`,
          })), recommendation)}>Add recommendation group</button>
      </section>}
      <section>
        <h2>Product Promotion</h2>
        <form onSubmit={event => { event.preventDefault(); setError(''); void storeApi.listProducts({ search, status: 'ACTIVE', pageSize: 20 })
          .then(page => setResults(page.content)).catch(error => setError(error.message)); }}>
          <label className="f07-field">Find a product for promotion<input value={search} onChange={event => setSearch(event.target.value)} /></label>
          <button type="submit" className="f07-button" disabled={busy}>Find products</button>
        </form>
        {results.map(product => <button key={product.id} type="button" className="f07-button"
          disabled={busy || sectionRows('PROMOTION').some(row => row.productId === product.id)}
          onClick={() => add('PROMOTION', [{ productId: product.id, productName: product.name, sku: product.sku }])}>Add {product.name} to Promotion</button>)}
      </section>
    </div>}
    {sections.map(([zone, label]) => {
      const members = sectionRows(zone).sort((x, y) => x.blockNo - y.blockNo || x.position - y.position);
      const limit = capacity?.sections[zone];
      return members.length ? <section className="f07-panel p-4" key={zone} aria-label={`Layout section ${label}`}>
        <h3>{label}</h3>{limit && <p className="f07-muted">{members.length}/{limit.maxPlacements} placements · {new Set(members.map(row => row.blockNo)).size}/{limit.maxBlocks} blocks</p>}
        <ol>{members.map((row, index) => <li className="f07-actions" key={row.placementId ?? `${zone}:${row.blockNo}:${row.productId}`}>
          <span>Block {row.blockNo} · {row.productName}</span>
          {zone === 'CROSS_SELL' && row.anchorProductId != null && <small>{row.anchorProductId === row.productId ? 'Anchor Product' : 'Recommended Product'}</small>}
          {row.priorityEvidence && <small>Rank {row.priorityEvidence.rankingPosition} · {row.priorityEvidence.referenceDate}</small>}
          {editable && <>
            <button type="button" className="f07-button" aria-label={`Move ${row.productName} up`} disabled={busy || members[index - 1]?.blockNo !== row.blockNo} onClick={() => move(row, -1)}>Up</button>
            <button type="button" className="f07-button" aria-label={`Move ${row.productName} down`} disabled={busy || members[index + 1]?.blockNo !== row.blockNo} onClick={() => move(row, 1)}>Down</button>
            <button type="button" className="f07-button" aria-label={`Remove ${row.productName} from ${label}`} disabled={busy} onClick={() => onEdit(rows.filter(p => p !== row))}>Remove</button>
          </>}
        </li>)}</ol>
      </section> : null;
    })}
    {editable && <div className="f07-actions">
      <button type="button" className="f07-button f07-primary" disabled={busy || !dirty || Boolean(overflow)} onClick={onSave}>Save Layout {side}</button>
      <button type="button" className="f07-button" disabled={busy || dirty || !layout.valid || Boolean(overflow) || layout.status === 'READY'} onClick={onReady}>Mark ready</button>
    </div>}
  </section>;
}
