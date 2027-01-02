import { BANK_TRANSFER_ENABLED } from '../../config/features';
import type { AuthUser } from '../../services/authService';
import type { ActiveNavScreen } from '../../types/mining';
import type { SystemRole } from '../../types/users';
import { getPathForScreen } from '../../utils/navigationRouter';
import { customerOrdersPath } from '../customer/customerRoutes';
import { systemScreenUrl } from '../f05/f05.navigation';
import { storeOrdersPath } from '../f12/storeOrders.model';
import type { NotificationItem } from './inbox';

type Destination = 'history' | 'payments' | 'settings' | 'snapshot' | 'snapshots' | 'analysis'
  | 'expiry' | 'campaign' | 'storeOrder' | 'order';
type Group = 'error' | 'payment' | 'settings' | 'snapshot' | 'analysis' | 'expiry' | 'campaign' | 'order';
type Rule = { roles: readonly SystemRole[]; entity: string; target: Destination; group: Group };

const merchant = ['Merchandiser'] as const;
const store = ['Store Admin'] as const;
const customerOrder = { roles: ['End-Customer'], entity: 'ORDER', target: 'order', group: 'order' } as const;
const storeOrder = { roles: store, entity: 'ORDER', target: 'storeOrder', group: 'order' } as const;
const analysis = { roles: merchant, entity: 'MINING_REQUEST', target: 'analysis', group: 'analysis' } as const;

export const events = {
  ANALYSIS_SYSTEM_ERROR: { roles: ['System Admin'], entity: 'MINING_REQUEST', target: 'history', group: 'error' },
  PAYMENT_RECONCILIATION_REQUIRED: { roles: ['System Admin', 'Store Admin'], entity: 'RECONCILIATION_EVENT', target: 'payments', group: 'payment' },
  PRIORITY_STRENGTH_UPDATED: { roles: merchant, entity: 'LAMBDA_POLICY', target: 'settings', group: 'settings' },
  SNAPSHOT_COMPLETED: { roles: merchant, entity: 'SNAPSHOT', target: 'snapshot', group: 'snapshot' },
  SNAPSHOT_FAILED: { roles: merchant, entity: 'SNAPSHOT', target: 'snapshots', group: 'snapshot' },
  MINING_COMPLETED: analysis,
  MINING_FAILED: analysis,
  PRODUCT_EXPIRING_SOON: { roles: [...merchant, ...store], entity: 'INVENTORY_BATCH', target: 'expiry', group: 'expiry' },
  STORE_WEIGHTS_UPDATED: { roles: store, entity: 'UTILITY_CONFIG', target: 'settings', group: 'settings' },
  CAMPAIGN_ACTIVATED: { roles: store, entity: 'CAMPAIGN', target: 'campaign', group: 'campaign' },
  STORE_ORDER_CREATED: storeOrder,
  STORE_ORDER_PAID: { ...storeOrder, group: 'payment' },
  ORDER_CREATED: customerOrder,
  ORDER_PREPARING: customerOrder,
  ORDER_OUT_FOR_DELIVERY: customerOrder,
  ORDER_DELIVERED: customerOrder,
  ORDER_PAID_CANCELLED: customerOrder,
  ORDER_READY: customerOrder,
  PAYMENT_REQUIRED: { ...customerOrder, group: 'payment' },
  ORDER_PAYMENT_SUCCEEDED: { ...customerOrder, group: 'payment' },
  ORDER_COMPLETED: customerOrder,
  ORDER_CANCELLED: customerOrder,
  ORDER_EXPIRED: customerOrder,
} satisfies Record<string, Rule>;

export function eventRule(type: string): Rule | undefined {
  return Object.hasOwn(events, type) ? events[type as keyof typeof events] : undefined;
}

export function notificationPath(row: NotificationItem, user: AuthUser): string | null {
  const rule = eventRule(row.type);
  if (!rule || !rule.roles.includes(user.role) || row.entityType !== rule.entity) return null;
  const { storeId, entityId: id } = row;
  if (user.role === 'Store Admin' || user.role === 'Merchandiser') {
    const globalPolicy = row.type === 'PRIORITY_STRENGTH_UPDATED' && storeId === null;
    if (!user.storeId || (!globalPolicy && user.storeId !== storeId)) return null;
  }
  const allowed = (screen: ActiveNavScreen) => user.allowedScreens.includes(screen);
  const path = (screen: ActiveNavScreen, query = '') => allowed(screen) ? getPathForScreen(screen) + query : null;
  // F03, F05 and F11 reject unsafe numeric IDs. Fall back to their lists without rounding.
  const numeric = id && BigInt(id) <= BigInt(Number.MAX_SAFE_INTEGER) ? id : null;
  switch (rule.target) {
    case 'history': {
      const params = new URLSearchParams();
      if (storeId) params.set('storeId', String(storeId));
      if (storeId && numeric) params.set('requestId', numeric);
      return allowed('admin-mining-history') ? systemScreenUrl('admin-mining-history', params.toString()) : null;
    }
    case 'payments':
      if (!BANK_TRANSFER_ENABLED || (user.role === 'System Admin' && (storeId !== null || row.storeSlug !== null))) return null;
      return path('payment-operations', id ? '?eventId=' + id : '');
    case 'settings': return path('f03-configuration');
    case 'snapshot':
      return numeric && BigInt(numeric) <= 2147483647n && allowed('f03-snapshot-detail')
        ? path('f03-snapshot-detail', '?id=' + numeric) : path('f03-snapshots');
    case 'snapshots': return path('f03-snapshots');
    case 'analysis': return path('f05-mining', '?view=history' + (numeric ? '&requestId=' + numeric : ''));
    case 'expiry': return path('f03-product-scores', '?batches=due');
    case 'campaign': return path('f11-dashboard', numeric ? '?campaignId=' + numeric : '');
    case 'storeOrder': return allowed('store-orders') ? storeOrdersPath(0, id) : null;
    case 'order': return allowed('customer-orders') ? customerOrdersPath(row.storeSlug, id) : null;
  }
}

export function openNotification(path: string) {
  window.history.pushState({ fromNotification: crypto.randomUUID() }, '', path);
  window.scrollTo(0, 0);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

// Keep ordinary deep links and their existing error/retry behaviour intact.
export function returnToListIfMissing(error: unknown, list: string) {
  if (!error || typeof error !== 'object' || !('status' in error) || (error.status !== 404 && error.status !== 403)
    || typeof window === 'undefined' || !window.history.state?.fromNotification) return false;
  window.history.replaceState({}, '', list);
  window.dispatchEvent(new PopStateEvent('popstate'));
  return true;
}
