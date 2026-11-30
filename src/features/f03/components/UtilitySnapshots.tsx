import { formatDate, formatDateRange, formatUtcDateTime } from '../../../utils/dateTime';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CircleCheck } from 'lucide-react';
import { f03Api, F03ApiError, type F03ExactSnapshot as F03Snapshot, type F03SnapshotPage, type F03MatrixPage } from '../f03.api';
import { utilityNumber } from '../f03.presentation';
import { periodError, type SalesPeriod } from '../f03.validation';
import { BackToSnapshots, Button, errorMessage, Metrics, navigate, Notice, Pager, primary, readable, secondary, Section } from './F03Shared';
import { SnapshotDates, UtilityPreview, type PreviewFlow } from './UtilityPreview';
import { SeasonDialog } from './SeasonDialog';
import { MerchantSnapshotList } from './MerchantSnapshotList';
import { SnapshotWarnings } from './SnapshotWarnings';
import { SnapshotDetailsHeader, SnapshotMetadataContent, SnapshotMetadataDetails } from './SnapshotMetadataDetails';
import { Matrix } from './UtilityMatrix';

export function UtilitySnapshots({ flow, readOnly, invalidate, active = true, names = {} }: {
  flow: PreviewFlow; readOnly: boolean; invalidate: (reason: string) => void; active?: boolean; names?: Record<number, string>;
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
  useEffect(() => { setConfirmation(null); setReconfirm(false); }, [flow.dates.rangeStart, flow.dates.rangeEnd, flow.settingsBlocked, active]);
  useEffect(() => { if (submission.current === 'idle') setError(''); }, [datesKey, flow.settingsBlocked]);
  const invalid = periodError(flow.dates);
  const blocked = readOnly || saving || flow.loading || Boolean(flow.settingsBlocked) || Boolean(invalid) || uncertain || Boolean(created);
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
    invalidate('');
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
    submission.current = 'idle'; setCreated(null); setUncertain(false); setChecked(false); setError(''); invalidate('');
  };
  return <div className="space-y-5">
    {!readOnly && <>
      <Section title="Create Snapshot" subtitle="Choose the sales data you want to use for your next analysis.">
        <div data-create-snapshot data-state={created ? 'created' : saving ? 'creating' : uncertain ? 'uncertain' : blocked ? 'needs-attention' : 'ready'} aria-busy={saving} className="space-y-5">
          <Notice error={error || flow.error} />
          {flow.settingsNotice && !created && <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{flow.settingsNotice} <button className="font-semibold underline" onClick={() => navigate(flow.settingsSection ?? 'f03-configuration')}>{flow.settingsSection === 'f03-seasons' ? 'Review Seasons' : 'Review Weight Settings'}</button></p>}
          <form onSubmit={event => { event.preventDefault(); if (!blocked && submission.current === 'idle') { const fresh = flow.refreshAnalysisDate?.() ?? flow.dates; if (!periodError(fresh)) { setReconfirm(false); setConfirmation({ ...fresh }); } } }}>
            <SnapshotDates flow={flow} disabled={saving || flow.loading || Boolean(created) || uncertain} />
            {invalid && <p role="alert" className="mt-3 text-sm text-amber-900">{invalid}</p>}
            {!created && !uncertain && <div className="mt-5 flex flex-wrap justify-end gap-3">
              <Button disabled={blocked} className={secondary} onClick={event => { if (event.currentTarget.closest('form')?.reportValidity()) { setError(''); flow.calculate(); } }}>{flow.loading ? 'Calculating...' : 'Preview Results'}</Button>
              <Button type="submit" disabled={blocked} className={primary}>{saving ? 'Creating...' : 'Create Snapshot'}</Button>
            </div>}
          </form>
          {saving && <p role="status" className="text-sm text-[#356b54]">Creating your snapshot. Please wait...</p>}
          {uncertain && <div className="flex flex-wrap gap-3">
            <Button className={secondary} onClick={() => setRefresh(x => { checkRequested.current = x + 1; setChecked(false); return x + 1; })}>Check Saved Snapshots</Button>
            {checked && <Button className={secondary} onClick={reset}>I checked Saved Snapshots</Button>}
          </div>}
          {created && <>
            <div role="status" className="flex items-start gap-3 rounded-xl bg-[#eef5f0] p-4 text-[#254f3a]">
              <CircleCheck size={20} className="mt-0.5 shrink-0" aria-hidden="true" /><div><p className="font-semibold">{'Snapshot #' + created.snapshotId + ' created successfully'}</p><p className="mt-1 text-sm">Your saved snapshot is {created.status === 'READY' ? 'ready for analysis.' : readable(created.status) + '.'}</p></div>
            </div>
            <Metrics values={[
              ['Snapshot', '#' + created.snapshotId], ['Sales Period', formatDateRange(created.rangeStart, created.rangeEnd)], ['Analysis Date', formatDate(created.asOfDate)],
              ['Total Weighted Utility', utilityNumber(created.totalWeightedUtility)], ['Created At', formatUtcDateTime(created.createdAt)]
            ]} />
            <SnapshotWarnings snapshot={created} originals={false} />
            <div className="flex flex-wrap gap-3"><Button className={primary} onClick={() => navigate('f03-snapshot-detail', created.snapshotId)}>{'View Snapshot #' + created.snapshotId}</Button><Button className={secondary} onClick={reset}>Create Another Snapshot</Button></div>
          </>}
        </div>
      </Section>
      {!created && !uncertain && <UtilityPreview flow={flow} names={names} />}
      {active && confirmation && <SeasonDialog title="Create Snapshot?" subtitle="Save the sales analysis using your current saved settings." busy={saving} onClose={() => { if (!saving) setConfirmation(null); }} footer={<>
        <Button disabled={saving} className={secondary} onClick={() => setConfirmation(null)}>Cancel</Button>
        <Button disabled={blocked} className={primary} onClick={() => void create()}>{saving ? 'Creating...' : 'Confirm Create Snapshot'}</Button>
      </>}>{(reconfirm || confirmation.asOfDate !== flow.dates.asOfDate) && <p role="alert" className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">A new day has started. Review today's Analysis Date and confirm again before creating the snapshot.</p>}<Metrics values={[
        ['Sales Period', formatDateRange(confirmation.rangeStart, confirmation.rangeEnd)], ['Analysis Date', formatDate(confirmation.asOfDate)]
      ]} /><p className="mt-4 text-sm text-[#6d7974]">The saved snapshot stays unchanged when stock, sales or settings change later.</p></SeasonDialog>}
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
      <Notice error={error} />{loading && <p role="status">Loading saved snapshots...</p>}
      {result && <div aria-busy={loading} className={loading ? 'pointer-events-none opacity-60' : ''}>
        <MerchantSnapshotList items={result.items} busy={loading} readOnly={readOnly} onView={readOnly ? (snapshot, opener) => setSelected({ snapshot, opener }) : undefined} />
        <Pager hideSingle page={result} onChange={setPage} label="snapshots" busy={loading} />
      </div>}
    </Section>
    {readOnly && active && selected && <SnapshotMetadataDetails snapshot={selected.snapshot} opener={selected.opener} onClose={() => setSelected(null)} />}
  </>;
}

export function SnapshotDetails({ id, names, matrixOnly = false }: { id: number; names: Record<number, string>; matrixOnly?: boolean }) {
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
    f03Api.getSnapshot(id).then(value => { if (live) setSnapshot(value); }).catch(e => { if (live) setError(errorMessage(e, 'Unable to load snapshot.')); });
    return () => { live = false; };
  }, [id, refresh]);
  useEffect(() => {
    if (!snapshot || !matrixOnly) return;
    let live = true; setLoading(true); setMatrixError('');
    f03Api.getMatrix(snapshot.snapshotId, page, 20).then(value => { if (live) setMatrix(value); }).catch(e => { if (live) { setMatrix(null); setMatrixError(errorMessage(e, 'Unable to load snapshot matrix.')); } }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [snapshot, page, matrixRefresh, matrixOnly]);
  const close = () => navigate('f03-snapshots');
  const feedback = <><Notice error={error} />
    {error && !error.includes('Contact your administrator') && <Button className={secondary} onClick={() => setRefresh(x => x + 1)}>Retry Snapshot</Button>}
    {!error && !snapshot && <p role="status">Loading snapshot…</p>}</>;
  if (!matrixOnly) return <SeasonDialog title={`Snapshot #${id} Details`} headerContent={<SnapshotDetailsHeader snapshot={snapshot} id={id} onClose={close} />} wide busy={false} onClose={close} footer={<Button className={secondary} onClick={close}>Close</Button>}>
    {feedback}
    {snapshot && <><SnapshotMetadataContent snapshot={snapshot} showHeader={false} /><div className="mt-5 border-t border-[#e7e2d8] pt-3"><button type="button" className="text-xs font-semibold text-[#356b54] underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2" onClick={() => navigate('f03-snapshot-matrix', snapshot.snapshotId)}>View Snapshot Matrix</button></div></>}
  </SeasonDialog>;
  return <div className="space-y-5"><div className="flex flex-wrap items-center justify-between gap-3"><BackToSnapshots /><Button className={secondary} onClick={() => navigate('f03-snapshot-detail', id)}>Back to Snapshot Details</Button></div>{feedback}
    {snapshot && <>
      <SnapshotMetadataContent snapshot={snapshot} />
      <Section title="Snapshot Matrix" subtitle="Immutable utility rows saved with this snapshot."><Notice error={matrixError} />{loading && <p role="status">Loading matrix…</p>}{matrixError && !matrixError.includes('Contact your administrator') && <Button className={secondary} onClick={() => setMatrixRefresh(x => x + 1)}>Retry Matrix</Button>}{matrix && <Matrix result={matrix} loadPage={setPage} busy={loading} names={names} technical={false} />}</Section>
    </>}
  </div>;
}
