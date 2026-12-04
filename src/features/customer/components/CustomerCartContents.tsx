import { useCallback, useState } from 'react';
import { Minus, Plus, ShoppingCart, Trash2 } from 'lucide-react';
import type { AuthUser } from '../../../services/authService';
import { placementInteractionSource, recordCustomerInteraction } from '../customerInteractions';
import { customerApi } from '../customer.api';
import { cartCrossSell } from '../customerRecommendationPlacements';
import { useCustomerResource } from '../hooks/useCustomerResource';
import { customerProductPrice, formatCustomerMoney as money } from '../customerMoney';
import type { useCustomerCart } from '../hooks/useCustomerCart';
import { ProductImage } from './CustomerMedia';
import { unitLabel } from '../data/customerLocale';

export function CustomerCartContents({ state, user, onLogin, showSubtotal = true, showSuggestions = true }: {
  state: ReturnType<typeof useCustomerCart>;
  user?: AuthUser | null;
  onLogin: () => void;
  showSubtotal?: boolean;
  showSuggestions?: boolean;
}) {
  const [confirmClear, setConfirmClear] = useState(false);
  const storeSlug = showSuggestions ? state.cart?.store.storeSlug : undefined;
  const loadHome = useCallback((signal: AbortSignal) => storeSlug ? customerApi.home(storeSlug, signal) : Promise.resolve(undefined), [storeSlug]);
  const home = useCustomerResource(loadHome);
  const crossSell = cartCrossSell(home.data, state.cart?.items.map(item => item.productId) ?? []).slice(0, 4);
  return (
      <div className="fm-cart-content" aria-busy={state.pending}>
        {state.message && <p role="status" className="mb-3 rounded-lg bg-[#f5f8f5] px-3 py-2 text-xs text-[#436858]">{state.message}</p>}
        {state.pending && <p role="status" className="mb-3 text-xs text-[#65796d]">Loading cart…</p>}
        {state.signInRequired
          ? <button onClick={onLogin} className="text-xs font-semibold text-[#088178] underline">Sign in</button>
          : state.needsReload && !state.pending && <button onClick={() => void state.load()}
            className="text-xs font-semibold text-[#088178] underline">Reload cart</button>}
        {state.cart?.items.length === 0 && <p className="flex items-center gap-2 py-4 text-sm text-[#65796d]"><ShoppingCart size={18} />Your cart is empty.</p>}
        {!!state.cart?.items.length && <ul className="divide-y divide-[#e7eeea]">
          {state.cart.items.map(line => {
            const name = line.name ?? 'Product no longer available';
            return <li key={line.itemId} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <span className="customer-cart-image"><ProductImage src={line.imageUrl} name={name} className="size-11 shrink-0 rounded-lg bg-[#f5f8f5] object-contain" /></span>
                <div className="min-w-0">
                  <p className="break-words text-sm font-semibold">{name}</p>
                  <p className="text-xs text-[#65796d]">{money(line.unitPrice)}{line.unit ? ` / ${unitLabel(line.unit)}` : ''}</p>
                  {line.addedFromBundle && <p className="mt-1 text-xs text-[#088178]">Added from bundle</p>}
                  {line.state !== 'AVAILABLE' && <p className="text-xs text-[#65796d]">{line.state === 'OUT_OF_STOCK' ? 'Out of Stock' : 'No longer available'}</p>}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <div className="flex items-center rounded-lg border border-[#dce6df]">
                  <button type="button" className="p-2 disabled:opacity-40" aria-label={`Decrease quantity ${name}`}
                    disabled={state.blocked || line.quantity === 1} onClick={() => void state.mutate({ kind: 'quantity', itemId: line.itemId, quantity: line.quantity - 1 })}><Minus size={14} /></button>
                  <span className="min-w-5 text-center text-xs tabular-nums">{line.quantity}</span>
                  <button type="button" className="p-2 disabled:opacity-40" aria-label={`Increase quantity ${name}`}
                    disabled={state.blocked || line.quantity >= 99 || line.state !== 'AVAILABLE'} onClick={() => void state.mutate({ kind: 'quantity', itemId: line.itemId, quantity: line.quantity + 1 })}><Plus size={14} /></button>
                </div>
                <button type="button" className="p-2 text-[#65796d] hover:text-[#c6564b] disabled:opacity-40"
                  aria-label={`Remove ${name}`} disabled={state.blocked}
                  onClick={() => void state.mutate({ kind: 'remove', itemId: line.itemId })}><Trash2 size={16} /></button>
                <strong className="text-xs tabular-nums">{money(line.lineTotal)}</strong>
              </div>
            </li>;
          })}
        </ul>}
        {!!state.cart?.items.length && <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[#e7eeea] pt-4">
          <p className="text-xs text-[#65796d]">Maximum 99 units per product.</p>
          {!confirmClear ? <button type="button" disabled={state.blocked} onClick={() => setConfirmClear(true)} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-[#a04d35] hover:bg-[#fff3ef] disabled:opacity-40"><Trash2 size={15} />Clear cart</button>
            : <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Confirm clearing the cart">
              <span className="text-sm">Remove all products?</span>
              <button disabled={state.blocked} className="rounded-lg bg-[#a04d35] px-3 py-2 text-sm text-white disabled:opacity-40" onClick={() => { setConfirmClear(false); void state.mutate({ kind: 'clear' }); }}>Confirm clear</button>
              <button className="rounded-lg border border-[#dce6df] px-3 py-2 text-sm" onClick={() => setConfirmClear(false)}>Cancel</button>
            </div>}
        </div>}
        {crossSell.length > 0 && <section className="mt-5 border-t border-[#e7eeea] pt-4" aria-label="You May Also Need"><h3 className="mb-3 text-sm font-semibold">You May Also Need</h3><div className="grid gap-2 sm:grid-cols-2">{crossSell.map(({ product, placement }) => <div key={product.productId} className="flex items-center gap-3 rounded-xl border border-[#e2ebe5] p-2"><ProductImage src={product.imageUrl} name={product.name} className="size-12 shrink-0 rounded-lg object-contain"/><div className="min-w-0 flex-1"><strong className="block truncate text-xs">{product.name}</strong><span className="text-xs text-[#65796d]">{money(customerProductPrice(product))}</span></div><button type="button" className="rounded-lg bg-[#088178] px-3 py-2 text-xs font-semibold text-white disabled:opacity-40" disabled={state.blocked} onClick={() => {
            recordCustomerInteraction(user, 'ADD_TO_CART_CLICK', placementInteractionSource(storeSlug ?? null, placement, product.productId));
            void state.mutate({ kind: 'add', productId: product.productId, quantity: 1 });
          }}>Add</button></div>)}</div></section>}
        {showSubtotal && state.cart && <div className="mt-3 flex items-center justify-between border-t border-[#e7eeea] pt-4">
          <span className="text-sm">Subtotal</span><strong className="text-lg text-[#088178]">{money(state.cart.subtotal)}</strong>
        </div>}
        {state.cart?.subtotal === null && <p className="mt-3 text-sm text-[#a04d35]">Some products have no price or are no longer available. Review your cart.</p>}
      </div>
  );
}
