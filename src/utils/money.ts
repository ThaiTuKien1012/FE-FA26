const wholeDong = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });

/** Round currency for display only. Intl's default halfExpand implements HALF_UP. */
export function formatWholeVnd(value: number): string {
  return `${wholeDong.format(value)} ₫`;
}

/**
 * Amounts to show for a cart, quote or order. The API `subtotal` is already reduced by `savings`, so the
 * amount before discount is their sum. It is built from the rounded parts: what people see always adds up.
 */
export function amountsWithDiscount(subtotal: number | null | undefined, savings?: number | null) {
  if (subtotal == null) return null;
  const toPay = Math.round(subtotal), discount = Math.round(savings ?? 0);
  return { before: toPay + discount, discount, toPay };
}
