import type { AuthUser } from '../../services/authService';
import { customerApi } from './customer.api';
import type { InteractionEventType, Placement } from './customer.types';

export type InteractionSource = {
  storeSlug: string;
  placementType: Placement['type'];
  interactionKey: string;
  productId?: number;
};

const supportedTypes = new Set<Placement['type']>(['BANNER', 'BUNDLE', 'CROSS_SELL', 'FBT']);

export function placementInteractionSource(storeSlug: string | null, placement: Placement | undefined,
  productId?: number): InteractionSource | undefined {
  if (!storeSlug || !placement || !supportedTypes.has(placement.type) || typeof placement.interactionKey !== 'string'
    || !placement.interactionKey) return;
  if (productId === undefined && placement.type !== 'BUNDLE') return;
  if (productId !== undefined && !placement.products.some(product => product.productId === productId)) return;
  return { storeSlug, placementType: placement.type, interactionKey: placement.interactionKey, ...(productId === undefined ? {} : { productId }) };
}

export type OpenCustomerProduct = (id: number, source?: InteractionSource) => void;
export type OpenCustomerBundle = (blockNo: number, source?: InteractionSource) => void;

export function recordCustomerInteraction(user: AuthUser | null | undefined, eventType: InteractionEventType,
  source: InteractionSource | undefined): void {
  if (!source || (user && user.role !== 'End-Customer')
    || (source.placementType === 'BANNER' && eventType === 'ADD_TO_CART_CLICK')) return;
  // The event is created by this handler and remains independent of navigation and cart writes.
  void Promise.resolve().then(() => customerApi.recordInteraction(source.storeSlug, {
    interactionId: globalThis.crypto.randomUUID(), eventType, interactionKey: source.interactionKey,
    ...(source.productId === undefined ? {} : { productId: source.productId }),
  }, Boolean(user))).catch(() => {});
}
