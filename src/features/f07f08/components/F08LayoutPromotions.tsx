import { useEffect, useId, useRef, useState } from 'react';
import { ArrowRight, BadgePercent, ChevronDown, Plus, X } from 'lucide-react';
import { formatDateTime } from '../../../utils/dateTime';
import { formatWholeVnd } from '../../../utils/money';
import { F06ProductImage } from '../../f06/components/F06ProductImage';
import { storeApi, type F02Product } from '../../store/store.api';
import type { LayoutView } from '../f07f08.api';
import { namePromotions, previewPromotionPrice, promotionApi, promotionDiscountLabel, promotionLabel, promotionPayload, promotionTargetKey, promotionTargets, promotionTimeInput, type PromotionDraft, type PromotionRecord } from '../f08.promotions';

interface Props {
  campaignId: number; layouts: LayoutView[]; selectedLayoutId: number | null;
  editable: boolean; disabled: boolean; canFindProduct: (role: 'A' | 'B') => boolean; onFindProduct: (role: 'A' | 'B') => void;
  records: readonly PromotionRecord[]; listing: boolean; listError: string; onReload: () => void;
  onOfferChange: (record: PromotionRecord | number) => void;
  quickOffer?: { targetKey: string; promotionId?: number; onClose: () => void };
}

const empty: PromotionDraft = {
  discountType: 'PERCENT', discountValue: '', startsAt: '', endsAt: '', allowBelowCost: false, belowCostReason: '',
};
const message = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);
const money = (value: number | null) => value === null ? '—' : formatWholeVnd(value);
const timeLabel = (instant: string) => formatDateTime(instant, 'Asia/Ho_Chi_Minh');

function savedDraft(record: PromotionRecord): PromotionDraft {
  return {
    discountType: record.discountType, discountValue: String(record.discountValue),
    startsAt: promotionTimeInput(record.startsAt), endsAt: promotionTimeInput(record.endsAt),
    allowBelowCost: record.allowBelowCost, belowCostReason: record.belowCostReason ?? '',
  };
}

export function F08LayoutPromotions({ campaignId, layouts, selectedLayoutId, editable, disabled, canFindProduct, onFindProduct,
  records, listing, listError, onReload, onOfferChange, quickOffer }: Props) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [layoutId, setLayoutId] = useState(selectedLayoutId ?? layouts[0]?.layoutId);
  const [editing, setEditing] = useState<PromotionRecord>();
  const [draft, setDraft] = useState(empty);
  const [offerType, setOfferType] = useState<PromotionRecord['type']>('PRODUCT');
  const [targetKey, setTargetKey] = useState(quickOffer?.targetKey ?? '');
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [status, setStatus] = useState('');
  const [validation, setValidation] = useState<{ valid: boolean; errors: string[] }>();
  const [pending, setPending] = useState(false);
  const [priceData, setPriceData] = useState<{ key: string; products: F02Product[]; error?: string }>();
  const layout = layouts.find(candidate => candidate.layoutId === layoutId);
  const targets = layout ? promotionTargets(layout) : [];
  const availableTargets = targets.filter(item => item.type === offerType);
  const canAddProduct = layout && canFindProduct(layout.role);
  const quickPromotionId = quickOffer?.promotionId;
  const loadingEdit = quickPromotionId !== undefined && !editing;
  const target = loadingEdit ? undefined : targets.find(item => item.key === targetKey);
  const componentKey = target?.componentIds.join(',') ?? '';
  const visible = records.filter(record => record.layoutId === layoutId);

  const isQuickOffer = Boolean(quickOffer);
  useEffect(() => {
    const element = dialog.current;
    if (isQuickOffer && element && !element.open) element.showModal();
  }, [isQuickOffer]);

  const quickTargetKey = quickOffer?.targetKey;
  useEffect(() => {
    if (quickPromotionId === undefined) return;
    const controller = new AbortController();
    void promotionApi.detail(campaignId, quickPromotionId, controller.signal).then(record => {
      if (controller.signal.aborted) return;
      if (record.layoutId !== selectedLayoutId || promotionTargetKey(record) !== quickTargetKey || record.activatedAt) {
        throw new Error('This offer has changed. Reopen it from the Offers tab.');
      }
      setDraft(savedDraft(record));
      setEditing(record);
    }).catch(cause => {
      if (!controller.signal.aborted) setFormError(message(cause));
    });
    return () => controller.abort();
  }, [campaignId, quickPromotionId, quickTargetKey, selectedLayoutId]);

  useEffect(() => {
    if (selectedLayoutId !== null) setLayoutId(selectedLayoutId);
  }, [selectedLayoutId]);

  useEffect(() => {
    if (!componentKey) return;
    let mounted = true;
    const ids = componentKey.split(',').map(Number);
    void Promise.all(ids.map(id => storeApi.getProduct(id)))
      .then(products => { if (mounted) setPriceData({ key: componentKey, products }); })
      .catch(() => { if (mounted) setPriceData({ key: componentKey, products: [], error: 'Current catalogue prices could not be loaded.' }); });
    return () => { mounted = false; };
  }, [componentKey]);

  const currentPrices = priceData?.key === componentKey ? priceData : undefined;
  const targetProducts = target?.componentIds.map(id => {
    const product = currentPrices?.products.find(item => item.id === id);
    const placement = layout?.placements.find(row => row.productId === id);
    return { id, product, name: product?.name ?? placement?.productName ?? `Product #${id}` };
  });
  let preview: ReturnType<typeof previewPromotionPrice> = null;
  let previewError = '';
  if (target && currentPrices) {
    try { preview = previewPromotionPrice(target, currentPrices.products, draft); }
    catch (cause) { previewError = message(cause); }
  }
  let payload: ReturnType<typeof promotionPayload> | undefined;
  let inputError = '';
  if (layoutId && target && !previewError && draft.discountValue.trim() && draft.startsAt && draft.endsAt
    && (!draft.allowBelowCost || draft.belowCostReason.trim())) {
    try { payload = promotionPayload(layoutId, target, draft, editing); }
    catch (cause) { inputError = message(cause); }
  }

  function change<K extends keyof PromotionDraft>(key: K, value: PromotionDraft[K]) {
    setDraft(previous => ({ ...previous, [key]: value }));
    setFormError('');
  }

  function openOffer(record?: PromotionRecord) {
    setEditing(record);
    setOfferType(record?.type ?? (targets.some(item => item.type === 'PRODUCT') ? 'PRODUCT' : 'BUNDLE'));
    setFormError('');
    setTargetKey(record ? promotionTargetKey(record) : '');
    setDraft(record ? savedDraft(record) : empty);
    dialog.current?.showModal();
  }

  function closeOffer() {
    dialog.current?.close();
    quickOffer?.onClose();
  }

  async function editOffer(record: PromotionRecord) {
    setError('');
    setPending(true);
    try {
      const latest = await promotionApi.detail(campaignId, record.promotionId);
      openOffer(latest);
    } catch (cause) { setError(message(cause)); }
    finally { setPending(false); }
  }

  async function check() {
    if (!layoutId || pending || disabled) return;
    setError(''); setStatus(''); setValidation(undefined); setPending(true);
    try { setValidation(await promotionApi.validate(campaignId, layoutId)); }
    catch (cause) { setError(message(cause)); }
    finally { setPending(false); }
  }

  async function save() {
    if (!payload || !editable || pending || disabled) return;
    setError(''); setStatus(''); setFormError(''); setValidation(undefined); setPending(true);
    try {
      const saved = await promotionApi.save(campaignId, payload, editing);
      onOfferChange(saved);
      setStatus('Offer saved.');
      closeOffer();
    } catch (cause) {
      // A quick offer has no list on screen; read the offers so that the message can name them.
      const known = quickOffer ? await promotionApi.list(campaignId).catch(() => records) : records;
      setFormError(namePromotions(message(cause), known, layouts));
    }
    finally { setPending(false); }
  }

  async function remove(record: PromotionRecord) {
    if (!editable || pending || disabled || !window.confirm('Remove this saved offer?')) return;
    setError(''); setStatus(''); setValidation(undefined); setPending(true);
    try {
      await promotionApi.remove(campaignId, record.promotionId);
      onOfferChange(record.promotionId);
      setStatus('Offer removed.');
    } catch (cause) { setError(message(cause)); }
    finally { setPending(false); }
  }

  const list = <>
    <div className="f07-panel-heading"><div><h2>Layout Promotions</h2>
      <p className="f07-muted">{editable ? 'Create offers for products and bundles saved on this layout.' : 'Offers apply when this layout is live and the offer is in effect.'}</p></div>
      {editable && <div className="f07-actions">
        {layout && canAddProduct && <button type="button" className={`f07-button${targets.length ? '' : ' f07-primary'}`}
          disabled={listing || pending || disabled} onClick={() => onFindProduct(layout.role)}><Plus size={16} />Add promotion product</button>}
        {targets.length > 0 && <button type="button" className="f07-button f07-primary" aria-label="Add offer to current layout" disabled={listing || Boolean(listError) || pending || disabled}
          onClick={() => openOffer()}><Plus size={16} />Add offer</button>}
      </div>}
    </div>
    {layouts.length > 1 && <label className="f07-field">Promotion layout<select value={layoutId} disabled={pending || disabled}
      onChange={event => { setError(''); setStatus(''); setValidation(undefined); setLayoutId(Number(event.target.value)); }}>
      {layouts.map(choice => <option key={choice.layoutId} value={choice.layoutId}>Layout {choice.role}</option>)}
    </select></label>}
    {editable && !listing && layout && !targets.length && <p className="f07-muted">
      {canAddProduct ? `Save a promotion product on Layout ${layout.role} to create its offer.` : `Layout ${layout.role} has no eligible targets. Choose Layout B to prepare an offer.`}
    </p>}
    {(listError || error) && <div role="alert" className="f07-warning">{listError || error} <button type="button" className="f07-button" disabled={listing || pending || disabled} onClick={() => { setError(''); onReload(); }}>Reload offers</button></div>}
    {status && <p role="status" className="f07-check-status is-valid">{status}</p>}
    <div className="f07-library-list">{visible.map(record => {
      return <article key={record.promotionId} className="f07-library-card">
        <div className="f07-card-heading"><strong>{promotionLabel(record, layouts)}</strong>
          <span className="f07-type f07-tone-amber">{promotionDiscountLabel(record)}</span></div>
        <p className="f07-muted">{timeLabel(record.startsAt)} to {timeLabel(record.endsAt)} (Vietnam time)</p>
        {record.referencePrice !== null && <p className="f07-muted">Standard {money(record.referencePrice)} · Offer {money(record.finalPrice)}</p>}
        {record.allowBelowCost && <p className="f07-muted">{record.approvedBy != null ? 'Below-cost offer approved.' : 'Store Admin approval required for below-cost pricing.'} {record.belowCostReason}</p>}
        {editable && !record.activatedAt && <div className="f07-actions">
          <button type="button" className="f07-icon-button" disabled={pending || disabled} onClick={() => void editOffer(record)}>Edit offer</button>
          <button type="button" className="f07-icon-button" disabled={pending || disabled} onClick={() => void remove(record)}>Remove offer</button>
        </div>}
      </article>;
    })}</div>
    {listing && <p role="status">Loading offers…</p>}
    {!listing && !listError && visible.length === 0 && <p className="f07-muted">No offers configured for this layout.</p>}
    {visible.length > 0 && <div className="f07-actions"><button className="f07-button" type="button"
      onClick={() => void check()} disabled={pending || disabled}>Check saved offers</button>
      {validation?.valid && <span role="status" className="f07-check-status is-valid">Saved offers passed validation.</span>}
    </div>}
    {validation && !validation.valid && <ul role="alert" className="f07-validation">{validation.errors.map(error => <li key={error}>{namePromotions(error, records, layouts)}</li>)}</ul>}
  </>;

  const offerDialog = <dialog ref={dialog} className="f07-modal f07-panel f07-offer-dialog" data-target={Boolean(target)} aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); if (!pending) closeOffer(); }}>
    <form onSubmit={event => { event.preventDefault(); void save(); }}>
      <header className="f07-offer-header">
        <span className="f07-offer-icon"><BadgePercent size={22} aria-hidden="true" /></span>
        <div>
          <h2 id={titleId}>{editing || quickPromotionId !== undefined ? 'Edit promotion offer' : 'Add promotion offer'}</h2>
          {layout && <p>Layout {layout.role}</p>}
        </div>
        <button type="button" className="f07-icon-button" aria-label="Close promotion offer" disabled={pending} onClick={closeOffer}>
          <X size={18} aria-hidden="true" />
        </button>
      </header>

      <div className="f07-offer-fields">
        {loadingEdit && (formError ? <p className="f07-warning" role="alert">{formError}</p> : <p role="status">Loading offer…</p>)}
        {!quickOffer && <div className="f07-offer-select-target">
          <div className="f07-segment f07-offer-type" role="group" aria-label="Offer type">
            {(['PRODUCT', 'BUNDLE'] as const).map(type => <button key={type} type="button"
              aria-pressed={offerType === type} disabled={pending || disabled} onClick={() => {
                if (type === offerType) return;
                setOfferType(type);
                setTargetKey('');
                change('discountType', 'PERCENT');
              }}>{type === 'PRODUCT' ? 'Product' : 'Bundle'}</button>)}
          </div>
          {availableTargets.length > 0 ? <label className="f07-field">
            {offerType === 'PRODUCT' ? 'Product' : 'Bundle block'}
            <select required name="offerTarget" value={targetKey} disabled={pending || disabled} onChange={event => {
              setTargetKey(event.target.value); change('discountType', 'PERCENT');
            }}>
              <option value="">{offerType === 'PRODUCT' ? 'Choose a saved product' : 'Choose a saved bundle block'}</option>
              {availableTargets.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}
            </select>
          </label> : <div className="f07-offer-no-target">
            <strong>{offerType === 'PRODUCT' ? 'No products in Product Promotions' : 'No eligible bundle blocks'}</strong>
            {offerType === 'PRODUCT' && <p className="f07-muted">Add a product to Product Promotions and save the layout before creating its offer.</p>}
            {offerType === 'BUNDLE' && <p className="f07-muted">{layout?.role === 'A' ? 'Bundle offers are available on Layout B.' : 'Save a bundle with two to four eligible products on Layout B first.'}</p>}
            {offerType === 'PRODUCT' && layout && canFindProduct(layout.role) &&
              <button type="button" className="f07-source-link" disabled={pending || disabled}
                onClick={() => { closeOffer(); onFindProduct(layout.role); }}>Add promotion product <ArrowRight size={14} aria-hidden="true" /></button>}
          </div>}
        </div>}

        {target && <div className="f07-offer-body">
          <section className="f07-offer-target" aria-label="Offer products">
            <div className="f07-offer-target-heading">
              <h3>{target.type === 'BUNDLE' ? `Bundle Block ${target.blockNo}` : 'Promotion product'}</h3>
              {target.type === 'BUNDLE' && <span>{target.componentIds.length} products</span>}
            </div>
            <ul>{targetProducts?.map(({ id, name, product }) => <li key={id}>
              <div className="f07-offer-product-image" aria-hidden="true">
                <F06ProductImage id={id} name={name} imageUrl={product?.imageUrl ?? undefined} compactFallback />
              </div>
              <div><strong>{name}</strong>{product && <small>{money(product.sellingPrice)}</small>}</div>
            </li>)}</ul>
          </section>

          <div className="f07-offer-form-sections">
          <fieldset className="f07-offer-section">
            <legend>Discount</legend>
            <div className="f07-offer-field-grid">
              <label className="f07-field">Discount type
                <select value={draft.discountType} disabled={pending || disabled}
                  onChange={event => change('discountType', event.target.value as PromotionDraft['discountType'])}>
                  <option value="PERCENT">Percent</option>
                  {target?.type === 'PRODUCT' && <option value="FIXED_AMOUNT">Fixed amount</option>}
                  {target?.type === 'BUNDLE' && <option value="FIXED_PRICE">Fixed price</option>}
                </select>
              </label>
              <label className="f07-field">
                {draft.discountType === 'PERCENT' ? 'Discount (%)' : draft.discountType === 'FIXED_PRICE' ? 'Bundle price (₫)' : 'Discount (₫)'}
                <input name="discountValue" required min="0" max={draft.discountType === 'PERCENT' ? 100 : undefined}
                  step="0.01" type="number" inputMode="decimal" placeholder="0" disabled={pending || disabled}
                  value={draft.discountValue} onChange={event => change('discountValue', event.target.value)} />
              </label>
            </div>
            {target && !currentPrices && <p role="status" className="f07-muted">Loading catalogue prices…</p>}
            {currentPrices?.error && <p className="f07-muted">{currentPrices.error} The server will validate saved pricing.</p>}
            {preview && <div className="f07-offer-preview" aria-label="Price preview" aria-live="polite">
              <div><span>Current price</span><strong>{money(preview.standardPrice)}</strong></div>
              <ArrowRight size={16} aria-hidden="true" />
              <div><span>Estimated offer price</span>
                {preview.estimatedPrice === null ? <small>Enter a discount</small> : <strong>{money(preview.estimatedPrice)}</strong>}
              </div>
            </div>}
            {previewError && <p className="f07-warning" role="alert">{previewError}</p>}
          </fieldset>

          <fieldset className="f07-offer-section">
            <legend>Schedule <span>Vietnam time</span></legend>
            <div className="f07-offer-field-grid">
              <label className="f07-field">Starts at
                <input name="startsAt" required type="datetime-local" step="1" disabled={pending || disabled}
                  value={draft.startsAt} onChange={event => change('startsAt', event.target.value)} />
              </label>
              <label className="f07-field">Ends at
                <input name="endsAt" required type="datetime-local" step="1" disabled={pending || disabled}
                  value={draft.endsAt} onChange={event => change('endsAt', event.target.value)} />
              </label>
            </div>
          </fieldset>

          {preview?.belowCost && <p className="f07-warning" role="status">Estimated price is below cost. A reason and Store Admin approval at activation are required.</p>}
          <details className="f07-offer-approval" open={draft.allowBelowCost || preview?.belowCost || undefined}>
            <summary>Below-cost approval <ChevronDown size={16} aria-hidden="true" /></summary>
            <label><input type="checkbox" checked={draft.allowBelowCost} disabled={pending || disabled}
              onChange={event => change('allowBelowCost', event.target.checked)} /> Request below-cost approval</label>
            {draft.allowBelowCost && <label className="f07-field">Reason
              <input required maxLength={1000} disabled={pending || disabled}
                value={draft.belowCostReason} onChange={event => change('belowCostReason', event.target.value)} />
            </label>}
          </details>
          {(inputError || formError) && <p className="f07-warning" role="alert">{inputError || formError}</p>}
          </div>
        </div>}
      </div>

      <footer className="f07-actions f07-offer-footer">
        <button type="button" className="f07-button" disabled={pending} onClick={closeOffer}>Cancel</button>
        {!loadingEdit && <button type="submit" className="f07-button f07-primary" disabled={!payload || pending || disabled}>
          {pending ? 'Saving…' : editing ? 'Update offer' : 'Create offer'}
        </button>}
      </footer>
    </form>
  </dialog>;

  if (quickOffer) return offerDialog;
  return <section className="f07-panel f07-campaign-card" aria-label="Layout Promotions">
    {list}
    {offerDialog}
  </section>;
}
