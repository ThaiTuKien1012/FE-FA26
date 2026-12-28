import { Fragment, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { ArrowRight, CheckCircle2, ChevronDown, Eye, LockKeyhole, MoreHorizontal, Plus, RotateCcw, Save, Search, Sparkles, Trash2 } from 'lucide-react';
import { authService } from '../../../services/authService';
import { readRecommendationProductNames } from '../../f06/f06.browse';
import { StockPriorityList } from './StockPriorityList';
import { F06ProductImage } from '../../f06/components/F06ProductImage';
import { storeApi, type F02Product } from '../../store/store.api';
import { f07f08Api, type PriorityMode, type PrioritySuggestions, type LayoutPolicy, type LayoutView, type Page, type RecommendationOption, type RecommendationType, type SnapshotProductOption } from '../f07f08.api';
import { addPlacements, bundleValidationErrors, canvasBlocks, capacityFeedback, draftErrors, draftValidationPolicy, duplicateGroups, editableZone, effectiveCrossSellAnchor, formatUtility, isOperationalZone, layoutEditorPolicy, movePlacement, placementIdentity, reorderPlacement, samePlacements, totalCapacityMessage, ZONE_LABELS, ZONES, type OperationalZone, type DraftPlacement } from '../f07.designer';
import { promotionDiscountLabel, promotionTargetKey, promotionTargets, type PromotionRecord } from '../f08.promotions';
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
  priority: 'Priority products',
  recommendations: 'Suggested groups',
  promotions: 'Promotion products',
  individual: 'Find a product',
};

type ProductSource = keyof typeof productSources;
type PromotionProduct = Pick<F02Product, 'id' | 'name' | 'sku' | 'imageUrl'>;

const blockId = (zone: string, block: number) => `f07-layout-b-${zone}-${block}`;
const groupsPerPage = 10;
const initialGroupBrowser = { query: '', issuesOnly: false, page: 0, openBlock: null as number | null };

function placementInsertion(block: HTMLElement, sourceId: number, clientY: number) {
  const rows = Array.from(block.querySelectorAll<HTMLElement>('.f07-placement[draggable="true"]'))
    .filter(row => row.dataset.placementId !== String(sourceId));
  const next = rows.find(row => {
    const bounds = row.getBoundingClientRect();
    return clientY < bounds.top + bounds.height / 2;
  });
  const target = next ?? rows.at(-1);
  if (!target) return;
  const side = next ? 'before' as const : 'after' as const;
  return { id: Number(target.dataset.placementId), side };
}

interface Props {
  a: LayoutView; b: LayoutView; policy: LayoutPolicy; recommendations: RecommendationOption[];
  placements: DraftPlacement[]; dirty: boolean; canEdit: boolean; campaignStatus: string; busy: boolean;
  role: 'A' | 'B'; onRole: (role: 'A' | 'B') => void;
  priority?: { mode: PriorityMode; reviewRole?: 'A' | 'B'; hasLayoutB: boolean };
  promotionPickerOnly: boolean; onCancelPromotionSetup: () => void; onSavePromotionProduct: (rows: DraftPlacement[], productId: number) => void;
  savedOffers?: readonly PromotionRecord[]; offerListFailed: boolean; onManageOffers: () => void;
  onOpenOffer: (layoutId: number, targetKey: string, promotionId?: number) => void;
  onChange: (placements: DraftPlacement[]) => void; onSave: () => void; onPreview: () => void; onReady: () => void; onReviewPublish?: () => void; operationalActions?: ReactNode; operationalStage?: string; onAutoFill: () => void; onReset: () => void; onNext: () => void;
}

export function F07LayoutDesigner({ a, b, policy: configuredPolicy, recommendations, placements, dirty, canEdit, campaignStatus, busy, role, onRole, priority, promotionPickerOnly, onCancelPromotionSetup, onSavePromotionProduct, savedOffers, offerListFailed, onManageOffers, onOpenOffer, onChange, onSave, onPreview, onReady, onReviewPublish, operationalActions, operationalStage, onAutoFill, onReset, onNext }: Props) {
  const user = useSyncExternalStore(authService.subscribe, authService.getCurrentUser, authService.getCurrentUser);
  const scope = JSON.stringify([authService.getSessionId(), user?.id, user?.storeId, user?.role, b.snapshotId, b.version]);
  const cache = useMemo(() => ({ names: new Map<number, string | null>(), images: new Map<number, string>() }), [scope]);
  const [presentation, setPresentation] = useState<{ scope: string; names: Record<number, string>; images: Record<number, string> }>();
  const historicBaseline = role === 'A' && !priority;
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [groupBrowsers, setGroupBrowsers] = useState<Record<string, typeof initialGroupBrowser>>({});
  const current = role === 'A' ? a : b;
  const sectionKey = (zone: string, block?: number) => `${current.layoutId}:${zone}:${block ?? 'section'}`;
  function updateGroupBrowser(key: string, changes: Partial<typeof initialGroupBrowser>) {
    setGroupBrowsers(previous => ({
      ...previous, [key]: { ...(previous[key] ?? initialGroupBrowser), ...changes },
    }));
  }
  function setSectionOpen(key: string, open: boolean) {
    setExpanded(previous => ({ ...previous, [key]: open }));
  }
  function openBlock(zone: string, block: number) {
    const zoneKey = sectionKey(zone);
    setExpanded(previous => ({ ...previous, [zoneKey]: true, [sectionKey(zone, block)]: true }));
    const groups = canvasBlocks(current, placements, zone, dirty);
    if (groups.length > groupsPerPage) {
      const index = groups.findIndex(group => group.blockNo === block);
      if (index >= 0) updateGroupBrowser(zoneKey, {
        query: '', issuesOnly: false, page: Math.floor(index / groupsPerPage), openBlock: block,
      });
    }
    requestAnimationFrame(() => {
      const target = document.getElementById(blockId(zone, block));
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: 'center' });
    });
  }
  const savedOfferTargets = new Set(canEdit ? promotionTargets(current).map(target => target.key) : []);
  const offersByTarget = new Map<string, PromotionRecord[]>();
  for (const record of savedOffers ?? []) {
    if (record.layoutId !== current.layoutId) continue;
    const key = promotionTargetKey(record);
    const offers = offersByTarget.get(key) ?? [];
    offers.push(record);
    offersByTarget.set(key, offers);
  }

  function offerControls(targetKey: string, label: string) {
    const offers = offersByTarget.get(targetKey) ?? [];
    const [offer] = offers;
    const canConfigure = savedOfferTargets.has(targetKey);
    const manage = offerListFailed || offers.length > 1 || Boolean(offer?.activatedAt);
    const action = manage ? 'Manage offers' : offer ? 'Edit offer' : 'Add offer';
    if (!offer && (!savedOffers || !canConfigure)) return null;

    return <div className="f07-placement-offer">
      {offer && <span className="f07-saved-offer">{offers.length === 1 ? promotionDiscountLabel(offer) : `${offers.length} offers`}</span>}
      {(canConfigure || (manage && offer)) && <button type="button"
        className="f07-button f07-add-layout-offer" aria-label={`${action} for ${label}`}
        disabled={!manage && (busy || dirty)}
        onClick={manage ? onManageOffers : () => onOpenOffer(current.layoutId, targetKey, offer?.promotionId)}>{action}</button>}
    </div>;
  }
  const [priorityEditing, setPriorityEditing] = useState(a.status !== 'READY');
  useEffect(() => { if (priority) setPriorityEditing(current.status !== 'READY'); }, [Boolean(priority), current.layoutId]);
  useEffect(() => {
    if (priority && !dirty) setPriorityEditing(current.status !== 'READY');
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
  const [promotionProducts, setPromotionProducts] = useState<PromotionProduct[]>([]);
  const [rankDetails, setRankDetails] = useState<Record<number, F02Product>>({});
  const [priorityError, setPriorityError] = useState('');
  const [promotionError, setPromotionError] = useState('');
  const [promotionPending, setPromotionPending] = useState(false);
  const promotionSearch = useRef<HTMLInputElement>(null);
  const promotionPicker = useRef<HTMLDialogElement>(null);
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
    if (promotionPickerOnly && promotionPicker.current && !promotionPicker.current.open) {
      promotionPicker.current.showModal();
      promotionSearch.current?.focus();
    }
  }, [promotionPickerOnly]);

  const showPromotionProducts = promotionPickerOnly || (editableLayout && (!priority || productSource === 'promotions'));
  useEffect(() => {
    if (!showPromotionProducts || !supportsPromotions) return;
    const controller = new AbortController();
    const query = promotionQuery.trim();
    setPromotionPending(true);
    const timer = window.setTimeout(() => {
      const search = priority
        ? storeApi.listProducts({ search: query, status: 'ACTIVE', page: promotionPage, pageSize: 10 })
          .then(result => ({ items: result.content.filter(product => product.status === 'ACTIVE'), pages: result.totalPages }))
        : f07f08Api.snapshotProducts(current.snapshotId, query, promotionPage, 10, controller.signal)
          .then(result => ({
            items: result.items.filter(product => product.eligible).map(product => ({
              id: product.productId, name: product.productName, sku: product.sku, imageUrl: null,
            })),
            pages: Math.ceil(result.totalElements / result.pageSize),
          }));
      void search
        .then(result => {
          if (controller.signal.aborted) return;
          setPromotionProducts(result.items);
          setPromotionPages(result.pages);
        })
        .catch(() => { if (!controller.signal.aborted) setPromotionError('Could not load products. Try searching again.'); })
        .finally(() => { if (!controller.signal.aborted) setPromotionPending(false); });
    }, 180);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [showPromotionProducts, supportsPromotions, promotionQuery, promotionPage, Boolean(priority), current.snapshotId]);

  function searchPromotions(query: string, page = 0) {
    setPromotionProducts([]);
    setPromotionError('');
    setPromotionPending(true);
    setPromotionQuery(query);
    setPromotionPage(page);
  }
  const expiry = suggestions?.expiry.filter(row => matchesRank(row.productName, row.productId)).slice(0, visibleRanks) ?? [];
  const seasonal = suggestions?.seasonal.filter(row => matchesRank(row.productName, row.productId)).slice(0, visibleRanks) ?? [];

  // Layout A only: the list has no layout section yet, so Layout B has nothing to add from it.
  const stock = role === 'A' ? suggestions?.stock?.filter(row => matchesRank(row.productName, row.productId)).slice(0, visibleRanks) ?? [] : [];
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

  const rankIds = [...new Set([...expiry, ...seasonal, ...stock].map(row => row.productId))].sort((a, b) => a - b).join(',');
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
  const [dragged, setDragged] = useState<
    | { kind: 'placed'; placementId: number }
    | { kind: 'product'; productId: number; source: RecommendationOption | null }
    | { kind: 'group'; source: RecommendationOption }
    | { kind: 'priority'; product: SnapshotProductOption; zone: OperationalZone }
    | null
  >(null);
  const placementDragBlocked = useRef(false);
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
  const savedErrors = !dirty && !historicBaseline ? current.validationErrors : [];
  const savedTotalCapacity = savedErrors.map(error => /^Layout exceeds configured total placement capacity (\d+)\.?$/.exec(error))
    .find(match => match !== null);
  const totalLimit = savedTotalCapacity ? Number(savedTotalCapacity[1]) : priority ? policy.phase3Capacity?.totalPlacements : undefined;
  const totalIssue = totalLimit !== undefined && placements.length > totalLimit
    ? totalCapacityMessage(placements.length, totalLimit) : undefined;
  const remainingSavedErrors = totalIssue ? savedErrors.filter(error => !/^Layout exceeds configured total placement capacity \d+\.?$/.test(error)) : savedErrors;
  const arrangementErrors = [...new Set([...saveErrors, ...bundleErrors,
    ...(currentCapacity && currentCapacity.zone ? [currentCapacity.message] : []), ...(totalIssue ? [totalIssue] : []), ...remainingSavedErrors])]
    .filter(error => !duplicates.some(conflict => conflict.serverMessage === error));
  const hasValidationErrors = arrangementErrors.length > 0 || duplicates.length > 0;
  const edit = editableLayout && !busy;
  const library = useRef<HTMLElement>(null);
  const [sourceToFocus, setSourceToFocus] = useState<string>();
  useEffect(() => {
    if (!sourceToFocus) return;
    const field = library.current?.querySelector<HTMLInputElement>(`input[aria-label="${sourceToFocus}"]`);
    field?.scrollIntoView({ block: 'center' });
    field?.focus({ preventScroll: true });
    setSourceToFocus(undefined);
  }, [sourceToFocus, productSource]);

  function chooseProductsFor(zone: string) {
    if (zone === 'PROMOTION') {
      setSourceSelection({ layoutId: current.layoutId, source: 'promotions' });
      setSourceToFocus('Search promotion products');
    } else if (zone === 'EXPIRY' || zone === 'SEASONAL') {
      setSourceSelection({ layoutId: current.layoutId, source: 'priority' });
      setSourceToFocus('Search priority products');
    } else if (editableZone(zone)) {
      setManualZone(zone);
      setSourceSelection({ layoutId: current.layoutId, source: 'individual' });
      setSourceToFocus('Search snapshot products');
    }
  }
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

  function apply(next: DraftPlacement[], promotionProductId?: number) {
    const capacity = capacityFeedback(next, policy);
    if (capacity && !priority) { setFeedback(capacity.message); setFeedbackZone(capacity.zone); return false; }
    const blocked = draftErrors(next, draftPolicy, false);
    if (blocked.length) { setFeedback(blocked.join(' ')); setFeedbackZone(null); return false; }
    setFeedback(''); setFeedbackZone(null);
    if (promotionProductId === undefined) onChange(next);
    else onSavePromotionProduct(next, promotionProductId);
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
  const draggedPlacement = dragged?.kind === 'placed'
    ? placements.find(row => placementIdentity(row) === dragged.placementId)
    : undefined;
  const draggedId = draggedPlacement ? placementIdentity(draggedPlacement) : null;

  function reorder(source: number, target: number, side: 'before' | 'after') {
    const next = reorderPlacement(placements, source, target, side);
    if (!samePlacements(next, placements)) onChange(next);
  }

  function canDrop(zone: string, blockNo?: number) {
    if (!edit || !dragged || !editableZones.some(item => item.zone === zone)) return false;
    if (dragged.kind === 'priority') return dragged.zone === zone;
    if (dragged.kind === 'group') return dragged.source.type === zone;
    if (dragged.kind === 'product') return editableZone(zone) && (!dragged.source || dragged.source.type === zone);
    if (!draggedPlacement || (!isOperationalZone(zone) && !editableZone(zone))) return false;
    if (draggedPlacement.zone === zone && draggedPlacement.blockNo === blockNo) return true;
    if (draggedPlacement.zone === zone && blockNo === undefined) return false;
    if (draggedPlacement.zone !== zone && (!editableZone(draggedPlacement.zone) || !editableZone(zone)
      || (draggedPlacement.sourceRecommendationId !== null && priority))) return false;
    if (placements.some(row => row.zone === zone && row.blockNo === blockNo && row.productId === draggedPlacement.productId)) return false;
    return Boolean(priority) || !capacityFeedback(movePlacement(placements, dragged.placementId, zone, blockNo), policy);
  }

  function drop(zone: string, blockNo?: number, insertion?: ReturnType<typeof placementInsertion>) {
    if (!dragged || !canDrop(zone, blockNo)) return;
    if (dragged.kind === 'placed' && (isOperationalZone(zone) || editableZone(zone))) {
      const sameBlock = draggedPlacement?.zone === zone && draggedPlacement?.blockNo === blockNo;
      if (sameBlock) {
        if (insertion) reorder(dragged.placementId, insertion.id, insertion.side);
      } else {
        const moved = movePlacement(placements, dragged.placementId, zone, blockNo);
        apply(insertion ? reorderPlacement(moved, dragged.placementId, insertion.id, insertion.side) : moved);
      }
    } else if (dragged?.kind === 'priority' && dragged.zone === zone) {
      addPriority(dragged.zone, dragged.product, blockNo);
    } else if (dragged?.kind === 'product' && editableZone(zone)) {
      add(zone, [dragged.productId], dragged.source, blockNo);
    } else if (dragged?.kind === 'group' && editableZone(zone)) {
      add(zone, dragged.source.productIds, dragged.source, blockNo, true);
    }
    setDragged(null); setDropTarget(null);
  }
  function addPriority(zone: OperationalZone, product: SnapshotProductOption, blockNo?: number) {
    apply(addPlacements(placements, zone, [product.productId], new Map([[product.productId, product]]), null, blockNo),
      promotionPickerOnly ? product.productId : undefined);
  }

  function operationalCard(zone: OperationalZone, id: number, name: string, summary: string, metadata?: PromotionProduct) {
    const placed = placements.some(row => row.zone === zone && row.productId === id);
    const product: SnapshotProductOption = {
      productId: id, sku: metadata?.sku ?? '', productName: name, productStatus: 'ACTIVE', deleted: false,
      sellableQuantity: 0, snapshotWeightedUtility: null, eligible: true, validationErrors: [],
    };
    return <article className="f07-library-card" key={id} draggable={edit && !placed && !promotionPickerOnly}
      onDragStart={event => { event.dataTransfer.setData('text/plain', String(id)); setDragged({ kind: 'priority', zone, product }); }}
      onDragEnd={() => { setDragged(null); setDropTarget(null); }}>
      <ProductTile id={id} name={name} sku={metadata?.sku} imageUrl={metadata?.imageUrl ?? details.images[id]} />
      {zone !== 'PROMOTION' && <small>{summary}</small>}
      <div className="f07-card-footer"><span>{placed ? 'In this section' : zone === 'PROMOTION' ? 'Stock checked when saved' : 'Sellable'}</span>
        <button className="f07-icon-button" aria-label={`${promotionPickerOnly ? 'Add & save' : 'Add'} ${name} to ${ZONE_LABELS[zone]}`}
          disabled={!canEdit || busy || placed || (!promotionPickerOnly && !edit)}
          onClick={() => addPriority(zone, product)}><Plus size={16} />{promotionPickerOnly ? 'Add & save' : 'Add'}</button></div>
    </article>;
  }

  function search(value: string) {
    setProductQuery(value); setPage(0); setProductError(''); setResults(null);
  }

  const promotionProductsPanel = <>
          <label className="f07-search"><Search size={16} /><input ref={promotionSearch} aria-label="Search promotion products"
            placeholder="Product name or SKU" value={promotionQuery} onChange={event => searchPromotions(event.target.value)} /></label>
          {promotionPending && <p role="status">Loading promotion products…</p>}
          {promotionError && <p role="alert">{promotionError}</p>}
          {!promotionPending && !promotionError && !promotionProducts.length && <p>No matching {priority ? 'active products' : 'eligible products in this campaign’s data snapshot'}.</p>}
          <div className="f07-library-list">{promotionProducts.map(product => operationalCard('PROMOTION', product.id, product.name, product.sku, product))}</div>
          {promotionPages > 1 && <div className="f07-actions">
            <button type="button" className="f07-button" disabled={promotionPending || promotionPage === 0}
              onClick={() => searchPromotions(promotionQuery, promotionPage - 1)}>Previous promotion products</button>
            <button type="button" className="f07-button" disabled={promotionPending || promotionPage + 1 >= promotionPages}
              onClick={() => searchPromotions(promotionQuery, promotionPage + 1)}>Next promotion products</button>
          </div>}
  </>;

  const ready = current.status === 'READY';
  const blocked = hasValidationErrors || !current.valid || !placements.length;
  const showUtility = current.source !== 'OPERATIONAL' && priority?.hasLayoutB !== false;
  const layoutActions = !historicBaseline && (canEdit || operationalStage) && <div className="f07-savebar f07-layout-actions">
    <div>
      <strong>{operationalStage ?? (dirty ? 'Unsaved changes' : ready && !blocked ? `Layout ${role} is ready` : `Layout ${role} draft`)}</strong>
      {!operationalStage && <small>{dirty ? 'Save the draft before marking this layout ready.'
        : !placements.length ? 'Add products to this layout.'
        : blocked ? 'Fix the highlighted issues before sending this layout for review.'
        : ready ? 'You can send this layout to Store Admin for review.'
        : 'Mark the saved layout ready to continue.'}</small>}
    </div>
    <div className="f07-actions">
      {operationalActions ?? (dirty ? <>
        <button className="f07-button" disabled={busy} onClick={onReset}><RotateCcw size={15} />Undo changes</button>
        <button className="f07-button f07-primary" disabled={busy || saveErrors.length > 0} onClick={onSave}><Save size={15} />Save Layout {role}</button>
      </> : placements.length > 0 && <>
        {ready && priority
          ? <button className="f07-button" disabled={busy} onClick={() => setPriorityEditing(!priorityEditing)}>{priorityEditing ? 'Done editing' : 'Edit products'}</button>
          : <button className="f07-button" disabled={busy || !placements.length} onClick={onPreview}><Eye size={15} />Check layout</button>}
        {ready && (!priority || !priorityEditing)
          ? <button className="f07-button f07-primary" disabled={busy || blocked} onClick={onReviewPublish ?? onNext}>
            {onReviewPublish ? 'Review and send' : priority ? 'Choose layout to send' : 'Continue to campaign'} <ArrowRight size={16} />
          </button>
          : !ready && <button className="f07-button f07-primary" disabled={busy || blocked} onClick={onReady}><CheckCircle2 size={15} />Mark ready</button>}
      </>)}
    </div>
  </div>;

  if (promotionPickerOnly) return <dialog ref={promotionPicker} className="f07-modal f07-panel f07-promotion-picker" aria-label="Add promotion product"
    onCancel={event => { event.preventDefault(); onCancelPromotionSetup(); }}>
    <div className="f07-panel-heading">
      <div><h2>Add promotion product</h2><p className="f07-muted">Layout {role} · Add a product and save its placement before setting the discount.</p></div>
      <button type="button" className="f07-button" aria-label="Cancel adding promotion product" onClick={onCancelPromotionSetup}>Cancel</button>
    </div>
    {promotionProductsPanel}
    {feedback && (!feedbackZone || feedbackZone === 'PROMOTION') && <p className="f07-warning" role="alert">{feedback}</p>}
  </dialog>;

  return <section className="f07-designer" aria-label="Layout Simulator">
    <div className="f07-panel f07-layout-summary">
      <div className="f07-summary-heading">
        <div className="f07-board-heading">
          <div>
          <h2>Layout {role}{editableLayout ? ' · Arrange products' : ''}</h2>
          <p className="f07-muted">{historicBaseline ? new Set(baselineProducts.map(row => row.productId)).size : distinctCount} products
            {showUtility && <> · {dirty ? 'Save to update utility score' : `Utility score ${formatUtility(current.weightedUtilityScore)}`}</>}
          </p>
          {showUtility && !dirty && current.weightedUtilityScore != null &&
            <details className="f07-score-help">
              <summary>About the utility score</summary>
              <p>Calculated from the products in the saved layout and the campaign’s data snapshot.</p>
            </details>}
          </div>
        </div>
        {(priority?.hasLayoutB !== false || !layoutActions) && <div className="f07-toolbar">
          {priority?.hasLayoutB !== false && <div className="f07-segment" role="group" aria-label="Choose layout">
            {(['A', 'B'] as const).map(item => <button key={item} type="button" disabled={busy}
              aria-pressed={role === item} onClick={() => onRole(item)}>
              Layout {item}{priority?.reviewRole && (priority.reviewRole === item ? ' · Selected' : ' · Comparison')}
            </button>)}
          </div>}
          {!layoutActions && (!canEdit && campaignStatus === 'DRAFT'
            ? <span className="f07-status f07-status-preparing">Being prepared</span>
            : <LayoutStatus value={current.status} />)}
        </div>}
      </div>
      {layoutActions}
    </div>
    {(duplicates.length > 0 || (editableLayout && hasValidationErrors && placements.length > 0)) && <section className="f07-validation" aria-labelledby="f07-layout-validation-title">
      <h2 id="f07-layout-validation-title">Check Layout {role}</h2>
      <ul>
        {duplicates.map(conflict => <li key={conflict.message} id={`${blockId(conflict.zone, conflict.blockNo)}-issue`} tabIndex={-1}>
          <strong>{ZONE_LABELS[conflict.zone]} · Duplicate group</strong>
          <div className="f07-conflict-links">
            <a href={`#${blockId(conflict.zone, conflict.firstBlockNo)}`} onClick={event => { event.preventDefault(); openBlock(conflict.zone, conflict.firstBlockNo); }}>Block {conflict.firstBlockNo}</a>
            <span>matches</span>
            <a href={`#${blockId(conflict.zone, conflict.blockNo)}`} onClick={event => { event.preventDefault(); openBlock(conflict.zone, conflict.blockNo); }}>Block {conflict.blockNo}</a>
          </div>
        </li>)}
        {arrangementErrors.map(error => <li key={error}>{error}</li>)}
      </ul>
    </section>}
    <div className={`f07-editor-grid ${showLibrary ? '' : 'f07-editor-grid-readonly'}`}>
      {
      showLibrary && <aside ref={library} className="f07-library f07-panel">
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
          {role === 'A' && <StockPriorityList total={suggestions?.stock?.length ?? 0} rows={stock} details={rankDetails} images={details.images} />}
          {(suggestions?.expiry.some(row => row.position > visibleRanks && matchesRank(row.productName, row.productId))
            || suggestions?.seasonal.some(row => row.position > visibleRanks && matchesRank(row.productName, row.productId))
            || role === 'A' && suggestions?.stock?.some(row => row.position > visibleRanks && matchesRank(row.productName, row.productId))) &&
            <button className="f07-button" onClick={() => setVisibleRanks(count => count + 20)}>Show more priority products</button>}
        </div>}
        {supportsPromotions && <section className="f07-source-section" aria-label="Promotion products" hidden={Boolean(priority) && productSource !== 'promotions'}>
          <div className="f07-source-heading"><h3>Product Promotions</h3></div>
          {promotionProductsPanel}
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
              {canEdit && duplicate && <a className="f07-duplicate-tag" href={`#${blockId(duplicate.zone, duplicate.firstBlockNo)}`} onClick={event => { event.preventDefault(); openBlock(duplicate.zone, duplicate.firstBlockNo); }}>
                Already in Block {duplicate.firstBlockNo}
              </a>}
              {canEdit && reason && <p className="f07-block-reason">{reason}</p>}
            </article>;
          })}
          {!shown.length && <p className="f07-muted">{recommendations.length ? 'No groups match your search.' : 'No approved groups are available for this Analysis. Review them in Recommendations first.'}</p>}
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
        {priority?.reviewRole && <p className={`f07-review-hint ${role === priority.reviewRole ? 'is-selected' : ''}`} role="status">{role === priority.reviewRole
          ? `Layout ${role} is ${campaignStatus === 'ACTIVE' ? 'live in your store' : 'the layout sent to Store Admin for review'}.`
          : `Layout ${role} is available for comparison. Layout ${priority.reviewRole} is ${campaignStatus === 'ACTIVE' ? 'live in your store' : 'the layout sent for review'}.`}</p>}
        {historicBaseline && <div className="f07-readonly"><LockKeyhole size={15} />Read only · ranked by purchases</div>}
        {!historicBaseline && !canEdit && campaignStatus !== 'DRAFT' && <div className="f07-readonly">{campaignStatus === 'ACTIVE' ? 'These products are showing in your store.' : campaignStatus === 'PUBLISHED' ? 'Review these products before they go live.' : 'This layout is no longer active.'}</div>}
        {priority && campaignStatus === 'DRAFT' && placements.length === 0 && <div className="f07-readonly" role="status">{canEdit
          ? 'Choose a product source and add your first product.'
          : 'No products have been added yet.'}</div>}
        {role === 'B' && canEdit && !placements.length && recommendations.length > 0 && <div className="f07-readonly"><Sparkles size={15} /><span>Start with your approved recommendations.</span><button className="f07-button" disabled={busy} onClick={onAutoFill}>Fill Layout B</button></div>}
        {feedback && !feedbackZone && <p role="alert" className="f07-warning">{feedback}</p>}
        {edit && placements.length > 1 && <p className="f07-board-help">Drag a product row to reorder it, or choose a position from its ⋯ menu.</p>}
        <div className="f07-canvas">
          {(historicBaseline ? policy.zones.filter(zone => zone.zone === 'BASELINE') : priority && !editableLayout
            ? editableZones.filter(zone => current.placements.some(row => row.zone === zone.zone)) : editableZones).map(zone => {
            const groups = canvasBlocks(current, placements, zone.zone, dirty);
            const zoneKey = sectionKey(zone.zone);
            const zoneLabel = ZONE_LABELS[zone.zone] ?? zone.zone;
            const groupBrowser = groupBrowsers[zoneKey] ?? initialGroupBrowser;
            const zoneOpen = expanded[zoneKey] ?? true;
            const zoneBodyId = `f07-section-${current.layoutId}-${zone.zone}`;
            const bundleZone = zone.zone === 'BUNDLE';
            const count = historicBaseline ? baselineProducts.length : groups.reduce((sum, group) => sum + group.products.length, 0);
            const hasGroupIssue = (group: typeof groups[number]) => (bundleZone && group.products.length < 2)
              || group.products.some(row => !row.valid) || duplicates.some(item => item.zone === zone.zone
                && (item.blockNo === group.blockNo || item.firstBlockNo === group.blockNo));
            const issueCount = groups.filter(hasGroupIssue).length;
            const paged = !historicBaseline && groups.length > groupsPerPage;
            const query = groupBrowser.query.trim().toLocaleLowerCase();
            const matchingGroups = paged ? groups.filter(group =>
              (!groupBrowser.issuesOnly || hasGroupIssue(group))
              && (!query || group.products.some(row => [details.names[row.productId] ?? row.productName, row.sku]
                .some(value => value?.toLocaleLowerCase().includes(query))))) : groups;
            const pageCount = Math.ceil(matchingGroups.length / groupsPerPage);
            const page = Math.min(groupBrowser.page, Math.max(0, pageCount - 1));
            const first = page * groupsPerPage;
            const shownGroups = paged ? matchingGroups.slice(first, first + groupsPerPage) : groups;
            return <section key={zone.zone} id={zone.zone === 'PROMOTION' ? 'f07-promotion-section' : undefined}
              className={`f07-zone ${bundleZone ? 'f07-bundle-zone ' : ''}f07-tone-${ZONE_COLORS[zone.zone] || 'slate'} ${dropTarget === zone.zone ? 'is-drop-target' : ''} ${!zoneOpen && issueCount > 0 ? 'has-hidden-issues' : ''}`} aria-label={`${zone.zone} zone`}
              onDragOver={event => {
                if (!edit || !dragged) return;
                if (!zoneOpen || !canDrop(zone.zone)) { setDropTarget(null); return; }
                event.preventDefault();
                event.dataTransfer.dropEffect = draggedPlacement ? 'move' : 'copy';
                setDropTarget(zone.zone);
              }} onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDropTarget(null); }} onDrop={event => { event.preventDefault(); if (zoneOpen) drop(zone.zone); }}>
              <div className="f07-zone-heading">
                <h3><button type="button" className="f07-collapse-toggle"
                  aria-expanded={zoneOpen} aria-controls={zoneBodyId}
                  onClick={() => setSectionOpen(zoneKey, !zoneOpen)}>
                  <ChevronDown size={16} aria-hidden="true" />{zoneLabel}
                </button></h3>
                {historicBaseline ? <span>{count} products</span> : <div className="f07-zone-counts">
                  <span>{count}{zone.maxProducts === null ? '' : ` of ${zone.maxProducts}`} product slots used</span>
                  <span>{groups.length}{zone.maxBlocks === null ? '' : ` of ${zone.maxBlocks}`} {bundleZone ? 'bundles' : 'groups'}</span>
                  {issueCount > 0 && <span className="f07-block-warning">{issueCount} {issueCount === 1 ? 'group needs' : 'groups need'} review</span>}
                </div>}
              </div>

              {feedback && feedbackZone === zone.zone && <p role="alert" className="f07-warning f07-zone-feedback">{feedback}</p>}
              <div id={zoneBodyId} className="f07-collapse-body" hidden={!zoneOpen}>
              {historicBaseline ? <div className="f07-baseline-products">{baselineProducts.map(row => <div key={row.productId}><ProductTile id={row.productId} name={row.productName} sku={row.sku} imageUrl={rankDetails[row.productId]?.imageUrl ?? promotionProducts.find(product => product.id === row.productId)?.imageUrl ?? details.images[row.productId]} /><small>#{row.position} · {formatUtility(row.snapshotWeightedUtility)}</small></div>)}</div>
                : <div className="f07-zone-blocks">{paged && <div className="f07-group-browser">
                  <label className="f07-search">
                    <Search size={16} aria-hidden="true" />
                    <input type="search" aria-label={`Search groups in ${zoneLabel}`} placeholder="Product name or SKU"
                      value={groupBrowser.query}
                      onChange={event => updateGroupBrowser(zoneKey, { query: event.target.value, page: 0, openBlock: null })} />
                  </label>
                  {(issueCount > 0 || groupBrowser.issuesOnly) && <button type="button" className="f07-button"
                    aria-label={`Needs review in ${zoneLabel} (${issueCount})`} aria-pressed={groupBrowser.issuesOnly}
                    onClick={() => updateGroupBrowser(zoneKey, { issuesOnly: !groupBrowser.issuesOnly, page: 0, openBlock: null })}>Needs review ({issueCount})</button>}
                </div>}
                {shownGroups.map((group, index) => {
                  const conflict = duplicates.find(item => item.zone === zone.zone
                    && (item.blockNo === group.blockNo || item.firstBlockNo === group.blockNo));
                  const anchor = zone.zone === 'CROSS_SELL' ? effectiveCrossSellAnchor(group.products) : null;
                  const reorderable = group.products.filter(row => row.productId !== anchor);
                  const incompleteBundle = bundleZone && group.products.length < 2;
                  const groupIssue = hasGroupIssue(group);
                  const groupKey = sectionKey(zone.zone, group.blockNo);
                  const groupOpen = paged ? groupBrowser.openBlock === group.blockNo
                    : expanded[groupKey] ?? (groups.length < 4 || index === 0 || groupIssue);
                  const toggleGroup = (open: boolean) => {
                    if (paged) updateGroupBrowser(zoneKey, { openBlock: open ? group.blockNo : null });
                    else setSectionOpen(groupKey, open);
                  };
                  const groupBodyId = `${zoneBodyId}-${group.blockNo}`;
                  const groupLabel = `${bundleZone ? 'Bundle' : 'Group'} ${group.blockNo}`;
                  return <article key={group.blockNo} id={blockId(zone.zone, group.blockNo)} tabIndex={-1} className={`f07-canvas-block ${groupIssue ? 'is-invalid' : ''} ${dropTarget === `${zone.zone}:${group.blockNo}` ? 'is-drop-target' : ''}`}
                  onDragOver={event => {
                    if (!edit || !dragged) return;
                    event.stopPropagation();
                    if (!canDrop(zone.zone, group.blockNo)) {
                      event.dataTransfer.dropEffect = 'none';
                      setDropTarget(null);
                      return;
                    }
                    event.preventDefault();
                    event.dataTransfer.dropEffect = draggedPlacement ? 'move' : 'copy';
                    const insertion = !groupOpen || draggedId === null ? undefined : placementInsertion(event.currentTarget, draggedId, event.clientY);
                    setDropTarget(insertion ? `placement:${insertion.id}:${insertion.side}` : `${zone.zone}:${group.blockNo}`);
                  }}
                  onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDropTarget(null); }}
                  onDrop={event => {
                    if (!edit || !dragged) return;
                    event.preventDefault();
                    event.stopPropagation();
                    if (!canDrop(zone.zone, group.blockNo)) return;
                    const lastRow = reorderable.at(-1);
                    const insertion = draggedId === null ? undefined : groupOpen
                      ? placementInsertion(event.currentTarget, draggedId, event.clientY)
                      : lastRow ? { id: placementIdentity(lastRow), side: 'after' as const } : undefined;
                    drop(zone.zone, group.blockNo, insertion);
                    if (!groupOpen) toggleGroup(true);
                  }}>
                  <div className="f07-block-heading f07-offer-block-heading">
                    <div className="f07-block-title">
                      <strong><button type="button" className="f07-collapse-toggle"
                        aria-expanded={groupOpen} aria-controls={groupBodyId}
                        onClick={() => toggleGroup(!groupOpen)}>
                        <ChevronDown size={16} aria-hidden="true" />{groupLabel}
                      </button></strong>
                      <div className="f07-block-meta">
                        <span>{group.products.length} {group.products.length === 1 ? 'product' : 'products'}</span>
                        {incompleteBundle && <span className="f07-block-warning">Add at least one more product</span>}
                        {groupIssue && !incompleteBundle && !conflict && <span className="f07-block-warning">Needs review</span>}
                        {group.products.every(row => row.sourceRecommendationId !== null && row.sourceRecommendationId === group.products[0]?.sourceRecommendationId) &&
                          <span className="f07-block-recommended">Recommended</span>}
                        {conflict && <a className="f07-duplicate-tag" href={`#${blockId(conflict.zone, conflict.blockNo)}-issue`}>Duplicate</a>}
                      </div>
                    </div>
                    {bundleZone && offerControls(`bundle:${group.blockNo}`, `Bundle Block ${group.blockNo}`)}
                  </div>
                  <div id={groupBodyId} className="f07-collapse-body" hidden={!groupOpen}>
                  {zone.zone === 'CROSS_SELL' && <CrossSellAnchor anchor={anchor}
                    name={anchor == null ? undefined : details.names[anchor] ?? group.products.find(row => row.productId === anchor)?.productName} />}
                  <div className="f07-block-products">{(!paged || groupOpen) && [...group.products]
                    .sort((a, b) => Number(b.productId === anchor) - Number(a.productId === anchor))
                    .map((row, displayIndex) => {
                    const id = placementIdentity(row);
                    const rowDropId = `placement:${id}`;
                    const canDrag = edit && row.productId !== anchor;
                    const positionInGroup = reorderable.indexOf(row);
                    const dropSide = dropTarget === `${rowDropId}:before` ? 'before' : dropTarget === `${rowDropId}:after` ? 'after' : undefined;
                    return <Fragment key={id}>
                    {zone.zone === 'CROSS_SELL' && displayIndex === (group.products.some(item => item.productId === anchor) ? 1 : 0)
                      && <p className="f07-cross-sell-targets">{anchor === null ? 'Products' : 'Recommended Products'}</p>}
                    <div className={`f07-placement${row.productId === anchor ? ' f07-anchor-placement' : ''}`}
                      data-placement-id={id} data-drop-side={dropSide} data-dragging={draggedId === id || undefined} draggable={canDrag}
                      tabIndex={canDrag ? 0 : undefined} role={canDrag ? 'group' : undefined}
                      aria-label={canDrag ? `Reorder ${row.productName}` : undefined}
                      aria-keyshortcuts={canDrag ? 'ArrowUp ArrowDown' : undefined}
                      onKeyDown={event => {
                        if (!canDrag || event.target !== event.currentTarget || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
                        event.preventDefault();
                        const up = event.key === 'ArrowUp';
                        const neighbor = reorderable[reorderable.indexOf(row) + (up ? -1 : 1)];
                        if (neighbor) reorder(id, placementIdentity(neighbor), up ? 'before' : 'after');
                      }}
                      onPointerDown={event => {
                        placementDragBlocked.current = Boolean((event.target as Element).closest('button, select, summary, a, input'));
                      }}
                      onDragStart={event => {
                        event.stopPropagation();
                        if (!canDrag || placementDragBlocked.current) { event.preventDefault(); return; }
                        event.dataTransfer.effectAllowed = 'move';
                        event.dataTransfer.setData('text/plain', String(id));
                        setDragged({ kind: 'placed', placementId: id });
                      }}
                      onDragEnd={() => { setDragged(null); setDropTarget(null); }}>
                    <div className="f07-placement-details">
                      {row.productId === anchor && <small className="f07-anchor-row-label">Anchor placement</small>}
                      <ProductTile id={row.productId} name={details.names[row.productId] ?? row.productName} sku={row.sku} imageUrl={rankDetails[row.productId]?.imageUrl ?? promotionProducts.find(product => product.id === row.productId)?.imageUrl ?? details.images[row.productId]} />
                      {row.priorityEvidence ? <small>Original rank #{row.priorityEvidence.rankingPosition} · {row.priorityEvidence.referenceDate}</small>
                        : row.sourceRecommendationId === null && <small>Added individually</small>}
                      {!row.valid && <p className="f07-error-text">{row.validationErrors.join(' ')}</p>}
                      {row.zone === 'PROMOTION' && offerControls(`product:${row.productId}:${row.blockNo}`, row.productName)}
                    </div>
                    {edit && <details className="f07-placement-controls" name="placement-actions">
                      <summary className="f07-icon-button" aria-label={`Actions for product ${row.productId}`}>
                        <MoreHorizontal size={18} aria-hidden="true" />
                      </summary>
                      <div className="f07-placement-action-panel">
                        <div className="f07-placement-destination">
                          {canDrag && reorderable.length > 1 && <label>Position in group
                            <select aria-label={`Position for product ${row.productId}`} value={positionInGroup} onChange={event => {
                              const position = Number(event.target.value);
                              const target = reorderable[position];
                              if (!target || position === positionInGroup) return;
                              const panel = event.currentTarget.closest('details');
                              if (panel) panel.open = false;
                              reorder(id, placementIdentity(target), position < positionInGroup ? 'before' : 'after');
                              panel?.querySelector('summary')?.focus();
                            }}>
                              {reorderable.map((item, position) => <option key={placementIdentity(item)} value={position}>{position + 1} of {reorderable.length}</option>)}
                            </select>
                          </label>}
                          {(editableZone(row.zone) || row.zone === 'PROMOTION') && <>
                          {editableZone(row.zone) && (!priority || row.sourceRecommendationId === null) &&
                            <label>Section<select aria-label={`Zone for product ${row.productId}`} value={row.zone} onChange={event => {
                              if (!editableZone(event.target.value)) return;
                              const panel = event.currentTarget.closest('details');
                              if (panel) panel.open = false;
                              apply(movePlacement(placements, id, event.target.value));
                            }}>
                              {editableZones.filter(item => editableZone(item.zone)).map(item => <option key={item.zone} value={item.zone}>{ZONE_LABELS[item.zone]}</option>)}
                            </select></label>}
                          <label>Move to group<select aria-label={`Block for product ${row.productId}`} value={row.blockNo} onChange={event => {
                            if (!editableZone(row.zone) && row.zone !== 'PROMOTION') return;
                            const panel = event.currentTarget.closest('details');
                            if (panel) panel.open = false;
                            apply(movePlacement(placements, id, row.zone, Number(event.target.value)));
                          }}>
                            {groups.map(item => <option key={item.blockNo} disabled={item.blockNo !== row.blockNo && item.products.some(product => product.productId === row.productId)} value={item.blockNo}>{bundleZone ? 'Bundle' : 'Group'} {item.blockNo}</option>)}
                            <option value={groups.at(-1)!.blockNo + 1}>{bundleZone ? 'New bundle' : 'New group'}</option>
                          </select></label>
                          </>}
                        </div>
                        <button type="button" className="f07-icon-button f07-placement-remove" aria-label={`Remove product ${row.productId}`}
                          onClick={() => { setFeedback(''); onChange(placements.filter(item => placementIdentity(item) !== id)); }}>
                          <Trash2 size={14} aria-hidden="true" />Remove
                        </button>
                      </div>
                    </details>}
                  </div></Fragment>; })}</div>
                  </div>
                </article>; })}
                {paged && !matchingGroups.length && <p className="f07-zone-placeholder">No groups match your filters.</p>}
                {paged && matchingGroups.length > 0 && <div className="f07-group-pagination">
                  <span role="status">Groups {first + 1}–{first + shownGroups.length} of {matchingGroups.length}</span>
                  {pageCount > 1 && <div className="f07-actions">
                    <button type="button" className="f07-button" aria-label={`Previous groups in ${zoneLabel}`} disabled={page === 0}
                      onClick={() => updateGroupBrowser(zoneKey, { page: page - 1, openBlock: null })}>Previous groups</button>
                    <button type="button" className="f07-button" aria-label={`Next groups in ${zoneLabel}`} disabled={page === pageCount - 1}
                      onClick={() => updateGroupBrowser(zoneKey, { page: page + 1, openBlock: null })}>Next groups</button>
                  </div>}
                </div>}
                {!groups.length && <div className="f07-zone-placeholder">
                  {edit ? <button type="button" className="f07-button" aria-label={`Choose products for ${ZONE_LABELS[zone.zone] ?? zone.zone}`}
                    onClick={() => chooseProductsFor(zone.zone)}><Plus size={16} />Choose products</button> : <span>No products in this section</span>}
                </div>}</div>}
              </div>
            </section>;
          })}
        </div>
      </div>
    </div>
  </section>;
}
