import { AppTimePicker } from '../../../components/common/AppTimePicker';
import { AppDatePicker } from '../../../components/common/AppDatePicker';
import { formatDate } from '../../../utils/dateTime';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Calendar, CalendarClock, Info, ListFilter, X, PackageSearch, RefreshCw } from 'lucide-react';
import type { ActiveNavScreen } from '../../../types/mining';
import { canManageCatalog, f02ErrorMessage, storeApi, type F02Batch, type F02InventorySummary, type F02Product } from '../store.api';
import { batchCreateRequest, batchPatchRequest, emptyBatchForm, localDateTime, receivedDateTime, validatePushDay } from '../f02.forms';
import { F02Dialog } from './F02Dialog';
import { GeneratedCodeField } from './GeneratedCodeField';
import { F02Toast, type F02Notice } from './F02Toast';
import './BatchDialog.css';
import { ProductSelector } from './ProductSelector';
import { batchQuickFilterRows, batchQuickFilterLabels, type BatchQuickFilter, batchExpiryLabel, batchTableRows, emptyBatchFilters, hasColumnFilter, nextTableSort, tablePage, type BatchSortKey, type ColumnFilterValue, type TableSort } from '../f02.tables';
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
  const changeProduct = (next:F02Product|null) => {
    if (busy || open || pending.current || next?.id === productId) return;
    ++loadVersion.current; setBatches([]); setSummary(null); setError(''); setNotice(null);
    setQuickFilter('all');setFilters(emptyBatchFilters()); setSort(null); setPage(0); setEditing(null); setFormError('');
    setLoading(Boolean(next)); setSelectedProduct(next);
  };
  const [filters, setFilters] = useState(emptyBatchFilters), [sort, setSort] = useState<TableSort<BatchSortKey> | null>(null), [page, setPage] = useState(0);
  const [quickFilter,setQuickFilter] = useState<BatchQuickFilter>('all');
  const selectQuickFilter=(next:BatchQuickFilter)=>{const chosen=next===quickFilter?'all':next;setQuickFilter(chosen);setFilters(current=>({...current,status:{choice:chosen==='expired'?'EXPIRED':chosen==='blocked'?'BLOCKED':chosen==='sellable'||chosen==='expiring'?'ACTIVE':''}}));if(chosen==='expiring')setSort(null);setPage(0);};
  const matching = useMemo(() => batchTableRows(batchQuickFilterRows(batches.filter(batch => batch.productId === productId),quickFilter), { ...emptyBatchFilters(), batchCode: filters.batchCode, status: filters.status }, sort), [batches, productId, filters, sort, quickFilter]);
  const totalPages = Math.max(Math.ceil(matching.length / 10), 1), visibleBatches = tablePage(matching, page);
  const filter = (column: 'batchCode' | 'status', value: ColumnFilterValue) => { if(column==='status')setQuickFilter('all');setFilters(current => ({ ...current, [column]: value })); setPage(0); };
  const sortColumn = (by: string) => { setSort(current => nextTableSort(current, by as BatchSortKey)); setPage(0); };
  const clearFilters = () => { setQuickFilter('all');setFilters(emptyBatchFilters()); setPage(0); };
  useEffect(() => {setPage(0);setQuickFilter('all');}, [productId]);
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

  return <div className={"f02-wide-table-view mx-auto max-w-[1680px] space-y-4 text-[#191c1b]"+(embedded?" f02-batches-embedded":"")}>
    <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
      <div><h1 className="text-3xl font-semibold">Inventory Batches</h1><p className="mt-1 text-[#6d7974]">Manage received stock, expiry dates, and Push Days.</p></div>
      <div className="flex min-w-0 flex-1 flex-col items-end gap-2 sm:min-w-80">
        <div data-batch-actions className="flex gap-2"><button aria-label="Refresh batches" disabled={busy || loading || !productId} onClick={() => void load()} className={buttonClass}><RefreshCw className="h-4 w-4" /></button><button disabled={!selectedProduct || busy || loading} onClick={() => { if (!selectedProduct || busy || loading || pending.current) return; setEditing(null); setForm(emptyBatchForm()); setFormError(''); setNotice(null); setOpen(true); }} className="f02-add-button">Add batch</button></div>
        {!open && notice && <div data-batch-toast-slot className="relative h-14 w-full max-w-md"><F02Toast notice={notice} onClose={() => setNotice(null)} /></div>}
      </div>
    </header>
    {!product && <section aria-label="Select inventory product" className="rounded-xl border border-[#e7e2d8] bg-white p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center"><div className="min-w-0 flex-1"><ProductSelector inventoryContext value={selectedProduct} onClear={()=>changeProduct(null)} disabled={busy||open} onSelect={changeProduct}/></div>
      {selectedProduct && <div className="flex shrink-0 flex-col items-start gap-2 sm:pt-6"><span className={'batch-expiry-badge '+(selectedProduct.requiresExpiry?'is-required':'')}>{selectedProduct.requiresExpiry?<CalendarClock size={16}/>:<Calendar size={16}/>}Expiry date {selectedProduct.requiresExpiry?'required':'optional'}</span>{selectedProduct.status==='INACTIVE'&&<span className="text-xs text-[#6d7974]">Inactive product</span>}</div>}</div>
      {!selectedProduct && <p className="mt-2 text-xs text-[#6d7974]">Select a product to view its inventory and add new batches.</p>}
    </section>}
    {!selectedProduct && <section role="status" className="flex flex-col items-center rounded-xl border border-[#E7E2D8] bg-white px-5 py-9 text-center"><span className="flex h-[60px] w-[60px] items-center justify-center rounded-full bg-[#EAF1EA] text-[#648374]"><PackageSearch aria-hidden="true" size={28}/></span><h2 className="mt-3 text-lg font-semibold text-[#1E3A2F]">No product selected</h2><p className="mt-1.5 text-sm text-[#6D7974]">Choose a product above to manage its inventory batches.</p></section>}
    {selectedProduct && <>
    {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-red-700">{error} <button disabled={busy || loading} onClick={() => void load()} className={buttonClass}>Retry batches</button></div>}
    {summary && summary.productId === productId && <section aria-label="Inventory summary" className="space-y-2"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-semibold text-[#1E3A2F]">Inventory overview</h2><p className="flex items-center gap-1.5 text-xs text-[#6D7974]"><ListFilter aria-hidden="true" size={14}/>Select a card to filter batches</p></div><dl className={embedded?"grid auto-rows-fr grid-cols-2 gap-3 md:grid-cols-5":"grid auto-rows-fr grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5"}>{[
      { key: 'all' as BatchQuickFilter, label: 'Total stock', value: summary.totalQuantity, color: 'text-[#191c1b]', help: 'All remaining units, including expired and blocked stock.' },
      { key: 'sellable' as BatchQuickFilter, label: 'Sellable', value: summary.sellableQuantity, color: 'text-[#315445]', help: 'Active stock that has not expired, including batches expiring today.' },
      { key: 'expired' as BatchQuickFilter, label: 'Expired', value: summary.expiredQuantity, color: 'text-[#a44d4d]', help: 'Remaining units in batches past their expiry date.' },
      { key: 'blocked' as BatchQuickFilter, label: 'Blocked', value: summary.blockedQuantity, color: 'text-[#8b6547]', help: 'Remaining units in blocked batches that have not expired.' },
      { key: 'expiring' as BatchQuickFilter, label: 'Expiring in 7 days', value: summary.expiringSoonQuantity, color: 'text-[#8b713a]', help: 'Sellable stock expiring in the next 7 days. Already included in Sellable.' },
    ].map(({ key, label, value, color, help }) => <div key={label} data-active={quickFilter===key} data-expiring={key==='expiring'} className={`f02-inventory-filter-card relative flex min-w-0 flex-col justify-between rounded-xl border px-4 py-3 shadow-sm ${label === 'Expiring in 7 days' && value > 0 ? 'border-amber-200 bg-amber-50/50' : 'border-[#e7e2d8] bg-white'}`}><button type="button" className="f02-inventory-filter-trigger" aria-label={'Filter batches: '+label} aria-pressed={quickFilter===key} disabled={busy||loading||open} onClick={()=>selectQuickFilter(key)}/><dt className="flex min-h-8 items-start gap-1.5 text-xs font-medium text-[#6d7974]"><span>{label}</span><span className="group z-10 inline-flex shrink-0"><button type="button" aria-label={label+': '+help} onClick={event=>event.stopPropagation()} className="cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-[#356B54]"><Info aria-hidden="true" size={14}/></button><span role="tooltip" className="pointer-events-none absolute inset-x-0 top-full z-30 mt-2 hidden rounded-lg border border-[#E7E2D8] bg-white p-2 text-left text-xs font-normal leading-5 text-[#53665B] shadow-md group-hover:block group-focus-within:block">{help}</span></span></dt><dd className={`mt-1 text-2xl font-semibold tabular-nums ${color}`}>{value.toLocaleString('en-GB')}</dd></div>)}</dl></section>}
    {summary && summary.productId === productId && summary.expiringSoonQuantity > 0 && <aside aria-label="Expiring stock" className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/50 px-4 py-3 text-sm text-[#805f25]"><AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" /><div><p className="font-medium">{summary.expiringSoonQuantity.toLocaleString('en-GB')} units expiring within 7 days</p><p className="mt-0.5 text-xs">Review the batches below to prioritize stock before expiry.</p></div></aside>}
    {summary && summary.productId === productId && summary.batchesMissingPushDay > 0 && <aside className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
      <AlertTriangle aria-hidden="true" className="h-4 w-4 shrink-0" />
      Push Day not set: {summary.batchesMissingPushDay.toLocaleString('en-GB')} {summary.batchesMissingPushDay === 1 ? 'batch' : 'batches'}
    </aside>}
    <div className="f02-batch-responsive space-y-2">
    <div className="f02-toolbar" role="search" aria-label="Batch filters">
      <label className="f02-toolbar-search">Search<input aria-label="Search batch code" placeholder="Search batch code" disabled={busy || !productId} value={filters.batchCode.text || ''} onChange={e => filter('batchCode', { text: e.target.value })} /></label>
      <label>Status<select aria-label="Filter batch status" disabled={busy || !productId} value={filters.status.choice || ''} onChange={e => filter('status', { choice: e.target.value })}><option value="">All statuses</option><option value="ACTIVE">Active</option><option value="BLOCKED">Blocked</option><option value="EXPIRED">Expired</option></select></label>
      <F02FilterSummary active={quickFilter!=='all'||[filters.batchCode, filters.status].some(hasColumnFilter)} onClearAll={clearFilters} />
    </div>
    {quickFilter!=='all'&&<div role="status" className="flex items-center gap-2 py-1 text-xs text-[#315445]"><span>Showing: {batchQuickFilterLabels[quickFilter]}</span><button type="button" aria-label="Remove quick filter" disabled={busy||loading} onClick={()=>selectQuickFilter('all')} className="rounded p-1 hover:bg-[#EDF5F0] focus-visible:outline-2 focus-visible:outline-[#356B54]"><X aria-hidden="true" size={14}/></button></div>}
    <F02TableFrame label="Batches" loading={loading} hasData={batches.some(batch => batch.productId === productId)}>
      <table className="f02-data-table f02-batch-table" style={{ '--f02-row-height': '64px' } as React.CSSProperties}>
        <colgroup>{[19,14,12,12,14,10,19].map((width, index) => <col key={index} style={{ width: width + '%' }} />)}</colgroup>
        <thead><tr>
          <F02TableHeader label="Batch code" column="batchCode" sort={sort} onSort={sortColumn} disabled={busy} />
          <F02TableHeader label="Received" column="receivedAt" sort={sort} onSort={sortColumn} disabled={busy} />
          <F02TableHeader label="Expiry date" column="expiryDate" sort={sort} onSort={sortColumn} disabled={busy} />
          <F02TableHeader label="Push Day" column="pushDay" sort={sort} onSort={sortColumn} disabled={busy} />
          <F02TableHeader label="Quantity" column="remainingQuantity" sort={sort} onSort={sortColumn} numeric disabled={busy} />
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
            <td data-label="Quantity" className="f02-numeric"><div className="tabular-nums"><strong className="block font-semibold text-[#191C1B]">{batch.remainingQuantity.toLocaleString('en-GB')} remaining</strong><span className="mt-1 block text-xs text-[#6D7974]">Initial: {batch.initialQuantity.toLocaleString('en-GB')}</span></div></td>
            <td data-label="Status"><span className={'inline-flex whitespace-nowrap rounded-full px-2 py-1 text-xs font-semibold ' + (batch.effectiveStatus === 'ACTIVE' ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700')}>{{ ACTIVE: 'Active', BLOCKED: 'Blocked', EXPIRED: 'Expired' }[batch.effectiveStatus]}</span></td>
            <td data-label="Actions"><div className="f02-cell-actions"><button disabled={busy || loading} onClick={() => editBatch(batch)} className="f02-product-manage">Edit</button><button disabled={busy || loading} onClick={() => updateStatus(batch)} className="f02-product-manage">{batch.status === 'BLOCKED' ? 'Unblock' : 'Block'}</button></div></td>
          </tr>;
        })}<F02TableEmpty columns={7} message={!visibleBatches.length ? loading ? 'Loading batches...' : !productId ? 'Choose a product to view its batches.' : error && !batches.length ? 'Batch data is unavailable. Please retry.' : batches.length ? 'No matching batches.' : 'No batches found.' : undefined} /></tbody>
      </table>
    </F02TableFrame>
    </div>
    <F02TablePagination label="Batches" page={page} totalPages={totalPages} total={matching.length} count={visibleBatches.length} disabled={busy || loading} onPage={setPage} />
    </>}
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
            <label>Received time *<AppTimePicker aria-label="Received time" required value={form.receivedAt.split('T')[1]||''} onChange={value=>{setFormError('');setForm({...form,receivedAt:form.receivedAt.split('T')[0]+'T'+value});}} className={inputClass}/></label>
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
