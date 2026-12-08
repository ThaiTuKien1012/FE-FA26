import { Fragment, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode, type Ref } from 'react';
import { ArrowDown, ArrowRight, ArrowUp, CheckCircle2, Eye, LockKeyhole, Plus, RotateCcw, Save, Search, Sparkles, Trash2 } from 'lucide-react';
import { authService } from '../../../services/authService';
import { readRecommendationProductNames } from '../../f06/f06.browse';
import { F06ProductImage } from '../../f06/components/F06ProductImage';
import { storeApi, type F02Product } from '../../store/store.api';
import { f07f08Api, type PrioritySuggestions, type LayoutPolicy, type LayoutView, type Page, type RecommendationOption, type RecommendationType, type SnapshotProductOption } from '../f07f08.api';
import { addPlacements, bundleValidationErrors, canvasBlocks, capacityFeedback, draftErrors, duplicateGroupErrors, duplicateGroups, editableZone, effectiveCrossSellAnchor, formatUtility, isOperationalZone, layoutEditorPolicy, movePlacement, placementIdentity, shiftPlacement, ZONE_LABELS, ZONES, type OperationalZone, type DraftPlacement } from '../f07.designer';
import { F07LayoutScores } from './F07LayoutScores';
import './F07Workspace.css';

export const ZONE_COLORS: Record<string, string> = { EXPIRY: 'amber', SEASONAL: 'green', PROMOTION: 'purple', BASELINE: 'slate', BANNER: 'amber', BUNDLE: 'purple', CROSS_SELL: 'blue', FBT: 'green' };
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
  priority?: { role: 'A' | 'B'; hasLayoutB: boolean; onRole: (role: 'A' | 'B') => void; promotions?: ReactNode; promotionSearchRef: Ref<HTMLInputElement>; onFindPromotionProduct: () => void };
  onChange: (placements: DraftPlacement[]) => void; onSave: () => void; onPreview: () => void; onReady: () => void; onAutoFill: () => void; onReset: () => void; onNext: () => void;
}

export function F07LayoutDesigner({ a, b, policy: configuredPolicy, recommendations, placements, dirty, canEdit, campaignStatus, busy, priority, onChange, onSave, onPreview, onReady, onAutoFill, onReset, onNext }: Props) {
  const user = useSyncExternalStore(authService.subscribe, authService.getCurrentUser, authService.getCurrentUser);
  const scope = JSON.stringify([authService.getSessionId(), user?.id, user?.storeId, user?.role, b.snapshotId, b.version]);
  const cache = useMemo(() => ({ names: new Map<number, string | null>(), images: new Map<number, string>() }), [scope]);
  const [presentation, setPresentation] = useState<{ scope: string; names: Record<number, string>; images: Record<number, string> }>();
  const [legacyRole, setLegacyRole] = useState<'A' | 'B'>('B');
  const role = priority?.role ?? legacyRole;
  const setRole = priority?.onRole ?? setLegacyRole;
  const historicBaseline = role === 'A' && !priority;
  const current = role === 'A' ? a : b;
  const baselineProducts = canvasBlocks(a, a.placements, 'BASELINE', false).flatMap(block => block.products);
  const editableLayout = !historicBaseline && canEdit;
  const policy = layoutEditorPolicy(configuredPolicy, Boolean(priority), role);
  const [suggestions, setSuggestions] = useState<PrioritySuggestions>();
  const [priorityQuery, setPriorityQuery] = useState('');
  const [visibleRanks, setVisibleRanks] = useState(20);
  const [promotionQuery, setPromotionQuery] = useState('');
  const [promotionProducts, setPromotionProducts] = useState<F02Product[]>([]);
  const [rankDetails, setRankDetails] = useState<Record<number, F02Product>>({});
  const [priorityError, setPriorityError] = useState('');
  const [promotionError, setPromotionError] = useState('');
  const [promotionPending, setPromotionPending] = useState(false);
  const expiry = suggestions?.expiry.filter(row => matchesRank(row.productName, row.productId)).slice(0, visibleRanks) ?? [];
  const seasonal = suggestions?.seasonal.filter(row => matchesRank(row.productName, row.productId)).slice(0, visibleRanks) ?? [];

  function matchesRank(name: string, id: number) {
    return `${name} ${rankDetails[id]?.sku ?? ''} ${id}`.toLowerCase().includes(priorityQuery.toLowerCase().trim());
  }

  useEffect(() => {
    if (!priority || !editableLayout) return;
    const abort = new AbortController();
    void f07f08Api.prioritySuggestions(current.layoutId, abort.signal).then(value => {
      if (!abort.signal.aborted) { setSuggestions(value); setPriorityError(''); }
    }).catch(error => {
      if (!abort.signal.aborted) setPriorityError(error.message);
    });
    return () => abort.abort();
  }, [Boolean(priority), editableLayout, current.layoutId, current.version]);

  const rankIds = [...new Set([...expiry, ...seasonal].map(row => row.productId))].sort((a, b) => a - b).join(',');
  useEffect(() => {
    if (!rankIds) return;
    let active = true;
    void Promise.allSettled(rankIds.split(',').map(id => storeApi.getProduct(Number(id)))).then(results => {
      if (active) setRankDetails(previous => ({ ...previous, ...Object.fromEntries(results.flatMap(result =>
        result.status === 'fulfilled' ? [[result.value.id, result.value]] : [])) }));
    });
    return () => { active = false; };
  }, [rankIds]);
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
    | { kind: 'priority'; product: SnapshotProductOption; zone: OperationalZone }
    | null
  >(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const editableZones = policy.zones.filter(zone => editableZone(zone.zone) || isOperationalZone(zone.zone));
  const targetZone = editableZones.find(zone => zone.zone === manualZone)?.zone ?? editableZones.find(zone => editableZone(zone.zone))?.zone;
  const draftPolicy = priority ? { ...policy, phase3Capacity: undefined,
    zones: policy.zones.map(zone => ({ ...zone, maxBlocks: null, maxProducts: null })) } : policy;
  const saveErrors = draftErrors(placements, draftPolicy, !priority);
  const currentCapacity = priority && capacityFeedback(placements, policy);
  const bundleErrors = bundleValidationErrors(placements);
  const duplicates = duplicateGroups(placements);
  const duplicateErrors = duplicates.map(conflict => conflict.message);
  const distinctCount = new Set(placements.map(row => row.productId)).size;
  const arrangementErrors = [...new Set([...saveErrors, ...bundleErrors, ...(currentCapacity ? [currentCapacity.message] : []), ...(!dirty && !historicBaseline ? current.validationErrors : [])])]
    .filter(error => error.trim() !== 'No editable zone is configured for PROMOTION.'
      && !duplicates.some(conflict => conflict.serverMessage === error));
  const hasValidationErrors = arrangementErrors.length > 0 || duplicates.length > 0;
  const edit = editableLayout && !busy;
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

  useEffect(() => {
    if (!canEdit || role !== 'B') return;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      void f07f08Api.snapshotProducts(b.snapshotId, productQuery.trim(), page, 20, controller.signal)
        .then(value => { if (!controller.signal.aborted) setResults(value); })
        .catch(error => { if (!controller.signal.aborted) setProductError(error instanceof Error ? error.message : 'Unable to load snapshot products.'); });
    }, 180);
    return () => { window.clearTimeout(timeout); controller.abort(); };
  }, [canEdit, role, b.snapshotId, b.version, productQuery, page]);
  useEffect(() => { if (dirty) setValidationRequested(false); }, [dirty]);

  function apply(next: DraftPlacement[]) {
    const capacity = capacityFeedback(next, policy);
    if (capacity && !priority) { setFeedback(capacity.message); setFeedbackZone(capacity.zone); return; }
    const blocked = draftErrors(next, draftPolicy, false);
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
    if (!edit || !editableZones.some(item => item.zone === zone)) return;
    if (dragged?.kind === 'placed' && (isOperationalZone(zone) || editableZone(zone))) {
      const original = placements.find(row => placementIdentity(row) === dragged.placementId);
      if (original && (original.zone === zone || (editableZone(original.zone) && editableZone(zone)))) {
        apply(movePlacement(placements, dragged.placementId, zone, blockNo));
      }
    } else if (dragged?.kind === 'priority' && dragged.zone === zone) {
      addPriority(dragged.zone, dragged.product, blockNo);
    } else if (dragged?.kind === 'product' && editableZone(zone)) {
      if (dragged.source && dragged.source.type !== zone) { setFeedback('Drop this product into its recommendation zone.'); setFeedbackZone(zone); }
      else add(zone, [dragged.productId], dragged.source, blockNo);
    } else if (dragged?.kind === 'group' && editableZone(zone)) {
      if (dragged.source.type !== zone) { setFeedback('Drop this group into its recommendation zone.'); setFeedbackZone(zone); }
      else add(zone, dragged.source.productIds, dragged.source, blockNo, true);
    }
    setDragged(null); setDropTarget(null);
  }
  function addPriority(zone: OperationalZone, product: SnapshotProductOption, blockNo?: number) {
    apply(addPlacements(placements, zone, [product.productId], new Map([[product.productId, product]]), null, blockNo));
  }

  function operationalCard(zone: OperationalZone, id: number, name: string, summary: string, metadata?: F02Product) {
    const placed = placements.some(row => row.zone === zone && row.productId === id);
    const product: SnapshotProductOption = {
      productId: id, sku: metadata?.sku ?? '', productName: name, productStatus: 'ACTIVE', deleted: false,
      sellableQuantity: 0, snapshotWeightedUtility: null, eligible: true, validationErrors: [],
    };
    return <article className="f07-library-card" key={id} draggable={edit && !placed}
      onDragStart={event => { event.dataTransfer.setData('text/plain', String(id)); setDragged({ kind: 'priority', zone, product }); }}
      onDragEnd={() => { setDragged(null); setDropTarget(null); }}>
      <ProductTile id={id} name={name} sku={metadata?.sku} imageUrl={metadata?.imageUrl ?? details.images[id]} />
      <small>{summary}</small>
      <div className="f07-card-footer"><span>{placed ? 'In this section' : zone === 'PROMOTION' ? 'Stock checked when saved' : 'Sellable'}</span>
        <button className="f07-icon-button" aria-label={`Add ${name} to ${ZONE_LABELS[zone]}`}
          disabled={!edit || placed} onClick={() => addPriority(zone, product)}><Plus size={16} />Add</button></div>
    </article>;
  }

  function search(value: string) {
    setProductQuery(value); setPage(0); setProductError(''); setResults(null);
  }

  return <section className="f07-designer" aria-label="F07 Layout Simulator">
    <F07LayoutScores a={a} b={priority?.hasLayoutB === false ? null : b} dirtyB={role === 'B' && dirty} distinctProductsB={role === 'B' ? distinctCount : undefined} />
    {!historicBaseline && hasValidationErrors && <section className="f07-validation" aria-labelledby="f07-layout-validation-title">
      <h2 id="f07-layout-validation-title">Layout validation</h2>
      <p role="status">Resolve these issues before marking Layout {role} ready. You can save the draft for correction.</p>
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
        <div className="f07-panel-heading"><div><h2>{priority ? 'Product & Recommendation Library' : role === 'A' ? 'Layout A' : 'Build Layout B'}</h2></div></div>
        {historicBaseline ? <section className="f07-source-section" aria-label="Layout A baseline">
          <div className="f07-source-heading"><div><span className="f07-eyebrow">LAYOUT A</span><h3>Most purchased products</h3></div><span>{baselineProducts.length} products</span></div>
          <p className="f07-muted">Ranked by purchase frequency</p>
          <div className="f07-baseline-list">{baselineProducts.map((row, index) => <article key={row.productId} className="f07-baseline-row">
            <span className="f07-rank">{index + 1}</span><ProductTile id={row.productId} name={row.productName} sku={row.sku} imageUrl={rankDetails[row.productId]?.imageUrl ?? promotionProducts.find(product => product.id === row.productId)?.imageUrl ?? details.images[row.productId]} />
            <span className="f07-baseline-meta">Utility {formatUtility(row.snapshotWeightedUtility)}</span>
          </article>)}</div>
        </section> : <>
        {priority && (editableLayout ? <>
          <label className="f07-search"><Search size={16} /><input aria-label="Search priority products"
            value={priorityQuery} onChange={event => { setPriorityQuery(event.target.value); setVisibleRanks(20); }} placeholder="Find by product name" /></label>
          {priorityError && <p role="alert" className="f07-error-text">{priorityError}</p>}
          {!suggestions && !priorityError && <p role="status">Loading priority products…</p>}
          <section className="f07-source-section" aria-label="Expiry Priority">
            <div className="f07-source-heading"><div><span className="f07-eyebrow">PRIORITY</span><h3>Expiry Priority</h3></div><span>{suggestions?.expiry.length ?? 0} products</span></div>
            <div className="f07-library-list">{expiry.map(row => operationalCard('EXPIRY', row.productId, row.productName,
              `Rank #${row.position} · Expires ${row.earliestExpiry} · ${row.batches.length} eligible batches`, rankDetails[row.productId]))}</div>
            {suggestions && expiry.length === 0 && <p className="f07-muted">No matching eligible products.</p>}
          </section>
          <section className="f07-source-section" aria-label="Seasonal Priority">
            <div className="f07-source-heading"><div><span className="f07-eyebrow">PRIORITY</span><h3>Seasonal Priority</h3></div><span>{suggestions?.seasonal.length ?? 0} products</span></div>
            <div className="f07-library-list">{seasonal.map(row => operationalCard('SEASONAL', row.productId, row.productName,
              `Rank #${row.position} · Seasonal weight ${formatUtility(row.maxWeight)}`, rankDetails[row.productId]))}</div>
            {suggestions && seasonal.length === 0 && <p className="f07-muted">No matching eligible products.</p>}
          </section>
          {(suggestions?.expiry.some(row => row.position > visibleRanks && matchesRank(row.productName, row.productId))
            || suggestions?.seasonal.some(row => row.position > visibleRanks && matchesRank(row.productName, row.productId))) &&
            <button className="f07-button" onClick={() => setVisibleRanks(count => count + 20)}>Show more priority products</button>}
          <section className="f07-source-section" aria-label="Promotion Products">
            <div className="f07-source-heading"><div><span className="f07-eyebrow">PROMOTION</span><h3>Promotion Products</h3></div></div>
            <p className="f07-muted">Search the Store catalogue, add a product, then save this layout before configuring its offer.</p>
            <form onSubmit={event => {
              event.preventDefault(); setPromotionError(''); setPromotionPending(true);
              void storeApi.listProducts({ search: promotionQuery.trim(), status: 'ACTIVE', pageSize: 20 })
                .then(result => { setPromotionProducts(result.content); if (!result.content.length) setPromotionError('No matching products.'); })
                .catch(error => setPromotionError(error.message)).finally(() => setPromotionPending(false));
            }}>
              <label className="f07-search"><Search size={16} /><input ref={priority.promotionSearchRef} aria-label="Find a product for promotion"
                value={promotionQuery} onChange={event => setPromotionQuery(event.target.value)} placeholder="Name or SKU" /></label>
              <button type="submit" className="f07-button" disabled={promotionPending}>Find products</button>
            </form>
            {promotionError && <p role="status" className="f07-muted">{promotionError}</p>}
            <div className="f07-library-list">{promotionProducts.map(product => operationalCard('PROMOTION', product.id, product.name,
              'Product offer · promotion pricing is configured after saving', product))}</div>
          </section>
        </> : role === 'A' && <p className="f07-muted">Review the saved sections on the canvas.</p>)}
        {role === 'B' && <section className="f07-source-section" aria-label="Approved recommendation sources">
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
        </section>}
        {editableLayout && role === 'B' && <section className="f07-source-section" aria-label="Manual snapshot product source">
          <div className="f07-source-heading"><div><span className="f07-eyebrow">MORE PRODUCTS</span><h3>Add individually</h3></div></div>
          <label className="f07-search"><Search size={16} /><input aria-label="Search snapshot products" value={productQuery} onChange={e => search(e.target.value)} placeholder="Name or SKU" /></label>
          <label className="f07-field">Destination zone<select aria-label="Manual product zone" value={targetZone ?? ''} onChange={e => { if (editableZone(e.target.value)) setManualZone(e.target.value); }}>
            {editableZones.filter(zone => editableZone(zone.zone)).map(zone => <option key={zone.zone} value={zone.zone}>{ZONE_LABELS[zone.zone]}</option>)}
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
        <div className="f07-board-heading"><div><h2>Layout Canvas</h2>{!historicBaseline && <p className="f07-muted">{placements.length}{policy.phase3Capacity ? ` / ${policy.phase3Capacity.totalPlacements}` : ''} placements · {distinctCount} distinct products</p>}</div></div>
        <div className="f07-toolbar"><div className="f07-segment" role="group" aria-label="Choose layout"><button aria-pressed={role === 'A'} onClick={() => setRole('A')}>Layout A</button>{priority?.hasLayoutB !== false && <button aria-pressed={role === 'B'} onClick={() => setRole('B')}>Layout B</button>}</div><LayoutStatus value={current.status} /></div>
        {historicBaseline && <div className="f07-readonly"><LockKeyhole size={15} />Read only · ranked by purchases</div>}
        {!historicBaseline && !canEdit && <div className="f07-readonly">{campaignStatus === 'DRAFT' ? 'View only. A Merchandiser can arrange products in this draft campaign.' : 'View only. This campaign is no longer a draft.'}</div>}
        {role === 'B' && canEdit && !placements.length && recommendations.length > 0 && <div className="f07-readonly"><Sparkles size={15} /><span>Start with your approved F06 recommendations.</span><button className="f07-button" disabled={busy} onClick={onAutoFill}>Fill Layout B</button></div>}
        {feedback && !feedbackZone && <p role="alert" className="f07-warning">{feedback}</p>}
        <div className="f07-canvas">
          {(historicBaseline ? policy.zones.filter(zone => zone.zone === 'BASELINE') : editableZones).map(zone => {
            const groups = canvasBlocks(current, placements, zone.zone, dirty);
            const count = historicBaseline ? baselineProducts.length : groups.reduce((sum, group) => sum + group.products.length, 0);
            return <section key={zone.zone} className={`f07-zone f07-tone-${ZONE_COLORS[zone.zone] || 'slate'} ${dropTarget === zone.zone ? 'is-drop-target' : ''}`} aria-label={`${zone.zone} zone`}
              onDragOver={event => { if (edit && dragged) { event.preventDefault(); setDropTarget(zone.zone); } }} onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDropTarget(null); }} onDrop={event => { event.preventDefault(); drop(zone.zone); }}>
              <div className="f07-zone-heading"><div><h3>{ZONE_LABELS[zone.zone] || zone.zone}</h3></div><span>{count}{zone.maxProducts === null ? '' : ` / ${zone.maxProducts}`} {historicBaseline ? 'products' : 'placements'}{!historicBaseline ? ` · ${groups.length}${zone.maxBlocks === null ? '' : ` / ${zone.maxBlocks}`} blocks` : ''}</span></div>
              {edit && zone.zone === 'PROMOTION' && <div className="f07-actions">
                <button type="button" className="f07-button" onClick={priority?.onFindPromotionProduct}><Plus size={15} />Add promotion product</button>
              </div>}
              {feedback && feedbackZone === zone.zone && <p role="alert" className="f07-warning f07-zone-feedback">{feedback}</p>}
              {historicBaseline ? <div className="f07-baseline-products">{baselineProducts.map(row => <div key={row.productId}><ProductTile id={row.productId} name={row.productName} sku={row.sku} imageUrl={rankDetails[row.productId]?.imageUrl ?? promotionProducts.find(product => product.id === row.productId)?.imageUrl ?? details.images[row.productId]} /><small>#{row.position} · {formatUtility(row.snapshotWeightedUtility)}</small></div>)}</div>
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
                    <ProductTile id={row.productId} name={details.names[row.productId] ?? row.productName} sku={row.sku} imageUrl={rankDetails[row.productId]?.imageUrl ?? promotionProducts.find(product => product.id === row.productId)?.imageUrl ?? details.images[row.productId]} />
                    {row.priorityEvidence ? <small>Original rank #{row.priorityEvidence.rankingPosition} · {row.priorityEvidence.referenceDate}</small>
                      : row.sourceRecommendationId === null && <small>Added individually</small>}
                    {!row.valid && <p className="f07-error-text">{row.validationErrors.join(' ')}</p>}
                    {edit && <div className="f07-actions">
                      {editableZone(row.zone) && <select aria-label={`Zone for product ${row.productId}`} value={row.zone} onChange={event => { if (editableZone(event.target.value)) apply(movePlacement(placements, placementIdentity(row), event.target.value)); }}>
                        {editableZones.filter(item => editableZone(item.zone)).map(item => <option key={item.zone} value={item.zone}>{ZONE_LABELS[item.zone]}</option>)}
                      </select>}
                      {(editableZone(row.zone) || row.zone === 'PROMOTION') && <select aria-label={`Block for product ${row.productId}`} value={row.blockNo} onChange={event => { if (editableZone(row.zone) || row.zone === 'PROMOTION') apply(movePlacement(placements, placementIdentity(row), row.zone, Number(event.target.value))); }}>
                        {groups.map(item => <option key={item.blockNo} value={item.blockNo}>Block {item.blockNo}</option>)}
                        <option value={groups.at(-1)!.blockNo + 1}>New block</option>
                      </select>}
                      <button className="f07-icon-button" aria-label={`Move product ${row.productId} up`} disabled={index === 0} onClick={() => onChange(shiftPlacement(placements, placementIdentity(row), -1))}><ArrowUp size={14} /></button>
                      <button className="f07-icon-button" aria-label={`Move product ${row.productId} down`} disabled={index === group.products.length - 1} onClick={() => onChange(shiftPlacement(placements, placementIdentity(row), 1))}><ArrowDown size={14} /></button>
                      <button className="f07-icon-button" aria-label={`Remove product ${row.productId}`} onClick={() => { setFeedback(''); onChange(placements.filter(item => placementIdentity(item) !== placementIdentity(row))); }}><Trash2 size={14} /></button>
                    </div>}
                  </div></Fragment>)}</div>
                </article>; })}{!groups.length && <div className="f07-zone-placeholder"><Plus size={20} /><span>{edit ? 'Add a product to this zone' : 'No blocks in this zone'}</span></div>}</div>}
            </section>;
          })}
        </div>
        {!historicBaseline && <div className="f07-savebar">
          <div><strong>{dirty ? 'Changes not saved' : `Saved layout · version ${current.version}`}</strong><small>{dirty ? 'Save to update utility and validate your arrangement.' : current.valid ? 'The saved layout passed validation.' : 'Add valid products before marking this layout ready.'}</small>{validationRequested && <span role="status" className={busy ? 'f07-check-status' : current.valid ? 'f07-check-status is-valid' : 'f07-check-status is-invalid'}>{busy ? 'Checking the saved layout…' : current.valid ? 'Layout checked — no issues found.' : 'Layout checked — review the issues below.'}</span>}</div>
          <div className="f07-actions">
            <button className="f07-button" disabled={busy || !dirty} onClick={onReset} title="Undo unsaved changes and return to the latest saved layout"><RotateCcw size={15} />Undo changes</button>
            <button className="f07-button" disabled={busy || dirty} onClick={() => { setValidationRequested(true); onPreview(); }}><Eye size={15} />{busy && validationRequested ? 'Checking…' : 'Check layout'}</button>
            <button className="f07-button f07-primary" disabled={busy || dirty} onClick={onNext}>Next: campaign <ArrowRight size={16} /></button>
            {canEdit && <><button className="f07-button f07-primary" disabled={busy || !dirty || saveErrors.length > 0} onClick={onSave}><Save size={15} />Save Layout {role}</button>
              <button className="f07-button" disabled={busy || dirty || !current.valid || hasValidationErrors || !placements.length || current.status === 'READY'} onClick={onReady}><CheckCircle2 size={15} />Mark ready</button></>}
          </div>
        </div>}
        {priority?.promotions}
      </div>
    </div>
  </section>;
}
