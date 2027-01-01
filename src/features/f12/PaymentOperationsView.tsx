import { useCallback, useEffect, useRef, useState } from 'react';
import { formatDateTime } from '../../utils/dateTime';
import { formatWholeVnd } from '../../utils/money';
import { PaymentOperationError, paymentOperationMessage, paymentOperationsApi, type PaymentAccount, type ReconciliationDecision, type ReconciliationEvent } from './paymentOperations.api';

const panel = 'rounded-xl border border-[#e7e2d8] bg-white p-5 sm:p-6';
const field = 'mt-1 block min-h-11 w-full rounded-lg border border-[#d3d9d1] bg-white px-3 text-sm';
const button = 'min-h-11 rounded-lg border border-[#d3d9d1] bg-white px-4 text-sm font-medium text-[#1e3a2f] disabled:opacity-50';
const primary = 'min-h-11 rounded-lg bg-[#356b54] px-4 text-sm font-semibold text-white disabled:opacity-50';

function AccountSettings() {
  const [account, setAccount] = useState<PaymentAccount | null>(null);
  const [values, setValues] = useState({ bankCode: '', accountNumber: '', accountName: '' });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    void paymentOperationsApi.account().then(data => {
      if (!active) return;
      setAccount(data);
      setValues({ bankCode: data.bankCode ?? '', accountNumber: data.accountNumber ?? '', accountName: data.accountName ?? '' });
      setNotice('');
    }, error => { if (active) setNotice(paymentOperationMessage(error)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [revision]);
  async function save() {
    if (busy) return;
    setBusy(true);
    setNotice('');
    try {
      const data = await paymentOperationsApi.saveAccount({
        bankCode: values.bankCode.trim(), accountNumber: values.accountNumber.trim(), accountName: values.accountName.trim(),
      });
      setAccount(data);
      setValues({ bankCode: data.bankCode ?? '', accountNumber: data.accountNumber ?? '', accountName: data.accountName ?? '' });
      setNotice('Receiving account saved.');
    } catch (error) { setNotice(paymentOperationMessage(error)); }
    finally { setBusy(false); }
  }
  return <section className={`${panel} space-y-4`} aria-label="Receiving account">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-lg font-semibold">Receiving account</h2>
      <p className="text-sm text-[#57534e]">{account?.configured ? 'Configured for this Store.' : 'No receiving account is configured.'}</p></div>
      <button type="button" className={button} disabled={busy} onClick={() => { setLoading(true); setRevision(n => n + 1); }}>Refresh</button></div>
    {loading && <p role="status">Loading account…</p>}
    {notice && <p role="status" className="text-sm">{notice}</p>}
    {!loading && account && <form className="grid gap-3 sm:grid-cols-3" onSubmit={event => { event.preventDefault(); void save(); }}>
      <label className="text-sm font-medium">Bank code<input className={field} maxLength={32} required value={values.bankCode} onChange={event => setValues(v => ({ ...v, bankCode: event.target.value }))} /></label>
      <label className="text-sm font-medium">Account number<input className={field} maxLength={64} required value={values.accountNumber} onChange={event => setValues(v => ({ ...v, accountNumber: event.target.value }))} /></label>
      <label className="text-sm font-medium">Account name<input className={field} maxLength={160} required value={values.accountName} onChange={event => setValues(v => ({ ...v, accountName: event.target.value }))} /></label>
      <div className="sm:col-span-3"><button type="submit" className={primary} disabled={busy}>{busy ? 'Saving…' : 'Save account'}</button></div>
    </form>}
  </section>;
}

function Reconciliation({ scope }: { scope: 'store' | 'system' }) {
  const target = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('eventId');
  const reveal = useCallback((node: HTMLLIElement | null) => {
    node?.scrollIntoView({ block: 'center' });
  }, []);
  const [requestedPage, setPage] = useState<number | null>(null);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ page: number; events: ReconciliationEvent[] } | null>(null);
  const page = result?.page ?? requestedPage ?? 0;
  const events = result?.events;
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [decision, setDecision] = useState<ReconciliationDecision>({ resolution: 'ACKNOWLEDGED', reason: '', reference: '' });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const lastWrite = useRef<{ eventId: string; body: string; key: string } | null>(null);
  const load = useCallback(() => setRevision(n => n + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    setResult(null); setError('');
    // Only a notification asks to locate an event. The API exposes scoped pages, no detail GET.
    async function readPage() {
      const locate = requestedPage === null && target && window.history.state?.fromNotification;
      const signal = locate ? AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]) : controller.signal;
      const read = (index: number) => paymentOperationsApi.reconciliation(scope, index, 20, signal);
      const first = await read(requestedPage ?? 0);
      if (!locate) return { page: requestedPage ?? 0, events: first };
      const seen = new Set<string>();
      let rows = first;
      for (let index = 0; !signal.aborted; index++) {
        if (rows.some(row => row.eventId === target)) return { page: index, events: rows };
        if (rows.length < 20 || seen.has(rows[0].eventId)) break;
        seen.add(rows[0].eventId);
        rows = await read(index + 1);
      }
      return { page: 0, events: first };
    }
    void readPage().then(data => {
      if (!controller.signal.aborted) setResult(data);
    }, cause => { if (!controller.signal.aborted) setError(paymentOperationMessage(cause)); });
    return () => controller.abort();
  }, [scope, requestedPage, revision, target]);
  async function resolve() {
    if (!selected || busy || !decision.reason.trim()) return;
    const body: ReconciliationDecision = { resolution: decision.resolution, reason: decision.reason.trim(), reference: decision.reference?.trim() || undefined };
    const serialized = JSON.stringify(body);
    const previous = lastWrite.current;
    const key = previous?.eventId === selected && previous.body === serialized ? previous.key : crypto.randomUUID();
    lastWrite.current = { eventId: selected, body: serialized, key };
    setBusy(true); setNotice('');
    try {
      await paymentOperationsApi.resolve(scope, selected, body, key);
      lastWrite.current = null;
      setSelected(null); setDecision({ resolution: 'ACKNOWLEDGED', reason: '', reference: '' });
      setNotice('Decision recorded. Payment and inventory status were not changed.');
      load();
    } catch (cause) {
      const uncertain = !(cause instanceof PaymentOperationError) || cause.status === null || cause.status >= 500;
      setNotice(uncertain ? 'The decision result is unknown. Retry without changing the fields; this page will reuse the request key.' : paymentOperationMessage(cause));
      if (!uncertain) load();
    }
    finally { setBusy(false); }
  }
  return <section className={`${panel} space-y-4`} aria-label="Payment reconciliation">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-lg font-semibold">Payment reconciliation</h2>
      <p className="text-sm text-[#57534e]">{scope === 'store' ? 'Events assigned to this Store.' : 'Events not assigned to a Store.'} Decisions are audit records only.</p></div>
      <button type="button" className={button} onClick={load}>Refresh</button></div>
    {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
    {notice && <p role="status" className="text-sm">{notice}</p>}
    {!events && !error && <p role="status">Loading events…</p>}
    {events?.length === 0 && <p>No payment exceptions on this page.</p>}
    {events && <ul className="divide-y divide-[#e7e2d8]">{events.map(event => <li key={event.eventId}
      ref={event.eventId === target ? reveal : undefined}
      aria-current={event.eventId === target || undefined} className="space-y-2 py-4 aria-current:bg-emerald-50">
      <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="font-semibold">Event #{event.eventId} · {event.status}</p>
        <p className="text-sm text-[#57534e]">{event.direction} · {formatWholeVnd(event.amount)} · {formatDateTime(event.receivedAt, 'Asia/Ho_Chi_Minh')} ICT</p>
        {event.transferReference && <p className="break-all text-sm">Reference: {event.transferReference}</p>}</div>
        {event.status === 'MANUAL_REVIEW' && <button type="button" className={button} onClick={() => { setSelected(event.eventId); setDecision({ resolution: 'ACKNOWLEDGED', reason: '', reference: '' }); setNotice(''); }}>Record decision</button>}
      </div>
      {selected === event.eventId && <form className="grid gap-3 sm:grid-cols-2" onSubmit={e => { e.preventDefault(); void resolve(); }}>
        <label className="text-sm">Resolution<select className={field} value={decision.resolution} onChange={e => setDecision(d => ({ ...d, resolution: e.target.value as ReconciliationDecision['resolution'] }))}><option value="ACKNOWLEDGED">Acknowledged</option><option value="DISMISSED">Dismissed</option></select></label>
        <label className="text-sm">Reference (optional)<input className={field} maxLength={128} value={decision.reference ?? ''} onChange={e => setDecision(d => ({ ...d, reference: e.target.value }))} /></label>
        <label className="text-sm sm:col-span-2">Reason<textarea className={`${field} min-h-20 py-2`} maxLength={1000} required value={decision.reason} onChange={e => setDecision(d => ({ ...d, reason: e.target.value }))} /></label>
        <div className="flex flex-wrap gap-2 sm:col-span-2"><button type="submit" className={primary} disabled={busy || !decision.reason.trim()}>{busy ? 'Recording…' : 'Confirm decision'}</button>
          <button type="button" className={button} disabled={busy} onClick={() => setSelected(null)}>Close</button></div>
      </form>}
    </li>)}</ul>}
    <nav className="flex items-center gap-3" aria-label="Reconciliation pages"><button type="button" className={button} disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
      <span>Page {page + 1}</span><button type="button" className={button} disabled={!events || events.length < 20} onClick={() => setPage(page + 1)}>Next</button></nav>
  </section>;
}

export function PaymentOperationsView({ scope }: { scope: 'store' | 'system' }) {
  return <main className="mx-auto w-full max-w-6xl space-y-4 px-4 py-5 sm:px-6 sm:py-7">
    <header><h1 className="text-2xl font-semibold">Payment operations</h1><p className="text-sm text-[#57534e]">{scope === 'store' ? 'Review account settings and payment exceptions.' : 'Review payment exceptions not assigned to a Store.'}</p></header>
    {scope === 'store' && <AccountSettings />}
    <Reconciliation scope={scope} />
  </main>;
}
