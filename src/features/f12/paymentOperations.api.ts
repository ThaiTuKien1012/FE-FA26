import { authService } from '../../services/authService';
import { readInt64Json } from '../customer/customer.api';

export type PaymentAccount = {
  configured: boolean;
  bankCode: string | null;
  accountNumber: string | null;
  accountName: string | null;
  version: string;
};
export type ReconciliationEvent = {
  eventId: string;
  status: string;
  direction: string;
  amount: number;
  receivedAt: string;
  transferReference: string | null;
};
export type ReconciliationDecision = {
  resolution: 'ACKNOWLEDGED' | 'DISMISSED';
  reason: string;
  reference?: string;
};
export type RefundRecord = {
  refundId: string;
  orderId: string;
  amount: number;
  reason: string;
  reference: string;
  createdAt: string;
};

export class PaymentOperationError extends Error {
  constructor(readonly status: number | null, readonly code?: string) {
    super('Payment operation failed');
  }
}

type Transport = (url: string, init?: RequestInit) => Promise<Response>;

async function read<T>(transport: Transport, path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try { response = await transport(path, init); }
  catch { throw new PaymentOperationError(null); }
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new PaymentOperationError(response.status, typeof body?.code === 'string' ? body.code : undefined);
  }
  if (response.status === 204 || !response.headers.get('content-type')?.includes('json')) {
    const body = await response.text();
    if (!body) return undefined as T;
    try { return readInt64Json(body) as T; }
    catch { throw new PaymentOperationError(502); }
  }
  try { return readInt64Json(await response.text()) as T; }
  catch { throw new PaymentOperationError(502); }
}

function reconciliationRoot(scope: 'store' | 'system') {
  return `/api/${scope}/payments/reconciliation`;
}

export function createPaymentOperationsApi(transport: Transport) {
  return {
    account: () => read<PaymentAccount>(transport, '/api/store/payments/sepay/account'),
    saveAccount: (value: { bankCode: string; accountNumber: string; accountName: string }) =>
      read<PaymentAccount>(transport, '/api/store/payments/sepay/account', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value),
      }),
    refund: (orderId: string, value: { amount: number; reason: string; reference: string }, key: string) =>
      read<RefundRecord>(transport, `/api/store/orders/${encodeURIComponent(orderId)}/refunds`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key }, body: JSON.stringify(value),
      }),
    reconciliation: (scope: 'store' | 'system', page = 0, pageSize = 20, signal?: AbortSignal) =>
      read<ReconciliationEvent[]>(transport, `${reconciliationRoot(scope)}?${new URLSearchParams({ page: String(page), pageSize: String(pageSize) })}`, { signal }),
    resolve: (scope: 'store' | 'system', eventId: string, decision: ReconciliationDecision, key: string) =>
      read<void>(transport, `${reconciliationRoot(scope)}/${encodeURIComponent(eventId)}/resolve`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key }, body: JSON.stringify(decision),
      }),
  };
}

export function paymentOperationMessage(error: unknown): string {
  if (!(error instanceof PaymentOperationError)) return 'Could not connect. Refresh before trying again.';
  if (error.status === 401) return 'Sign in again to continue.';
  if (error.status === 403) return 'Your account cannot perform this action.';
  if (error.status === 404) return 'This payment record was not found.';
  if (error.status === 409) return 'This payment record changed. Refresh and review it before trying again.';
  if (error.status === 400) return 'Check the entered values and try again.';
  return 'The result is uncertain. Refresh before trying again.';
}

export const paymentOperationsApi = createPaymentOperationsApi((url, init) => authService.request(url, init));
