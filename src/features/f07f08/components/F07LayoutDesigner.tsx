import { Fragment, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { ArrowDown, ArrowRight, ArrowUp, CheckCircle2, Eye, LockKeyhole, Plus, RotateCcw, Save, Search, Sparkles, Trash2 } from 'lucide-react';
import { authService } from '../../../services/authService';
import { readRecommendationProductNames } from '../../f06/f06.browse';
import { F06ProductImage } from '../../f06/components/F06ProductImage';
import { f07f08Api, type LayoutPolicy, type LayoutView, type Page, type RecommendationOption, type RecommendationType, type SnapshotProductOption } from '../f07f08.api';
import { addPlacements, bundleValidationErrors, capacityFeedback, draftErrors, duplicateGroupErrors, duplicateGroups, editableZone, effectiveCrossSellAnchor, formatUtility, groupedPlacements, movePlacement, placementIdentity, shiftPlacement, ZONE_LABELS, ZONES, type DraftPlacement } from '../f07.designer';
import { formatPriorityCoverage } from '../f08.simulation';
import './F07Workspace.css';

export const ZONE_COLORS: Record<string, string> = { BASELINE: 'slate', BANNER: 'amber', BUNDLE: 'purple', CROSS_SELL: 'blue', FBT: 'green' };
export function LayoutStatus({ value }: { value: string }) { return <span className={`f07-status f07-status-${value.toLowerCase()}`}>{value.replaceAll('_', ' ')}</span>; }

function ProductTile({ id, name, sku, imageUrl }: { id: number; name?: string; sku?: string; imageUrl?: string }) {
  return <div className="f07-product"><div className="f07-pack"><F06ProductImage compactFallback id={id} name={name || `Product #${id}`} imageUrl={imageUrl} /></div><div><strong>{name || `Product #${id}`}</strong><small>{sku || `#${id}`}</small></div></div>;
}

function CrossSellAnchor({ anchor, name }: { anchor: number | null; name?: string }) {
  return anchor === null ? <p className="f07-cross-sell-anchor">Unanchored group</p>
    : <p className="f07-cross-sell-anchor"><strong>Anchor Product:</strong> {name || `Product #${anchor}`}</p>;
}

const blockId = (zone: string, block: number) => `f07-layout-b-${zone}-${block}`;

interface Props {
  a: LayoutView; b: LayoutView; policy: LayoutPolicy; recommendations: RecommendationOption[];
  placements: DraftPlacement[]; dirty: boolean; canEdit: boolean; campaignStatus: string; busy: boolean;
  onChange: (placements: DraftPlacement[]) => void; onSave: () => void; onPreview: () => void; onReady: () => void; onAutoFill: () => void; onReset: () => void; onNext: () => void;
}

export function F07LayoutDesigner({ a, b, policy, recommendations, placements, dirty, canEdit, campaignStatus, busy, onChange, onSave, onPreview, onReady, onAutoFill, onReset, onNext }: Props) {
  const user = useSyncExternalStore(authService.subscribe, authService.getCurrentUser, authService.getCurrentUser);
  const scope = JSON.stringify([authService.getSessionId(), user?.id, user?.storeId, user?.role, b.snapshotId, b.version]);
  const cache = useMemo(() => ({ names: new Map<number, string | null>(), images: new Map<number, string>() }), [scope]);
  const [presentation, setPresentation] = useState<{ scope: string; names: Record<number, string>; images: Record<number, string> }>();
  const [role, setRole] = useState<'A' | 'B'>('B');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<RecommendationType | 'ALL'>('ALL');
  const [productQuery, setProductQuery] = useState('');
  const [page, setPage] = useState(0);
  const [results, setResults] = useState<Page<SnapshotProductOption> | null>(null);
  const [productError, setProductError] = useState('');
  const [manualZone, setManualZone] = useState<RecommendationType>('BUNDLE');
  const [feedback, setFeedback] = useState('');
  const [feedbackZone, setFeedbackZone] = useState<string | null>(null);
  const [validationRequested, setValidationRequested] = useState(false);
  const [dragged, setDragged] = useState<
    | { kind: 'placed'; placementId: number }
    | { kind: 'product'; productId: number; source: RecommendationOption | null }
    | { kind: 'group'; source: RecommendationOption }
    | null
  >(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const editableZones = policy.zones.filter(zone => editableZone(zone.zone));
  const targetZone = editableZones.find(zone => zone.zone === manualZone)?.zone ?? editableZones[0]?.zone;
  const saveErrors = draftErrors(placements, policy);
  const bundleErrors = bundleValidationErrors(placements);
  const duplicates = duplicateGroups(placements);
  const duplicateErrors = duplicates.map(conflict => conflict.message);
  const distinctCount = new Set(placements.map(row => row.productId)).size;
  const arrangementErrors = [...new Set([...saveErrors, ...bundleErrors, ...(!dirty ? b.validationErrors : [])])]
    .filter(error => error.trim() !== 'No editable zone is configured for PROMOTION.'
      && !duplicates.some(conflict => conflict.serverMessage === error));
  const hasValidationErrors = arrangementErrors.length > 0 || duplicates.length > 0;
  const edit = canEdit && role === 'B' && !busy;
  const products = new Map(results?.items.map(item => [item.productId, item]));
  const details: { names: Record<number, string>; images: Record<number, string> } = presentation?.scope === scope ? presentation : { names: {}, images: {} };
  const productKey = [...new Set([...a.placements.map(p => p.productId), ...placements.map(p => p.productId),
    ...placements.flatMap(p => p.anchorProductId == null ? [] : [p.anchorProductId]),
    ...recommendations.flatMap(r => r.anchorProductId == null ? r.productIds : [...r.productIds, r.anchorProductId]), ...(results?.items.map(p => p.productId) ?? [])])].sort((x, y) => x - y).join(',');
  useEffect(() => {
    const controller = new AbortController();
    const ids = productKey ? productKey.split(',').map(Number) : [];
    void readRecommendationProductNames(ids, controller.signal, cache.names, cache.images).then(names => {
      if (!controller.signal.aborted) setPresentation({ scope, names, images: Object.fromEntries(cache.images) });
    }).catch(() => { /* Optional presentation: keep the layout usable if product metadata is unavailable. */ });
    return () => controller.abort();
  }, [productKey, scope, cache]);
  const shown = recommendations.filter(item => (filter === 'ALL' || item.type === filter)
    && [String(item.recommendationId), ...item.productIds.map(id => `${products.get(id)?.productName ?? details.names[id] ?? ''} ${products.get(id)?.sku ?? ''} ${id}`)]
      .join(' ').toLowerCase().includes(query.toLowerCase()));
  const difference = b.weightedUtilityScore !== null && b.equalSizeBaselineScore !== null ? b.weightedUtilityScore - b.equalSizeBaselineScore : null;

  useEffect(() => {
    if (!canEdit) return;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      void f07f08Api.snapshotProducts(b.snapshotId, productQuery.trim(), page, 20, controller.signal)
        .then(value => { if (!controller.signal.aborted) setResults(value); })
        .catch(error => { if (!controller.signal.aborted) setProductError(error instanceof Error ? error.message : 'Unable to load snapshot products.'); });
    }, 180);
    return () => { window.clearTimeout(timeout); controller.abort(); };
  }, [canEdit, b.snapshotId, b.version, productQuery, page]);
  useEffect(() => { if (dirty) setValidationRequested(false); }, [dirty]);

  function apply(next: DraftPlacement[]) {
    const capacity = capacityFeedback(next, policy);
    if (capacity) { setFeedback(capacity.message); setFeedbackZone(capacity.zone); return; }
    const blocked = draftErrors(next, policy, false);
    if (blocked.length) { setFeedback(blocked.join(' ')); setFeedbackZone(null); return; }
    setFeedback(''); setFeedbackZone(null);
    onChange(next);
  }
  function add(zone: RecommendationType, ids: number[], source: RecommendationOption | null, blockNo?: number, fullGroup = false) {
    const next = addPlacements(placements, zone, ids, products, source, blockNo);
    if (next.length === placements.length) { setFeedback('This product is already in this block or is unavailable to add.'); setFeedbackZone(zone); return; }
    if (fullGroup) {
      const conflict = duplicateGroupErrors(next).find(error => !duplicateErrors.includes(error));
      if (conflict) { setFeedback(conflict); setFeedbackZone(zone); return; }
    }
    apply(next);
  }
  function drop(zone: string, blockNo?: number) {
    if (!edit || !editableZone(zone)) return;
    if (dragged?.kind === 'placed') apply(movePlacement(placements, dragged.placementId, zone, blockNo));
    else if (dragged?.kind === 'product') {
      if (dragged.source && dragged.source.type !== zone) { setFeedback('Drop this product into its recommendation zone.'); setFeedbackZone(zone); }
      else add(zone, [dragged.productId], dragged.source, blockNo);
    } else if (dragged?.kind === 'group') {
      if (dragged.source.type !== zone) { setFeedback('Drop this group into its recommendation zone.'); setFeedbackZone(zone); }
      else add(zone, dragged.source.productIds, dragged.source, blockNo, true);
    }
    setDragged(null); setDropTarget(null);
  }
  function search(value: string) {
    setProductQuery(value); setPage(0); setProductError(''); setResults(null);
  }

  return <section className="f07-designer" aria-label="F07 Layout Simulator">
    <div className="f07-score-grid">
      <div className="f07-score"><span>Layout A · baseline</span><strong>{formatUtility(a.weightedUtilityScore)}</strong><small>{a.placements.length} products · read-only</small><small>Priority coverage {formatPriorityCoverage(a.priorityCoverage, a.priorityCoverageDenominator)} · {a.priorityCoverageDenominator} products</small></div>
      <div className="f07-score"><span>Layout B · weighted utility</span><strong>{dirty ? 'Unsaved changes' : formatUtility(b.weightedUtilityScore)}</strong><small>{distinctCount} distinct products</small>{!dirty && <small>Priority coverage {formatPriorityCoverage(b.priorityCoverage, b.priorityCoverageDenominator)} · {b.priorityCoverageDenominator} products</small>}</div>
      <div className="f07-score f07-score-accent"><span>Difference vs equal-size A</span><strong>{dirty ? 'Save to compare' : `${difference !== null && difference > 0 ? '+' : ''}${formatUtility(difference)}`}</strong><small>{dirty ? 'Scores update after saving your layout.' : `Compared with A’s first ${b.equalSizeProductCount ?? '—'} products`}</small></div>
    </div>
    <p className="f07-score-note">Utility score from the selected snapshot</p>
    {role === 'B' && hasValidationErrors && <section className="f07-validation" aria-labelledby="f07-layout-validation-title">
      <h2 id="f07-layout-validation-title">Layout validation</h2>
      <p role="status">Resolve these issues before marking Layout B ready. You can save the draft for correction.</p>
      <ul>
        {duplicates.map(conflict => <li key={conflict.message}>{conflict.message}{' '}
          <a href={`#${blockId(conflict.zone, conflict.firstBlockNo)}`}>Go to block {conflict.firstBlockNo}</a>
          {' · '}<a href={`#${blockId(conflict.zone, conflict.blockNo)}`}>Go to block {conflict.blockNo}</a>
        </li>)}
        {arrangementErrors.map(error => <li key={error}>{error}</li>)}
      </ul>
    </section>}
    <div className="f07-editor-grid">
      {
      <aside className="f07-library f07-panel">
        <div className="f07-panel-heading"><div><h2>{role === 'A' ? 'Layout A' : 'Build Layout B'}</h2></div></div>
        {role === 'A' ? <section className="f07-source-section" aria-label="Layout A baseline">
          <div className="f07-source-heading"><div><span className="f07-eyebrow">LAYOUT A</span><h3>Most purchased products</h3></div><span>{a.placements.length} products</span></div>
          <p className="f07-muted">Ranked by purchase frequency</p>
          <div className="f07-baseline-list">{a.placements.map((row, index) => <article key={row.productId} className="f07-baseline-row">
            <span className="f07-rank">{index + 1}</span><ProductTile id={row.productId} name={row.productName} sku={row.sku} imageUrl={details.images[row.productId]} />
            <span className="f07-baseline-meta">Utility {formatUtility(row.snapshotWeightedUtility)}</span>
          </article>)}</div>
        </section> : <>
        <section className="f07-source-section" aria-label="Approved recommendation sources">
        <div className="f07-source-heading"><div><span className="f07-eyebrow">APPROVED</span><h3>Recommended groups</h3></div><span>{recommendations.length} groups</span></div>
        <label className="f07-search"><Search size={16} /><input aria-label="Search recommendations" value={query} onChange={e => setQuery(e.target.value)} placeholder="Find a product or recommendation…" /></label>
        <label className="f07-field">Recommendation type<select aria-label="Filter recommendation type" value={filter} onChange={e => setFilter(e.target.value as typeof filter)}><option value="ALL">All types ({recommendations.length})</option>{ZONES.map(type => <option key={type} value={type}>{ZONE_LABELS[type]}</option>)}</select></label>
        <div className="f07-library-list">
          {shown.map(source => {
            const placedFromSource = source.productIds.filter(id => placements.some(row => row.productId === id && row.sourceRecommendationId === source.recommendationId)).length;
            const candidates = source.productIds.filter(id => products.get(id)?.eligible !== false);
            const next = addPlacements(placements, source.type, candidates, products, source);
            const reason = duplicateGroupErrors(next).find(error => !duplicateErrors.includes(error))
              ?? capacityFeedback(next, policy)?.message ?? draftErrors(next, policy, false)[0];
            const unavailable = !candidates.length;
            return <article key={source.recommendationId} className={`f07-library-card ${unavailable ? 'is-placed' : ''}`}
              draggable={edit && !unavailable} onDragStart={e => { if (e.target !== e.currentTarget) return; e.dataTransfer.setData('text/plain', String(source.recommendationId)); setDragged({ kind: 'group', source }); }} onDragEnd={() => { setDragged(null); setDropTarget(null); }}>
              <div className="f07-card-heading"><span className={`f07-type f07-tone-${ZONE_COLORS[source.type]}`}>{ZONE_LABELS[source.type]}</span><span>{placedFromSource === source.productIds.length ? 'In layout' : placedFromSource ? `${placedFromSource}/${source.productIds.length} in layout` : 'Not in layout'}</span></div>
              {source.type === 'CROSS_SELL' && <CrossSellAnchor anchor={source.anchorProductId ?? null}
                name={source.anchorProductId == null ? undefined : products.get(source.anchorProductId)?.productName ?? details.names[source.anchorProductId]} />}
              <div className="f07-library-products">{(source.type === 'CROSS_SELL'
                ? [...source.productIds].sort((a, b) => Number(b === source.anchorProductId) - Number(a === source.anchorProductId))
                : source.productIds).map((id, index) => {
                const product = products.get(id);
                const targetStart = source.productIds.includes(source.anchorProductId ?? -1) ? 1 : 0;
                return <Fragment key={id}>{source.type === 'CROSS_SELL' && index === targetStart
                  && <p className="f07-cross-sell-targets">{source.anchorProductId == null ? 'Products' : 'Recommended Products'}</p>}
                  <div draggable={edit && candidates.includes(id)} onDragStart={e => { e.stopPropagation(); e.dataTransfer.setData('text/plain', String(id)); setDragged({ kind: 'product', productId: id, source }); }} onDragEnd={e => { e.stopPropagation(); setDragged(null); setDropTarget(null); }}>{source.type === 'CROSS_SELL' && id === source.anchorProductId && <small className="f07-anchor-row-label">Anchor placement</small>}<ProductTile id={id} name={product?.productName ?? details.names[id]} sku={product?.sku} imageUrl={details.images[id]} />
                  {canEdit && <button className="f07-icon-button" aria-label={`Add product ${id} from recommendation ${source.recommendationId}`} disabled={!edit || !candidates.includes(id)} onClick={() => add(source.type, [id], source)}>Add</button>}
                </div></Fragment>;
              })}</div>
              <div className="f07-card-footer"><span>{source.productIds.length} products</span>{canEdit && <button className="f07-icon-button" aria-label={`Add recommendation ${source.recommendationId}`} disabled={!edit || unavailable} title={reason || 'Add available products'} onClick={() => add(source.type, candidates, source, undefined, true)}>Add group</button>}</div>
              {canEdit && reason && <p className="f07-block-reason">{reason}</p>}
            </article>;
          })}
          {!shown.length && <p className="f07-muted">{recommendations.length ? 'No matching recommendations' : 'No ready recommendations yet'}</p>}
        </div>
        </section>
        {canEdit && <section className="f07-source-section" aria-label="Manual snapshot product source">
          <div className="f07-source-heading"><div><span className="f07-eyebrow">MORE PRODUCTS</span><h3>Add individually</h3></div></div>
          <label className="f07-search"><Search size={16} /><input aria-label="Search snapshot products" value={productQuery} onChange={e => search(e.target.value)} placeholder="Name or SKU" /></label>
          <label className="f07-field">Destination zone<select aria-label="Manual product zone" value={targetZone ?? ''} onChange={e => { if (editableZone(e.target.value)) setManualZone(e.target.value); }}>
            {editableZones.map(zone => <option key={zone.zone} value={zone.zone}>{ZONE_LABELS[zone.zone]}</option>)}
          </select></label>
          {productError && <p role="alert" className="f07-error-text">{productError}</p>}
          {!results && !productError && <p role="status">Loading snapshot products…</p>}
          {results?.items.length === 0 && <p>No matching snapshot products.</p>}
          <div className="f07-library-list">{results?.items.map(product => <article className="f07-library-card" key={product.productId} draggable={edit && product.eligible} onDragStart={event => { event.dataTransfer.setData('text/plain', String(product.productId)); setDragged({ kind: 'product', productId: product.productId, source: null }); }} onDragEnd={() => { setDragged(null); setDropTarget(null); }}>
            <ProductTile id={product.productId} name={product.productName} sku={product.sku} imageUrl={details.images[product.productId]} />
            <small>Sellable: {product.sellableQuantity} · Utility: {formatUtility(product.snapshotWeightedUtility)}</small>
            {!product.eligible && <p className="f07-block-reason">{product.validationErrors.join(' ') || 'Not eligible for Layout B.'}</p>}
            <button className="f07-icon-button" aria-label={`Add manual product ${product.productId}`} disabled={!edit || !product.eligible || !targetZone}
              onClick={() => { if (targetZone && editableZone(targetZone)) add(targetZone, [product.productId], null); }}><Plus size={16} />Add</button>
          </article>)}</div>
          {results && <div className="f07-actions">
            <button className="f07-button" disabled={page === 0} onClick={() => { setResults(null); setProductError(''); setPage(page - 1); }}>Previous products</button>
            <button className="f07-button" disabled={(page + 1) * results.pageSize >= results.totalElements} onClick={() => { setResults(null); setProductError(''); setPage(page + 1); }}>Next products</button>
          </div>}
        </section>}
        </>}
      </aside>}

      <div className="f07-board f07-panel">
        <div className="f07-board-heading"><div><h2>Layout</h2>{role === 'B' && <p className="f07-muted">{placements.length} placements · {distinctCount} distinct products</p>}</div></div>
        <div className="f07-toolbar"><div className="f07-segment" role="group" aria-label="Choose layout"><button aria-pressed={role === 'A'} onClick={() => setRole('A')}>Layout A</button><button aria-pressed={role === 'B'} onClick={() => setRole('B')}>Layout B</button></div><LayoutStatus value={role === 'A' ? a.status : b.status} /></div>
        {role === 'A' && <div className="f07-readonly"><LockKeyhole size={15} />Read only · ranked by purchases</div>}
        {role === 'B' && !canEdit && <div className="f07-readonly">{campaignStatus === 'DRAFT' ? 'View only. A Merchandiser can arrange products in this draft campaign.' : 'View only. This campaign is no longer a draft.'}</div>}
        {role === 'B' && canEdit && !placements.length && recommendations.length > 0 && <div className="f07-readonly"><Sparkles size={15} /><span>Start with your approved F06 recommendations.</span><button className="f07-button" disabled={busy} onClick={onAutoFill}>Fill Layout B</button></div>}
        {feedback && !feedbackZone && <p role="alert" className="f07-warning">{feedback}</p>}
        <div className="f07-canvas">
          {(role === 'A' ? policy.zones.filter(zone => zone.zone === 'BASELINE') : editableZones).map(zone => {
            const groups = groupedPlacements(placements, zone.zone);
            const count = role === 'A' ? a.placements.length : groups.reduce((sum, group) => sum + group.products.length, 0);
            return <section key={zone.zone} className={`f07-zone f07-tone-${ZONE_COLORS[zone.zone] || 'slate'} ${dropTarget === zone.zone ? 'is-drop-target' : ''}`} aria-label={`${zone.zone} zone`}
              onDragOver={event => { if (edit && dragged) { event.preventDefault(); setDropTarget(zone.zone); } }} onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDropTarget(null); }} onDrop={event => { event.preventDefault(); drop(zone.zone); }}>
              <div className="f07-zone-heading"><div><h3>{ZONE_LABELS[zone.zone] || zone.zone}</h3></div><span>{count}{zone.maxProducts === null ? '' : ` / ${zone.maxProducts}`} {role === 'B' ? 'placements' : 'products'}{role === 'B' ? ` · ${groups.length}${zone.maxBlocks === null ? '' : ` / ${zone.maxBlocks}`} blocks` : ''}</span></div>
              {feedback && feedbackZone === zone.zone && <p role="alert" className="f07-warning f07-zone-feedback">{feedback}</p>}
              {role === 'A' ? <div className="f07-baseline-products">{a.placements.map(row => <div key={row.productId}><ProductTile id={row.productId} name={row.productName} sku={row.sku} imageUrl={details.images[row.productId]} /><small>#{row.position} · {formatUtility(row.snapshotWeightedUtility)}</small></div>)}</div>
                : <div className="f07-zone-blocks">{groups.map(group => {
                  const conflict = duplicates.find(item => item.zone === zone.zone
                    && (item.blockNo === group.blockNo || item.firstBlockNo === group.blockNo));
                  const anchor = zone.zone === 'CROSS_SELL' ? effectiveCrossSellAnchor(group.products) : null;
                  return <article key={group.blockNo} id={role === 'B' ? blockId(zone.zone, group.blockNo) : undefined} tabIndex={conflict ? -1 : undefined} className={`f07-canvas-block ${conflict || group.products.some(row => !row.valid) ? 'is-invalid' : ''} ${dropTarget === `${zone.zone}:${group.blockNo}` ? 'is-drop-target' : ''}`}
                  onDragOver={event => { if (edit && dragged) { event.preventDefault(); event.stopPropagation(); setDropTarget(`${zone.zone}:${group.blockNo}`); } }}
                  onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDropTarget(null); }}
                  onDrop={event => { event.preventDefault(); event.stopPropagation(); drop(zone.zone, group.blockNo); }}>
                  <div className="f07-block-heading"><strong>Block {group.blockNo}</strong>{group.products.every(row => row.sourceRecommendationId !== null && row.sourceRecommendationId === group.products[0]?.sourceRecommendationId) && <span>Recommended</span>}</div>
                  {conflict && <p className="f07-error-text">{conflict.message}</p>}
                  {zone.zone === 'CROSS_SELL' && <CrossSellAnchor anchor={anchor}
                    name={anchor == null ? undefined : details.names[anchor] ?? group.products.find(row => row.productId === anchor)?.productName} />}
                  <div className="f07-block-products">{group.products.map((row, index) => ({ row, index }))
                    .sort((a, b) => Number(b.row.productId === anchor) - Number(a.row.productId === anchor))
                    .map(({ row, index }, displayIndex) => <Fragment key={placementIdentity(row)}>
                    {zone.zone === 'CROSS_SELL' && displayIndex === (group.products.some(item => item.productId === anchor) ? 1 : 0)
                      && <p className="f07-cross-sell-targets">{anchor === null ? 'Products' : 'Recommended Products'}</p>}
                    <div className={row.productId === anchor ? 'f07-anchor-placement' : undefined} data-placement-id={placementIdentity(row)} draggable={edit}
                    onDragStart={event => { event.dataTransfer.setData('text/plain', String(placementIdentity(row))); setDragged({ kind: 'placed', placementId: placementIdentity(row) }); }} onDragEnd={() => { setDragged(null); setDropTarget(null); }}>
                    {row.productId === anchor && <small className="f07-anchor-row-label">Anchor placement</small>}
                    <ProductTile id={row.productId} name={details.names[row.productId] ?? row.productName} sku={row.sku} imageUrl={details.images[row.productId]} />
                    {row.sourceRecommendationId === null && <small>Added individually</small>}
                    {!row.valid && <p className="f07-error-text">{row.validationErrors.join(' ')}</p>}
                    {edit && <div className="f07-actions">
                      <select aria-label={`Zone for product ${row.productId}`} value={row.zone} onChange={event => { if (editableZone(event.target.value)) apply(movePlacement(placements, placementIdentity(row), event.target.value)); }}>
                        {editableZones.map(item => <option key={item.zone} value={item.zone}>{ZONE_LABELS[item.zone]}</option>)}
                      </select>
                      <select aria-label={`Block for product ${row.productId}`} value={row.blockNo} onChange={event => { if (editableZone(row.zone)) apply(movePlacement(placements, placementIdentity(row), row.zone, Number(event.target.value))); }}>
                        {groups.map(item => <option key={item.blockNo} value={item.blockNo}>Block {item.blockNo}</option>)}
                        <option value={groups.at(-1)!.blockNo + 1}>New block</option>
                      </select>
                      <button className="f07-icon-button" aria-label={`Move product ${row.productId} up`} disabled={index === 0} onClick={() => onChange(shiftPlacement(placements, placementIdentity(row), -1))}><ArrowUp size={14} /></button>
                      <button className="f07-icon-button" aria-label={`Move product ${row.productId} down`} disabled={index === group.products.length - 1} onClick={() => onChange(shiftPlacement(placements, placementIdentity(row), 1))}><ArrowDown size={14} /></button>
                      <button className="f07-icon-button" aria-label={`Remove product ${row.productId}`} onClick={() => { setFeedback(''); onChange(placements.filter(item => placementIdentity(item) !== placementIdentity(row))); }}><Trash2 size={14} /></button>
                    </div>}
                  </div></Fragment>)}</div>
                </article>; })}{!groups.length && <div className="f07-zone-placeholder"><Plus size={20} /><span>{edit ? 'Add a product to this zone' : 'No blocks in this zone'}</span></div>}</div>}
            </section>;
          })}
        </div>
        {role === 'B' && <div className="f07-savebar">
          <div><strong>{dirty ? 'Changes not saved' : `Saved layout · version ${b.version}`}</strong><small>{dirty ? 'Save to update utility and validate your arrangement.' : b.valid ? 'The saved layout passed validation.' : 'Add valid products before marking this layout ready.'}</small>{validationRequested && <span role="status" className={busy ? 'f07-check-status' : b.valid ? 'f07-check-status is-valid' : 'f07-check-status is-invalid'}>{busy ? 'Checking the saved layout…' : b.valid ? 'Layout checked — no issues found.' : 'Layout checked — review the issues below.'}</span>}</div>
          <div className="f07-actions">
            <button className="f07-button" disabled={busy || !dirty} onClick={onReset} title="Undo unsaved changes and return to the latest saved layout"><RotateCcw size={15} />Undo changes</button>
            <button className="f07-button" disabled={busy || dirty} onClick={() => { setValidationRequested(true); onPreview(); }}><Eye size={15} />{busy && validationRequested ? 'Checking…' : 'Check layout'}</button>
            <button className="f07-button f07-primary" disabled={busy || dirty} onClick={onNext}>Next: campaign <ArrowRight size={16} /></button>
            {canEdit && <><button className="f07-button f07-primary" disabled={busy || !dirty || saveErrors.length > 0} onClick={onSave}><Save size={15} />Save Layout B</button>
              <button className="f07-button" disabled={busy || dirty || !b.valid || hasValidationErrors || !placements.length || b.status === 'READY'} onClick={onReady}><CheckCircle2 size={15} />Mark ready</button></>}
          </div>
        </div>}
      </div>
    </div>
  </section>;
}
