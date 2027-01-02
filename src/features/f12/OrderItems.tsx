import type { CheckoutLine } from '../customer/customer.types';
import { orderDiscount, orderMoney } from './orderAmounts.format';

interface OrderItemsProps {
  items: readonly CheckoutLine[];
}

export function OrderItems({ items }: OrderItemsProps) {
  return (
    <section className="f12-detail-card">
      <h3 className="mb-4 text-lg font-semibold tracking-tight">Order Items</h3>
      <table className="f12-items-table" aria-label="Recorded order items" role="table">
        <thead>
          <tr>
            <th scope="col">Product</th>
            <th scope="col">Qty</th>
            <th scope="col">Unit price</th>
            <th scope="col">Discount</th>
            <th scope="col">Line total</th>
          </tr>
        </thead>
        <tbody>
          {items.map(item => (
            <tr key={item.productId}>
              <th scope="row">{item.name ?? '—'}</th>
              <td data-label="Qty">{item.quantity ?? '—'}</td>
              <td data-label="Unit price">{orderMoney(item.unitPrice)}</td>
              <td data-label="Discount">{orderDiscount(item.discountAmount)}</td>
              <td data-label="Line total">{orderMoney(item.lineTotal)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
