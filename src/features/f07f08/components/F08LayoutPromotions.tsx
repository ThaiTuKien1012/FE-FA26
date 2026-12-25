import { useEffect, useId, useRef, useState } from 'react';
import { BadgePercent, Plus } from 'lucide-react';
import { formatDateTime } from '../../../utils/dateTime';
import { formatWholeVnd } from '../../../utils/money';
import { storeApi, type F02Product } from '../../store/store.api';
import type { LayoutView } from '../f07f08.api';
import { namePromotions, previewPromotionPrice, promotionApi, promotionLabel, promotionPayload, promotionTargets, promotionTimeInput, type PromotionDraft, type PromotionRecord } from '../f08.promotions';

interface Props {
  campaignId: number; layouts: LayoutView[]; selectedLayoutId: number | null;
  editable: boolean; disabled: boolean; canFindProduct: (role: 'A' | 'B') => boolean; onFindProduct: (role: 'A' | 'B') => void;
  quickOffer?: { targetKey: string; onClose: () => void; onSaved: () => void };
}

const empty: PromotionDraft = {
  discountType: 'PERCENT', discountValue: '', startsAt: '', endsAt: '', allowBelowCost: false, belowCostReason: '',
};
const message = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);
const money = (value: number | null) => value === null ? '—' : formatWholeVnd(value);
const offerLabel = (record: PromotionRecord) => record.discountType === 'PERCENT' ? `${record.discountValue}% off`
  : record.discountType === 'FIXED_AMOUNT' ? `${formatWholeVnd(record.discountValue)} off` : `Fixed price ${formatWholeVnd(record.discountValue)}`;
const timeLabel = (instant: string) => formatDateTime(instant, 'Asia/Ho_Chi_Minh');

export function F08LayoutPromotions({ campaignId, layouts, selectedLayoutId, editable, disabled, canFindProduct, onFindProduct, quickOffer }: Props) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [layoutId, setLayoutId] = useState(selectedLayoutId ?? layouts[0]?.layoutId);
  const [records, setRecords] = useState<PromotionRecord[]>([]);
  const [listing, setListing] = useState(true);
  const [listRevision, setListRevision] = useState(0);
  const [editing, setEditing] = useState<PromotionRecord>();
  const [draft, setDraft] = useState(empty);
  const [targetKey, setTargetKey] = useState(quickOffer?.targetKey ?? '');
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [status, setStatus] = useState('');
  const [validation, setValidation] = useState<{ valid: boolean; errors: string[] }>();
  const [pending, setPending] = useState(false);
  const [priceData, setPriceData] = useState<{ key: string; products: F02Product[]; error?: string }>();
  const layout = layouts.find(candidate => candidate.layoutId === layoutId);
  const targets = layout ? promotionTargets(layout) : [];
  const target = targets.find(item => item.key === targetKey);
  const componentKey = target?.componentIds.join(',') ?? '';
  const visible = records.filter(record => record.layoutId === layoutId);

  useEffect(() => {
    if (quickOffer) return;
    let mounted = true;
    setListing(true);
    setError('');
    void promotionApi.list(campaignId).then(value => { if (mounted) setRecords(value); })
      .catch(cause => { if (mounted) setError(message(cause)); })
      .finally(() => { if (mounted) setListing(false); });
    return () => { mounted = false; };
  }, [campaignId, listRevision, quickOffer]);

  const isQuickOffer = Boolean(quickOffer);
  useEffect(() => {
    const element = dialog.current;
    if (isQuickOffer && element && !element.open) element.showModal();
  }, [isQuickOffer]);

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
  let preview: ReturnType<typeof previewPromotionPrice> = null;
  let previewError = '';
  if (target && currentPrices) {
    try { preview = previewPromotionPrice(target, currentPrices.products, draft); }
    catch (cause) { previewError = message(cause); }
  }

  function change<K extends keyof PromotionDraft>(key: K, value: PromotionDraft[K]) {
    setDraft(previous => ({ ...previous, [key]: value }));
    setFormError('');
  }

  function openOffer(record?: PromotionRecord) {
    setEditing(record);
    setFormError('');
    setTargetKey(record ? (record.productId ? `product:${record.productId}:${record.blockNo}` : `bundle:${record.blockNo}`) : '');
    setDraft(record ? { ...record, discountValue: String(record.discountValue), startsAt: promotionTimeInput(record.startsAt),
      endsAt: promotionTimeInput(record.endsAt), belowCostReason: record.belowCostReason ?? '' } : empty);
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
      setRecords(previous => previous.map(item => item.promotionId === latest.promotionId ? latest : item));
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
    if (!layoutId || !target || !editable || pending || disabled) return;
    setError(''); setStatus(''); setFormError(''); setValidation(undefined); setPending(true);
    try {
      const saved = await promotionApi.save(campaignId, promotionPayload(layoutId, target, draft, editing), editing);
      setRecords(previous => editing ? previous.map(record => record.promotionId === saved.promotionId ? saved : record) : [...previous, saved]);
      setStatus('Offer saved.');
      quickOffer?.onSaved();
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
      setRecords(previous => previous.filter(item => item.promotionId !== record.promotionId));
      setStatus('Offer removed.');
    } catch (cause) { setError(message(cause)); }
    finally { setPending(false); }
  }

  const list = <>
    <div className="f07-panel-heading"><div><h2>Layout Promotions</h2>
      <p className="f07-muted">Eligible offers apply on the selected active layout.</p></div>
      {editable && <div className="f07-actions">
        {layout && canFindProduct(layout.role) && <button type="button" className="f07-button" disabled={pending || disabled}
          onClick={() => onFindProduct(layout.role)}>Find product for offer</button>}
        <button type="button" className="f07-button f07-primary" disabled={!targets.length || listing || pending || disabled}
          onClick={() => openOffer()}><Plus size={16} />Add offer</button>
      </div>}
    </div>
    {layouts.length > 1 && <label className="f07-field">Promotion layout<select value={layoutId} disabled={pending || disabled}
      onChange={event => { setError(''); setStatus(''); setValidation(undefined); setLayoutId(Number(event.target.value)); }}>
      {layouts.map(choice => <option key={choice.layoutId} value={choice.layoutId}>Layout {choice.role}</option>)}
    </select></label>}
    {editable && layout && canFindProduct(layout.role) && !targets.some(item => item.type === 'PRODUCT') && <p className="f07-muted">
      To set a product discount, use Find product for offer and save its Product Promotion placement on this layout.
    </p>}
    {error && <div role="alert" className="f07-warning">{error} <button type="button" className="f07-button" disabled={listing || pending || disabled} onClick={() => setListRevision(value => value + 1)}>Reload offers</button></div>}
    {status && <p role="status" className="f07-check-status is-valid">{status}</p>}
    <div className="f07-library-list">{visible.map(record => {
      return <article key={record.promotionId} className="f07-library-card">
        <div className="f07-card-heading"><strong>{promotionLabel(record, layouts)}</strong>
          <span className="f07-type f07-tone-amber">{offerLabel(record)}</span></div>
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
    {!listing && !error && visible.length === 0 && <p className="f07-muted">No offers configured for this layout.</p>}
    {visible.length > 0 && <div className="f07-actions"><button className="f07-button" type="button"
      onClick={() => void check()} disabled={pending || disabled}>Check saved offers</button>
      {validation?.valid && <span role="status" className="f07-check-status is-valid">Saved offers passed validation.</span>}
    </div>}
    {validation && !validation.valid && <ul role="alert" className="f07-validation">{validation.errors.map(error => <li key={error}>{namePromotions(error, records, layouts)}</li>)}</ul>}
  </>;

  const offerDialog = <dialog ref={dialog} className="f07-modal f07-panel" aria-labelledby={titleId}
      onCancel={event => { event.preventDefault(); if (!pending) closeOffer(); }}>
      <form onSubmit={event => { event.preventDefault(); void save(); }}>
        <div className="f07-panel-heading"><h2 id={titleId}><BadgePercent size={18} /> {editing ? 'Edit offer' : 'Add promotion offer'}</h2></div>
        {quickOffer ? <p className="f07-offer-target">
          <span>Layout {layout?.role}</span><strong>{target?.label}</strong>
        </p> : <label className="f07-field">Offer target<select autoFocus required value={targetKey} disabled={pending || disabled} onChange={event => {
          setTargetKey(event.target.value); change('discountType', 'PERCENT');
        }}><option value="">Choose a saved Product or Bundle</option>
          {(['PRODUCT', 'BUNDLE'] as const).map(type => {
            const group = targets.filter(item => item.type === type);
            return group.length > 0 && <optgroup key={type} label={type === 'PRODUCT' ? 'Product promotions' : 'Bundle promotions'}>
              {group.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}
            </optgroup>;
          })}
        </select></label>}
        {!quickOffer && layout && canFindProduct(layout.role) && !targets.some(item => item.type === 'PRODUCT') && <button type="button" className="f07-button"
          disabled={pending || disabled} onClick={() => { dialog.current?.close(); onFindProduct(layout.role); }}>Find product for offer</button>}
        <div className="f07-form-grid">
          <label className="f07-field">Discount type<select value={draft.discountType} disabled={pending || disabled}
            onChange={event => change('discountType', event.target.value as PromotionDraft['discountType'])}>
            <option value="PERCENT">Percent</option>
            {target?.type === 'PRODUCT' && <option value="FIXED_AMOUNT">Fixed amount</option>}
            {target?.type === 'BUNDLE' && <option value="FIXED_PRICE">Fixed price</option>}
          </select></label>
          <label className="f07-field">Discount value<input autoFocus={isQuickOffer} required min="0" step="0.01" type="number" disabled={pending || disabled}
            value={draft.discountValue} onChange={event => change('discountValue', event.target.value)} /></label>
          <label className="f07-field">Starts at (Vietnam time)<input required type="datetime-local" step="1" disabled={pending || disabled}
            value={draft.startsAt} onChange={event => change('startsAt', event.target.value)} /></label>
          <label className="f07-field">Ends at (Vietnam time)<input required type="datetime-local" step="1" disabled={pending || disabled}
            value={draft.endsAt} onChange={event => change('endsAt', event.target.value)} /></label>
        </div>
        {target && !currentPrices && <p role="status" className="f07-muted">Loading catalogue prices…</p>}
        {currentPrices?.error && <p className="f07-muted">{currentPrices.error} The server will validate saved pricing.</p>}
        {preview && <p className="f07-readonly">Current price <strong>{money(preview.standardPrice)}</strong> → Estimated offer <strong>{money(preview.estimatedPrice)}</strong></p>}
        {preview?.belowCost && <p className="f07-warning" role="status">Estimated price is below cost. A reason and Store Admin approval at activation are required.</p>}
        {previewError && <p className="f07-warning" role="alert">{previewError}</p>}
        <label className="f07-muted"><input type="checkbox" checked={draft.allowBelowCost} disabled={pending || disabled}
          onChange={event => change('allowBelowCost', event.target.checked)} /> Request below-cost approval</label>
        {draft.allowBelowCost && <label className="f07-field">Reason<input required maxLength={1000} disabled={pending || disabled}
          value={draft.belowCostReason} onChange={event => change('belowCostReason', event.target.value)} /></label>}
        {formError && <p className="f07-warning" role="alert">{formError}</p>}
        <div className="f07-actions f08-reject-actions">
          <button type="button" className="f07-button" disabled={pending} onClick={closeOffer}>Cancel</button>
          <button type="submit" className="f07-button f07-primary" disabled={!target || Boolean(previewError) || pending || disabled}>
            {pending ? 'Saving…' : editing ? 'Update offer' : 'Create offer'}
          </button>
        </div>
      </form>
    </dialog>;

  if (quickOffer) return offerDialog;
  return <section className="f07-panel f07-campaign-card" aria-label="Layout Promotions">
    {list}
    {offerDialog}
  </section>;
}
