import { useEffect, useState } from 'react';
import { customerApi } from '../customer.api';
import { views } from '../viewHistory';
import type { Suggestions } from '../customer.types';
import { authService, type AuthUser } from '../../../services/authService';

export function useSuggestions(slug: string | undefined, user: AuthUser | null | undefined, version?: string) {
  const [enabled, setEnabled] = useState(() => views.enabled());
  const [result, setResult] = useState<{ key: string; data: Suggestions }>();
  const key = JSON.stringify([slug, user?.id, authService.getSessionId(), version, enabled]);
  useEffect(() => {
    const sync = () => setEnabled(views.enabled());
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  useEffect(() => {
    setResult(undefined);
    if (!enabled || !slug || (user && user.role !== 'End-Customer')) return;
    const controller = new AbortController();
    const session = authService.getSessionId();
    void customerApi.suggestions(slug, views.read(slug), !!user, controller.signal).then(data => {
      if (!controller.signal.aborted && session === authService.getSessionId() && views.enabled()) setResult({ key, data });
    }).catch(() => { /* Suggestions are optional. */ });
    return () => controller.abort();
  }, [key, slug, enabled, user?.role]);
  return {
    data: result?.key === key ? result.data : undefined,
    enabled,
    toggle: () => { views.toggle(!enabled); setResult(undefined); setEnabled(!enabled); },
  };
}
