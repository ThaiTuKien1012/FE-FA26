const wholeDong = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });

/** Round currency for display only. Intl's default halfExpand implements HALF_UP. */
export function formatWholeVnd(value: number): string {
  return `${wholeDong.format(value)} ₫`;
}
