import type { Industry } from '../../storeManagement/storeManagement.api';

/** The picture of a Store without its own banner. The grocery bag fits food Stores only. */
export function defaultStoreImage(industry: Industry | undefined): string {
  return industry === undefined || industry === 'FOOD_BEVERAGE'
    ? '/images/customer-home/fresh/freshora-grocery-bag.webp' : '/images/customer-home/store-default.svg';
}
