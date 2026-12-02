import { AppDatePicker } from '../../../components/common/AppDatePicker';
import { formatDate } from '../../../utils/dateTime';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Calendar, CalendarClock, Info, Package, Plus, RefreshCw } from 'lucide-react';
import type { ActiveNavScreen } from '../../../types/mining';
import { canManageCatalog, f02ErrorMessage, storeApi, type F02Batch, type F02InventorySummary, type F02Product } from '../store.api';
import { batchCreateRequest, batchPatchRequest, emptyBatchForm, localDateTime, receivedDateTime, storeTimeZone, validatePushDay } from '../f02.forms';
import { F02Dialog } from './F02Dialog';
import { GeneratedCodeField } from './GeneratedCodeField';
import { F02Toast, type F02Notice } from './F02Toast';
import './BatchDialog.css';
import { ProductSelector } from './ProductSelector';
import { batchExpiryLabel, batchTableRows, emptyBatchFilters, hasColumnFilter, nextTableSort, tablePage, type BatchFilters, type BatchSortKey, type ColumnFilterValue, type TableSort } from '../f02.tables';
import { F02FilterSummary, F02TableFrame, F02TableHeader, F02TablePagination, F02TableEmpty } from './F02Table';

const inputClass = 'mt-1 w-full rounded-lg border border-[#e7e2d8] bg-white p-2 outline-none focus:border-[#1e3a2f]';
const buttonClass = 'min-h-10 rounded-lg border border-[#e7e2d8] bg-white px-3 py-2 text-sm text-[#1e3a2f] transition-colors hover:bg-[#f2f6f1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315445] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40';

export const StoreBatchesView: React.FC<{ onNavigate?: (screen: ActiveNavScreen) => void; product?: F02Product; onInventoryChanged?: () => Promise<void>; embedded?:boolean }> = ({ product, onInventoryChanged, embedded=false }) => {
  const canManage = canManageCatalog();
  const [selectedProduct, setSelectedProduct] = useState<F02Product | null>(product || null);
  const [batches, setBatches] = useState<F02Batch[]>([]), [summary, setSummary] = useState<F02InventorySummary | null>(null);
  const [loading, setLoading] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState<F02Notice | null>(null);
  const [form, setForm] = useState(emptyBatchForm), [editing, setEditing] = useState<F02Batch | null>(null), [open, setOpen] = useState(false), [formError, setFormError] = useState('');
  const [clearExpiryOpen, setClearExpiryOpen] = useState(false);
  const [busy, setBusy] = useState(false), pending = useRef(false), loadVersion = useRef(0), noticeId = useRef(0);
  const productId = selectedProduct?.id;
  const [filters, setFilters] = useState(emptyBatchFilters), [sort, setSort] = useState<TableSort<BatchSortKey> | null>(null), [page, setPage] = useState(0);
  const matching = useMemo(() => batchTableRows(batches.filter(batch => batch.productId === productId), filters, sort), [batches, productId, filters, sort]);
  const totalPages = Math.max(Math.ceil(matching.length / 10), 1), visibleBatches = tablePage(matching, page);
  const filter = (column: keyof BatchFilters, value: ColumnFilterValue) => { setFilters(current => ({ ...current, [column]: value })); setPage(0); };
  const sortColumn = (by: string) => { setSort(current => nextTableSort(current, by as BatchSortKey)); setPage(0); };
  const clearFilters = () => { setFilters(emptyBatchFilters()); setPage(0); };
  useEffect(() => setPage(0), [productId]);
  useEffect(() => { if (page >= totalPages) setPage(totalPages - 1); }, [page, totalPages]);

  useEffect(() => {
    if (notice?.kind !== 'success') return;
    const timer = window.setTimeout(() => setNotice(current => current?.id === notice.id ? null : current), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const notify = (kind: F02Notice['kind'], text: string) => setNotice({ id: ++noticeId.current, kind, text });
  useEffect(() => { if (product) setSelectedProduct(product); }, [product]);

  const load = useCallback(async () => {
    const version = ++loadVersion.current;
    if (!productId || !canManage) { setBatches([]); setSummary(null); return false; }
    setLoading(true); setError('');
    try {
      const [rows, stats] = await Promise.all([storeApi.listBatches(productId), storeApi.getSummary(productId)]);
      if (version === loadVersion.current) { setBatches(rows); setSummary(stats); return true; }
      return false;
    } catch (e) { if (version === loadVersion.current) setError(f02ErrorMessage(e)); return false; }
    finally { if (version === loadVersion.current) setLoading(false); }
  }, [productId, canManage]);
  useEffect(() => { setBatches([]); setSummary(null); setNotice(null); void load(); return () => { ++loadVersion.current; }; }, [load,product?.requiresExpiry]);

  const runMutation = async (action: () => Promise<void>) => {
    if (pending.current || !canManage) return;
    pending.current = true; setBusy(true); setError(''); setFormError(''); setNotice(null);
    try { await action(); }
    catch (e) { if (open) setFormError(f02ErrorMessage(e)); else notify('error', f02ErrorMessage(e)); }
    finally { pending.current = false; setBusy(false); }
  };
  const refresh = async () => {
    if (!await load()) setError(current => `Batch saved, but inventory could not be refreshed. ${current}`);
    try { await onInventoryChanged?.(); } catch (e) { setError(`The batch was saved, but product stock could not be refreshed. ${f02ErrorMessage(e)}`); }
  };
  const applyBatch = (updated: F02Batch) => setBatches(current => current.some(batch => batch.id === updated.id) ? current.map(batch => batch.id === updated.id ? updated : batch) : [updated, ...current]);
  const updateStatus = (batch: F02Batch) => void runMutation(async () => {
    const status = batch.status === 'BLOCKED' ? 'ACTIVE' : 'BLOCKED';
    const updated = await storeApi.updateBatch(batch.id, { status });
    if (updated.id !== batch.id || updated.status !== status) throw new Error('The server did not confirm the status change. Refresh batches and try again.');
    applyBatch(updated); await refresh();
    notify('success', status === 'BLOCKED' ? 'Batch blocked successfully.' : 'Batch unblocked successfully.');
  });
  const save = (event: React.FormEvent) => {
    event.preventDefault();
    void runMutation(async () => {
      if (!selectedProduct) return;
      if (editing && !batchChanged) return;
      const updated = editing ? await storeApi.updateBatch(editing.id, batchPatchRequest(editing, form, selectedProduct.requiresExpiry)) : await storeApi.createBatch(selectedProduct.id, batchCreateRequest(form, selectedProduct.requiresExpiry));
      applyBatch(updated); setOpen(false);
      await refresh();
      notify('success', editing ? 'Batch updated successfully.' : 'Inventory batch added successfully. Batch code: ' + updated.batchCode);
    });
  };
  const editBatch = (batch: F02Batch) => void runMutation(async () => {
    const detail = await storeApi.getBatch(batch.id);
    setEditing(detail); setForm({ receivedAt: localDateTime(new Date(detail.receivedAt)), expiryDate: detail.expiryDate || '', initialQuantity: String(detail.initialQuantity), remainingQuantity: String(detail.remainingQuantity), pushDay: detail.pushDay || '' });
    setFormError(''); setOpen(true);
  });
  const clearPushDay = () => void runMutation(async () => {
    if (!editing?.pushDay) return;
    const updated = await storeApi.clearPushDay(editing.id);
    applyBatch(updated); setEditing(updated); setForm(current => ({ ...current, pushDay: '' }));
    await refresh(); notify('success', 'Push Day cleared successfully.');
  });
  const clearExpiryDate = () => void runMutation(async () => {
    if (!editing?.expiryDate || !selectedProduct || selectedProduct.requiresExpiry) return;
    const updated = await storeApi.clearExpiryDate(editing.id);
    applyBatch(updated); setEditing(updated); setForm(current => ({ ...current, expiryDate: updated.expiryDate || '', pushDay: updated.pushDay || '' }));
    setClearExpiryOpen(false); await refresh(); notify('success', 'Expiry date cleared successfully.');
  });
  const batchChanged = !editing || form.remainingQuantity !== String(editing.remainingQuantity) || form.expiryDate !== (editing.expiryDate || '') || form.pushDay !== (editing.pushDay || '');
  const pushError = validatePushDay(form.pushDay, form.expiryDate);
  const quantityError = /^(Quantity|Remaining quantity)/i.test(formError) ? formError : '';
  const receivedError = /valid received date/i.test(formError) ? formError : '';
  const expiryError = /enter an expiry date|expiry date is required/i.test(formError) ? formError : '';
  const pushSaveError = /Push Day|pushDay/i.test(formError) ? formError : '';
  const generalFormError = quantityError || receivedError || expiryError || pushSaveError ? '' : formError;
  const showMissingPushWarning = selectedProduct?.requiresExpiry && !form.pushDay && (
    !editing || form.expiryDate !== (editing.expiryDate ?? '') || editing.effectiveStatus !== 'EXPIRED'
  );
  if (!canManage) return <p role="alert" className="p-6 text-[#6d7974]">You do not have permission to manage inventory batches.</p>;

  return <div className={"f02-wide-table-view mx-auto max-w-[1680px] space-y-6 text-[#191c1b]"+(embedded?" f02-batches-embedded":"")}>
    <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
      <div><h1 className="text-3xl font-semibold">Inventory Batches</h1><p className="mt-1 text-[#6d7974]">Manage received stock, expiry dates, and Push Days.</p></div>
      <div className="flex min-w-0 flex-1 flex-col items-end gap-2 sm:min-w-80">
        <div data-batch-actions className="flex gap-2"><button aria-label="Refresh batches" disabled={busy || loading || !productId} onClick={() => void load()} className={buttonClass}><RefreshCw className="h-4 w-4" /></button><button disabled={!selectedProduct || busy || loading} onClick={() => { setEditing(null); setForm(emptyBatchForm()); setFormError(''); setNotice(null); setOpen(true); }} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#1e3a2f] px-4 py-2 font-semibold text-white disabled:opacity-40"><Plus className="h-4 w-4" /> Add batch</button></div>
        <div data-batch-toast-slot className="relative h-14 w-full max-w-md">{!open && <F02Toast notice={notice} onClose={() => setNotice(null)} />}</div>
      </div>
    </header>
    {!product && <ProductSelector value={selectedProduct} onClear={() => { ++loadVersion.current; setSelectedProduct(null); setOpen(false); setLoading(false); }} disabled={busy || open} onSelect={next => { if (next.id === productId) return; ++loadVersion.current; setLoading(true); setSelectedProduct(next); setOpen(false); }} />}
    {selectedProduct && !embedded && <section aria-label="Currently viewing" className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-xl border border-[#e7e2d8] bg-white px-4 py-3">
      <div className="flex min-w-0 items-start gap-3"><Package aria-hidden="true" className="mt-1 h-5 w-5 shrink-0 text-[#6d7974]" /><div className="min-w-0"><p className="text-xs text-[#6d7974]">Currently viewing</p><h2 className="mt-0.5 font-semibold text-[#191c1b] [overflow-wrap:anywhere]">{selectedProduct.name}</h2><p className="mt-0.5 text-xs text-[#6d7974] [overflow-wrap:anywhere]">SKU: {selectedProduct.sku}</p></div></div>
      <div className="flex flex-wrap items-center gap-2"><span className="rounded-md bg-[#f0f3ef] px-2 py-1 text-xs text-[#315445]">{selectedProduct.requiresExpiry ? 'Expiry date required' : 'Expiry date optional'}</span>{selectedProduct.status === 'INACTIVE' && <span className="text-xs text-[#6d7974]">Inactive product</span>}</div>
    </section>}
    {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-red-700">{error} <button disabled={busy || loading} onClick={() => void load()} className={buttonClass}>Retry batches</button></div>}
    {summary && summary.productId === productId && <section aria-label="Inventory summary" className="space-y-2"><dl className={embedded?"grid auto-rows-fr grid-cols-2 gap-3 md:grid-cols-5":"grid auto-rows-fr grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5"}>{[
      { label: 'Total stock', value: summary.totalQuantity, color: 'text-[#191c1b]', help: 'All remaining units, including expired and blocked stock.' },
      { label: 'Sellable', value: summary.sellableQuantity, color: 'text-[#315445]', help: 'Active stock that has not expired, including batches expiring today.' },
      { label: 'Expired', value: summary.expiredQuantity, color: 'text-[#a44d4d]', help: 'Remaining units in batches past their expiry date.' },
      { label: 'Blocked', value: summary.blockedQuantity, color: 'text-[#8b6547]', help: 'Remaining units in blocked batches that have not expired.' },
      { label: 'Expiring in 7 days', value: summary.expiringSoonQuantity, color: 'text-[#8b713a]', help: 'Sellable stock expiring in the next 7 days. Already included in Sellable.' },
    ].map(({ label, value, color, help }) => <div key={label} title={help} className={`flex min-w-0 flex-col justify-between rounded-xl border px-4 py-3 shadow-sm ${label === 'Expiring in 7 days' && value > 0 ? 'border-amber-200 bg-amber-50/50' : 'border-[#e7e2d8] bg-white'}`}><dt className="min-h-8 text-xs font-medium text-[#6d7974]">{label}</dt><dd className={`mt-1 text-2xl font-semibold tabular-nums ${color}`}>{value.toLocaleString('en-GB')}</dd></div>)}</dl><p className="text-xs text-[#6d7974]">Total includes expired and blocked stock. Expiring stock is already included in Sellable.</p></section>}
    {summary && summary.productId === productId && summary.expiringSoonQuantity > 0 && <aside aria-label="Expiring stock" className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/50 px-4 py-3 text-sm text-[#805f25]"><AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" /><div><p className="font-medium">{summary.expiringSoonQuantity.toLocaleString('en-GB')} units expiring within 7 days</p><p className="mt-0.5 text-xs">Review the batches below to prioritize stock before expiry.</p></div></aside>}
    {summary && summary.productId === productId && summary.batchesMissingPushDay > 0 && <aside className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
      <AlertTriangle aria-hidden="true" className="h-4 w-4 shrink-0" />
      Push Day not set: {summary.batchesMissingPushDay.toLocaleString('en-GB')} {summary.batchesMissingPushDay === 1 ? 'batch' : 'batches'}
    </aside>}
    <div className="f02-batch-responsive space-y-2"><p title={`Store time zone: ${storeTimeZone}. Batches remain valid on their expiry date.`} className="flex items-center gap-1.5 text-xs text-[#6d7974]"><Info aria-hidden="true" className="h-3.5 w-3.5" />Expiry status follows the store's local date.</p>
    <div className="f02-toolbar" role="search" aria-label="Batch filters">
      <label className="f02-toolbar-search">Search<input aria-label="Search batch code" placeholder="Search batch code" disabled={busy || !productId} value={filters.batchCode.text || ''} onChange={e => filter('batchCode', { text: e.target.value })} /></label>
      <label>Status<select aria-label="Filter batch status" disabled={busy || !productId} value={filters.status.choice || ''} onChange={e => filter('status', { choice: e.target.value })}><option value="">All statuses</option><option value="ACTIVE">Active</option><option value="BLOCKED">Blocked</option><option value="EXPIRED">Expired</option></select></label>
      <label>Expiry<select aria-label="Filter batch expiry" disabled={busy || !productId} value={filters.expiryDate.presence || ''} onChange={e => filter('expiryDate', { presence: e.target.value as ColumnFilterValue['presence'] })}><option value="">All expiry dates</option><option value="set">Date is set</option><option value="unset">Not set</option></select></label>
      <F02FilterSummary active={Object.values(filters).some(hasColumnFilter)} onClearAll={clearFilters} />
    </div>
    <F02TableFrame label="Batches" loading={loading} hasData={batches.some(batch => batch.productId === productId)}>
      <table className="f02-data-table f02-batch-table" style={{ '--f02-row-height': '64px' } as React.CSSProperties}>
        <colgroup>{[19,14,12,12,14,10,19].map((width, index) => <col key={index} style={{ width: width + '%' }} />)}</colgroup>
        <thead><tr>
          <F02TableHeader label="Batch code" column="batchCode" sort={sort} onSort={sortColumn} disabled={busy} />
          <F02TableHeader label="Received" column="receivedAt" sort={sort} onSort={sortColumn} disabled={busy} />
          <F02TableHeader label="Expiry date" column="expiryDate" sort={sort} onSort={sortColumn} disabled={busy} />
          <F02TableHeader label="Push Day" column="pushDay" sort={sort} onSort={sortColumn} disabled={busy} />
          <F02TableHeader label="Remaining / Initial" column="remainingQuantity" sort={sort} onSort={sortColumn} numeric disabled={busy} />
          <F02TableHeader label="Status" column="status" sort={sort} onSort={sortColumn} disabled={busy} />
          <th scope="col">Actions</th>
        </tr></thead>
        <tbody>{visibleBatches.map(batch => {
          const expiryLabel = batchExpiryLabel(batch);
          const [receivedDate, receivedTime] = receivedDateTime(batch.receivedAt).split(' ');
          return <tr key={batch.id}>
            <td data-label="Batch code" className="font-mono text-xs"><span className="f02-cell-text" title={batch.batchCode}>{batch.batchCode}</span></td>
            <td data-label="Received"><span className="f02-cell-text" title={receivedDateTime(batch.receivedAt)}>{receivedDate}<span className="f02-batch-received-time">{receivedTime}</span></span></td>
            <td data-label="Expiry date"><span className={!batch.expiryDate ? 'f02-batch-unset' : undefined}>{formatDate(batch.expiryDate, 'Not set')}</span>{expiryLabel && <span className={'mt-1 block text-xs font-medium ' + (batch.effectiveStatus === 'EXPIRED' ? 'text-red-700' : 'text-[#805f25]')}>{expiryLabel}</span>}</td>
            <td data-label="Push Day">
              <span className={!batch.pushDay ? 'f02-batch-unset' : undefined}>{formatDate(batch.pushDay, 'Not set')}</span>
              {batch.warnings.includes('MISSING_PUSH_DAY') && <div className="mt-1"><span className="inline-flex rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800">Push Day not set</span></div>}
            </td>
            <td data-label="Remaining / Initial" className="f02-numeric"><span className="f02-cell-amount" title={batch.remainingQuantity + ' / ' + batch.initialQuantity}><strong>{batch.remainingQuantity.toLocaleString('en-GB')}</strong><span className="text-[#89938f]"> / {batch.initialQuantity.toLocaleString('en-GB')}</span></span></td>
            <td data-label="Status"><span className={'inline-flex whitespace-nowrap rounded-full px-2 py-1 text-xs font-semibold ' + (batch.effectiveStatus === 'ACTIVE' ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700')}>{{ ACTIVE: 'Active', BLOCKED: 'Blocked', EXPIRED: 'Expired' }[batch.effectiveStatus]}</span></td>
            <td data-label="Actions"><div className="f02-cell-actions"><button disabled={busy || loading} onClick={() => editBatch(batch)} className="f02-product-manage">Edit</button><button disabled={busy || loading} onClick={() => updateStatus(batch)} className="f02-product-manage">{batch.status === 'BLOCKED' ? 'Unblock' : 'Block'}</button></div></td>
          </tr>;
        })}<F02TableEmpty columns={7} message={!visibleBatches.length ? loading ? 'Loading batches...' : !productId ? 'Choose a product to view its batches.' : error && !batches.length ? 'Batch data is unavailable. Please retry.' : batches.length ? 'No matching batches.' : 'No batches found.' : undefined} /></tbody>
      </table>
    </F02TableFrame>
    </div>
    <F02TablePagination label="Batches" page={page} totalPages={totalPages} total={matching.length} count={visibleBatches.length} disabled={busy || loading} onPage={setPage} />
    {open && <F02Dialog formLayout className="f02-batch-dialog" title={editing ? 'Edit inventory batch' : 'Add inventory batch'} busy={busy} onClose={() => setOpen(false)}>
      <form onSubmit={save} className="batch-form">
      <div className="batch-content">
      <fieldset disabled={busy || clearExpiryOpen} className="batch-body">
        <section className="batch-product" aria-label="Product overview">
          <div><h3>{selectedProduct?.name}</h3><p>SKU: {selectedProduct?.sku} · {selectedProduct?.unit}</p></div>
          <span className={'batch-expiry-badge '+(selectedProduct?.requiresExpiry?'is-required':'')}>{selectedProduct?.requiresExpiry?<CalendarClock size={16}/>:<Calendar size={16}/>}Expiry date {selectedProduct?.requiresExpiry?'required':'optional'}</span>
        </section>
        {editing && notice && <F02Toast notice={notice} onClose={() => setNotice(null)} />}
        {generalFormError && <p role="alert" className="batch-error">{generalFormError}</p>}
        {editing ? <section className="batch-section"><h3>Batch information</h3><dl className="batch-saved">
          <div><dt>Batch code</dt><dd>{editing.batchCode}</dd></div><div><dt>Status</dt><dd><span className={'batch-status '+editing.effectiveStatus.toLowerCase()}>{{ACTIVE:'Active',BLOCKED:'Blocked',EXPIRED:'Expired'}[editing.effectiveStatus]}</span></dd></div>
          <div><dt>Received at</dt><dd>{receivedDateTime(editing.receivedAt)}</dd></div><div><dt>Initial quantity</dt><dd>{editing.initialQuantity.toLocaleString('en-GB')} {selectedProduct?.unit}</dd></div>
        </dl></section> : <GeneratedCodeField label="Batch code" />}
        <section className="batch-section"><h3>{editing?'Stock adjustment':'Receiving information'}</h3>
          {!editing && <><div className="batch-columns">
            <label>Received date *<AppDatePicker aria-label="Received date" required value={form.receivedAt.split('T')[0]} onChange={value=>{setFormError('');setForm({...form,receivedAt:value+'T'+(form.receivedAt.split('T')[1]||'')});}} className={inputClass}/></label>
            <label>Received time *<input aria-label="Received time" required type="time" value={form.receivedAt.split('T')[1]||''} onChange={e=>{setFormError('');setForm({...form,receivedAt:form.receivedAt.split('T')[0]+'T'+e.target.value});}} className={inputClass}/></label>
          </div>{receivedError && <p id="f02-received-error" role="alert" className="batch-error">{receivedError}</p>}</>}
          <label>{editing?'Remaining quantity':'Initial quantity'} *<div className="batch-quantity"><input aria-label={editing?'Remaining quantity':'Initial quantity'} aria-invalid={Boolean(quantityError)} aria-describedby="f02-quantity-help" autoFocus={Boolean(editing)} required type="number" min={editing?0:1} max={editing?editing.initialQuantity:2147483647} step="1" value={editing?form.remainingQuantity:form.initialQuantity} onChange={e=>{setFormError('');setForm({...form,[editing?'remainingQuantity':'initialQuantity']:e.target.value});}} className={inputClass}/><span>{selectedProduct?.unit}</span></div></label>
          <p id="f02-quantity-help" className="batch-help">{editing?'Enter a quantity between 0 and '+editing.initialQuantity+'.':'Enter a positive whole number.'}</p>
          {quantityError && <p id="f02-quantity-error" role="alert" className="batch-error">{quantityError}</p>}
        </section>
        <section className="batch-section"><h3>Expiry &amp; Push Day</h3><div className="batch-columns">
          <div><label>Expiry date{selectedProduct?.requiresExpiry?' *':''}<AppDatePicker aria-label="Expiry date" aria-invalid={Boolean(expiryError)} required={selectedProduct?.requiresExpiry} value={form.expiryDate} onChange={value=>{setFormError('');setForm({...form,expiryDate:value});}} className={inputClass}/></label>
          {expiryError && <p id="f02-expiry-error" role="alert" className="batch-error">{expiryError}</p>}
          {editing?.expiryDate && !selectedProduct?.requiresExpiry && <button type="button" onClick={()=>setClearExpiryOpen(true)} className="batch-clear">Clear Expiry Date</button>}</div>
          <div><label>Push Day<AppDatePicker aria-label="Push Day" aria-invalid={Boolean(pushError||pushSaveError)} aria-describedby="f02-push-help" max={form.expiryDate||undefined} value={form.pushDay} onChange={value=>{setFormError('');setForm({...form,pushDay:value});}} className={inputClass}/></label>
          {(pushError||pushSaveError) && <p id="f02-push-error" role="alert" className="batch-error">{pushError||pushSaveError}</p>}
          {editing?.pushDay && <button type="button" onClick={clearPushDay} className="batch-clear">Clear Push Day</button>}</div>
        </div>
        {editing && (editing.pushDay || (editing.expiryDate&&!selectedProduct?.requiresExpiry)) && <p className="batch-help">Clear actions save immediately. Cancel will not undo a cleared date.</p>}
        <aside id="f02-push-help" className="batch-info"><Info size={16}/><div><strong>What is Push Day?</strong><p>Set a target date to prioritize selling this batch.</p></div></aside>
        {showMissingPushWarning && <p id="f02-push-warning" className="batch-warning">Push Day not set. You can still save. This batch will not be included in expiry risk calculations.{editing?.pushDay && ' Use Clear Push Day to remove the saved date before saving other changes.'}</p>}
        </section>
      </fieldset>
      </div>
      <footer className="batch-footer"><button type="button" disabled={busy||clearExpiryOpen} onClick={()=>setOpen(false)} className={buttonClass}>Cancel</button><button disabled={busy||clearExpiryOpen||Boolean(pushError)||(Boolean(editing)&&!batchChanged)} className="batch-primary">{busy?'Saving…':editing?'Save changes':'Add batch'}</button></footer>
      </form>
    </F02Dialog>}
    {clearExpiryOpen && <F02Dialog title="Clear expiry date" busy={busy} onClose={() => setClearExpiryOpen(false)}>
      <p>Clear the expiry date for batch {editing?.batchCode}? This product does not require expiry tracking. The batch will have no expiry date; its Push Day is kept.</p>
      {formError && <p role="alert" className="mt-3 text-sm text-red-700">{formError}</p>}
      <div className="mt-5 flex justify-end gap-2"><button type="button" disabled={busy} onClick={() => setClearExpiryOpen(false)} className={buttonClass}>Cancel</button><button type="button" disabled={busy || selectedProduct?.requiresExpiry} onClick={clearExpiryDate} className={buttonClass}>Confirm clear expiry date</button></div>
    </F02Dialog>}
  </div>;
};
