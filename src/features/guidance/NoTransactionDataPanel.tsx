import { useEffect, useState, type ReactNode } from 'react';
import { Database } from 'lucide-react';
import { authService } from '../../services/authService';
import { getPathForScreen } from '../../utils/navigationRouter';
import { f04Api } from '../f04/f04.api';
import { NO_TRANSACTION_DATA_TEXT, transactionDataState, type TransactionDataState } from './noTransactionData';

export function openTransactionImport() {
  window.history.pushState({ screen: 'f04-import-transactions' }, '', getPathForScreen('f04-import-transactions'));
  window.dispatchEvent(new PopStateEvent('popstate'));
}

/** Whether the Store has any transaction (first page of F04, readable by Store Admin and Merchandiser). Claims nothing on failure. */
export function useTransactionData(enabled = true): TransactionDataState {
  const [state, setState] = useState<TransactionDataState>('loading');
  const role = authService.getCurrentUser()?.role;
  const allowed = enabled && (role === 'Store Admin' || role === 'Merchandiser'); // other roles have no Store and cannot read F04
  useEffect(() => {
    if (!allowed) { setState('unknown'); return; }
    let live = true;
    f04Api.listTransactions({ pageSize: 1 })
      .then(page => { if (live) setState(transactionDataState(page)); })
      .catch(() => { if (live) setState(transactionDataState(null, true)); });
    return () => { live = false; };
  }, [allowed]);
  return state;
}

/**
 * Shown in place of an empty-state message. The F04 read happens only when this is rendered (an empty list), so normal loads
 * add no request; while it loads, or if it fails, the original message is shown and nothing is claimed.
 */
export function NoTransactionDataOr({ children }: { children: ReactNode }) {
  return useTransactionData() === 'none' ? <NoTransactionDataPanel /> : <>{children}</>;
}

/** The guidance panel. Only a Store Admin can import, so other roles get the same text without the button. */
export function NoTransactionDataPanel({ onImport = openTransactionImport }: { onImport?: () => void }) {
  const canImport = authService.getCurrentUser()?.role === 'Store Admin';
  return <div role="status" data-guidance="no-transaction-data" className="flex flex-wrap items-center gap-4 rounded-xl border border-dashed border-[#cdded3] bg-[#f3f8f4] p-5 text-sm text-[#254f3a]">
    <Database aria-hidden="true" className="h-6 w-6 shrink-0" />
    <div className="min-w-0 flex-1"><p className="font-semibold">{NO_TRANSACTION_DATA_TEXT}</p>
      {!canImport && <p className="mt-1 text-[#436858]">A Store Admin can import the transactions.</p>}</div>
    {canImport && <button type="button" onClick={onImport} className="rounded-xl bg-[#1e3a2f] px-4 py-2.5 font-semibold text-white hover:bg-[#2d604a]">Import transactions</button>}
  </div>;
}
