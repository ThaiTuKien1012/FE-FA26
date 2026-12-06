import type { RefObject } from 'react';
import { ArrowRight, X } from 'lucide-react';
import type { AuthUser } from '../../../services/authService';
import type { useCustomerCart } from '../hooks/useCustomerCart';
import { formatCustomerMoney } from '../customerMoney';
import { CustomerCartContents } from './CustomerCartContents';
import '../customer-cart-dialog.css';

export function CustomerCartDialog({ dialogRef, storeName, state, user, onLogin, onFullCart, english = true }: {
  dialogRef: RefObject<HTMLDialogElement | null>;
  storeName: string;
  state: ReturnType<typeof useCustomerCart>;
  user?: AuthUser | null;
  onLogin: () => void;
  onFullCart?: () => void;
  english?: boolean;
}) {
  const close = () => dialogRef.current?.close();
  return <dialog ref={dialogRef} aria-labelledby="customer-cart-title"
    className="fm-dialog fm-cart-dialog"
    onClick={event => { if (event.target === event.currentTarget) close(); }}>
    <div className="fm-cart-dialog-header">
      <div><h2 id="customer-cart-title">{english ? 'Your cart' : 'Giỏ hàng'} <span>{state.count}</span></h2><p>{storeName}</p></div>
      <button type="button" autoFocus onClick={close} aria-label={english ? 'Close cart' : 'Đóng giỏ hàng'} className="fm-cart-dialog-close"><X size={21} /></button>
    </div>
    <div className="fm-cart-dialog-body"><CustomerCartContents user={user} state={state} onLogin={onLogin} showSubtotal={false} compact english={english} /></div>
    <div className="fm-cart-dialog-footer">
      {state.cart && <div className="fm-cart-dialog-subtotal"><span>{english ? 'Subtotal' : 'Tạm tính'}</span><strong>{state.cart.subtotal === null ? (english ? 'Unavailable' : 'Chưa có giá') : formatCustomerMoney(state.cart.subtotal)}</strong></div>}
      {onFullCart && <button type="button" onClick={() => { close(); onFullCart(); }} className="fm-cart-dialog-full-cart">{english ? 'View full cart' : 'Mở trang giỏ hàng'}<ArrowRight size={18} /></button>}
    </div>
  </dialog>;
}
