import { useTranslate } from '../../../i18n/LanguageProvider';
import { amountsWithDiscount } from '../../../utils/money';
import { useCustomerMoney } from '../customerMoney';

/** "Before discount" and "Discount" rows that go above the amount to pay. Nothing when there is no discount. */
export function CustomerAmountRows({ subtotal, savings, className }: {
  subtotal: number | null | undefined; savings?: number | null; className?: string;
}) {
  const t = useTranslate();
  const money = useCustomerMoney();
  const amounts = amountsWithDiscount(subtotal, savings);
  if (!amounts || amounts.discount <= 0) return null;
  return <>
    <div className={className}><span>{t('common.beforeDiscount')}</span> <strong>{money(amounts.before)}</strong></div>
    <div className={className}><span>{t('common.discount')}</span> <strong>−{money(amounts.discount)}</strong></div>
  </>;
}
