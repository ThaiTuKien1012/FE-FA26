import { useTranslate } from '../../../i18n/LanguageProvider';
import type { PromotionOffer } from '../customer.types';
import { formatCustomerMoney as money } from '../customerMoney';
import { formatDateTime } from '../../../utils/dateTime';
import '../customer-offer.css';

const vietnamTime = (instant: string) => formatDateTime(instant, 'Asia/Ho_Chi_Minh');

/** The values the API returned for an active offer, next to its promotional price. Nothing without an offer. */
export function CustomerOfferDetails({ offer }: { offer?: PromotionOffer | null }) {
  const t = useTranslate();
  if (!offer) return null;
  return <div className="customer-offer" data-offer>
    <p><b>{t('offer.standardPrice')}</b> <s>{money(offer.referencePrice)}</s></p>
    <p><b>{t('common.discount')}</b> <em>−{money(offer.discountAmount)}</em></p>
    <p className="customer-offer-period"><b>{t('offer.period')}</b> <time dateTime={offer.startsAt}>{vietnamTime(offer.startsAt)}</time> – <time dateTime={offer.endsAt}>{vietnamTime(offer.endsAt)}</time> {t('offer.vietnamTime')}</p>
  </div>;
}
