import { useCallback, useEffect, useRef, useState } from 'react';
import { CustomerApiError } from '../customer.api';

type Result<T> = { data?: T; error?: CustomerApiError; last?: T };

/**
 * Reads something for the page, and again when the customer comes back to the tab.
 * `publish` shows a part of a first answer while `loading` stays true. A refresh keeps the old answer until it is complete.
 * `last` is the newest complete answer after a refresh that failed, for a page that keeps showing it.
 * With `refreshOnReturn` false, coming back only repeats a read that failed.
 */
export function useCustomerResource<T>(request: (signal: AbortSignal, publish: (part: T) => void) => Promise<T>, refreshOnReturn = true) {
  const [version, setVersion] = useState(0);
  const pending = useRef(true);
  const lastRefresh = useRef(0);
  const reload = useCallback(() => {
    pending.current = true;
    lastRefresh.current = Date.now();
    setVersion(previous => previous + 1);
  }, []);
  const [result, setResult] = useState<{
    request: typeof request; version: number | 'part'; value: Result<T>;
  }>();
  const failed = useRef(false);
  useEffect(() => {
    const abort = new AbortController();
    pending.current = true;
    const publish = (data: T) => {
      if (abort.signal.aborted) return;
      setResult(previous => previous?.request === request && previous.version !== 'part' ? previous : { request, version: 'part', value: { data } });
    };
    void request(abort.signal, publish).then(data => {
      if (abort.signal.aborted) return;
      failed.current = false;
      setResult({ request, version, value: { data } });
    }, error => {
      if (abort.signal.aborted) return;
      failed.current = true;
      setResult(previous => ({ request, version, value: {
        error: error instanceof CustomerApiError ? error : new CustomerApiError(null),
        last: previous?.request === request && previous.version !== 'part' ? previous.value.data ?? previous.value.last : undefined,
      } }));
    }).finally(() => {
      if (!abort.signal.aborted) pending.current = false;
    });
    return () => abort.abort();
  }, [request, version]);
  useEffect(() => {
    const refresh = () => {
      // Browsers can emit both focus and visibilitychange for one return to a tab.
      if (document.visibilityState !== 'visible' || pending.current || Date.now() - lastRefresh.current < 1000
        || !refreshOnReturn && !failed.current) return;
      reload();
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [reload, refreshOnReturn]);
  const current = result?.request === request ? result : undefined;
  const loading = current?.version !== version;
  return { data: current?.value.data, last: current?.value.last, error: loading ? undefined : current?.value.error, loading, reload };
}
