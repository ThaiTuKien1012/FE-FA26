import { useState } from 'react';
import { f03Api, F03ApiError, type F03Scores } from '../f03.api';
import { utilityNumber } from '../f03.presentation';
import { Button, errorMessage, field, Notice, primary } from './F03Shared';

export function parsePriority(raw: string): number | null {
  const text = raw.trim();
  if (!text) return 0;
  return /^(?:0(?:\.\d{1,6})?|1(?:\.0{1,6})?|\.\d{1,6})$/.test(text) ? Number(text) : null;
}

export function StockPriorityEditor({ scores, onSaved }: { scores: F03Scores; onSaved?: (value: F03Scores) => void }) {
  const [draft, setDraft] = useState(String(scores.stockPriority ?? 0));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [stale, setStale] = useState(false);
  const evidence = scores.expiryEvidence;
  const inactive = scores.productStatus === 'INACTIVE';
  async function save() {
    if (!onSaved || saving || stale || scores.stockPriorityVersion === undefined) return;
    const value = parsePriority(draft);
    setNotice('');
    if (value === null) { setError('Enter a number from 0 to 1 with up to six decimal places.'); return; }
    setSaving(true);
    setError('');
    try {
      const updated = await f03Api.saveStockPriority(scores.productId, value, scores.stockPriorityVersion);
      onSaved(updated);
      setDraft(String(updated.stockPriority));
      setNotice('Stock priority saved.');
    } catch (e) {
      if (e instanceof F03ApiError && e.status === 409) {
        setStale(true);
        setError('Another user changed this priority. Refresh Weights to review their change before saving.');
      } else setError(errorMessage(e, 'Unable to save stock priority.'));
    } finally { setSaving(false); }
  }
  return <section className="mt-4 rounded-xl border border-[#dce5dc] bg-[#f4f7f2] p-4 text-sm">
    <h3 className="font-semibold text-[#254f3a]">Stock priority</h3>
    <dl className="my-3 grid gap-3 sm:grid-cols-3">
      {[
        inactive ? ['Units on hand (not for sale)', scores.stockOnHand] : ['Sellable units on hand', scores.sellableStock],
        ['Units per day (' + evidence.salesWindowDays + ' days)', utilityNumber(evidence.dailySalesRate)],
        ['Estimated days to sell out', scores.estimatedDaysToSellOut == null ? 'N/A' : utilityNumber(scores.estimatedDaysToSellOut)],
      ].map(([label, value]) => <div key={label}><dt className="text-xs text-[#52685a]">{label}</dt><dd className="mt-1 text-lg font-semibold">{value}</dd></div>)}
    </dl>
    {evidence.unitsSold === 0 && <p>No sales in the last {evidence.salesWindowDays} days</p>}
    {inactive ? <p className="font-medium text-amber-900">Product is inactive: priority is not applied</p>
      : scores.sellableStock === 0 && <p className="font-medium text-amber-900">Out of stock: priority is not applied</p>}
    {onSaved ? <form className="mt-3 space-y-2" onSubmit={event => { event.preventDefault(); void save(); }}>
      <div className="flex flex-wrap items-end gap-3">
        <label className="block font-medium">Saved priority (0–1)
          <input className={field + ' block mt-1'} inputMode="decimal" value={draft} disabled={saving || stale}
            onChange={event => { setDraft(event.target.value); setNotice(''); setError(''); }} />
        </label>
        <Button type="submit" className={primary} disabled={saving || stale}>{saving ? 'Saving…' : 'Save priority'}</Button>
      </div>
      <p className="text-xs">Clear the field to save 0. Sales estimates never fill this field.</p>
      {Number(scores.lambda) === 0 && <p className="text-amber-900">λ is 0, so priorities do not change W now. You can still save this value.</p>}
      <Notice error={error} notice={notice} />
    </form> : <p>Saved priority {utilityNumber(scores.stockPriority ?? 0)}</p>}
  </section>;
}
