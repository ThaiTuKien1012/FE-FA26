import type { Industry } from '../storeManagement/storeManagement.api';
export type Availability = 'AVAILABLE' | 'OUT_OF_STOCK';
/** `industry` only affects customer presentation; an older backend omits it. */
export type StoreSummary = { storeSlug: string; name: string; industry?: Industry; iconUrl: string | null; bannerUrl: string | null };
export type PromotionOffer = {
  referencePrice: number;
  discountAmount: number;
  promotionalPrice: number;
  startsAt: string;
  endsAt: string;
};
export type StoreProduct = {
  productId: number;
  name: string;
  description: string | null;
  imageUrl: string | null;
  unit: string;
  sellingPrice: number;
  promotion?: PromotionOffer | null;
  category: { categoryId: number; name: string } | null;
  availability: Availability;
};
export type Placement = {
  type: 'BUNDLE' | 'CROSS_SELL' | 'FBT' | 'BANNER' | 'EXPIRY' | 'SEASONAL' | 'PROMOTION';
  blockNo: number;
  startPosition: number;
  products: StoreProduct[];
  bundleKey?: string;
  interactionKey?: string;
  promotion?: PromotionOffer | null;
  /** CROSS_SELL anchor (BE DEC-20261130-05). Older backends omit it; absent and null mean "no single anchor". */
  anchorProductId?: number | null;
};
export type PlacedProduct = { product: StoreProduct; placement: Placement };
export type InteractionEventType = 'CLICK' | 'ADD_TO_CART_CLICK';
export type InteractionRequest = {
  interactionId: string;
  eventType: InteractionEventType;
  interactionKey: string;
  productId?: number;
};
export type HighlightKey = 'PUSH_PRIORITY' | 'SEASONAL' | 'NEW_ARRIVALS';
export type Highlight = { key: HighlightKey; products: StoreProduct[] };
export type StoreHome = {
  personalisation?: true;
  store: StoreSummary;
  campaignName: string | null;
  fallbackType: 'DEFAULT_CATALOG' | null;
  zones: { name: string; placements: Placement[] }[];
  catalog: { categoryId: number | null; name: string; products: StoreProduct[] }[];
  /** Cold-start highlights (F09). Present only with the default catalogue; older backends omit it, so treat it as []. */
  highlights?: Highlight[];
};
export type ProductQuery = {
  search?: string;
  categoryId?: number;
  page?: number;
  pageSize?: number;
  sortBy?: 'name' | 'sellingPrice';
  sortDirection?: 'asc' | 'desc';
};
export type StoreProductPage = { items: StoreProduct[]; page: number; pageSize: number; totalElements: number };

// The wire format is numeric int64. Store identifier and version lexemes as decimal strings.
export type CartLine = {
  itemId: string;
  productId: number;
  name: string | null;
  imageUrl: string | null;
  unit: string | null;
  quantity: number;
  unitPrice: number | null;
  discountAmount?: number;
  lineTotal: number | null;
  state: Availability | 'NO_LONGER_AVAILABLE';
  addedFromBundle?: boolean;
};
export type CartView = {
  cartId: string | null;
  store: StoreSummary;
  version: string;
  currency: 'VND';
  updatedAt: string | null;
  items: CartLine[];
  /** Already reduced by `savings`. Null when an item has no current price. */
  subtotal: number | null;
  savings?: number;
};
export type BundleComponent = { productId: number; requested: number; added: number };
export type BundleAddResult = { cart: CartView; components: BundleComponent[] };


export type PaymentMethod = 'PAY_AT_PICKUP' | 'SEPAY_TRANSFER';

export type PickupLocation = { name: string; address?: string | null; phone?: string | null };
export type OrderEvent = { status: string; time: string; actor: 'CUSTOMER' | 'STORE' | 'SYSTEM';
  reason?: 'OUT_OF_STOCK' | 'CUSTOMER_REQUEST' | 'NOT_COLLECTED' | 'PROBLEM' | 'OTHER' | null; note?: string | null };
export type OrderSummary = {
  method?: 'PICKUP' | 'DELIVERY';
  shippingFee?: number;
  firstProductName?: string;
  firstImageUrl?: string | null;
  productCount?: number;
  itemCount?: number;
  paymentMethod?: PaymentMethod;
  orderId: string;
  fulfillmentStatus: string;
  paymentStatus: string;
  totalAmount: number;
  createdAt: string;
  expiresAt: string;
  version: string;
};

export type CheckoutLine = {
  imageUrl?: string | null;
  productId: number;
  name: string;
  quantity: number;
  unitPrice: number;
  discountAmount: number;
  lineTotal: number;
};
export type CheckoutQuote = {
  deliveryEnabled?: boolean;
  method?: 'PICKUP'|'DELIVERY';
  deliveryAddress?: string;
  shippingFee?: number;
  distanceKm?: number;
  pickup?: PickupLocation;
  quoteId: string;
  cartVersion: string;
  currency: 'VND';
  quotedAt: string;
  expiresAt: string;
  items: CheckoutLine[];
  /** Already reduced by `savings`. */
  subtotal: number;
  savings: number;
  totalAmount: number;
};
export type PickupContact = { fullName: string; phone: string; email: string; note?: string | null };

export type OrderDetail = OrderSummary & {
  deliveryAddress?: string | null;
  distanceKm?: number | null;
  contact?: PickupContact | null;
  pickup?: PickupLocation;
  history?: OrderEvent[];
  currency: 'VND';
  subtotal: number;
  savings: number;
  paidAmount: number;
  items: CheckoutLine[];
};

export type PaymentView = {
  paymentMethod?: PaymentMethod;
  fulfillmentStatus?: string;
  qrUrl?: string | null;
  orderId: string;
  paymentStatus: string;
  attemptStatus: string | null;
  bankCode: string | null;
  accountNumber: string | null;
  accountName: string | null;
  amount: number | null;
  transferReference: string | null;
  transferDescription: string | null;
  createdAt: string | null;
  expiresAt: string | null;
};

export type Suggestion = { product: StoreProduct; level: number; reason: string; interactionKey?: string;
  reasonType?: 'BOUGHT_TOGETHER' | 'STORE_PICK' | 'SAME_CATEGORY' | 'BOUGHT_BEFORE';
  reasonName?: string; reasonCategory?: string; reasonCount?: number };
export type Suggestions = { forYou: Suggestion[]; buyAgain: Suggestion[] };

export type CategoryShelf = {
  categoryId: number | null;
  name: string | null;
  type: 'CATEGORY' | 'MORE_IN' | 'MORE_FROM_STORE' | 'CART';
  products: StoreProduct[];
};
