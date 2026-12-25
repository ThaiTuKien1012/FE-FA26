import { useCallback, useEffect, useRef, useState } from 'react';
import { CircleCheck, Loader2 } from 'lucide-react';
import type { AuthUser } from '../../../services/authService';
import { authService } from '../../../services/authService';
import { SessionDialog } from '../../../components/common/SessionDialog';
import { analysisErrorMessage } from '../f05.presentation';
import { F05ApiError } from '../f05.api';
import { clearPendingSubmission, isDailyAnalysisLimit, MiningSubmissionNotSent, readPendingSubmission, sendSubmission, type MiningSubmission } from '../f05.submission';
import { miningButton, miningPrimaryButton } from '../f05.display';
import type { RequestView, SnapshotView } from '../f05.types';
import { nextStoreMidnight } from '../../f03/f03.calendar';
import { storeToday } from '../../f03/f03.presentation';

import { DAILY_ANALYSIS_LIMIT, readLimitDay, readSubmissionStatus, recordLimitDay } from '../f05.submission-status';

export function restoreMiningSubmission(userId: string) {
  try { return { pending: readPendingSubmission(userId), error: '' }; }
  catch { return { pending: null, error: 'The saved submission could not be read.' }; }
}

function submissionScope() {
  const user = authService.getCurrentUser();
  return JSON.stringify([authService.getSessionId() || authService.getToken(), user?.id, user?.role, user?.storeId]);
}

function wasRejected(error: unknown) {
  if (!(error instanceof F05ApiError)) return false;
  // These failures are returned before the Backend persists a new request.
  return error.status === 400 || error.status === 401 || error.status === 403 || error.status === 404 ||
    (error.status === 409 && /configure mining policy|lambda policy changed/i.test(error.message));
}

function MerchandiserSubmissionPanel({ user, selected, storeId, confirmedStore, onAccepted, onLocked, onHistory, onNew, hidden }: {
  user: AuthUser; selected: SnapshotView | null; storeId: number | null; confirmedStore: boolean;
  hidden?: boolean;
  onAccepted: (request: RequestView) => void; onLocked: (locked: boolean) => void; onHistory: () => void;
  onNew?: () => void;
}) {
  const userId = user.id;
  const [restored] = useState(() => restoreMiningSubmission(userId));
  const [pending, setPending] = useState(restored.pending);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmationSnapshotId, setConfirmationSnapshotId] = useState<number | null>(null);
  const [receipt, setReceipt] = useState<RequestView | null>(null);
  const [limitDay, setLimitDay] = useState(() => readLimitDay(userId, storeId));
  const [checkedDay, setCheckedDay] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const today = storeToday();
  const busy = useRef(false), acknowledged = useRef(false), alive = useRef(true);
  const callbacks = useRef({ onAccepted, onLocked });
  callbacks.current = { onAccepted, onLocked };
  const limitReached = limitDay === today;
  const waitingForOutcome = !submitting && Boolean(pending || restored.error);
  const canRun = !hidden && selected?.status === 'READY' && selected.storeId === storeId && confirmedStore &&
    checkedDay === today && !limitReached && !submitting && !waitingForOutcome && !receipt;
  const openConfirmation = canRun && confirmationSnapshotId === selected.snapshotId;

  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { setConfirmationSnapshotId(null); }, [hidden, selected?.snapshotId, storeId, today]);
  useEffect(() => {
    const recheck = () => setRevision(current => current + 1);
    const timer = window.setTimeout(recheck, nextStoreMidnight());
    window.addEventListener('focus', recheck);
    return () => { window.clearTimeout(timer); window.removeEventListener('focus', recheck); };
  }, [today]);

  const markLimitReached = useCallback((day: string) => {
    setLimitDay(day);
    if (storeId !== null) recordLimitDay(userId, storeId, day);
  }, [storeId, userId]);

  const releasePending = useCallback((payload: MiningSubmission) => {
    try {
      clearPendingSubmission(userId, storeId ?? undefined, payload);
      setPending(null);
      callbacks.current.onLocked(false);
      return true;
    } catch {
      setError('Could not clear the saved submission. Check Analysis History or contact System Admin.');
      return false;
    }
  }, [storeId, userId]);

  const accept = useCallback((response: RequestView, payload: MiningSubmission) => {
    if (acknowledged.current) return;
    acknowledged.current = true;
    setReceipt(response);
    releasePending(payload);
    callbacks.current.onAccepted(response);
  }, [releasePending]);

  useEffect(() => {
    if (submitting || storeId === null || !confirmedStore) return;
    const controller = new AbortController();
    const identity = submissionScope();
    const isCurrent = () => !controller.signal.aborted && identity === submissionScope();
    void readSubmissionStatus(userId, storeId, today, acknowledged.current ? null : pending, controller.signal)
      .then(result => {
        if (!isCurrent()) return;
        if (result.limitReached) markLimitReached(today);
        if (result.accepted && pending) accept(result.accepted, pending);
      })
      .catch(() => { /* Keep the last confirmed limit and any unresolved request. */ })
      .finally(() => { if (isCurrent()) setCheckedDay(today); });
    return () => controller.abort();
  }, [accept, confirmedStore, markLimitReached, pending, revision, storeId, submitting, today, userId]);

  const submit = async (payload: MiningSubmission) => {
    if (busy.current || acknowledged.current) return;
    const identity = submissionScope();
    const isCurrent = () => alive.current && identity === submissionScope();
    busy.current = true;
    setSubmitting(true);
    setPending(payload);
    setError('');
    onLocked(true);
    try {
      const response = await sendSubmission(userId, payload);
      if (isCurrent()) accept(response, payload);
    } catch (failure) {
      if (!isCurrent()) return;
      if (isDailyAnalysisLimit(failure)) {
        markLimitReached(today);
        releasePending(payload);
      } else if (wasRejected(failure)) {
        if (releasePending(payload)) setError(analysisErrorMessage(failure));
      } else if (failure instanceof MiningSubmissionNotSent) {
        try {
          const saved = readPendingSubmission(userId);
          if (saved && saved.requestKey !== payload.requestKey) setPending(saved);
          else if (releasePending(payload)) setError('Could not save the submission in this browser. Try again.');
        } catch { /* Retain the lock when the pending key cannot be verified. */ }
      }
    } finally {
      busy.current = false;
      if (isCurrent()) setSubmitting(false);
    }
  };

  const confirm = () => {
    if (!selected || !openConfirmation || today !== storeToday() || busy.current || acknowledged.current) return;
    setConfirmationSnapshotId(null);
    if (!globalThis.crypto?.randomUUID) {
      setError('A secure connection is required to submit an analysis. Open PASPM using HTTPS or contact System Admin.');
      return;
    }
    void submit({ requestKey: crypto.randomUUID(), snapshotId: selected.snapshotId });
  };

  // The saved request keeps its key, so the Backend returns the first request instead of starting a second one.
  const tryAgain = () => { if (pending) void submit(pending); };

  const viewHistory = () => {
    setRevision(current => current + 1);
    onHistory();
  };

  const newAnalysis = () => {
    if (pending && !releasePending(pending)) return;
    setReceipt(null);
    setError('');
    acknowledged.current = false;
    onNew?.();
  };

  return <section hidden={hidden} aria-labelledby="mining-submit-title" className="rounded-2xl border border-[#E7E2D8] bg-white p-5 sm:p-6">
    <h2 id="mining-submit-title" className="text-lg font-semibold">Run Analysis</h2>
    {selected
      ? <p className="mt-2 flex items-center gap-2 text-sm font-medium text-[#1E3A2F]"><CircleCheck size={16} aria-hidden="true" className="shrink-0 text-[#356B54]" />Snapshot #{selected.snapshotId} selected</p>
      : <p className="mt-2 text-sm text-[#6D7974]">Select a snapshot below.</p>}
    <p className="mt-1 text-sm text-[#6D7974]">Minimum Utility is managed by System Admin.</p>
    <form onSubmit={event => { event.preventDefault(); if (canRun && !busy.current && !acknowledged.current) setConfirmationSnapshotId(selected.snapshotId); }} className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#E7E2D8] pt-4">
      {limitReached && !submitting ? <>
        <p role="alert" className="min-w-0 flex-[1_1_14rem] text-sm text-amber-800">Daily limit reached. You can run another analysis tomorrow.</p>
        <button type="submit" disabled className="ml-auto inline-flex min-h-10 w-36 shrink-0 cursor-not-allowed items-center justify-center whitespace-nowrap rounded-xl border border-gray-200 bg-gray-100 px-4 py-2.5 text-sm font-semibold text-gray-500">Run Analysis</button>
      </> : <>
        <p className="text-sm text-[#6D7974]">Daily limit: {DAILY_ANALYSIS_LIMIT} analysis requests</p>
        {receipt ? <button type="button" className={miningPrimaryButton + ' ml-auto'} onClick={newAnalysis}>New Analysis</button>
          : waitingForOutcome ? null
          : <button type="submit" disabled={!canRun} aria-busy={submitting} className={miningPrimaryButton + ' ml-auto w-36 min-h-10 whitespace-nowrap'}>
            {submitting ? <><Loader2 aria-hidden="true" className="mr-1.5 h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none" />Submitting...</> : 'Run Analysis'}
          </button>}
      </>}
    </form>
    {openConfirmation && <SessionDialog title="Confirm Analysis" onCancel={() => setConfirmationSnapshotId(null)}><p>Start an analysis using Snapshot #{confirmationSnapshotId}?</p><p className="mt-2">READY snapshots are checked before analysis starts. Acceptance does not guarantee completion.</p><div className="mt-4 flex flex-wrap justify-end gap-2"><button type="button" className={miningButton} onClick={() => setConfirmationSnapshotId(null)}>Cancel</button><button type="button" className={miningPrimaryButton} onClick={confirm}>Confirm Run</button></div></SessionDialog>}
    {waitingForOutcome && !receipt && <div className="mt-3 flex flex-wrap items-center gap-3">
      <p role="status" className="text-sm text-[#6D7974]">{restored.error || 'Submission not confirmed.'}</p>
      {!limitReached && <div className="ml-auto flex flex-wrap gap-2">
        <button type="button" className={miningButton} onClick={viewHistory}>View Analysis History</button>
        {pending && <button type="button" className={miningPrimaryButton} onClick={tryAgain}>Try again</button>}
      </div>}
    </div>}
    {error && !submitting && (!waitingForOutcome || receipt) && <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
  </section>;
}

// This is a Frontend business restriction, independent of Backend capabilities.
export function MiningSubmissionPanel(props: Parameters<typeof MerchandiserSubmissionPanel>[0]) {
  if (props.user.role !== 'Merchandiser') return null;
  return <MerchandiserSubmissionPanel {...props} />;
}
