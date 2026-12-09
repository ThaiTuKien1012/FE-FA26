/**
 * One place for the "this Store has no transaction data" guidance of the merchandising screens (F03, F05, F06, F07/F08, F11).
 * The backend answers 400 with one of two messages when the Store has no usable sales data; the screens that have no such error
 * ask F04 for the first page of transactions instead.
 */
export const NO_TRANSACTION_DATA_TEXT = 'This store has no transaction data yet. Import sales transactions to start.';

const BACKEND_MESSAGES = [
  'no eligible transaction items in the selected range', // POST /api/utility/preview and /snapshots
  'a campaign requires a nonempty ready utility snapshot', // POST /api/campaigns
];

export function isNoTransactionDataMessage(text: string | null | undefined): boolean {
  const lower = (text ?? '').toLowerCase();
  return BACKEND_MESSAGES.some(message => lower.includes(message));
}

export type TransactionDataState = 'loading' | 'unknown' | 'none' | 'some';

/** `page` is the first page of GET /api/transactions; `failed` means that read failed (then nothing is claimed). */
export function transactionDataState(page: { totalElements: number } | null | undefined, failed = false): TransactionDataState {
  if (failed) return 'unknown';
  if (!page) return 'loading';
  return page.totalElements === 0 ? 'none' : 'some';
}
