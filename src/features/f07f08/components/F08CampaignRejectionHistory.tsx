import { useEffect, useState } from 'react';
import { formatDateTime } from '../../../utils/dateTime';
import { f07f08Api, type CampaignRejection } from '../f07f08.api';

type HistoryState = { status: 'loading' | 'error' } | { status: 'success'; records: CampaignRejection[] };

export function F08CampaignRejectionHistory({ campaignId, version, hideEmpty = false, collapsed = false }: { campaignId: number; version: number; hideEmpty?: boolean; collapsed?: boolean }) {
  const [history, setHistory] = useState<HistoryState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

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
  }, [campaignId, version, attempt]);

  if (hideEmpty && (history.status === 'loading' || (history.status === 'success' && history.records.length === 0))) return null;

  const historyPanel = <section className="f07-panel f07-campaign-card col-span-full" aria-labelledby="f08-rejection-history-title">
    <h2 id="f08-rejection-history-title" tabIndex={-1}>Rejection history</h2>
    {history.status === 'loading' && <p className="f07-muted" role="status">Loading rejection history…</p>}
    {history.status === 'error' && <div className="f07-actions mt-3">
      <p className="f07-alert" role="alert">Could not load rejection history.</p>
      <button type="button" className="f07-button" onClick={() => setAttempt(value => value + 1)}>Retry history</button>
    </div>}
    {history.status === 'success' && (history.records.length === 0
      ? <p className="f07-muted">This campaign has no rejection feedback.</p>
      : <ol className="mt-3 divide-y divide-[var(--hupm-border)]">
        {history.records.map((record, index) => <li key={record.historyId} className="py-3">
          {index === 0 && <h3 className="!mt-0">Latest rejection feedback</h3>}
          <p className="whitespace-pre-wrap [overflow-wrap:anywhere] text-sm">{record.feedback}</p>
          <p className="f07-muted mt-2">
            <time dateTime={record.occurredAt}>{formatDateTime(record.occurredAt, 'Asia/Ho_Chi_Minh', true)} ICT</time>
            {' · '}Campaign version {record.campaignVersion}
            {' · '}Layout #{record.layoutId}, revision {record.layoutVersion}
          </p>
        </li>)}
      </ol>)}
  </section>;
  return collapsed && history.status === 'success' && history.records.length > 0
    ? <details className="f07-panel f08-live-reports"><summary>Past feedback</summary>{historyPanel}</details>
    : historyPanel;
}
