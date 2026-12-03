import { formatWholeVnd } from '../../utils/money';

export function formatCustomerMoney(value: number | null | undefined): string {
  return value == null ? 'Price unavailable' : formatWholeVnd(value);
}
