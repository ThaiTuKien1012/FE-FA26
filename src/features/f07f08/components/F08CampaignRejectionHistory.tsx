import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatDateTime } from '../../../utils/dateTime';
import { f07f08Api, type CampaignRejection } from '../f07f08.api';

type HistoryState = { status: 'loading' | 'error' } | { status: 'success'; records: CampaignRejection[] };

export function F08CampaignRejectionHistory({ campaignId, campaignName, latest, onClose }: {
  campaignId: number; campaignName: string; latest?: CampaignRejection | null; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [history, setHistory] = useState<HistoryState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => { element?.close(); };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setHistory({ status: 'loading' });
    void f07f08Api.rejections(campaignId, controller.signal)
      .then(records => {
        if (!controller.signal.aborted) setHistory({ status: 'success', records });
      })
      .catch(() => {
        if (!controller.signal.aborted) setHistory({ status: 'error' });
      });
    return () => controller.abort();
  }, [campaignId, attempt]);

  const records = history.status === 'success' ? history.records : latest ? [latest] : [];

  return <dialog ref={dialog} className="f07-modal f07-panel f08-history-dialog" aria-labelledby="f08-rejection-history-title"
    onCancel={event => { event.preventDefault(); onClose(); }}>
    <header className="f07-panel-heading">
      <div>
        <h2 id="f08-rejection-history-title">Rejection history</h2>
        <p className="f07-muted">{campaignName}</p>
      </div>
      <button type="button" autoFocus className="f07-icon-button" aria-label="Close rejection history" onClick={onClose}>
        <X size={18} aria-hidden="true" />
      </button>
    </header>
    <div className="f08-history-scroll">
      {records.length > 0 && <ol className="divide-y divide-[var(--hupm-border)]">
        {records.map(record => <li key={record.historyId} className="py-3">
          <p className="whitespace-pre-wrap [overflow-wrap:anywhere] text-sm">{record.feedback}</p>
          <p className="f07-muted mt-2">
            <time dateTime={record.occurredAt}>{formatDateTime(record.occurredAt, 'Asia/Ho_Chi_Minh', true)} ICT</time>
            {' · '}Store Admin #{record.actorId}
            {' · '}Campaign version {record.campaignVersion}
            {' · '}Layout #{record.layoutId}, revision {record.layoutVersion}
          </p>
        </li>)}
      </ol>}
      {history.status === 'loading' && <p className="f07-muted" role="status">Loading rejection history…</p>}
      {history.status === 'error' && <div className="f07-actions">
        <p className="f07-alert" role="alert">Could not load rejection history.</p>
        <button type="button" className="f07-button" onClick={() => setAttempt(value => value + 1)}>Retry history</button>
      </div>}
      {history.status === 'success' && records.length === 0 && <p className="f07-muted">This campaign has no rejection feedback.</p>}
    </div>
  </dialog>;
}
