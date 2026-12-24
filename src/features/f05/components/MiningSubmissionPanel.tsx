import { useEffect, useRef, useState } from 'react';
import { CircleCheck } from 'lucide-react';
import type { AuthUser } from '../../../services/authService';
import { authService } from '../../../services/authService';
import { SessionDialog } from '../../../components/common/SessionDialog';
import { analysisErrorMessage } from '../f05.presentation';
import { F05ApiError } from '../f05.api';
import { clearPendingSubmission, isDailyAnalysisLimit, readPendingSubmission, sendSubmission, type MiningSubmission } from '../f05.submission';
import { miningButton, miningErrorMessage, miningPrimaryButton } from '../f05.display';
import type { RequestView, SnapshotView } from '../f05.types';
import { nextStoreMidnight } from '../../f03/f03.calendar';
import { storeToday } from '../../f03/f03.presentation';

export function restoreMiningSubmission(userId: string) {
  try { return { pending: readPendingSubmission(userId), error: '' }; }
  catch { return { pending: null, error: 'The saved attempt is unreadable. Check Analysis History, then explicitly discard it before starting another request.' }; }
}
function MerchandiserSubmissionPanel({ user, selected, storeId, confirmedStore, onAccepted, onLocked, onHistory, hidden }: {
  user: AuthUser; selected: SnapshotView | null; storeId: number | null; confirmedStore: boolean;
  hidden?: boolean;
  onAccepted: (request: RequestView) => void; onLocked: (locked: boolean) => void; onHistory: () => void;
}) {
  const [restored] = useState(() => restoreMiningSubmission(user.id));
  const [pending, setPending] = useState<MiningSubmission | null>(restored.pending), [error, setError] = useState(restored.error);
  const [submitting, setSubmitting] = useState(false);
  const [confirmationSnapshotId, setConfirmationSnapshotId] = useState<number | null>(null);
  const [receipt, setReceipt] = useState<RequestView | null>(null);
  const [limitDay, setLimitDay] = useState<string | null>(null);
  const [rejectedKey, setRejectedKey] = useState<string | null>(null);
  const limitReached = limitDay === storeToday();
  const priorRejection = pending !== null && pending.requestKey === rejectedKey;
  const busy = useRef(false), acknowledged = useRef(false), alive = useRef(true);
  const canRun = !hidden && selected?.status === 'READY' && selected.storeId === storeId && confirmedStore &&
    !limitReached && !submitting && !pending && !receipt && !(restored.error && error === restored.error);
  const openConfirmation = canRun && confirmationSnapshotId === selected.snapshotId;
  const closeConfirmation = () => setConfirmationSnapshotId(null);
  // The owning workspace is keyed by user/role/Store; suppress late writes to another session.
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { setConfirmationSnapshotId(null); }, [hidden, selected?.snapshotId, storeId]);
  useEffect(() => {
    if (!limitDay) return;
    const clearExpiredLimit = () => { if (storeToday() !== limitDay) setLimitDay(null); };
    const timer = window.setTimeout(clearExpiredLimit, nextStoreMidnight());
    window.addEventListener('focus', clearExpiredLimit);
    return () => { window.clearTimeout(timer); window.removeEventListener('focus', clearExpiredLimit); };
  }, [limitDay]);
  const scope = () => JSON.stringify([authService.getSessionId() || authService.getToken(), authService.getCurrentUser()?.id, authService.getCurrentUser()?.role, authService.getCurrentUser()?.storeId]);
  const transmit = async (payload: MiningSubmission) => {
    if (busy.current || acknowledged.current) return;
    const submittedOn = storeToday();
    busy.current = true; setSubmitting(true); setError(''); onLocked(true);
    const identity = scope();
    try {
      const response = await sendSubmission(user.id, payload);
      if (!alive.current || identity !== scope()) return;
      acknowledged.current = true; setReceipt(response);
      try { clearPendingSubmission(user.id); setPending(null); onLocked(false); }
      catch { setError('The analysis was accepted, but its saved submission could not be cleared. Check History before another submission.'); }
      onAccepted(response);
    } catch (e) {
      if (!alive.current || identity !== scope()) return;
      if (isDailyAnalysisLimit(e)) {
        setLimitDay(submittedOn);
        try { clearPendingSubmission(user.id, storeId ?? undefined, payload); setPending(null); onLocked(false); }
        catch {
          setRejectedKey(payload.requestKey);
          setError('The request was declined, but its saved attempt could not be cleared. Discard the saved attempt before starting another analysis.');
        }
      } else if (e instanceof F05ApiError && e.status === 429) {
        setError('The analysis service is receiving too many requests. Check Analysis History before retrying the same request.');
      } else {
        setError((e instanceof F05ApiError && (e.status === null || e.status === 200 || e.status === 202 || e.status === 408) ? 'Outcome not confirmed. Check Analysis History before retrying the same request. ' : '') + analysisErrorMessage(e));
      }
    } finally { busy.current = false; if (alive.current) setSubmitting(false); }
  };
  const confirm = () => {
    if (!selected || !openConfirmation || limitDay === storeToday() || busy.current || acknowledged.current) return;
    closeConfirmation();
    if (!crypto?.randomUUID) { setError('A secure connection is required to submit an analysis. Open PASPM using HTTPS or contact System Admin.'); return; }
    const payload: MiningSubmission = { requestKey: crypto.randomUUID(), snapshotId: selected.snapshotId };
    setPending(payload); void transmit(payload);
  };
  const discard = () => {
    if (busy.current) return;
    try { clearPendingSubmission(user.id, storeId ?? undefined, priorRejection ? pending ?? undefined : undefined); setPending(null); setRejectedKey(null); setReceipt(null); setError(''); closeConfirmation(); acknowledged.current = false; onLocked(false); }
    catch (e) { setError(miningErrorMessage(e)); }
  };
  return <section hidden={hidden} aria-labelledby="mining-submit-title" className="rounded-2xl border border-[#E7E2D8] bg-white p-5 sm:p-6">
    <h2 id="mining-submit-title" className="text-lg font-semibold">Run Analysis</h2>
    {selected
      ? <p className="mt-2 flex items-center gap-2 text-sm font-medium text-[#1E3A2F]"><CircleCheck size={16} aria-hidden="true" className="shrink-0 text-[#356B54]" />Snapshot #{selected.snapshotId} selected</p>
      : <p className="mt-2 text-sm text-[#6D7974]">Select a snapshot below.</p>}
    <p className="mt-1 text-sm text-[#6D7974]">Minimum Utility is managed by System Admin.</p>
    {limitReached && <div role="alert" className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      <p className="font-semibold">Daily limit reached</p>
      <p>You can run another analysis tomorrow.</p>
    </div>}
    <form onSubmit={event => { event.preventDefault(); if (canRun && !busy.current && !acknowledged.current) setConfirmationSnapshotId(selected.snapshotId); }} className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#E7E2D8] pt-4">
      {limitReached
        ? <button type="button" className={miningButton} onClick={onHistory}>View Analysis History</button>
        : <p className="text-sm text-[#6D7974]">Daily limit: 3 analysis requests</p>}
      <button type="submit" disabled={!canRun} className={miningPrimaryButton + ' ml-auto'}>{submitting ? 'Submitting...' : 'Run Analysis'}</button>
    </form>
    {openConfirmation && <SessionDialog title="Confirm Analysis" onCancel={closeConfirmation}><p>Start an analysis using Snapshot #{confirmationSnapshotId}?</p><p className="mt-2">READY snapshots are checked before analysis starts. Acceptance does not guarantee completion.</p><div className="mt-4 flex flex-wrap justify-end gap-2"><button type="button" className={miningButton} onClick={closeConfirmation}>Cancel</button><button type="button" className={miningPrimaryButton} onClick={confirm}>Confirm Run</button></div></SessionDialog>}
    {error && <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    {pending && !receipt && !priorRejection && <div className="mt-4 space-y-3 rounded-xl bg-[#FAF8F5] p-4 text-sm"><h3 className="font-semibold">Saved submission · Snapshot #{pending.snapshotId}</h3><p>No automatic retry is sent. Check Analysis History first; retrying reuses the same saved submission.</p><div className="flex flex-wrap gap-2"><button type="button" className={miningButton} onClick={onHistory}>Check Analysis History</button><button type="button" className={miningButton} disabled={submitting} onClick={() => void transmit(pending)}>Retry same submission</button></div></div>}
    {receipt && <p role="status" className="mt-4 rounded-xl bg-[#EDF5F0] p-3 text-sm">Analysis #{receipt.requestId} accepted. Acceptance does not mean analysis has completed.</p>}
    {(pending || receipt || Boolean(restored.error && error === restored.error)) && <><button type="button" disabled={submitting} className={miningButton + ' mt-4'} onClick={discard}>{receipt ? 'Start another analysis' : 'Discard saved attempt'}</button>{!receipt && <p className="mt-2 text-xs text-amber-900">Discarding does not cancel server work. A new submission may start another analysis.</p>}</>}
  </section>;
}

// This is a Frontend business restriction, independent of Backend capabilities.
export function MiningSubmissionPanel(props: Parameters<typeof MerchandiserSubmissionPanel>[0]) {
  if(props.user.role!=='Merchandiser')return null;
  return <MerchandiserSubmissionPanel {...props}/>;
}
