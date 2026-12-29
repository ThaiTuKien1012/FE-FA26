import { useEffect, useState } from 'react';
import { customerApi } from '../customer.api';
import { views } from '../viewHistory';
import type { CartView, Suggestion, Suggestions } from '../customer.types';
import { authService, type AuthUser } from '../../../services/authService';

export function useSuggestions(slug: string | undefined, user: AuthUser | null | undefined, cart: CartView | null) {
  const [enabled, setEnabled] = useState(() => views.enabled());
  const [result, setResult] = useState<{ key: string; data: Suggestions }>();
  const [adding, setAdding] = useState<{ key: string; id: number }>();
  // Cart edits refresh the same shopper's results. Every other scope change invalidates them.
  const key = JSON.stringify([slug, user?.id, user?.role, authService.getSessionId(), enabled]);
  useEffect(() => {
    const sync = () => setEnabled(views.enabled());
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  useEffect(() => {
    setResult(previous => previous?.key === key ? previous : undefined);
    if (!enabled || !slug || (user && user.role !== 'End-Customer')) return;
    const controller = new AbortController();
    const session = authService.getSessionId();
    void customerApi.suggestions(slug, views.read(slug), !!user, controller.signal).then(data => {
      if (!controller.signal.aborted && session === authService.getSessionId() && views.enabled()) setResult({ key, data });
    }).catch(() => {
      if (!controller.signal.aborted) setResult(undefined);
    });
    return () => controller.abort();
  }, [key, slug, enabled, user?.role, cart?.version]);

  const current = result?.key === key ? result.data : undefined;
  const hidden = new Set(cart?.items.map(item => item.productId));
  if (adding?.key === key) hidden.add(adding.id);
  const visible = (row: Suggestion) => !hidden.has(row.product.productId);
  return {
    data: current && { forYou: current.forYou.filter(visible), buyAgain: current.buyAgain.filter(visible) },
    adding(id: number) {
      const pending = { key, id };
      setAdding(pending);
      return () => setAdding(previous => previous === pending ? undefined : previous);
    },
    enabled,
    toggle: () => { views.toggle(!enabled); setResult(undefined); setEnabled(!enabled); },
  };
}
