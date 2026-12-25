import { amountsWithDiscount } from '../../../utils/money';
import { formatCustomerMoney as money } from '../customerMoney';

/** "Before discount" and "Discount" rows that go above the amount to pay. Nothing when there is no discount. */
export function CustomerAmountRows({ subtotal, savings, className, english = true }: {
  subtotal: number | null | undefined; savings?: number | null; className?: string; english?: boolean;
}) {
  const amounts = amountsWithDiscount(subtotal, savings);
  if (!amounts || amounts.discount <= 0) return null;
  return <>
    <div className={className}><span>{english ? 'Before discount' : 'Trước giảm giá'}</span> <strong>{money(amounts.before)}</strong></div>
    <div className={className}><span>{english ? 'Discount' : 'Giảm giá'}</span> <strong>−{money(amounts.discount)}</strong></div>
  </>;
}
