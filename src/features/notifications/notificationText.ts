import type { Translate } from '../../i18n/translate';
import type { NotificationItem } from './inbox';

const customerTypes = ['ORDER_OUT_FOR_DELIVERY','ORDER_DELIVERED','ORDER_CREATED', 'ORDER_PREPARING', 'ORDER_READY', 'ORDER_COMPLETED', 'ORDER_CANCELLED', 'ORDER_EXPIRED',
  'PAYMENT_REQUIRED', 'ORDER_PAYMENT_SUCCEEDED'] as const;

/**
 * The server writes English. A Vietnamese page words the customer's own events from their type and order number;
 * anything else keeps the server's words, marked as English for screen readers.
 */
export function notificationText(row: NotificationItem, t: Translate): { title: string; message: string; lang?: 'en' } {
  const { title, message } = row;
  if (t.language === 'en') return { title, message };
  if (row.type === 'ORDER_PAID_CANCELLED' && row.entityType === 'ORDER') {
    const phone = message.match(/ [+(0-9][0-9 ().+-]*$/)?.[0] ?? '';
    return {title:t('notice.ORDER_CANCELLED'), message:t('delivery.cancelPaid') + phone};
  }
  const type = customerTypes.find(value => value === row.type);
  if (!type || row.entityType !== 'ORDER' || row.entityId === null) return { title, message, lang: 'en' };
  return { title: t(`notice.${type}`), message: t(`notice.${type}.text`, { id: row.entityId }) };
}
