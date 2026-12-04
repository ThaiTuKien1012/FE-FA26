import { useEffect, useState } from 'react';
import type { LayoutView } from '../f07f08.api';
import { promotionApi, promotionPayload, promotionTargets, type PromotionDraft, type PromotionRecord } from '../f08.promotions';

interface Props {
  campaignId: number; layouts: LayoutView[]; selectedLayoutId: number | null;
  editable: boolean; disabled: boolean;
}

const empty: PromotionDraft = {
  discountType: 'PERCENT', discountValue: '', startsAt: '', endsAt: '', allowBelowCost: false, belowCostReason: '',
};

export function F08LayoutPromotions({ campaignId, layouts, selectedLayoutId, editable, disabled }: Props) {
  const [layoutId, setLayoutId] = useState(selectedLayoutId ?? layouts[0]?.layoutId);
  const [records, setRecords] = useState<PromotionRecord[]>([]);
  const [editing, setEditing] = useState<PromotionRecord>();
  const [draft, setDraft] = useState(empty);
  const [targetKey, setTargetKey] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const layout = layouts.find(candidate => candidate.layoutId === layoutId);
  const targets = layout ? promotionTargets(layout) : [];
  const target = targets.find(item => item.key === targetKey);
  const read = () => promotionApi.list(campaignId).then(setRecords);
  useEffect(() => {
    let mounted = true;
    void promotionApi.list(campaignId).then(value => { if (mounted) setRecords(value); })
      .catch(error => { if (mounted) setError(error.message); });
    return () => { mounted = false; };
  }, [campaignId]);
  function change<K extends keyof PromotionDraft>(key: K, value: PromotionDraft[K]) {
    setDraft(previous => ({ ...previous, [key]: value }));
  }
  function reset() { setEditing(undefined); setTargetKey(''); setDraft(empty); }
  async function action(work: () => Promise<unknown>) {
    if (pending || disabled) return;
    setPending(true); setError('');
    try { await work(); reset(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { await read().catch(cause => setError(current => current || cause.message)); setPending(false); }
  }
  return <section className="f07-panel f07-campaign-card">
    <h2>Layout Promotions</h2>
    <p className="f07-muted">Only eligible offers on the selected active layout can apply.</p>
    <label className="f07-field">Promotion layout<select value={layoutId} disabled={pending || disabled}
      onChange={event => { reset(); setLayoutId(Number(event.target.value)); }}>
      {layouts.map(choice => <option key={choice.layoutId} value={choice.layoutId}>Layout {choice.role}</option>)}
    </select></label>
    {error && <p role="alert" className="f07-alert">{error}</p>}
    <ul>{records.filter(record => record.layoutId === layoutId).map(record => <li key={record.promotionId}>
      <span>{record.type} {record.productId ? `#${record.productId}` : `Block ${record.blockNo}`} · {record.discountType} {record.discountValue}</span>
      {editable && !record.activatedAt && <div className="f07-actions">
        <button type="button" className="f07-button" disabled={pending || disabled} onClick={() => {
          setEditing(record); setTargetKey(record.productId ? `product:${record.productId}:${record.blockNo}` : `bundle:${record.blockNo}`);
          setDraft({ ...record, discountValue: String(record.discountValue), startsAt: record.startsAt.slice(0, 16),
            endsAt: record.endsAt.slice(0, 16), belowCostReason: record.belowCostReason ?? '' });
        }}>Edit offer</button>
        <button type="button" className="f07-button" disabled={pending || disabled}
          onClick={() => { if (window.confirm('Remove this saved offer?')) void action(() => promotionApi.remove(campaignId, record.promotionId)); }}>Remove offer</button>
      </div>}
    </li>)}</ul>
    {editable && <form onSubmit={event => {
      event.preventDefault();
      if (layoutId && target) void action(() => promotionApi.save(campaignId, promotionPayload(layoutId, target, draft), editing));
    }}>
      <label className="f07-field">Offer target<select value={targetKey} disabled={pending || disabled} onChange={e => {
        setTargetKey(e.target.value); change('discountType', 'PERCENT');
      }}><option value="">Choose a saved placement or bundle</option>{targets.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}</select></label>
      <label className="f07-field">Discount type<select value={draft.discountType} disabled={pending || disabled}
        onChange={e => change('discountType', e.target.value as PromotionDraft['discountType'])}>
        <option value="PERCENT">Percent</option>
        {target?.type === 'PRODUCT' && <option value="FIXED_AMOUNT">Fixed amount</option>}
        {target?.type === 'BUNDLE' && <option value="FIXED_PRICE">Fixed price</option>}
      </select></label>
      <label className="f07-field">Discount value<input required min="0" step="0.01" type="number" disabled={pending || disabled}
        value={draft.discountValue} onChange={e => change('discountValue', e.target.value)} /></label>
      <label className="f07-field">Starts at (UTC)<input required type="datetime-local" disabled={pending || disabled} value={draft.startsAt} onChange={e => change('startsAt', e.target.value)} /></label>
      <label className="f07-field">Ends at (UTC)<input required type="datetime-local" disabled={pending || disabled} value={draft.endsAt} onChange={e => change('endsAt', e.target.value)} /></label>
      <label><input type="checkbox" checked={draft.allowBelowCost} onChange={e => change('allowBelowCost', e.target.checked)} /> Request below-cost approval</label>
      {draft.allowBelowCost && <label className="f07-field">Reason<input required maxLength={1000}
        value={draft.belowCostReason} onChange={e => change('belowCostReason', e.target.value)} /></label>}
      <div className="f07-actions">
        <button type="submit" className="f07-button f07-primary" disabled={!target || pending || disabled}>{editing ? 'Update offer' : 'Create offer'}</button>
        {editing && <button type="button" className="f07-button" onClick={reset}>Cancel edit</button>}
      </div>
    </form>}
  </section>;
}
