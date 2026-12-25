import { Fragment, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { ArrowDown, ArrowRight, ArrowUp, CheckCircle2, Eye, LockKeyhole, Plus, RotateCcw, Save, Search, Sparkles, Trash2 } from 'lucide-react';
import { authService } from '../../../services/authService';
import { readRecommendationProductNames } from '../../f06/f06.browse';
import { F06ProductImage } from '../../f06/components/F06ProductImage';
import { storeApi, type F02Product } from '../../store/store.api';
import { f07f08Api, type PriorityMode, type PrioritySuggestions, type LayoutPolicy, type LayoutView, type Page, type RecommendationOption, type RecommendationType, type SnapshotProductOption } from '../f07f08.api';
import { addPlacements, bundleValidationErrors, canvasBlocks, capacityFeedback, draftErrors, draftValidationPolicy, duplicateGroups, editableZone, effectiveCrossSellAnchor, formatUtility, isOperationalZone, layoutEditorPolicy, movePlacement, placementIdentity, shiftPlacement, ZONE_LABELS, ZONES, type OperationalZone, type DraftPlacement } from '../f07.designer';
import { promotionTargets } from '../f08.promotions';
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

const productSources = {
  priority: 'Expiry & season',
  recommendations: 'Suggested groups',
  promotions: 'Promotion products',
  individual: 'Find a product',
};

type ProductSource = keyof typeof productSources;

const blockId = (zone: string, block: number) => `f07-layout-b-${zone}-${block}`;

interface Props {
  a: LayoutView; b: LayoutView; policy: LayoutPolicy; recommendations: RecommendationOption[];
  placements: DraftPlacement[]; dirty: boolean; canEdit: boolean; campaignStatus: string; busy: boolean;
  priority?: { role: 'A' | 'B'; mode: PriorityMode; reviewRole?: 'A' | 'B'; hasLayoutB: boolean; onRole: (role: 'A' | 'B') => void };
  focusPromotionSearch: boolean; onPromotionSearchFocused: () => void;
  onAddOffer: (layoutId: number, targetKey: string) => void;
  onChange: (placements: DraftPlacement[]) => void; onSave: () => void; onPreview: () => void; onReady: () => void; onSaveAndContinue: () => void; onReviewPublish?: () => void; operationalActions?: ReactNode; operationalStage?: string; onAutoFill: () => void; onReset: () => void; onNext: () => void;
}

export function F07LayoutDesigner({ a, b, policy: configuredPolicy, recommendations, placements, dirty, canEdit, campaignStatus, busy, priority, focusPromotionSearch, onPromotionSearchFocused, onAddOffer, onChange, onSave, onPreview, onReady, onSaveAndContinue, onReviewPublish, operationalActions, operationalStage, onAutoFill, onReset, onNext }: Props) {
  const user = useSyncExternalStore(authService.subscribe, authService.getCurrentUser, authService.getCurrentUser);
  const scope = JSON.stringify([authService.getSessionId(), user?.id, user?.storeId, user?.role, b.snapshotId, b.version]);
  const cache = useMemo(() => ({ names: new Map<number, string | null>(), images: new Map<number, string>() }), [scope]);
  const [presentation, setPresentation] = useState<{ scope: string; names: Record<number, string>; images: Record<number, string> }>();
  const [legacyRole, setLegacyRole] = useState<'A' | 'B'>('B');
  const role = priority?.role ?? legacyRole;
  const setRole = priority?.onRole ?? setLegacyRole;
  const historicBaseline = role === 'A' && !priority;
  const current = role === 'A' ? a : b;
  const savedOfferTargets = new Set(canEdit ? promotionTargets(current).map(target => target.key) : []);
  const offerDisabled = busy || dirty;
  const [priorityEditing, setPriorityEditing] = useState(a.status !== 'READY');
  useEffect(() => { if (priority) setPriorityEditing(current.status !== 'READY'); }, [Boolean(priority), current.layoutId]);
  useEffect(() => {
    if (priority && current.status === 'READY' && !dirty) setPriorityEditing(false);
  }, [Boolean(priority), role, current.status, current.version, dirty]);
  const baselineProducts = canvasBlocks(a, a.placements, 'BASELINE', false).flatMap(block => block.products);
  const editableLayout = !historicBaseline && canEdit && (!priority || priorityEditing);
  const showLibrary = editableLayout;
  const editorPolicy = layoutEditorPolicy(configuredPolicy, Boolean(priority), role);
  const policy = priority && role === 'A' && priority.mode !== 'COMBINED'
    ? { ...editorPolicy, zones: editorPolicy.zones.filter(zone => zone.zone === 'PROMOTION' || zone.zone === (priority.mode === 'EXPIRY_ONLY' ? 'EXPIRY' : 'SEASONAL')) }
    : editorPolicy;
  const [suggestions, setSuggestions] = useState<PrioritySuggestions>();
  const [priorityQuery, setPriorityQuery] = useState('');
  const [visibleRanks, setVisibleRanks] = useState(20);
  const [promotionQuery, setPromotionQuery] = useState('');
  const [promotionProducts, setPromotionProducts] = useState<F02Product[]>([]);
  const [rankDetails, setRankDetails] = useState<Record<number, F02Product>>({});
  const [priorityError, setPriorityError] = useState('');
  const [promotionError, setPromotionError] = useState('');
  const [promotionPending, setPromotionPending] = useState(false);
  const promotionSearch = useRef<HTMLInputElement>(null);
  const [promotionPage, setPromotionPage] = useState(0);
  const [promotionPages, setPromotionPages] = useState(0);
  const supportsPromotions = policy.zones.some(zone => zone.zone === 'PROMOTION');
  const [sourceSelection, setSourceSelection] = useState<{ layoutId: number; source: ProductSource }>();
  const productSource = sourceSelection?.layoutId === current.layoutId ? sourceSelection.source
    : role === 'B' && recommendations.length ? 'recommendations' : 'priority';
  const availableSources: ProductSource[] = ['priority'];
  if (role === 'B') availableSources.push('recommendations');
  if (supportsPromotions) availableSources.push('promotions');
  if (role === 'B') availableSources.push('individual');


  useEffect(() => {
    if (!focusPromotionSearch || !canEdit || !supportsPromotions) return;
    if (historicBaseline) {
      setLegacyRole('B');
      return;
    }
    if (!editableLayout) {
      setPriorityEditing(true);
      return;
    }
    if (priority && productSource !== 'promotions') {
      setSourceSelection({ layoutId: current.layoutId, source: 'promotions' });
      return;
    }
    promotionSearch.current?.scrollIntoView({ block: 'center' });
    promotionSearch.current?.focus({ preventScroll: true });
    onPromotionSearchFocused();
  }, [focusPromotionSearch, canEdit, supportsPromotions, editableLayout, historicBaseline, priority, productSource, current.layoutId, onPromotionSearchFocused]);

  useEffect(() => {
    if (!editableLayout || !supportsPromotions || !promotionQuery.trim()) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void storeApi.listProducts({ search: promotionQuery.trim(), status: 'ACTIVE', page: promotionPage, pageSize: 10 })
        .then(result => {
          if (!active) return;
          setPromotionProducts(result.content.filter(product => product.status === 'ACTIVE'));
          setPromotionPages(result.totalPages);
        })
        .catch(() => { if (active) setPromotionError('Could not load products. Try searching again.'); })
        .finally(() => { if (active) setPromotionPending(false); });
    }, 180);
    return () => { active = false; window.clearTimeout(timer); };
  }, [editableLayout, supportsPromotions, promotionQuery, promotionPage]);

  function searchPromotions(query: string, page = 0) {
    setPromotionProducts([]);
    setPromotionError('');
    setPromotionPending(Boolean(query.trim()));
    setPromotionQuery(query);
    setPromotionPage(page);
  }
  const expiry = suggestions?.expiry.filter(row => matchesRank(row.productName, row.productId)).slice(0, visibleRanks) ?? [];
  const seasonal = suggestions?.seasonal.filter(row => matchesRank(row.productName, row.productId)).slice(0, visibleRanks) ?? [];

  function matchesRank(name: string, id: number) {
    return `${name} ${rankDetails[id]?.sku ?? ''} ${id}`.toLowerCase().includes(priorityQuery.toLowerCase().trim());
  }

  useEffect(() => {
    if (!priority || !editableLayout) return;
    const abort = new AbortController();
    setSuggestions(undefined);
    setPriorityError('');
    void f07f08Api.prioritySuggestions(current.layoutId, abort.signal, role === 'B' ? 'COMBINED' : undefined).then(value => {
      if (!abort.signal.aborted) { setSuggestions(value); setPriorityError(''); }
    }).catch(error => {
      if (!abort.signal.aborted) setPriorityError(error.message);
    });
    return () => abort.abort();
  }, [Boolean(priority), role, editableLayout, current.layoutId, current.version]);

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
  const draftPolicy = draftValidationPolicy(policy, Boolean(priority));
  const saveErrors = draftErrors(placements, draftPolicy, !priority);
  const currentCapacity = priority && capacityFeedback(placements, policy);
  const bundleErrors = bundleValidationErrors(placements);
  const duplicates = duplicateGroups(placements);
  const duplicateErrors = duplicates.map(conflict => conflict.message);
  const distinctCount = new Set(placements.map(row => row.productId)).size;
  const arrangementErrors = [...new Set([...saveErrors, ...bundleErrors, ...(currentCapacity ? [currentCapacity.message] : []), ...(!dirty && !historicBaseline ? current.validationErrors : [])])]
    .filter(error => !duplicates.some(conflict => conflict.serverMessage === error));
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
      const conflict = duplicateGroups(next).find(item => !duplicateErrors.includes(item.message));
      if (conflict) {
        setFeedback(`Group already in Block ${conflict.firstBlockNo}.`);
        setFeedbackZone(zone);
        return;
      }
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

  const layoutActions = !historicBaseline && <div className={`f07-savebar${priority ? ' f07-layout-actions' : ''}`}>
    <div><strong>{operationalStage ?? (dirty ? 'Changes not saved' : current.status === 'READY' ? `Layout ${role} is ready` : 'Layout saved')}</strong><small>{operationalStage ? campaignStatus === 'PUBLISHED' ? 'Waiting to go live.' : campaignStatus === 'ACTIVE' ? 'Customers can see this layout.' : campaignStatus === 'DRAFT' ? 'Review the products below.' : 'This display is no longer active.' : dirty ? 'Save your changes to continue.' : current.status === 'READY' ? onReviewPublish ? 'Ready to send for review.' : priority ? 'Choose a saved layout to send for review.' : 'Continue to campaign.' : current.valid ? priority && role === 'A' ? 'Continue when your products are ready.' : 'Mark ready to continue.' : 'Add valid products before continuing.'}</small>{validationRequested && <span role="status" className={busy ? 'f07-check-status' : current.valid ? 'f07-check-status is-valid' : 'f07-check-status is-invalid'}>{busy ? 'Checking the saved layout…' : current.valid ? 'Layout checked — no issues found.' : 'Layout checked — review the issues below.'}</span>}</div>
    <div className="f07-actions">
      {priority ? <>
        {dirty && <button className="f07-button" disabled={busy} onClick={onReset}><RotateCcw size={15} />Undo changes</button>}
        {canEdit && priorityEditing ? <button className="f07-button f07-primary" disabled={busy || !placements.length || saveErrors.length > 0 || Boolean(currentCapacity) || bundleErrors.length > 0 || duplicateErrors.length > 0} onClick={dirty || current.status !== 'READY' ? onSaveAndContinue : () => setPriorityEditing(false)}>{!dirty && current.status === 'READY' ? 'Done editing' : `Save Layout ${role}`}<ArrowRight size={16} /></button>
          : <>{canEdit && current.status === 'READY' && <button className="f07-button" disabled={busy} onClick={() => setPriorityEditing(true)}>Edit products</button>}{operationalActions ?? (canEdit && <button className="f07-button f07-primary" disabled={busy || dirty || current.status !== 'READY' || !current.valid} onClick={onReviewPublish ?? onNext}>{onReviewPublish && canEdit ? 'Review and send' : canEdit && priority.hasLayoutB ? 'Choose layout to send' : 'View campaign'} <ArrowRight size={16} /></button>)}</>}
      </> : <>
      <button className="f07-button" disabled={busy || !dirty} onClick={onReset} title="Undo unsaved changes and return to the latest saved layout"><RotateCcw size={15} />Undo changes</button>
      <button className="f07-button" disabled={busy || dirty} onClick={() => { setValidationRequested(true); onPreview(); }}><Eye size={15} />{busy && validationRequested ? 'Checking…' : 'Check layout'}</button>
      {canEdit && <><button className="f07-button f07-primary" disabled={busy || !dirty || saveErrors.length > 0} onClick={onSave}><Save size={15} />Save Layout {role}</button>
        <button className="f07-button" disabled={busy || dirty || !current.valid || hasValidationErrors || !placements.length || current.status === 'READY'} onClick={onReady}><CheckCircle2 size={15} />Mark ready</button></>}
      <button className="f07-button f07-primary" disabled={busy || dirty || current.status !== 'READY' || !current.valid} onClick={onNext}>Continue to campaign <ArrowRight size={16} /></button>
      </>}
    </div>
  </div>;

  return <section className="f07-designer" aria-label="F07 Layout Simulator">
    {!priority && editableLayout && <F07LayoutScores a={a} b={b} dirtyB={role === 'B' && dirty}
      distinctProductsB={role === 'B' ? distinctCount : undefined} />}
    {(duplicates.length > 0 || (editableLayout && hasValidationErrors && (placements.length > 0 || validationRequested))) && <section className="f07-validation" aria-labelledby="f07-layout-validation-title">
      <h2 id="f07-layout-validation-title">Check Layout {role}</h2>
      <ul>
        {duplicates.map(conflict => <li key={conflict.message} id={`${blockId(conflict.zone, conflict.blockNo)}-issue`} tabIndex={-1}>
          <strong>{ZONE_LABELS[conflict.zone]} · Duplicate group</strong>
          <div className="f07-conflict-links">
            <a href={`#${blockId(conflict.zone, conflict.firstBlockNo)}`}>Block {conflict.firstBlockNo}</a>
            <span>matches</span>
            <a href={`#${blockId(conflict.zone, conflict.blockNo)}`}>Block {conflict.blockNo}</a>
          </div>
        </li>)}
        {arrangementErrors.map(error => <li key={error}>{error}</li>)}
      </ul>
    </section>}
    <div className={`f07-editor-grid ${showLibrary ? '' : 'f07-editor-grid-readonly'}`}>
      {
      showLibrary && <aside className="f07-library f07-panel">
        <div className="f07-panel-heading"><div><h2>{priority ? role === 'A' ? 'Choose products' : 'Choose products and groups' : role === 'A' ? 'Layout A' : 'Build Layout B'}</h2></div></div>
        {priority && <div className="f07-product-sources" role="group" aria-label="Product source">
          {availableSources.map(source => <button key={source} type="button" aria-pressed={productSource === source}
            onClick={() => setSourceSelection({ layoutId: current.layoutId, source })}>{productSources[source]}</button>)}
        </div>}
        {historicBaseline ? <section className="f07-source-section" aria-label="Layout A baseline">
          <div className="f07-source-heading"><div><span className="f07-eyebrow">LAYOUT A</span><h3>Most purchased products</h3></div><span>{baselineProducts.length} products</span></div>
          <p className="f07-muted">Ranked by purchase frequency</p>
          <div className="f07-baseline-list">{baselineProducts.map((row, index) => <article key={row.productId} className="f07-baseline-row">
            <span className="f07-rank">{index + 1}</span><ProductTile id={row.productId} name={row.productName} sku={row.sku} imageUrl={rankDetails[row.productId]?.imageUrl ?? promotionProducts.find(product => product.id === row.productId)?.imageUrl ?? details.images[row.productId]} />
            <span className="f07-baseline-meta">Utility {formatUtility(row.snapshotWeightedUtility)}</span>
          </article>)}</div>
        </section> : <>
        {priority && editableLayout && <div hidden={productSource !== 'priority'}>
          <label className="f07-search"><Search size={16} /><input aria-label="Search priority products"
            value={priorityQuery} onChange={event => { setPriorityQuery(event.target.value); setVisibleRanks(20); }} placeholder="Find by product name" /></label>
          {priorityError && <p role="alert" className="f07-error-text">{priorityError}</p>}
          {!suggestions && !priorityError && <p role="status">Loading priority products…</p>}
          {(role === 'B' || priority.mode !== 'SEASONAL_ONLY') && <section className="f07-source-section" aria-label="Expiry Priority">
            <div className="f07-source-heading"><div><h3>Expiry Priority</h3></div><span>{suggestions?.expiry.length ?? 0} products</span></div>
            <div className="f07-library-list">{expiry.map(row => operationalCard('EXPIRY', row.productId, row.productName,
              `Rank #${row.position} · Expires ${row.earliestExpiry} · ${row.batches.length} eligible batches`, rankDetails[row.productId]))}</div>
            {suggestions && expiry.length === 0 && <p className="f07-muted">No matching eligible products.</p>}
          </section>}
          {(role === 'B' || priority.mode !== 'EXPIRY_ONLY') && <section className="f07-source-section" aria-label="Seasonal Priority">
            <div className="f07-source-heading"><div><h3>Seasonal Priority</h3></div><span>{suggestions?.seasonal.length ?? 0} products</span></div>
            <div className="f07-library-list">{seasonal.map(row => operationalCard('SEASONAL', row.productId, row.productName,
              `Rank #${row.position} · Seasonal weight ${formatUtility(row.maxWeight)}`, rankDetails[row.productId]))}</div>
            {suggestions && seasonal.length === 0 && <p className="f07-muted">No matching eligible products.</p>}
          </section>}
          {(suggestions?.expiry.some(row => row.position > visibleRanks && matchesRank(row.productName, row.productId))
            || suggestions?.seasonal.some(row => row.position > visibleRanks && matchesRank(row.productName, row.productId))) &&
            <button className="f07-button" onClick={() => setVisibleRanks(count => count + 20)}>Show more priority products</button>}
        </div>}
        {supportsPromotions && <section className="f07-source-section" aria-label="Promotion products" hidden={Boolean(priority) && productSource !== 'promotions'}>
          <div className="f07-source-heading"><h3>Product Promotions</h3></div>
          <label className="f07-search"><Search size={16} /><input ref={promotionSearch} aria-label="Search promotion products"
            placeholder="Product name or SKU" value={promotionQuery} onChange={event => searchPromotions(event.target.value)} /></label>
          {promotionPending && <p role="status">Searching catalogue…</p>}
          {promotionError && <p role="alert">{promotionError}</p>}
          {!promotionPending && !promotionError && promotionQuery.trim() && !promotionProducts.length && <p>No matching active products.</p>}
          <div className="f07-library-list">{promotionProducts.map(product => operationalCard('PROMOTION', product.id, product.name, product.sku, product))}</div>
          {promotionPages > 1 && <div className="f07-actions">
            <button type="button" className="f07-button" disabled={promotionPending || promotionPage === 0}
              onClick={() => searchPromotions(promotionQuery, promotionPage - 1)}>Previous promotion products</button>
            <button type="button" className="f07-button" disabled={promotionPending || promotionPage + 1 >= promotionPages}
              onClick={() => searchPromotions(promotionQuery, promotionPage + 1)}>Next promotion products</button>
          </div>}
        </section>}
        {role === 'B' && <section className="f07-source-section" aria-label="Approved recommendation sources" hidden={Boolean(priority) && productSource !== 'recommendations'}>
        <div className="f07-source-heading"><div><h3>Recommended groups</h3></div><span>{recommendations.length} groups</span></div>
        <p className="f07-library-help">Add a whole group to keep its products together. You can adjust their position in the layout on the right.</p>
        <label className="f07-search"><Search size={16} /><input aria-label="Search recommendations" value={query} onChange={e => setQuery(e.target.value)} placeholder="Find a product or recommendation…" /></label>
        <label className="f07-field">Recommendation type<select aria-label="Filter recommendation type" value={filter} onChange={e => setFilter(e.target.value as typeof filter)}><option value="ALL">All types ({recommendations.length})</option>{ZONES.map(type => <option key={type} value={type}>{ZONE_LABELS[type]}</option>)}</select></label>
        <div className="f07-library-list">
          {shown.map(source => {
            const placedFromSource = source.productIds.filter(id => placements.some(row => row.productId === id && row.sourceRecommendationId === source.recommendationId)).length;
            const candidates = source.productIds.filter(id => products.get(id)?.eligible !== false);
            const next = addPlacements(placements, source.type, candidates, products, source);
            const duplicate = duplicateGroups(next).find(item => !duplicateErrors.includes(item.message));
            const reason = !duplicate ? capacityFeedback(next, policy)?.message ?? draftErrors(next, policy, false)[0] : undefined;
            const unavailable = !candidates.length;
            return <article key={source.recommendationId} className={`f07-library-card ${unavailable ? 'is-placed' : ''}`}
              draggable={edit && !unavailable} onDragStart={e => { if (e.target !== e.currentTarget) return; e.dataTransfer.setData('text/plain', String(source.recommendationId)); setDragged({ kind: 'group', source }); }} onDragEnd={() => { setDragged(null); setDropTarget(null); }}>
              <div className="f07-card-heading"><span className={`f07-type f07-tone-${ZONE_COLORS[source.type]}`}>{ZONE_LABELS[source.type]}</span><span>{placedFromSource === source.productIds.length ? 'Added to layout' : placedFromSource ? `${placedFromSource}/${source.productIds.length} products added` : 'Ready to add'}</span></div>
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
              <div className="f07-card-footer"><span>{source.productIds.length} products</span>{canEdit && <button type="button" className="f07-button f07-group-add" aria-label={`Add recommendation ${source.recommendationId}`} disabled={!edit || unavailable} title={duplicate ? `Group already in Block ${duplicate.firstBlockNo}` : reason || 'Add available products'} onClick={() => add(source.type, candidates, source, undefined, true)}><Plus size={15} />Add group</button>}</div>
              {canEdit && duplicate && <a className="f07-duplicate-tag" href={`#${blockId(duplicate.zone, duplicate.firstBlockNo)}`}>
                Already in Block {duplicate.firstBlockNo}
              </a>}
              {canEdit && reason && <p className="f07-block-reason">{reason}</p>}
            </article>;
          })}
          {!shown.length && <p className="f07-muted">{recommendations.length ? 'No groups match your search.' : 'No approved F06 groups are available for this Analysis. Review recommendations in F06 first.'}</p>}
        </div>
        </section>}
        {editableLayout && role === 'B' && <section className="f07-source-section" aria-label="Manual snapshot product source" hidden={Boolean(priority) && productSource !== 'individual'}>
          <div className="f07-source-heading"><div><h3>Add individually</h3></div></div>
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
        {priority && (canEdit || operationalStage) && layoutActions}
        <div className="f07-board-heading">
          <div>
            <h2>{priority ? editableLayout ? 'Arrange products' : 'Products in this layout' : 'Layout Canvas'}</h2>
            {!historicBaseline && <p className="f07-muted">
              {distinctCount} products
              {priority && <> · {dirty ? 'Save to update utility score' : `Utility score ${formatUtility(current.weightedUtilityScore)}`}</>}
            </p>}
          </div>
        </div>
        {!priority && role === 'B' && editableLayout && <p className="f07-board-help">Groups added from F06 appear here. Check their order before saving.</p>}
        <div className="f07-toolbar">{priority?.hasLayoutB !== false && <div className="f07-segment" role="group" aria-label="Choose layout"><button aria-pressed={role === 'A'} onClick={() => setRole('A')}>Layout A{priority?.reviewRole === 'A' ? ' · Selected' : priority?.reviewRole === 'B' ? ' · Comparison' : ''}</button><button aria-pressed={role === 'B'} onClick={() => setRole('B')}>Layout B{priority?.reviewRole === 'B' ? ' · Selected' : priority?.reviewRole === 'A' ? ' · Comparison' : ''}</button></div>}<LayoutStatus value={current.status} /></div>
        {priority?.reviewRole && <p className={`f07-review-hint ${role === priority.reviewRole ? 'is-selected' : ''}`} role="status">{role === priority.reviewRole
          ? `Layout ${role} is ${campaignStatus === 'ACTIVE' ? 'live in your store' : 'the layout sent to Store Admin for review'}. Store actions apply to this layout.`
          : `Layout ${role} is available for comparison. Layout ${priority.reviewRole} is ${campaignStatus === 'ACTIVE' ? 'live in your store' : 'the layout sent for review'}.`}</p>}
        {historicBaseline && <div className="f07-readonly"><LockKeyhole size={15} />Read only · ranked by purchases</div>}
        {!historicBaseline && !canEdit && <div className="f07-readonly">{campaignStatus === 'DRAFT' ? 'A Merchandiser is preparing this layout.' : campaignStatus === 'ACTIVE' ? 'These products are showing in your store.' : campaignStatus === 'PUBLISHED' ? 'Review these products before they go live.' : 'This layout is no longer active.'}</div>}
        {priority && campaignStatus === 'DRAFT' && placements.length === 0 && <div className="f07-readonly" role="status">{canEdit
          ? 'Choose a product source and add your first product.'
          : 'No products have been added yet.'}</div>}
        {role === 'B' && canEdit && !placements.length && recommendations.length > 0 && <div className="f07-readonly"><Sparkles size={15} /><span>Start with your approved F06 recommendations.</span><button className="f07-button" disabled={busy} onClick={onAutoFill}>Fill Layout B</button></div>}
        {feedback && !feedbackZone && <p role="alert" className="f07-warning">{feedback}</p>}
        <div className="f07-canvas">
          {(historicBaseline ? policy.zones.filter(zone => zone.zone === 'BASELINE') : priority && !editableLayout
            ? editableZones.filter(zone => current.placements.some(row => row.zone === zone.zone)) : editableZones).map(zone => {
            const groups = canvasBlocks(current, placements, zone.zone, dirty);
            const count = historicBaseline ? baselineProducts.length : groups.reduce((sum, group) => sum + group.products.length, 0);
            return <section key={zone.zone} className={`f07-zone f07-tone-${ZONE_COLORS[zone.zone] || 'slate'} ${dropTarget === zone.zone ? 'is-drop-target' : ''}`} aria-label={`${zone.zone} zone`}
              onDragOver={event => { if (edit && dragged) { event.preventDefault(); setDropTarget(zone.zone); } }} onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDropTarget(null); }} onDrop={event => { event.preventDefault(); drop(zone.zone); }}>
              <div className="f07-zone-heading"><div><h3>{ZONE_LABELS[zone.zone] || zone.zone}</h3></div><span>{count}{zone.maxProducts === null ? '' : ` / ${zone.maxProducts}`} {historicBaseline ? 'products' : 'placements'}{!historicBaseline ? ` · ${groups.length}${zone.maxBlocks === null ? '' : ` / ${zone.maxBlocks}`} blocks` : ''}</span></div>

              {feedback && feedbackZone === zone.zone && <p role="alert" className="f07-warning f07-zone-feedback">{feedback}</p>}
              {historicBaseline ? <div className="f07-baseline-products">{baselineProducts.map(row => <div key={row.productId}><ProductTile id={row.productId} name={row.productName} sku={row.sku} imageUrl={rankDetails[row.productId]?.imageUrl ?? promotionProducts.find(product => product.id === row.productId)?.imageUrl ?? details.images[row.productId]} /><small>#{row.position} · {formatUtility(row.snapshotWeightedUtility)}</small></div>)}</div>
                : <div className="f07-zone-blocks">{groups.map(group => {
                  const conflict = duplicates.find(item => item.zone === zone.zone
                    && (item.blockNo === group.blockNo || item.firstBlockNo === group.blockNo));
                  const anchor = zone.zone === 'CROSS_SELL' ? effectiveCrossSellAnchor(group.products) : null;
                  return <article key={group.blockNo} id={role === 'B' ? blockId(zone.zone, group.blockNo) : undefined} tabIndex={role === 'B' ? -1 : undefined} className={`f07-canvas-block ${conflict || group.products.some(row => !row.valid) ? 'is-invalid' : ''} ${dropTarget === `${zone.zone}:${group.blockNo}` ? 'is-drop-target' : ''}`}
                  onDragOver={event => { if (edit && dragged) { event.preventDefault(); event.stopPropagation(); setDropTarget(`${zone.zone}:${group.blockNo}`); } }}
                  onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDropTarget(null); }}
                  onDrop={event => { event.preventDefault(); event.stopPropagation(); drop(zone.zone, group.blockNo); }}>
                  <div className="f07-block-heading f07-offer-block-heading"><strong>Block {group.blockNo}</strong>{conflict && <a className="f07-duplicate-tag" href={`#${blockId(conflict.zone, conflict.blockNo)}-issue`}>Duplicate</a>}{group.products.every(row => row.sourceRecommendationId !== null && row.sourceRecommendationId === group.products[0]?.sourceRecommendationId) && <span>Recommended</span>}
                    {zone.zone === 'BUNDLE' && savedOfferTargets.has(`bundle:${group.blockNo}`) && <button type="button"
                      className="f07-button f07-add-layout-offer" aria-label={`Add offer for Bundle Block ${group.blockNo}`}
                      disabled={offerDisabled} onClick={() => onAddOffer(current.layoutId, `bundle:${group.blockNo}`)}>Add offer</button>}
                  </div>
                  {zone.zone === 'CROSS_SELL' && <CrossSellAnchor anchor={anchor}
                    name={anchor == null ? undefined : details.names[anchor] ?? group.products.find(row => row.productId === anchor)?.productName} />}
                  <div className="f07-block-products">{group.products.map((row, index) => ({ row, index }))
                    .sort((a, b) => Number(b.row.productId === anchor) - Number(a.row.productId === anchor))
                    .map(({ row, index }, displayIndex) => <Fragment key={placementIdentity(row)}>
                    {zone.zone === 'CROSS_SELL' && displayIndex === (group.products.some(item => item.productId === anchor) ? 1 : 0)
                      && <p className="f07-cross-sell-targets">{anchor === null ? 'Products' : 'Recommended Products'}</p>}
                    <div className={`f07-placement${row.productId === anchor ? ' f07-anchor-placement' : ''}`} data-placement-id={placementIdentity(row)} draggable={edit}
                    onDragStart={event => { event.dataTransfer.setData('text/plain', String(placementIdentity(row))); setDragged({ kind: 'placed', placementId: placementIdentity(row) }); }} onDragEnd={() => { setDragged(null); setDropTarget(null); }}>
                    <div className="f07-placement-details">
                      {row.productId === anchor && <small className="f07-anchor-row-label">Anchor placement</small>}
                      <ProductTile id={row.productId} name={details.names[row.productId] ?? row.productName} sku={row.sku} imageUrl={rankDetails[row.productId]?.imageUrl ?? promotionProducts.find(product => product.id === row.productId)?.imageUrl ?? details.images[row.productId]} />
                      {row.priorityEvidence ? <small>Original rank #{row.priorityEvidence.rankingPosition} · {row.priorityEvidence.referenceDate}</small>
                        : row.sourceRecommendationId === null && <small>Added individually</small>}
                      {!row.valid && <p className="f07-error-text">{row.validationErrors.join(' ')}</p>}
                      {row.zone === 'PROMOTION' && savedOfferTargets.has(`product:${row.productId}:${row.blockNo}`) && <button type="button"
                        className="f07-button f07-add-layout-offer" aria-label={`Add offer for ${row.productName}`}
                        disabled={offerDisabled} onClick={() => onAddOffer(current.layoutId, `product:${row.productId}:${row.blockNo}`)}>Add offer</button>}
                    </div>
                    {edit && <div className="f07-placement-controls">
                      {(editableZone(row.zone) || row.zone === 'PROMOTION') && <div className="f07-placement-destination">
                        {editableZone(row.zone) && <select aria-label={`Zone for product ${row.productId}`} value={row.zone} onChange={event => { if (editableZone(event.target.value)) apply(movePlacement(placements, placementIdentity(row), event.target.value)); }}>
                          {editableZones.filter(item => editableZone(item.zone)).map(item => <option key={item.zone} value={item.zone}>{ZONE_LABELS[item.zone]}</option>)}
                        </select>}
                        <select aria-label={`Block for product ${row.productId}`} value={row.blockNo} onChange={event => { if (editableZone(row.zone) || row.zone === 'PROMOTION') apply(movePlacement(placements, placementIdentity(row), row.zone, Number(event.target.value))); }}>
                          {groups.map(item => <option key={item.blockNo} value={item.blockNo}>Block {item.blockNo}</option>)}
                          <option value={groups.at(-1)!.blockNo + 1}>New block</option>
                        </select>
                      </div>}
                      <div className="f07-placement-actions">
                        <button title="Move up" className="f07-icon-button" aria-label={`Move product ${row.productId} up`} disabled={index === 0} onClick={() => onChange(shiftPlacement(placements, placementIdentity(row), -1))}><ArrowUp size={14} /></button>
                        <button title="Move down" className="f07-icon-button" aria-label={`Move product ${row.productId} down`} disabled={index === group.products.length - 1} onClick={() => onChange(shiftPlacement(placements, placementIdentity(row), 1))}><ArrowDown size={14} /></button>
                        <button title="Remove product" className="f07-icon-button f07-button-danger" aria-label={`Remove product ${row.productId}`} onClick={() => { setFeedback(''); onChange(placements.filter(item => placementIdentity(item) !== placementIdentity(row))); }}><Trash2 size={14} /></button>
                      </div>
                    </div>}
                  </div></Fragment>)}</div>
                </article>; })}{!groups.length && <div className="f07-zone-placeholder"><Plus size={20} /><span>{edit ? 'Add a product to this zone' : 'No blocks in this zone'}</span></div>}</div>}
            </section>;
          })}
        </div>
        {!priority && layoutActions}
      </div>
    </div>
  </section>;
}
