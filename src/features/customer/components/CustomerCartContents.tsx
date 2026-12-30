import { CustomerAmountRows } from './CustomerAmountRows';
import { useCallback, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { Minus, Plus, ShoppingCart, Trash2 } from 'lucide-react';
import type { AuthUser } from '../../../services/authService';
import { placementInteractionSource, recordCustomerInteraction } from '../customerInteractions';
import { customerApi } from '../customer.api';
import { cartCrossSell } from '../customerRecommendationPlacements';
import { useCustomerResource } from '../hooks/useCustomerResource';
import { customerProductPrice, formatCustomerMoney as money } from '../customerMoney';
import type { useCustomerCart } from '../hooks/useCustomerCart';
import { useHeld } from '../hooks/useHeld';
import { ProductImage } from './CustomerMedia';
import { englishUnitLabel, unitLabel } from '../data/customerLocale';

const cartMessageEnglish: Record<string, string> = {
  'Giỏ hàng đã thay đổi. Hãy kiểm tra lại trước khi thực hiện lại.': 'Your cart has changed. Review it before trying again.',
  'Mỗi sản phẩm được thêm tối đa 99 đơn vị. Giỏ hàng chưa thay đổi.': 'You can add up to 99 of each item. Your cart was not changed.',
  'Sản phẩm không đủ tồn kho. Giỏ hàng chưa thay đổi.': 'Not enough stock is available. Your cart was not changed.',
  'Không thể thêm sản phẩm nào trong gói. Giỏ hàng chưa thay đổi.': 'This combo could not be added. Your cart was not changed.',
  'Gói sản phẩm đã thay đổi. Hãy kiểm tra lại cửa hàng.': 'This combo has changed. Please check the store again.',
  'Yêu cầu chưa hợp lệ.': 'This request could not be completed.',
  'Vui lòng đăng nhập để sử dụng giỏ hàng.': 'Sign in to use your cart.',
  'Tài khoản này không có quyền sử dụng giỏ hàng.': 'This account cannot use the cart.',
  'Không tìm thấy nội dung yêu cầu.': 'The requested item was not found.',
  'Không kết nối được. Vui lòng thử lại.': 'Could not connect. Please try again.',
  'Dịch vụ tạm thời không khả dụng. Vui lòng thử lại.': 'The service is temporarily unavailable. Please try again.',
  'Chưa xác nhận được kết quả. Hãy kiểm tra giỏ trước khi thử lại.': 'The result could not be confirmed. Check your cart before trying again.',
};

export function CustomerCartContents({ state, user, onLogin, showSubtotal = true, showSuggestions = true, onContinueShopping, compact = false, english = true }: {
  state: ReturnType<typeof useCustomerCart>;
  user?: AuthUser | null;
  onLogin: () => void;
  showSubtotal?: boolean;
  showSuggestions?: boolean;
  onContinueShopping?: () => void;
  compact?: boolean;
  english?: boolean;
}) {
  const [confirmClear, setConfirmClear] = useState(false);
  const storeSlug = state.cart?.store.storeSlug;
  const loadHome = useCallback((signal: AbortSignal) => !compact && showSuggestions && storeSlug ? customerApi.home(storeSlug, signal) : Promise.resolve(undefined), [compact, showSuggestions, storeSlug]);
  const home = useCustomerResource(loadHome);
  const crossSell = compact || !showSuggestions ? [] : cartCrossSell(home.data, state.cart?.items.map(item => item.productId) ?? []).slice(0, 4);
  // While a cart that is already on screen is being updated, nothing is added, removed or restyled until the answer.
  const updating = state.pending && state.cart !== null;
  const message = useHeld(state.message, updating);
  const needsReload = useHeld(state.needsReload, updating);
  const confirming = useHeld(confirmClear, updating);
  const locked = updating ? needsReload : state.blocked;
  // Buttons stay focusable meanwhile (aria-disabled, not disabled); their clicks are ignored.
  const busy = updating || undefined;
  // A button that just reached its limit keeps the focus until the customer leaves it.
  const [pressed, setPressed] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const focusNext = useRef<(number | string)[] | null>(null);
  const press = (event: MouseEvent, run: () => void, lines: string[] = []) => {
    if (state.pending) return;
    // Keyboard and screen reader clicks have no detail; only they need the focus looked after.
    focusNext.current = event.detail === 0 ? lines : null;
    run();
  };
  const lineIds = state.cart?.items.map(line => line.itemId) ?? [];
  // A new answer remounts the message, so the same error is announced again.
  const [answers, setAnswers] = useState(0);
  const [wasUpdating, setWasUpdating] = useState(updating);
  if (wasUpdating !== updating) {
    setWasUpdating(updating);
    if (!updating) setAnswers(count => count + 1);
  }
  useLayoutEffect(() => {
    const lines = focusNext.current;
    if (updating || !lines) return;
    focusNext.current = null;
    const active = document.activeElement as HTMLButtonElement | null;
    if (active && active !== document.body && !active.disabled) return;
    // The pressed control is gone: go to the same line, else its neighbour, else what the cart offers now.
    const find = (selector: string) => root.current?.querySelector<HTMLElement>(`${selector}:not(:disabled)`);
    const target = lines.map(id => find(`[data-item="${id}"] [data-cart-plus]`) ?? find(`[data-item="${id}"] .customer-cart-remove`)).find(Boolean)
      ?? find('[data-cart-reload]') ?? find('.customer-cart-empty button') ?? find('.customer-cart-clear-button')
      ?? root.current?.closest('dialog')?.querySelector<HTMLElement>('.fm-cart-dialog-close');
    target?.focus();
  }, [updating]);
  return (
      <div ref={root} className={`fm-cart-content ${compact ? 'fm-cart-content-compact' : ''}`} aria-busy={state.pending}>
        <p role="status" className="sr-only">{updating ? (english ? 'Updating your cart…' : 'Đang cập nhật giỏ hàng…') : ''}</p>
        {message && message !== 'Cart updated.' && <p key={answers} role="alert" className="customer-cart-message">{english ? cartMessageEnglish[message] ?? message : message}</p>}
        {state.pending && !state.cart && <p role="status" className="mb-3 text-xs text-[#65796d]">{english ? 'Loading your cart…' : 'Đang tải giỏ hàng…'}</p>}
        {state.signInRequired
          ? <button onClick={onLogin} className="text-xs font-semibold text-[#06494d] underline">{english ? 'Sign in' : 'Đăng nhập'}</button>
          : (updating ? needsReload : state.needsReload && !state.pending) && <button data-cart-reload aria-disabled={busy}
            onClick={event => press(event, () => void state.load(), lineIds)}
            className="text-xs font-semibold text-[#06494d] underline">{english ? 'Reload cart' : 'Tải lại giỏ hàng'}</button>}
        {!state.signInRequired && state.cart?.items.length === 0 && <div className="customer-cart-empty"><span><ShoppingCart size={24} strokeWidth={1.6} aria-hidden="true" /></span><h3>{english ? 'Your cart is empty.' : 'Giỏ hàng đang trống.'}</h3>{onContinueShopping && <button type="button" onClick={onContinueShopping}>{english ? 'Explore products' : 'Khám phá sản phẩm'}</button>}</div>}
        {!!state.cart?.items.length && <ul className="customer-cart-lines">
          {state.cart.items.map((line, index) => {
            const name = line.name ?? (english ? 'Product no longer available' : 'Sản phẩm không còn bán');
            const nearby = [line.itemId, lineIds[index + 1], lineIds[index - 1]].filter(Boolean);
            const atMinimum = line.quantity === 1;
            const atMaximum = line.quantity >= 99 || line.state !== 'AVAILABLE';
            const minus = `${line.itemId}:minus`;
            const plus = `${line.itemId}:plus`;
            return <li key={line.itemId} data-item={line.itemId} className="customer-cart-line">
              <div className="customer-cart-line-product">
                <span className="customer-cart-image"><ProductImage src={line.imageUrl} name={name} className="size-full object-contain" english={english} /></span>
                <div className="customer-cart-line-info">
                  <p className="break-words text-sm font-semibold">{name}</p>
                  <p className="text-xs text-[#65796d]">{money(line.unitPrice)}{line.unit ? ` / ${english ? englishUnitLabel(line.unit) : unitLabel(line.unit)}` : ''}</p>
                  {!!line.discountAmount && line.discountAmount > 0 && <p className="text-xs text-[#ad392e]">{english ? 'Discount' : 'Giảm giá'} −{money(line.discountAmount)}</p>}
                  {line.addedFromBundle && <p className="mt-1 text-xs text-[#06494d]">{english ? 'Added from a combo' : 'Thêm từ gói sản phẩm'}</p>}
                  {line.state !== 'AVAILABLE' && <p className="text-xs text-[#65796d]">{line.state === 'OUT_OF_STOCK' ? (english ? 'Out of stock' : 'Hết hàng') : (english ? 'No longer available' : 'Không còn bán')}</p>}
                </div>
              </div>
              <div className="customer-cart-line-actions">
                <div className="customer-cart-quantity">
                  <button type="button" className="p-2 disabled:opacity-40 data-[limit]:opacity-40" aria-label={`${english ? 'Decrease quantity of' : 'Giảm số lượng'} ${name}`}
                    disabled={locked || (atMinimum && pressed !== minus)} aria-disabled={atMinimum || busy} data-limit={atMinimum || undefined} onBlur={() => setPressed(null)}
                    onClick={event => { if (!atMinimum) press(event, () => { setPressed(minus); void state.mutate({ kind: 'quantity', itemId: line.itemId, quantity: line.quantity - 1 }); }, nearby); }}><Minus size={14} /></button>
                  <span className="min-w-5 text-center text-xs tabular-nums">{line.quantity}</span>
                  <button type="button" data-cart-plus className="p-2 disabled:opacity-40 data-[limit]:opacity-40" aria-label={`${english ? 'Increase quantity of' : 'Tăng số lượng'} ${name}`}
                    disabled={locked || (atMaximum && pressed !== plus)} aria-disabled={atMaximum || busy} data-limit={atMaximum || undefined} onBlur={() => setPressed(null)}
                    onClick={event => { if (!atMaximum) press(event, () => { setPressed(plus); void state.mutate({ kind: 'quantity', itemId: line.itemId, quantity: line.quantity + 1 }); }, nearby); }}><Plus size={14} /></button>
                </div>
                <button type="button" className="customer-cart-remove"
                  aria-label={`${english ? 'Remove' : 'Xóa'} ${name}`} disabled={locked} aria-disabled={busy}
                  onClick={event => press(event, () => void state.mutate({ kind: 'remove', itemId: line.itemId }), nearby)}><Trash2 size={16} /></button>
                {(!compact || line.quantity > 1) && <strong className="customer-cart-line-total">{money(line.lineTotal)}</strong>}
              </div>
            </li>;
          })}
        </ul>}
        {!!state.cart?.items.length && <div className={`customer-cart-clear-row ${compact ? 'is-compact' : ''}`}>
          {state.cart.items.some(line => line.quantity >= 99) && <p className="text-xs text-[#65796d]">{english ? 'Maximum 99 of each item.' : 'Tối đa 99 đơn vị mỗi sản phẩm.'}</p>}
          {!confirming ? <button type="button" disabled={locked} aria-disabled={busy} onClick={() => { if (!state.pending) setConfirmClear(true); }} className="customer-cart-clear-button"><Trash2 size={15} />{english ? 'Clear cart' : 'Xóa toàn bộ'}</button>
            : <div className="flex flex-wrap items-center gap-2" role="group" aria-label={english ? 'Confirm clearing cart' : 'Xác nhận xóa giỏ hàng'}>
              <span className="text-sm">{english ? 'Remove all items?' : 'Xóa tất cả sản phẩm?'}</span>
              <button disabled={locked} aria-disabled={busy} className="rounded-lg bg-[#a04d35] px-3 py-2 text-sm text-white disabled:opacity-40" onClick={event => press(event, () => { setConfirmClear(false); void state.mutate({ kind: 'clear' }); })}>{english ? 'Remove all' : 'Xác nhận xóa'}</button>
              <button aria-disabled={busy} className="rounded-lg border border-[#dce6df] px-3 py-2 text-sm" onClick={() => { if (!state.pending) setConfirmClear(false); }}>{english ? 'Cancel' : 'Hủy'}</button>
            </div>}
        </div>}
        {crossSell.length > 0 && <section className="mt-5 border-t border-[#e7eeea] pt-4" aria-label={english ? 'You might also like' : 'Gợi ý mua kèm'}><h3 className="mb-3 text-sm font-semibold">{english ? 'You might also like' : 'Gợi ý mua kèm'}</h3><div className="grid gap-2 sm:grid-cols-2">{crossSell.map(({ product, placement }) => <div key={product.productId} className="flex items-center gap-3 rounded-xl border border-[#e2ebe5] p-2"><ProductImage src={product.imageUrl} name={product.name} className="size-12 shrink-0 rounded-lg object-contain" english={english}/><div className="min-w-0 flex-1"><strong className="block truncate text-xs">{product.name}</strong><span className="text-xs text-[#65796d]">{money(customerProductPrice(product))}</span></div><button type="button" className="rounded-lg bg-[#06494d] px-3 py-2 text-xs font-semibold text-white disabled:opacity-40" disabled={locked} aria-disabled={busy} onClick={event => press(event, () => { recordCustomerInteraction(user, 'ADD_TO_CART_CLICK', placementInteractionSource(storeSlug ?? null, placement, product.productId)); void state.mutate({ kind: 'add', productId: product.productId, quantity: 1 }); })}>{english ? 'Add' : 'Thêm'}</button></div>)}</div></section>}
        {showSubtotal && state.cart && <div className="mt-3 grid gap-2 border-t border-[#e7eeea] pt-4">
          <CustomerAmountRows subtotal={state.cart.subtotal} savings={state.cart.savings} className="flex items-center justify-between text-sm" english={english} />
          <div className="flex items-center justify-between"><span className="text-sm">{english ? 'Amount to pay' : 'Cần thanh toán'}</span><strong className="text-lg text-[#06494d]">{money(state.cart.subtotal)}</strong></div>
        </div>}
        {state.cart?.subtotal === null && <p className="mt-3 text-sm text-[#a04d35]">{english ? 'Some items have no current price or are no longer available. Please review your cart.' : 'Có sản phẩm chưa có giá hoặc không còn bán. Hãy kiểm tra lại các dòng trong giỏ.'}</p>}
      </div>
  );
}
