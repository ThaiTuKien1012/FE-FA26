import { formatDate, formatDateRange } from '../../../utils/dateTime';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CircleCheck, ClipboardCheck } from 'lucide-react';
import { f03Api, F03ApiError, type F03ExactSnapshot as F03Snapshot, type F03SnapshotPage, type F03MatrixPage } from '../f03.api';
import { periodError, type SalesPeriod } from '../f03.validation';
import { Button, errorMessage, navigate, Notice, Pager, primary, readable, secondary, Section } from './F03Shared';
import { SnapshotDates, type SnapshotFlow } from './SnapshotDates';
import { SeasonDialog } from './SeasonDialog';
import { getPathForScreen } from '../../../utils/navigationRouter';
import { returnToListIfMissing } from '../../notifications/notificationNavigation';
import { MerchantSnapshotList } from './MerchantSnapshotList';
import { SnapshotDetailsHeader, SnapshotMetadataContent, SnapshotMetadataDetails } from './SnapshotMetadataDetails';
import { Matrix } from './UtilityMatrix';
import { analysisSnapshotUrl, eligibleAnalysisSnapshot } from '../../f05/f05.snapshot-handoff';

export function SnapshotCreated({ snapshot, onReset }: { snapshot: F03Snapshot; onReset: () => void }) {
  const eligible = eligibleAnalysisSnapshot(snapshot);
  return <div data-created-snapshot={snapshot.snapshotId} className="space-y-4">
    <h2 aria-live="polite" className="flex items-center gap-2 text-lg font-semibold text-[#254f3a]"><CircleCheck size={20} className="shrink-0" aria-hidden="true" />Snapshot created successfully</h2>
    <div className="rounded-xl border border-[#d8e5dc] bg-[#eef5f0] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold text-[#254f3a]">Snapshot #{snapshot.snapshotId}</h3><span className={'rounded-full px-2.5 py-1 text-xs font-semibold ' + (snapshot.status === 'READY' ? 'bg-white/80 text-[#356b54]' : 'bg-[#f4f1ec] text-[#6d7974]')}>{snapshot.status === 'READY' ? 'READY' : readable(snapshot.status)}</span></div>
      <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2"><div><dt className="text-xs text-[#52685a]">Sales Period</dt><dd className="mt-1 font-medium tabular-nums text-[#254f3a]">{formatDateRange(snapshot.rangeStart, snapshot.rangeEnd)}</dd></div><div><dt className="text-xs text-[#52685a]">Analysis Date</dt><dd className="mt-1 font-medium tabular-nums text-[#254f3a]">{formatDate(snapshot.asOfDate)}</dd></div></dl>
    </div>
    {snapshot.warnings?.length > 0 && <p className="text-sm text-amber-900">{snapshot.warnings.length} {snapshot.warnings.length === 1 ? 'warning saved' : 'warnings saved'}. Check View Details before analysis.</p>}
    <div className="flex flex-wrap items-center justify-between gap-3">
      <button type="button" className="rounded text-sm font-semibold text-[#356b54] underline underline-offset-4 hover:text-[#1e3a2f] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356b54]" onClick={onReset}>Create Another Snapshot</button>
      <div className="flex flex-wrap gap-2 sm:ml-auto"><Button className={secondary} onClick={() => navigate('f03-snapshot-detail', snapshot.snapshotId)}>View Details</Button><Button className={primary} disabled={!eligible} onClick={() => { if (!eligibleAnalysisSnapshot(snapshot)) return; window.history.pushState({ screen: 'f05-mining' }, '', analysisSnapshotUrl(snapshot.snapshotId)); window.dispatchEvent(new PopStateEvent('popstate')); }}>Continue to Analysis</Button></div>
    </div>
  </div>;
}

export function UtilitySnapshots({ flow, readOnly, active = true }: {
  flow: SnapshotFlow; readOnly: boolean; active?: boolean;
}) {
  const [created, setCreated] = useState<F03Snapshot | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmation, setConfirmation] = useState<SalesPeriod | null>(null);
  const [reconfirm, setReconfirm] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [checked, setChecked] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const submission = useRef<'idle' | 'sending' | 'saved' | 'uncertain'>('idle');
  const checkRequested = useRef<number | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const datesKey = JSON.stringify(flow.dates);
  useEffect(() => { if (submission.current === 'idle') { setConfirmation(null); setReconfirm(false); } }, [flow.dates.rangeStart, flow.dates.rangeEnd, flow.settingsBlocked, flow.inputRevision, active]);
  useEffect(() => { if (submission.current === 'idle') setError(''); }, [datesKey, flow.settingsBlocked, flow.inputRevision]);
  const invalid = periodError(flow.dates);
  const blocked = readOnly || saving || Boolean(flow.settingsBlocked) || Boolean(invalid) || uncertain || Boolean(created);
  const checkedHistory = useCallback((version: number, loadedPage: number) => {
    if (checkRequested.current === version && loadedPage === 0) setChecked(true);
  }, []);
  const create = async () => {
    if (blocked || submission.current !== 'idle' || !confirmation) return;
    const fresh = flow.refreshAnalysisDate?.() ?? flow.dates;
    if (confirmation.asOfDate !== fresh.asOfDate) {
      setConfirmation({ ...fresh }); setReconfirm(true); return;
    }
    if (JSON.stringify(confirmation) !== JSON.stringify(fresh)) return;
    submission.current = 'sending'; setSaving(true); setError('');
    const dates = { ...confirmation };
    try {
      const snapshot = await f03Api.createSnapshot(dates);
      if (!alive.current) return;
      submission.current = 'saved'; setCreated(snapshot); setRefresh(x => x + 1);
    } catch (e) {
      if (!alive.current) return;
      const unknown = !(e instanceof F03ApiError) || e.status === 408 || e.status >= 500;
      submission.current = unknown ? 'uncertain' : 'idle';
      setUncertain(unknown); setChecked(false); checkRequested.current = null;
      setError(unknown ? 'Snapshot creation could not be confirmed. Check Saved Snapshots before trying again. No automatic retry was sent.' : errorMessage(e, 'Could not create the snapshot. Review the dates and saved settings, then try again.'));
    } finally {
      if (alive.current) { setSaving(false); setConfirmation(null); }
    }
  };
  const reset = () => {
    if (saving || uncertain && !checked) return;
    submission.current = 'idle'; setCreated(null); setUncertain(false); setChecked(false); setError('');
  };
  return <div className="space-y-5">
    {!readOnly && <>
      <section className="min-w-0 rounded-2xl border border-[#e7e2d8] bg-white p-4 shadow-sm sm:p-6">
        {!created && <header className="mb-5"><h2 className="text-lg font-semibold">Create Snapshot</h2><p className="mt-1 text-sm text-[#6d7974]">Choose the sales data you want to use for your next analysis.</p></header>}
        <div data-create-snapshot data-state={created ? 'created' : saving ? 'creating' : uncertain ? 'uncertain' : blocked ? 'needs-attention' : 'ready'} aria-busy={saving} className="space-y-5">
          <Notice error={error} />
          {flow.settingsNotice && !created && <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{flow.settingsNotice} <button className="font-semibold underline" onClick={() => navigate(flow.settingsSection ?? 'f03-configuration')}>{flow.settingsSection === 'f03-seasons' ? 'Review Seasons' : 'Review Weight Settings'}</button></p>}
          {!created && <form onSubmit={event => { event.preventDefault(); if (!blocked && submission.current === 'idle') { const fresh = flow.refreshAnalysisDate?.() ?? flow.dates; if (!periodError(fresh)) { setReconfirm(false); setConfirmation({ ...fresh }); } } }}>
            <SnapshotDates flow={flow} disabled={saving || Boolean(created) || uncertain} />
            {invalid && <p role="alert" className="mt-3 text-sm text-amber-900">{invalid}</p>}
            {!created && !uncertain && <div className="mt-5 flex flex-wrap justify-end gap-3">
              <Button type="submit" disabled={blocked} className={primary}>{saving ? 'Creating...' : 'Create Snapshot'}</Button>
            </div>}
          </form>}
          {saving && <p role="status" className="text-sm text-[#356b54]">Calculating and saving your snapshot. Please wait...</p>}
          {uncertain && <div className="flex flex-wrap gap-3">
            <Button className={secondary} onClick={() => setRefresh(x => { checkRequested.current = x + 1; setChecked(false); return x + 1; })}>Check Saved Snapshots</Button>
            {checked && <Button className={secondary} onClick={reset}>I checked Saved Snapshots</Button>}
          </div>}
          {created && <SnapshotCreated snapshot={created} onReset={reset} />}
        </div>
      </section>
      {active && confirmation && <SeasonDialog title="Create Snapshot" subtitle="Review your selected dates before creating a snapshot." icon={<ClipboardCheck size={20} aria-hidden="true" />} busy={saving} onClose={() => { if (!saving) setConfirmation(null); }} footer={<>
        <Button disabled={saving} className={secondary + ' h-11'} onClick={() => setConfirmation(null)}>Cancel</Button>
        <Button disabled={blocked} className={primary + ' h-11'} onClick={() => void create()}>{saving ? 'Creating...' : 'Create Snapshot'}</Button>
      </>}>{(reconfirm || confirmation.asOfDate !== flow.dates.asOfDate) && <p role="alert" className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">A new day has started. Review today's Analysis Date and confirm again before creating the snapshot.</p>}
        <dl data-snapshot-confirmation-dates className="divide-y divide-[#d8e5dc] rounded-xl border border-[#d8e5dc] bg-[#eef5f0] px-4">
          <div className="py-3"><dt className="text-xs font-medium text-[#52685a]">Sales Period</dt><dd data-confirmation-sales-period className="mt-1 text-sm font-semibold tabular-nums text-[#254f3a] sm:whitespace-nowrap">{formatDateRange(confirmation.rangeStart, confirmation.rangeEnd)}</dd></div>
          <div className="py-3"><dt className="text-xs font-medium text-[#52685a]">Analysis Date</dt><dd className="mt-1 text-sm font-semibold tabular-nums text-[#254f3a]"><time dateTime={confirmation.asOfDate}>{formatDate(confirmation.asOfDate)}</time></dd></div>
        </dl>
        <p className="mt-4 text-sm leading-6 text-[#6d7974]">The snapshot will use your saved weight settings and selected sales period. Once created, its data will remain unchanged.</p>
      </SeasonDialog>}
    </>}
    <SnapshotHistory refresh={refresh} readOnly={readOnly} active={active} onLoaded={checkedHistory} />
  </div>;
}
export function SnapshotHistory({ refresh, readOnly, active = true, onLoaded }: { refresh: number; readOnly: boolean; active?: boolean; onLoaded?: (version: number, page: number) => void }) {
  const [result, setResult] = useState<F03SnapshotPage | null>(null);
  const [page, setPage] = useState(0);
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<{ snapshot: F03Snapshot; opener: HTMLElement } | null>(null);
  useEffect(() => { if (!active) setSelected(null); }, [active]);
  useEffect(() => { setPage(0); }, [refresh]);
  useEffect(() => {
    let live = true; setLoading(true); setError('');
    f03Api.listSnapshots(page, 20).then(value => {
      if (!live) return;
      const lastPage = Math.max(0, Math.ceil(value.totalElements / value.pageSize) - 1);
      if (page > lastPage) { setPage(lastPage); return; }
      setResult(value); onLoaded?.(refresh, page);
    }).catch(e => { if (live) { setResult(null); setError(errorMessage(e, 'Unable to load saved snapshots.')); } }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [page, reload, refresh, onLoaded]);
  return <>
    <Section title="Saved Snapshots" subtitle="View your previously prepared data for mining." action={<Button disabled={loading} className={secondary} onClick={() => setReload(x => x + 1)}>Refresh Snapshots</Button>}>
      <Notice error={error} />{loading && <p role="status" className={result ? 'sr-only' : undefined}>Loading saved snapshots...</p>}
      {result && <div aria-busy={loading} className={loading ? 'pointer-events-none opacity-60' : ''}>
        <MerchantSnapshotList items={result.items} busy={loading} readOnly={readOnly} onView={readOnly ? (snapshot, opener) => setSelected({ snapshot, opener }) : undefined} />
        <Pager hideSingle page={result} onChange={setPage} label="snapshots" busy={loading} />
      </div>}
    </Section>
    {readOnly && active && selected && <SnapshotMetadataDetails snapshot={selected.snapshot} opener={selected.opener} onClose={() => setSelected(null)} />}
  </>;
}

export function SnapshotDetails({ id, names }: { id: number; names: Record<number, string> }) {
  const [snapshot, setSnapshot] = useState<F03Snapshot | null>(null);
  const [matrix, setMatrix] = useState<F03MatrixPage | null>(null);
  const [error, setError] = useState('');
  const [matrixError, setMatrixError] = useState('');
  const [loading, setLoading] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [page, setPage] = useState(0);
  const [matrixRefresh, setMatrixRefresh] = useState(0);
  useEffect(() => {
    let live = true; setSnapshot(null); setError('');
    if (!Number.isSafeInteger(id) || id <= 0) { setError('A valid Snapshot ID is required.'); return; }
    f03Api.getSnapshot(id).then(value => { if (live) setSnapshot(value); }).catch(e => {
      if (live && !returnToListIfMissing(e, getPathForScreen('f03-snapshots'))) setError(errorMessage(e, 'Unable to load snapshot.'));
    });
    return () => { live = false; };
  }, [id, refresh]);
  useEffect(() => {
    if (!snapshot) return;
    let live = true; setLoading(true); setMatrixError('');
    f03Api.getMatrix(snapshot.snapshotId, page, 20).then(value => { if (live) setMatrix(value); }).catch(e => { if (live) { setMatrix(null); setMatrixError(errorMessage(e, 'Unable to load snapshot matrix.')); } }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [snapshot, page, matrixRefresh]);
  const close = () => navigate('f03-snapshots');
  const feedback = <><Notice error={error} />
    {error && !error.includes('Contact your administrator') && <Button className={secondary} onClick={() => setRefresh(x => x + 1)}>Retry Snapshot</Button>}
    {!error && !snapshot && <p role="status">Loading snapshot…</p>}</>;
  return <SeasonDialog title={`Snapshot #${id} Details`} headerContent={<SnapshotDetailsHeader snapshot={snapshot} id={id} onClose={close} />} wide className="f03-snapshot-dialog" busy={false} onClose={close} footer={<Button className={secondary} onClick={close}>Close</Button>}>
    {feedback}
    {snapshot && <>
      <SnapshotMetadataContent snapshot={snapshot} showHeader={false} />
      <section aria-labelledby="f03-snapshot-matrix-title" className="mt-5 border-t border-[#e7e2d8] pt-4">
        <h3 id="f03-snapshot-matrix-title" className="mb-1 text-base font-semibold text-[#254f3a]">Snapshot Matrix</h3>
        <p className="mb-3 text-sm text-[#6d7974]">Product weights and utility values saved for this snapshot.</p>
        <Notice error={matrixError} />
        {loading && <p role="status" className={matrix ? 'sr-only' : 'text-sm text-[#6d7974]'}>Loading matrix...</p>}
        {matrixError && !matrixError.includes('Contact your administrator') && <Button className={secondary} onClick={() => setMatrixRefresh(x => x + 1)}>Retry Matrix</Button>}
        {matrix && <Matrix result={matrix} loadPage={setPage} busy={loading} names={names} technical={false} embedded showDatasetWarnings={false} />}
      </section>
    </>}
  </SeasonDialog>;
}
