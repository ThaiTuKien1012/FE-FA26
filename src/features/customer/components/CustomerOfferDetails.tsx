import type { PromotionOffer } from '../customer.types';
import { formatCustomerMoney as money } from '../customerMoney';
import { formatDateTime } from '../../../utils/dateTime';
import '../customer-offer.css';

const vietnamTime = (instant: string) => formatDateTime(instant, 'Asia/Ho_Chi_Minh');

/** The values the API returned for an active offer, next to its promotional price. Nothing without an offer. */
export function CustomerOfferDetails({ offer }: { offer?: PromotionOffer | null }) {
  if (!offer) return null;
  return <div className="customer-offer" lang="en" data-offer>
    <p><b>Standard price</b> <s>{money(offer.referencePrice)}</s></p>
    <p><b>Discount</b> <em>−{money(offer.discountAmount)}</em></p>
    <p className="customer-offer-period"><b>Offer period</b> <time dateTime={offer.startsAt}>{vietnamTime(offer.startsAt)}</time> – <time dateTime={offer.endsAt}>{vietnamTime(offer.endsAt)}</time> (Vietnam time)</p>
  </div>;
}
